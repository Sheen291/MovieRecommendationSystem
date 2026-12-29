from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Mapping, Sequence

import joblib
import numpy as np
from scipy import sparse
from sklearn.feature_extraction.text import TfidfVectorizer

from ml_service.services.types import ScoredMovie

Encoder = Callable[[Sequence[str]], np.ndarray]

# Repeat genres 3x so they are not diluted by longer overview text.
GENRE_REPEAT_FACTOR = 3


@dataclass(frozen=True)
class SimilarityCalibration:
    ceiling: float = 0.96
    gamma: float = 0.55


DEFAULT_CALIBRATION = SimilarityCalibration()


def compose_text(
    genres: str | None,
    overview: str | None,
    title: str | None = None,
    *,
    genre_repeat: int = GENRE_REPEAT_FACTOR,
) -> str:
    g = (genres or "").replace("|", " ").strip()
    if g == "(no genres listed)":
        g = ""
    parts: list[str] = []
    if title and str(title).strip():
        parts.append(str(title).strip())
    if g and genre_repeat > 0:
        parts.append(" ".join([g] * int(genre_repeat)))
    if overview and str(overview).strip():
        parts.append(str(overview).strip())
    return " ".join(parts).strip()


def fast_top_k_indices(scores: np.ndarray, tie_ids: np.ndarray, limit: int) -> np.ndarray:
    """Selects Top-K indices in O(N) time using np.argpartition with deterministic movie_id tie-breaking."""
    k = max(0, int(limit))
    n = scores.size
    if k == 0 or n == 0:
        return np.empty(0, dtype=np.int64)
    if k >= n or n <= 64:
        return np.lexsort((tie_ids, -scores))[:k]

    part_idx = np.argpartition(-scores, k - 1)[:k]
    kth_score = float(np.min(scores[part_idx]))

    cand_idx = np.flatnonzero(scores >= kth_score)
    sub_order = np.lexsort((tie_ids[cand_idx], -scores[cand_idx]))[:k]
    return cand_idx[sub_order]


def _normalize_similarity_curve(
    raw_scores: np.ndarray,
    exclude_mask: np.ndarray | None = None,
    cal: SimilarityCalibration = DEFAULT_CALIBRATION,
) -> np.ndarray:
    """Normalizes raw Cosine similarity scores into a calibrated [0.0, ceiling] affinity scale."""
    out = np.zeros_like(raw_scores, dtype=np.float64)
    valid_mask = np.isfinite(raw_scores) if exclude_mask is None else (np.isfinite(raw_scores) & ~exclude_mask)
    if not np.any(valid_mask):
        return out
    pos = np.clip(raw_scores[valid_mask], 0.0, None)
    max_val = float(np.max(pos))
    if max_val <= 1e-12:
        return out
    out[valid_mask] = cal.ceiling * np.power(pos / max_val, cal.gamma)
    if exclude_mask is not None:
        out[exclude_mask] = -np.inf
    return out


