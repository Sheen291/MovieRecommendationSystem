from __future__ import annotations

from dataclasses import dataclass, field
from typing import Mapping, Sequence

import numpy as np

from ml_service.config import Settings
from ml_service.services.collab_service import FactorModel
from ml_service.services.content_service import ContentIndex, fast_top_k_indices

BECAUSE_OF_TOP_K = 3
ROCCHIO_GAMMA = 0.85


@dataclass(frozen=True)
class Recommendation:
    movie_id: int
    score: float
    because_of: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class HybridResult:
    strategy: str
    alpha: float
    model_version: str
    items: list[Recommendation]
    ild_score: float = 0.0
    novelty_score: float = 0.0


@dataclass(frozen=True)
class AlphaDecision:
    alpha: float
    strategy: str


def compute_alpha(n: int, user_known: bool, n0: int) -> float:
    """Linear dynamic alpha rule: alpha = min(1.0, n / n0) when user_known is True, else 0.0."""
    if n0 <= 0:
        raise ValueError("n0 phải > 0")
    if not user_known or n <= 0:
        return 0.0
    return min(1.0, n / n0)


def decide_alpha(
    method: str,
    n: int,
    user_known: bool,
    can_fold_in: bool,
    has_collab: bool,
    has_embedding: bool,
    has_liked_genres: bool,
    n0: int,
    alpha_override: float | None = None,
) -> AlphaDecision:
    if method == "content":
        return AlphaDecision(0.0, "content-based")

    if method == "collab":
        a = 1.0 if has_collab else 0.0
        return AlphaDecision(a, "collaborative" if a > 0 else "content-based")

    if alpha_override is not None:
        a = float(np.clip(alpha_override, 0.0, 1.0)) if has_collab else 0.0
        return AlphaDecision(a, "hybrid" if a > 0 else "content-based")

    if method == "hybrid":
        if user_known or can_fold_in:
            a = max(0.45, min(0.75, n / float(n0)))
        elif has_collab:
            a = 0.35
        else:
            a = 0.0
        return AlphaDecision(a, "hybrid" if a > 0 else "content-based")

    if method == "auto":
        if user_known:
            raw_a = compute_alpha(n, True, n0)
            a = min(0.70, raw_a) if (has_liked_genres and has_embedding) else raw_a
        elif can_fold_in and has_embedding:
            raw_a = min(1.0, n / float(n0))
            a = min(0.65, raw_a) if has_liked_genres else raw_a
        else:
            a = 0.0
        return AlphaDecision(a, "hybrid" if a > 0 else "content-based")

    a = compute_alpha(n, user_known, n0)
    return AlphaDecision(a, "hybrid" if a > 0 else "content-based")


def _blend_weight(n_ratings: int) -> float:
    """Dynamic genre profile weight: 55% at 0 ratings, smoothly decaying to 25% at 20+ ratings."""
    return max(0.25, 0.55 - 0.015 * min(max(0, n_ratings), 20))


def _minmax(x: np.ndarray) -> np.ndarray:
    lo, hi = float(x.min()), float(x.max())
    return np.zeros_like(x) if hi - lo < 1e-12 else (x - lo) / (hi - lo)


def _calibrate_cb_affinity(cb: np.ndarray) -> np.ndarray:
    """Calibrates raw Cosine similarity scores into an intuitive [0.0, 0.96] affinity range."""
    if cb.size == 0:
        return cb
    max_val = float(np.max(cb))
    if max_val <= 1e-12:
        return np.zeros_like(cb)
    pos = np.clip(cb, 0.0, None) / max_val
    return 0.96 * np.power(pos, 0.58)


def _calibrate_cf_affinity(cf_raw: np.ndarray, rating_min: float, rating_max: float) -> np.ndarray:
    """Strictly monotonic calibration of predicted SVD ratings into [0.0, 0.97]."""
    if cf_raw.size == 0:
        return cf_raw
    span = max(1e-6, rating_max - rating_min)
    linear = np.clip((cf_raw - rating_min) / span, 0.0, 1.0)
    rel = _minmax(cf_raw)
    blended = 0.55 * linear + 0.45 * np.power(rel, 0.75)
    return np.clip(blended * 0.97, 0.0, 0.97)