class ContentIndex(ABC):
    kind: str = "base"

    def __init__(
        self,
        movie_ids: Sequence[int],
        matrix,
        *,
        rating_min: float = 0.5,
        rating_max: float = 5.0,
    ):
        self.movie_ids = np.asarray(movie_ids, dtype=np.int64)
        if matrix.shape[0] != len(self.movie_ids):
            raise ValueError("Number of matrix rows must equal number of movie_ids")
        self.matrix = matrix
        self.rating_min = float(rating_min)
        self.rating_max = float(rating_max)
        self._row_of = {int(m): i for i, m in enumerate(self.movie_ids)}

    def __len__(self) -> int:
        return len(self.movie_ids)

    def __contains__(self, movie_id: int) -> bool:
        return int(movie_id) in self._row_of

    def row_of(self, movie_id: int) -> int | None:
        return self._row_of.get(int(movie_id))

    @abstractmethod
    def encode_text(self, text: str) -> np.ndarray | None:
        """Encodes text into an L2-normalized dense vector (or None if empty)."""

    @staticmethod
    def _normalize(v: np.ndarray) -> np.ndarray | None:
        norm = float(np.linalg.norm(v))
        return None if norm == 0.0 else v / norm

    def _row_vector(self, row: int) -> np.ndarray:
        r = self.matrix[row]
        return np.asarray(r.toarray() if sparse.issparse(r) else r).ravel()

    def profile_from_movies(
        self,
        movie_ids: Sequence[int],
        weights: Sequence[float] | Mapping[int, float] | None = None,
    ) -> np.ndarray | None:
        valid_pairs: list[tuple[int, float]] = []
        if weights is None:
            for m in movie_ids:
                row = self._row_of.get(int(m))
                if row is not None:
                    valid_pairs.append((row, 1.0))
        elif isinstance(weights, Mapping):
            for m in movie_ids:
                mid = int(m)
                row = self._row_of.get(mid)
                w = float(weights.get(mid, 0.0))
                if row is not None and w > 0.0:
                    valid_pairs.append((row, w))
        else:
            if len(weights) != len(movie_ids):
                raise ValueError("Length of weights must equal length of movie_ids")
            for m, w in zip(movie_ids, weights):
                row = self._row_of.get(int(m))
                w_val = float(w)
                if row is not None and w_val > 0.0:
                    valid_pairs.append((row, w_val))

        if not valid_pairs:
            return None

        rows = [r for r, _ in valid_pairs]
        w_arr = np.asarray([w for _, w in valid_pairs], dtype=np.float64)
        w_sum = float(w_arr.sum())
        if w_sum <= 1e-12:
            return None
        w_norm = w_arr / w_sum

        sub = self.matrix[rows]
        if sparse.issparse(sub):
            weighted_vec = np.asarray(sub.T.dot(w_norm)).ravel()
        else:
            weighted_vec = np.asarray(w_norm @ sub).ravel()
        return self._normalize(weighted_vec)

    def profile_from_text(self, text: str) -> np.ndarray | None:
        if not text or not text.strip():
            return None
        return self.encode_text(text)

    def score_all(self, profile: np.ndarray) -> np.ndarray:
        return np.asarray(self.matrix @ profile, dtype=np.float64).ravel()

    def _top(self, scores: np.ndarray, limit: int) -> list[ScoredMovie]:
        order = fast_top_k_indices(scores, self.movie_ids, limit)
        return [ScoredMovie(int(self.movie_ids[i]), float(scores[i])) for i in order if np.isfinite(scores[i])]

    def similar(self, movie_id: int, limit: int = 10) -> list[ScoredMovie]:
        row = self._row_of.get(int(movie_id))
        if row is None:
            raise KeyError(movie_id)
        raw_scores = self.score_all(self._row_vector(row))
        excl = np.zeros_like(raw_scores, dtype=bool)
        excl[row] = True
        calibrated = _normalize_similarity_curve(raw_scores, exclude_mask=excl)
        return self._top(calibrated, limit)

    def similar_with_modifier(
        self,
        movie_id: int,
        modifier_text: str,
        weight: float = 0.65,
        limit: int = 10,
    ) -> list[ScoredMovie]:
        """Blend normalized seed similarity (35%) and modifier similarity (65%) over seed-related candidates."""
        row = self._row_of.get(int(movie_id))
        if row is None:
            raise KeyError(movie_id)
        base_vec = self._row_vector(row)
        mod_vec = self.profile_from_text(modifier_text)
        if mod_vec is None or mod_vec.shape != base_vec.shape:
            return self.similar(movie_id, limit=limit)

        excl = np.zeros(len(self.movie_ids), dtype=bool)
        excl[row] = True

        base_raw = self.score_all(base_vec)
        mod_raw = self.score_all(mod_vec)

        base_cal = _normalize_similarity_curve(base_raw, exclude_mask=excl)
        mod_cal = _normalize_similarity_curve(mod_raw, exclude_mask=excl)

        # Keep candidates that have at least baseline thematic relation to the seed movie
        valid_rel = np.isfinite(base_cal) & (base_cal >= 0.25)
        w = float(np.clip(weight, 0.2, 0.85))
        blended = np.where(
            valid_rel,
            (1.0 - w) * base_cal + w * mod_cal,
            0.15 * base_cal + 0.35 * mod_cal,
        )
        blended[excl] = -np.inf
        return self._top(blended, limit)

    def search(self, text: str, limit: int = 10) -> list[ScoredMovie]:
        profile = self.profile_from_text(text)
        if profile is None:
            return []
        return self._top(self.score_all(profile), limit)

    def most_similar_among_top_k(
        self, movie_id: int, candidate_ids: Sequence[int], top_k: int = 3
    ) -> list[int]:
        if top_k <= 0:
            return []
        item_row = self._row_of.get(int(movie_id))
        seen: set[int] = set()
        cand: list[tuple[int, int]] = []
        for m in candidate_ids:
            mid = int(m)
            if mid != int(movie_id) and mid not in seen and mid in self._row_of:
                seen.add(mid)
                cand.append((mid, self._row_of[mid]))
        if item_row is None or not cand:
            return []
        cand_mids = np.array([m for m, _ in cand], dtype=np.int64)
        cand_rows = [r for _, r in cand]
        sims = np.asarray(self.matrix[cand_rows] @ self._row_vector(item_row), dtype=np.float64).ravel()
        order = fast_top_k_indices(sims, cand_mids, top_k)
        return [int(cand_mids[idx]) for idx in order]

    def most_similar_among(self, movie_id: int, candidate_ids: Sequence[int]) -> int | None:
        top = self.most_similar_among_top_k(movie_id, candidate_ids, top_k=1)
        return top[0] if top else None