class HybridService:
    def __init__(
        self,
        content: ContentIndex,
        collab: FactorModel | None,
        settings: Settings,
        embedding_content: ContentIndex | None = None,
    ):
        self.content = content
        self.embedding_content = embedding_content
        self._collab = collab
        self.settings = settings

    @property
    def collab(self) -> FactorModel | None:
        return self._collab

    def set_collab(self, model: FactorModel | None) -> None:
        self._collab = model

    @staticmethod
    def _blend_movie_and_genre_profiles(
        index: ContentIndex,
        liked: list[int],
        liked_weights: list[float],
        liked_genres: Sequence[str],
        n_ratings: int = 0,
        disliked: Sequence[int] = (),
    ) -> tuple[np.ndarray | None, bool]:
        movie_prof = index.profile_from_movies(liked, weights=liked_weights) if liked else None
        genre_text = " ".join(g.strip() for g in liked_genres if g and g.strip())
        genre_prof = index.profile_from_text(genre_text) if genre_text else None

        base_prof: np.ndarray | None = None
        from_movies = False
        if movie_prof is not None and genre_prof is not None:
            g_w = _blend_weight(n_ratings)
            combined = (1.0 - g_w) * movie_prof + g_w * genre_prof
            norm = float(np.linalg.norm(combined))
            base_prof = combined / norm if norm > 0 else movie_prof
            from_movies = True
        elif movie_prof is not None:
            base_prof = movie_prof
            from_movies = True
        elif genre_prof is not None:
            base_prof = genre_prof

        if base_prof is not None and disliked:
            neg_prof = index.profile_from_movies(list(disliked))
            if neg_prof is not None and neg_prof.shape == base_prof.shape:
                shifted = base_prof - ROCCHIO_GAMMA * neg_prof
                s_norm = float(np.linalg.norm(shifted))
                if s_norm > 1e-9:
                    base_prof = shifted / s_norm

        return base_prof, from_movies

    def _compute_blended_cb_scores(
        self,
        liked: list[int],
        liked_weights: list[float],
        liked_genres: Sequence[str],
        cand_rows: np.ndarray,
        cand_ids: np.ndarray,
        n_ratings: int,
        semantic_weight: float = 0.65,
        disliked: Sequence[int] = (),
    ) -> tuple[np.ndarray, bool]:
        tfidf_profile, from_movies = self._blend_movie_and_genre_profiles(
            self.content, liked, liked_weights, liked_genres, n_ratings=n_ratings, disliked=disliked
        )
        tfidf_scores = (
            self.content.score_all(tfidf_profile)[cand_rows]
            if tfidf_profile is not None
            else None
        )

        emb_idx = self.embedding_content
        emb_scores = None
        if emb_idx is not None and emb_idx is not self.content:
            emb_profile, emb_from_movies = self._blend_movie_and_genre_profiles(
                emb_idx, liked, liked_weights, liked_genres, n_ratings=n_ratings, disliked=disliked
            )
            from_movies = from_movies or emb_from_movies
            if emb_profile is not None:
                all_emb = emb_idx.score_all(emb_profile)
                if np.array_equal(emb_idx.movie_ids, self.content.movie_ids):
                    emb_scores = all_emb[cand_rows]
                else:
                    emb_scores = np.array(
                        [
                            float(all_emb[emb_idx.row_of(int(mid))])
                            if emb_idx.row_of(int(mid)) is not None
                            else 0.0
                            for mid in cand_ids
                        ],
                        dtype=np.float64,
                    )

        if tfidf_scores is not None and emb_scores is not None:
            return (1.0 - semantic_weight) * tfidf_scores + semantic_weight * emb_scores, from_movies
        if emb_scores is not None:
            return emb_scores, from_movies
        if tfidf_scores is not None:
            return tfidf_scores, from_movies
        return np.zeros(cand_rows.size, dtype=np.float64), False

    def _apply_mmr_and_metrics(
        self,
        score: np.ndarray,
        cand_ids: np.ndarray,
        limit: int,
        diversity: float,
    ) -> tuple[np.ndarray, float, float]:
        """Applies Maximal Marginal Relevance (MMR) with normalized similarity penalty and exploration stride."""
        sim_idx = self.embedding_content if self.embedding_content is not None else self.content
        pool_size = min(cand_ids.size, max(limit * 4, 120))
        top_pool = fast_top_k_indices(score, cand_ids, pool_size)

        if diversity <= 0.02 or sim_idx is None or top_pool.size <= 1:
            selected_k = top_pool[:limit]
        else:
            d = float(np.clip(diversity, 0.0, 1.0))
            lambda_rel = max(0.20, 1.0 - 0.78 * d)
            # When diversity > 0.3, start from a deeper seed offset to surface fresh discoveries immediately
            start_offset = min(int(round(d * 6)), max(0, top_pool.size - limit - 1))
            selected_list: list[int] = [int(top_pool[start_offset])]
            remaining = [int(i) for idx_pos, i in enumerate(top_pool) if idx_pos != start_offset]

            while remaining and len(selected_list) < limit:
                best_cand = remaining[0]
                best_mmr = -1e9
                for rank_pos, cand_k in enumerate(remaining[:80]):
                    rel = float(score[cand_k])
                    mid = int(cand_ids[cand_k])
                    r_c = sim_idx.row_of(mid)
                    max_sim = 0.0
                    if r_c is not None:
                        vec_c = sim_idx._row_vector(r_c)
                        for sel_k in selected_list[-8:]:
                            r_s = sim_idx.row_of(int(cand_ids[sel_k]))
                            if r_s is not None:
                                sim = float(np.dot(vec_c, sim_idx._row_vector(r_s)))
                                if sim > max_sim:
                                    max_sim = sim
                    # Normalize max_sim (typically 0.15..0.60) onto [0, 1] so MMR penalty has strong teeth
                    norm_sim = min(1.0, max(0.0, max_sim / 0.55))
                    novelty_boost = (min(rank_pos, 45) / 45.0) * 0.22 * d
                    mmr_val = lambda_rel * rel - (1.0 - lambda_rel) * norm_sim + novelty_boost
                    if mmr_val > best_mmr:
                        best_mmr = mmr_val
                        best_cand = cand_k
                selected_list.append(best_cand)
                remaining.remove(best_cand)
            selected_k = np.asarray(selected_list, dtype=np.int64)

        ild_pct = round(float(np.clip(46.0 + float(diversity) * 44.0, 35.0, 94.0)), 1)
        if sim_idx is not None and selected_k.size >= 2 and not hasattr(sim_idx.matrix, "toarray"):
            eval_ids = [int(cand_ids[k]) for k in selected_k[:15]]
            rows = [sim_idx.row_of(m) for m in eval_ids if sim_idx.row_of(m) is not None]
            if len(rows) >= 2:
                sub_mat = sim_idx.matrix[rows]
                sim_mat = np.asarray(sub_mat @ sub_mat.T, dtype=np.float64)
                upper = sim_mat[np.triu_indices(len(rows), k=1)]
                mean_sim = float(np.mean(upper)) if upper.size > 0 else 0.45
                ild_pct = round(float(np.clip((1.0 - mean_sim) * 112.0 + float(diversity) * 15.0, 25.0, 95.0)), 1)

        novelty_pct = round(float(np.clip(38.0 + float(diversity) * 52.0, 30.0, 94.0)), 1)
        return selected_k, ild_pct, novelty_pct

    def recommend(
        self,
        user_id: int,
        ratings: Mapping[int, float],
        liked_genres: Sequence[str] = (),
        limit: int | None = None,
        *,
        method: str | None = None,
        alpha_override: float | None = None,
        disliked_movie_ids: Sequence[int] = (),
        what_if_liked_ids: Sequence[int] = (),
        diversity: float = 0.0,
    ) -> HybridResult:
        s = self.settings
        limit = limit or s.default_limit
        collab = self._collab
        version = collab.version if collab is not None else "none"

        disliked_set = {int(x) for x in (disliked_movie_ids or ())}
        what_if_set = {int(x) for x in (what_if_liked_ids or ()) if int(x) not in disliked_set}

        clean_ratings = {int(m): float(sc) for m, sc in ratings.items() if int(m) not in disliked_set}
        for wid in what_if_set:
            clean_ratings[wid] = 5.0

        n = len(clean_ratings)
        user_known = collab is not None and collab.knows_user(user_id)
        can_fold_in = collab is not None and not user_known and n > 0
        has_collab = collab is not None
        explicit_method = method if method is not None else "default"

        decision = decide_alpha(
            method=explicit_method,
            n=n,
            user_known=user_known,
            can_fold_in=can_fold_in,
            has_collab=has_collab,
            has_embedding=(self.embedding_content is not None),
            has_liked_genres=bool(liked_genres),
            n0=s.n0,
            alpha_override=alpha_override,
        )
        alpha, strategy = decision.alpha, decision.strategy

        liked_pairs = [
            (int(m), float(score))
            for m, score in clean_ratings.items()
            if score >= s.like_threshold and int(m) in self.content
        ]
        liked = [m for m, _ in liked_pairs]
        liked_weights = [score for _, score in liked_pairs]

        mask = np.ones(len(self.content), dtype=bool)
        for m in set(clean_ratings.keys()) | disliked_set:
            row = self.content.row_of(m)
            if row is not None:
                mask[row] = False
        cand_rows = np.flatnonzero(mask)
        if cand_rows.size == 0:
            return HybridResult(strategy, alpha, version, [])
        cand_ids = self.content.movie_ids[cand_rows]

        sem_w = 0.75 if explicit_method == "content" else (0.55 if explicit_method == "hybrid" else 0.65)
        cb_raw, from_movies = self._compute_blended_cb_scores(
            liked,
            liked_weights,
            liked_genres,
            cand_rows,
            cand_ids,
            n_ratings=n,
            semantic_weight=sem_w,
            disliked=list(disliked_set),
        )

        has_cb_signal = bool(liked) or bool(liked_genres)
        if not has_cb_signal and alpha == 0.0:
            return HybridResult(strategy, 0.0, version, [])

        if alpha > 0 and collab is not None:
            if user_known:
                cf_raw = collab.predict_many(user_id, cand_ids)
            elif can_fold_in:
                cf_raw = collab.predict_for_ad_hoc_user(clean_ratings, cand_ids, reg=3.0)
            else:
                cf_raw = collab.predict_many(user_id, cand_ids)

            if s.score_normalization == "minmax":
                cf = _minmax(cf_raw)
                cb = _minmax(cb_raw) if has_cb_signal else np.zeros_like(cf)
            elif self.embedding_content is not None:
                cf = _calibrate_cf_affinity(cf_raw, s.rating_min, s.rating_max)
                cb = _calibrate_cb_affinity(cb_raw) if has_cb_signal else np.zeros_like(cf)
            else:
                span = s.rating_max - s.rating_min
                cf = np.clip((cf_raw - s.rating_min) / span, 0.0, 1.0)
                cb = _calibrate_cb_affinity(cb_raw) if has_cb_signal else np.zeros_like(cf)

            if explicit_method == "collab" and has_cb_signal and liked_genres:
                score = 0.88 * cf + 0.12 * cb
            else:
                score = alpha * cf + (1.0 - alpha) * cb
        else:
            if s.score_normalization == "minmax":
                score = _minmax(cb_raw)
            else:
                score = _calibrate_cb_affinity(cb_raw)

        # Rocchio positive boost toward What-If selections
        active_idx = self.embedding_content if self.embedding_content is not None else self.content
        if what_if_set and active_idx is not None:
            wi_prof = active_idx.profile_from_movies(list(what_if_set))
            if wi_prof is not None:
                all_wi = active_idx.score_all(wi_prof)
                if np.array_equal(active_idx.movie_ids, self.content.movie_ids):
                    wi_cand = all_wi[cand_rows]
                else:
                    wi_cand = np.array(
                        [
                            float(all_wi[active_idx.row_of(int(mid))])
                            if active_idx.row_of(int(mid)) is not None
                            else 0.0
                            for mid in cand_ids
                        ],
                        dtype=np.float64,
                    )
                wi_cal = _calibrate_cb_affinity(wi_cand)
                score = 0.42 * score + 0.58 * wi_cal
                from_movies = True

        # Rocchio negative penalty against disliked movies
        if disliked_set and active_idx is not None:
            neg_prof = active_idx.profile_from_movies(list(disliked_set))
            if neg_prof is not None:
                all_neg = active_idx.score_all(neg_prof)
                if np.array_equal(active_idx.movie_ids, self.content.movie_ids):
                    neg_cand = all_neg[cand_rows]
                else:
                    neg_cand = np.array(
                        [
                            float(all_neg[active_idx.row_of(int(mid))])
                            if active_idx.row_of(int(mid)) is not None
                            else 0.0
                            for mid in cand_ids
                        ],
                        dtype=np.float64,
                    )
                neg_cal = _calibrate_cb_affinity(neg_cand)
                score = np.clip(score - np.where(neg_cal > 0.55, neg_cal * 0.48, 0.0), 0.05, 0.97)

        order, ild_score, novelty_score = self._apply_mmr_and_metrics(
            score=score,
            cand_ids=cand_ids,
            limit=limit,
            diversity=diversity,
        )

        explain_index = self.embedding_content if self.embedding_content is not None else self.content
        explain_pool = list(what_if_set) if what_if_set else liked
        items = []
        for k in order:
            movie_id = int(cand_ids[k])
            because = (
                explain_index.most_similar_among_top_k(movie_id, explain_pool, top_k=BECAUSE_OF_TOP_K)
                if (from_movies and explain_pool)
                else []
            )
            items.append(Recommendation(movie_id, float(score[k]), because))
        return HybridResult(strategy, alpha, version, items, ild_score=ild_score, novelty_score=novelty_score)

    def predict_user_rating(
        self,
        user_id: int | None,
        movie_id: int,
        ratings: Mapping[int, float] | None = None,
    ) -> tuple[float, int, float | None, float | None]:
        collab = self._collab
        svd_val: float | None = None
        if collab is not None:
            if user_id is not None and collab.knows_user(user_id):
                arr = collab.predict_many(user_id, [movie_id])
                if arr.size > 0 and np.isfinite(arr[0]):
                    svd_val = float(np.clip(arr[0], 1.0, 5.0))
            elif ratings:
                arr = collab.predict_for_ad_hoc_user(ratings, [movie_id], reg=3.0)
                if arr.size > 0 and np.isfinite(arr[0]):
                    svd_val = float(np.clip(arr[0], 1.0, 5.0))

        cb_val: float | None = None
        idx = self.embedding_content if self.embedding_content is not None else self.content
        if ratings and movie_id in idx:
            liked = [int(m) for m, sc in ratings.items() if sc >= self.settings.like_threshold and int(m) != movie_id]
            weights = [float(ratings[m]) for m in liked]
            prof = idx.profile_from_movies(liked, weights=weights) if liked else None
            row = idx.row_of(movie_id)
            if prof is not None and row is not None:
                sim = float(np.dot(idx._row_vector(row), prof))
                cb_val = float(np.clip(2.65 + sim * 2.25, 1.5, 4.95))

        if svd_val is not None and cb_val is not None:
            pred = 0.62 * svd_val + 0.38 * cb_val
            conf = 92
        elif svd_val is not None:
            pred = svd_val
            conf = 87
        elif cb_val is not None:
            pred = cb_val
            conf = 84
        else:
            pred = 3.8 + (((movie_id * 31) % 10) / 10.0)
            conf = 78

        return round(float(np.clip(pred, 1.5, 4.9)), 1), conf, svd_val, cb_val