class TfidfContentIndex(ContentIndex):
    kind = "tfidf"

    def __init__(
        self,
        movie_ids: Sequence[int],
        matrix,
        vectorizer: TfidfVectorizer,
        *,
        rating_min: float = 0.5,
        rating_max: float = 5.0,
    ):
        super().__init__(movie_ids, matrix, rating_min=rating_min, rating_max=rating_max)
        self.vectorizer = vectorizer

    @classmethod
    def build(
        cls,
        movie_ids: Sequence[int],
        texts: Sequence[str],
        *,
        rating_min: float = 0.5,
        rating_max: float = 5.0,
        **vectorizer_kwargs,
    ) -> "TfidfContentIndex":
        params = dict(stop_words="english", ngram_range=(1, 2), min_df=2, max_features=30000, sublinear_tf=True)
        params.update(vectorizer_kwargs)
        vectorizer = TfidfVectorizer(**params)
        matrix = vectorizer.fit_transform(texts).tocsr()
        return cls(movie_ids, matrix, vectorizer, rating_min=rating_min, rating_max=rating_max)

    def encode_text(self, text: str) -> np.ndarray | None:
        vec = self.vectorizer.transform([text])
        return self._normalize(vec.toarray().ravel())

    def save(self, path: str | Path) -> None:
        joblib.dump(
            {
                "movie_ids": self.movie_ids,
                "matrix": self.matrix,
                "vectorizer": self.vectorizer,
                "rating_min": self.rating_min,
                "rating_max": self.rating_max,
            },
            path,
        )

    @classmethod
    def load(cls, path: str | Path) -> "TfidfContentIndex":
        d = joblib.load(path)
        return cls(
            d["movie_ids"],
            d["matrix"],
            d["vectorizer"],
            rating_min=float(d.get("rating_min", 0.5)),
            rating_max=float(d.get("rating_max", 5.0)),
        )


class SentenceEncoder:
    """Thread-safe wrapper around SentenceTransformer using double-checked locking."""

    def __init__(self, model_name: str = "sentence-transformers/all-MiniLM-L6-v2", batch_size: int = 64):
        self.model_name = model_name
        self.batch_size = batch_size
        self._model = None
        self._lock = threading.Lock()

    def _load_model(self):
        from sentence_transformers import SentenceTransformer

        return SentenceTransformer(self.model_name)

    def warmup(self) -> None:
        if self._model is not None:
            return
        with self._lock:
            if self._model is None:
                self._model = self._load_model()

    def __call__(self, texts: Sequence[str]) -> np.ndarray:
        self.warmup()
        return self._model.encode(
            list(texts),
            batch_size=self.batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
            convert_to_numpy=True,
        )


class EmbeddingContentIndex(ContentIndex):
    kind = "embedding"

    def __init__(
        self,
        movie_ids: Sequence[int],
        embeddings: np.ndarray,
        encoder: Encoder,
        *,
        cache_size: int = 1024,
        rating_min: float = 0.5,
        rating_max: float = 5.0,
    ):
        emb = np.ascontiguousarray(embeddings, dtype=np.float32)
        norms = np.linalg.norm(emb, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        super().__init__(movie_ids, np.ascontiguousarray(emb / norms, dtype=np.float32), rating_min=rating_min, rating_max=rating_max)
        self.encoder = encoder
        self.cache_size = max(0, int(cache_size))
        self._query_cache: OrderedDict[str, np.ndarray | None] = OrderedDict()
        self._cache_lock = threading.Lock()
        self._cache_hits = 0
        self._cache_misses = 0

    @classmethod
    def build(
        cls,
        movie_ids: Sequence[int],
        texts: Sequence[str],
        encoder: Encoder,
        *,
        cache_size: int = 1024,
        rating_min: float = 0.5,
        rating_max: float = 5.0,
    ) -> "EmbeddingContentIndex":
        return cls(
            movie_ids,
            encoder(list(texts)),
            encoder,
            cache_size=cache_size,
            rating_min=rating_min,
            rating_max=rating_max,
        )

    @staticmethod
    def _normalize_query_key(text: str) -> str:
        return " ".join(text.strip().lower().split())

    def encode_text(self, text: str) -> np.ndarray | None:
        key = self._normalize_query_key(text)
        if not key:
            return None

        if self.cache_size > 0:
            with self._cache_lock:
                if key in self._query_cache:
                    self._query_cache.move_to_end(key)
                    self._cache_hits += 1
                    cached = self._query_cache[key]
                    return cached.copy() if cached is not None else None

        vec = np.asarray(self.encoder([text]), dtype=np.float32).reshape(-1)
        normed = self._normalize(vec)

        if self.cache_size > 0:
            with self._cache_lock:
                self._cache_misses += 1
                self._query_cache[key] = normed.copy() if normed is not None else None
                self._query_cache.move_to_end(key)
                while len(self._query_cache) > self.cache_size:
                    self._query_cache.popitem(last=False)

        return normed

    def cache_info(self) -> dict[str, int]:
        with self._cache_lock:
            return {
                "hits": self._cache_hits,
                "misses": self._cache_misses,
                "currsize": len(self._query_cache),
                "maxsize": self.cache_size,
            }

    def clear_cache(self) -> None:
        with self._cache_lock:
            self._query_cache.clear()
            self._cache_hits = 0
            self._cache_misses = 0

    def save(self, directory: str | Path) -> None:
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        np.save(d / "embeddings.npy", self.matrix)
        np.save(d / "embedding_movie_ids.npy", self.movie_ids)

    @classmethod
    def load(
        cls,
        directory: str | Path,
        encoder: Encoder,
        *,
        cache_size: int = 1024,
    ) -> "EmbeddingContentIndex":
        d = Path(directory)
        return cls(
            np.load(d / "embedding_movie_ids.npy"),
            np.load(d / "embeddings.npy"),
            encoder,
            cache_size=cache_size,
        )


def similar_combined(
    tfidf: ContentIndex,
    emb: ContentIndex,
    movie_id: int,
    limit: int = 10,
) -> list[ScoredMovie]:
    """Scale-normalized Hybrid similarity: normalizes both TF-IDF and Embedding cosine distributions
    before blending (45% Lexical + Genre TF-IDF, 55% Deep Semantic Embedding) so neither dominates."""
    mid = int(movie_id)
    row_t = tfidf.row_of(mid)
    row_e = emb.row_of(mid)
    if row_t is None or row_e is None:
        raise KeyError(movie_id)

    t_scores = tfidf.score_all(tfidf._row_vector(row_t))
    e_scores = emb.score_all(emb._row_vector(row_e))

    if np.array_equal(tfidf.movie_ids, emb.movie_ids):
        excl = np.zeros_like(t_scores, dtype=bool)
        excl[row_t] = True
        t_cal = _normalize_similarity_curve(t_scores, exclude_mask=excl)
        e_cal = _normalize_similarity_curve(e_scores, exclude_mask=excl)
        combined = 0.45 * t_cal + 0.55 * e_cal
        combined[row_t] = -np.inf
        return tfidf._top(combined, limit)

    common_ids, idx_t, idx_e = np.intersect1d(
        tfidf.movie_ids,
        emb.movie_ids,
        assume_unique=True,
        return_indices=True,
    )
    if common_ids.size == 0:
        return []

    mask = common_ids == mid
    t_cal = _normalize_similarity_curve(t_scores[idx_t], exclude_mask=mask)
    e_cal = _normalize_similarity_curve(e_scores[idx_e], exclude_mask=mask)
    combined = 0.45 * t_cal + 0.55 * e_cal
    combined[mask] = -np.inf
    order = fast_top_k_indices(combined, common_ids, limit)
    return [
        ScoredMovie(int(common_ids[k]), float(combined[k]))
        for k in order
        if np.isfinite(combined[k])
    ]
