#!/usr/bin/env python3
"""Offline benchmark (Tier 1): RMSE/MAE, Top-10 ranking, cold-start folding-in, and search weights."""
from __future__ import annotations

import glob
import importlib.util
import math
import os
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent

# Tự động chuyển sang venv nếu môi trường Python hiện tại thiếu thư viện
_VENV_CANDIDATES = [
    ROOT_DIR / "venv" / "Scripts" / "python.exe",
    ROOT_DIR.parent / "venv" / "Scripts" / "python.exe",
]
_VENV_PYTHON = next((p for p in _VENV_CANDIDATES if p.is_file()), None)
if (
    _VENV_PYTHON is not None
    and os.environ.get("_BENCH_VENV_REEXEC") != "1"
    and (
        importlib.util.find_spec("pymysql") is None
        or importlib.util.find_spec("surprise") is None
    )
):
    _env = os.environ.copy()
    _env["_BENCH_VENV_REEXEC"] = "1"
    _env.setdefault("PYTHONIOENCODING", "utf-8")
    raise SystemExit(
        subprocess.call([str(_VENV_PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]], env=_env)
    )

import numpy as np
import pandas as pd
from scipy import sparse

# Đảm bảo import được gói `ml_service` dù đặt script ở thư mục cha hay bên trong ml_service/
if (ROOT_DIR / "ml_service").is_dir():
    sys.path.insert(0, str(ROOT_DIR))
elif ROOT_DIR.name in ("ml_service", "ml"):
    sys.path.insert(0, str(ROOT_DIR.parent))
    # Nếu thư mục tên là `ml` thay vì `ml_service`, tạo alias module nhẹ
    if ROOT_DIR.name == "ml" and not (ROOT_DIR.parent / "ml_service").is_dir():
        import types
        pkg = types.ModuleType("ml_service")
        pkg.__path__ = [str(ROOT_DIR)]
        sys.modules["ml_service"] = pkg

os.environ.setdefault("ARTIFACTS_DIR", str(ROOT_DIR / "artifacts"))

from ml_service.config import settings
from ml_service.database import load_movies_df, load_ratings_df
from ml_service.services.collab_service import FactorModel, train_numpy, train_surprise
from ml_service.services.content_service import (
    EmbeddingContentIndex,
    SentenceEncoder,
    TfidfContentIndex,
    compose_text,
)
from ml_service.services.hybrid_service import HybridService


class _TeeLogger:
    def __init__(self, out_path: Path):
        self._out_path = out_path
        self._lines: list[str] = []

    def log(self, text: str = "") -> None:
        print(text)
        self._lines.append(text)

    def banner(self, title: str) -> None:
        line = "=" * 96
        self.log(f"\n{line}\n  {title}\n{line}")

    def save(self) -> None:
        self._out_path.write_text("\n".join(self._lines) + "\n", encoding="utf-8")


def per_user_train_test_split(
    ratings_df: pd.DataFrame,
    test_ratio: float = 0.2,
    min_ratings_to_split: int = 5,
    seed: int = 42,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Chia ngẫu nhiên 80/20 trên TỪNG người dùng (mọi user >= 5 ratings đều có mặt ở cả Train & Test)."""
    rng = np.random.default_rng(seed)
    train_parts: list[pd.DataFrame] = []
    test_parts: list[pd.DataFrame] = []

    for _, grp in ratings_df.groupby("userId", sort=True):
        n = len(grp)
        if n < min_ratings_to_split:
            train_parts.append(grp)
            continue
        perm = rng.permutation(n)
        n_test = max(1, int(round(n * test_ratio)))
        test_parts.append(grp.iloc[perm[:n_test]])
        train_parts.append(grp.iloc[perm[n_test:]])

    train_df = pd.concat(train_parts, ignore_index=True)
    test_df = pd.concat(test_parts, ignore_index=True)
    return train_df, test_df


class FastItemKNN:
    """Item-Based Collaborative Filtering (Cosine similarity + Top-K neighbors) dùng SciPy Sparse."""

    def __init__(self, train_df: pd.DataFrame, k_neighbors: int = 40):
        self.k_neighbors = k_neighbors
        user_ids = np.sort(train_df["userId"].unique()).astype(np.int64)
        item_ids = np.sort(train_df["movieId"].unique()).astype(np.int64)
        self.user_ids = user_ids
        self.item_ids = item_ids
        self.uidx = {int(u): i for i, u in enumerate(user_ids)}
        self.iidx = {int(m): i for i, m in enumerate(item_ids)}

        u_arr = train_df["userId"].map(self.uidx).to_numpy(dtype=np.int32)
        i_arr = train_df["movieId"].map(self.iidx).to_numpy(dtype=np.int32)
        r_arr = train_df["rating"].to_numpy(dtype=np.float32)

        R = sparse.csr_matrix((r_arr, (u_arr, i_arr)), shape=(len(user_ids), len(item_ids)), dtype=np.float32)
        self.R = R

        col_norms = np.sqrt(np.asarray(R.power(2).sum(axis=0)).ravel())
        col_norms[col_norms == 0] = 1.0
        R_norm = R @ sparse.diags(1.0 / col_norms, dtype=np.float32)

        sim_dense = (R_norm.T @ R_norm).toarray()
        np.fill_diagonal(sim_dense, 0.0)

        n_items = sim_dense.shape[0]
        if k_neighbors < n_items:
            part = np.argpartition(-sim_dense, k_neighbors, axis=1)[:, :k_neighbors]
            rows = np.repeat(np.arange(n_items), k_neighbors)
            cols = part.ravel()
            vals = sim_dense[rows, cols]
            mask = vals > 0
            self.S = sparse.csr_matrix(
                (vals[mask], (rows[mask], cols[mask])),
                shape=(n_items, n_items),
                dtype=np.float32,
            )
        else:
            self.S = sparse.csr_matrix(sim_dense, dtype=np.float32)

    def recommend(self, user_ratings: dict[int, float], limit: int = 10) -> list[int]:
        if not user_ratings:
            return []
        rated_idx = [self.iidx[m] for m in user_ratings if m in self.iidx]
        if not rated_idx:
            return []
        rated_vals = np.array([user_ratings[int(self.item_ids[idx])] for idx in rated_idx], dtype=np.float32)

        sub_S = self.S[rated_idx]
        scores = np.asarray(rated_vals @ sub_S, dtype=np.float64).ravel()
        scores[rated_idx] = -np.inf

        k = min(limit, scores.size)
        top_idx = np.argpartition(-scores, k - 1)[:k]
        top_idx = top_idx[np.argsort(-scores[top_idx])]
        return [int(self.item_ids[i]) for i in top_idx if np.isfinite(scores[i])]


def ndcg_at_k(ranked_ids: list[int], relevant_set: set[int], k: int = 10) -> float:
    dcg = 0.0
    for i, mid in enumerate(ranked_ids[:k]):
        if mid in relevant_set:
            dcg += 1.0 / math.log2(i + 2)
    ideal_hits = min(len(relevant_set), k)
    if ideal_hits == 0:
        return 0.0
    idcg = sum(1.0 / math.log2(i + 2) for i in range(ideal_hits))
    return dcg / idcg


def real_ild_at_k(ranked_ids: list[int], index, k: int = 10) -> float:
    """ILD@k thực (không scale UI): trung bình (1 - cosine) của mọi cặp phim trong Top-k (%)."""
    rows = [index.row_of(int(m)) for m in ranked_ids[:k]]
    rows = [r for r in rows if r is not None]
    if len(rows) < 2:
        return float("nan")
    sub = index.matrix[rows]
    sub = sub.toarray() if hasattr(sub, "toarray") else np.asarray(sub, dtype=np.float64)
    sim = sub @ sub.T
    iu = np.triu_indices(len(rows), k=1)
    return float((1.0 - np.mean(sim[iu])) * 100.0)


def infer_top_genres_from_ratings(
    ratings_map: dict[int, float],
    genre_map: dict[int, str],
    top_n: int = 3,
    like_threshold: float = 4.0,
) -> list[str]:
    counter: Counter[str] = Counter()
    for mid, sc in ratings_map.items():
        if sc >= like_threshold:
            g_str = genre_map.get(int(mid), "")
            for g in g_str.split("|"):
                g = g.strip()
                if g and g != "(no genres listed)":
                    counter[g] += 1
    if not counter:
        for mid in ratings_map:
            for g in genre_map.get(int(mid), "").split("|"):
                g = g.strip()
                if g and g != "(no genres listed)":
                    counter[g] += 1
    return [g for g, _ in counter.most_common(top_n)]


def load_environment(out: _TeeLogger):
    if not settings.database_url:
        settings.database_url = os.environ.get("DATABASE_URL", "")
    if not settings.database_url:
        raise RuntimeError("Thiếu DATABASE_URL (hãy cấu hình biến môi trường hoặc file .env ở thư mục gốc).")

    movies_df = load_movies_df()
    ratings_df = load_ratings_df()
    ratings_df["userId"] = ratings_df["userId"].astype(int)
    ratings_df["movieId"] = ratings_df["movieId"].astype(int)
    ratings_df["rating"] = ratings_df["rating"].astype(float)

    artifacts_candidates = [
        Path(settings.artifacts_dir),
        ROOT_DIR / "artifacts",
        ROOT_DIR.parent / "artifacts",
        ROOT_DIR / "ml_service" / "artifacts",
    ]
    artifacts_dir = next((p for p in artifacts_candidates if p.is_dir() and any(p.iterdir())), None)
    if artifacts_dir is None:
        raise FileNotFoundError("Không tìm thấy thư mục artifacts/ chứa tfidf.joblib và embeddings.npy.")

    tfidf_index = TfidfContentIndex.load(artifacts_dir / "tfidf.joblib")
    encoder = SentenceEncoder(settings.embedding_model_name)
    embedding_index = EmbeddingContentIndex.load(artifacts_dir, encoder)
    # Warm-up encoder trước khi bấm giờ Test 1D
    _ = embedding_index.encode_text("warmup")

    title_map = {int(r.id): str(r.title) for _, r in movies_df.iterrows()}
    genre_map = {int(r.id): str(r.genres) for _, r in movies_df.iterrows()}

    out.log(
        f"[MÔI TRƯỜNG] MySQL: {len(movies_df):,} phim | {len(ratings_df):,} lượt chấm | "
        f"{ratings_df['userId'].nunique():,} người dùng | Artifacts: {artifacts_dir}"
    )
    return movies_df, ratings_df, title_map, genre_map, tfidf_index, embedding_index


def run_test_1a_rating_prediction(
    train_df: pd.DataFrame,
    test_df: pd.DataFrame,
    out: _TeeLogger,
) -> FactorModel:
    out.banner("TEST 1A: SO SÁNH SAI SỐ DỰ ĐOÁN ĐIỂM SAO (PER-USER 80/20 HOLDOUT)")
    out.log(f"  Train = {len(train_df):,} ratings (80%) | Test = {len(test_df):,} ratings (20%)\n")

    y_true = test_df["rating"].to_numpy(dtype=np.float64)
    test_uids = test_df["userId"].to_numpy(dtype=np.int64)
    test_mids = test_df["movieId"].to_numpy(dtype=np.int64)

    def eval_pred(y_pred: np.ndarray) -> tuple[float, float]:
        clipped = np.clip(y_pred, 0.5, 5.0)
        rmse = float(np.sqrt(np.mean((y_true - clipped) ** 2)))
        mae = float(np.mean(np.abs(y_true - clipped)))
        return rmse, mae

    mu = float(train_df["rating"].mean())
    reg_b = 5.0
    item_stats = train_df.groupby("movieId")["rating"].agg(["sum", "count"])
    bi_map = ((item_stats["sum"] - mu * item_stats["count"]) / (item_stats["count"] + reg_b)).to_dict()

    # Tính b_u trên phần dư (r - mu - b_i) cho đúng chuẩn baseline
    tmp = train_df.copy()
    tmp["res_i"] = tmp["rating"] - mu - tmp["movieId"].map(bi_map).fillna(0.0)
    user_stats = tmp.groupby("userId")["res_i"].agg(["sum", "count"])
    bu_map = (user_stats["sum"] / (user_stats["count"] + reg_b)).to_dict()

    pred_global = np.full(len(test_df), mu)
    pred_item = np.array([mu + bi_map.get(int(m), 0.0) for m in test_mids])
    pred_bias = np.array([mu + bu_map.get(int(u), 0.0) + bi_map.get(int(m), 0.0) for u, m in zip(test_uids, test_mids)])

    t0 = time.perf_counter()
    als_model = train_numpy(train_df, version="bench-als-k50", n_factors=50, n_epochs=20, reg=0.1, method="als")
    t_als = time.perf_counter() - t0
    pred_als = als_model.predict_pairs(test_uids, test_mids)

    t1 = time.perf_counter()
    svd_model = train_surprise(train_df, version="bench-svd-k50", n_factors=50, n_epochs=25, reg_all=0.06)
    t_svd = time.perf_counter() - t1
    pred_svd = svd_model.predict_pairs(test_uids, test_mids)

    rows = [
        ("1. Global Mean (mu)", *eval_pred(pred_global), 0.00),
        ("2. Item-Mean Baseline (mu + b_i)", *eval_pred(pred_item), 0.01),
        ("3. User+Item Bias (mu + b_u + b_i)", *eval_pred(pred_bias), 0.02),
        ("4. Vectorized ALS (k=50, early stop)", *eval_pred(pred_als), t_als),
        ("5. Biased SVD (Surprise, k=50) [CHỌN]", *eval_pred(pred_svd), t_svd),
    ]

    out.log("  +------------------------------------------+----------+----------+----------+")
    out.log("  | Mô hình                                  |   RMSE ↓ |   MAE ↓  | Train(s) |")
    out.log("  +------------------------------------------+----------+----------+----------+")
    for name, rmse, mae, dt in rows:
        out.log(f"  | {name:<40} |  {rmse:.4f}  |  {mae:.4f}  |  {dt:6.2f}  |")
    out.log("  +------------------------------------------+----------+----------+----------+")
    gain = (rows[0][1] - rows[-1][1]) / rows[0][1] * 100.0
    out.log(f"  => Biased SVD (k=50) giảm {gain:.2f}% RMSE so với Global Mean.\n")
    return svd_model


def run_test_1b_topk_ranking(
    train_df: pd.DataFrame,
    test_df: pd.DataFrame,
    svd_model: FactorModel,
    tfidf_index: TfidfContentIndex,
    embedding_index: EmbeddingContentIndex,
    total_catalog_size: int,
    out: _TeeLogger,
) -> None:
    out.banner("TEST 1B: XẾP HẠNG TOP-10 TRÊN TOÀN BỘ USER ĐỦ ĐIỀU KIỆN (EXTERNAL BASELINES + ABLATION)")

    test_liked = test_df[test_df["rating"] >= 4.0].groupby("userId")["movieId"].apply(set)
    train_counts = train_df.groupby("userId").size()
    eval_users = [
        int(u) for u, liked_set in test_liked.items()
        if len(liked_set) >= 1 and train_counts.get(u, 0) >= 5
    ]

    out.log(
        f"  Số user đánh giá: {len(eval_users)} user (toàn bộ user có >= 5 ratings ở Train và >= 1 phim >= 4★ ở Test)"
    )
    out.log(f"  Quy mô kho phim : {total_catalog_size:,} phim\n")

    t_knn = time.perf_counter()
    item_knn = FastItemKNN(train_df, k_neighbors=40)
    out.log(f"  [Info] Xây dựng ma trận ItemKNN (K=40) xong trong {time.perf_counter() - t_knn:.2f}s.\n")

    hybrid_eval = HybridService(
        content=tfidf_index,
        collab=svd_model,
        settings=settings,
        embedding_content=embedding_index,
    )

    pop_order = [int(m) for m in train_df.groupby("movieId").size().sort_values(ascending=False).index]
    train_by_user = {
        int(u): dict(zip(grp["movieId"].astype(int), grp["rating"].astype(float)))
        for u, grp in train_df[train_df["userId"].isin(eval_users)].groupby("userId")
    }

    strategies = [
        ("1. TopPopular (Baseline ngoài)", "pop", 0.0),
        ("2. ItemKNN K=40 (Baseline ngoài)", "itemknn", 0.0),
        ("3. Content-Based thuần (α=0.0)", "content", 0.0),
        ("4. Biased SVD thuần (α=1.0)", "collab", 0.0),
        ("5. Hybrid (SVD+MiniLM+TFIDF) [CHỌN]", "hybrid", 0.0),
        ("6. Hybrid + MMR (diversity=0.65)", "hybrid", 0.65),
    ]

    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+")
    out.log("  | Chiến lược / Mô hình                 |  HR@10↑ | Prec@10↑|  Rec@10↑| NDCG@10↑|  ILD ↑ | Coverage |")
    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+")

    for label, mode, div in strategies:
        hr_l, p_l, r_l, ndcg_l, ild_l = [], [], [], [], []
        unique_recommended: set[int] = set()

        for uid in eval_users:
            u_train = train_by_user.get(uid, {})
            rel_set = test_liked[uid]

            if mode == "pop":
                ranked = [m for m in pop_order if m not in u_train][:10]
            elif mode == "itemknn":
                ranked = item_knn.recommend(u_train, limit=10)
            else:
                rec = hybrid_eval.recommend(
                    user_id=uid,
                    ratings=u_train,
                    limit=10,
                    method=mode,
                    diversity=div,
                )
                ranked = [it.movie_id for it in rec.items]

            unique_recommended.update(ranked[:10])
            hits = sum(1 for m in ranked[:10] if m in rel_set)
            hr_l.append(1.0 if hits > 0 else 0.0)
            p_l.append(hits / 10.0)
            r_l.append(hits / max(1, len(rel_set)))
            ndcg_l.append(ndcg_at_k(ranked, rel_set, k=10))
            ild_l.append(real_ild_at_k(ranked, embedding_index, k=10))

        cov_pct = (len(unique_recommended) / total_catalog_size) * 100.0
        out.log(
            f"  | {label:<36} | {np.mean(hr_l):6.4f}  | {np.mean(p_l):6.4f}  | "
            f"{np.mean(r_l):6.4f}  | {np.mean(ndcg_l):6.4f}  | {np.nanmean(ild_l):5.1f}% |  {cov_pct:5.2f}%  |"
        )

    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+")
    out.log("  (Ghi chú: Coverage = tỷ lệ phim khác nhau được gợi ý trên tổng 9.742 phim; ILD đo trên vector MiniLM thật.)\n")


def run_test_1c_cold_start(
    ratings_df: pd.DataFrame,
    genre_map: dict[int, str],
    tfidf_index: TfidfContentIndex,
    embedding_index: EmbeddingContentIndex,
    total_catalog_size: int,
    out: _TeeLogger,
    seed: int = 42,
) -> None:
    out.banner("TEST 1C: MÔ PHỎNG NGƯỜI DÙNG MỚI CHƯA RETRAIN (COLD-START + ONLINE FOLDING-IN)")

    rng = np.random.default_rng(seed)
    user_counts = ratings_df.groupby("userId").size()
    eligible_users = rng.permutation(user_counts[user_counts >= 15].index.tolist())

    n_cold = max(30, int(len(eligible_users) * 0.10))
    cold_users = set(int(u) for u in eligible_users[:n_cold])

    # Huấn luyện SVD CHỈ trên 90% user còn lại (10% cold_users hoàn toàn không tồn tại trong SVD)
    warm_train_df = ratings_df[~ratings_df["userId"].isin(cold_users)].copy()
    svd_warm = train_surprise(warm_train_df, version="bench-svd-warm-only", n_factors=50, n_epochs=25, reg_all=0.06)
    hybrid_cold = HybridService(
        content=tfidf_index,
        collab=svd_warm,
        settings=settings,
        embedding_content=embedding_index,
    )
    pop_order = [int(m) for m in warm_train_df.groupby("movieId").size().sort_values(ascending=False).index]

    # Với mỗi user mới: chỉ cấp 5 ratings đầu + 3 thể loại yêu thích rút từ 5 phim đó, kiểm tra trên phần còn lại
    cold_cases: list[tuple[int, dict[int, float], list[str], set[int]]] = []
    for uid in sorted(cold_users):
        u_df = ratings_df[ratings_df["userId"] == uid]
        perm = rng.permutation(len(u_df))
        seed_df = u_df.iloc[perm[:5]]
        hold_df = u_df.iloc[perm[5:]]
        rel_set = set(hold_df[hold_df["rating"] >= 4.0]["movieId"].astype(int).tolist())
        if not rel_set:
            continue
        seed_ratings = dict(zip(seed_df["movieId"].astype(int), seed_df["rating"].astype(float)))
        liked_genres = infer_top_genres_from_ratings(seed_ratings, genre_map, top_n=3)
        cold_cases.append((uid, seed_ratings, liked_genres, rel_set))

    out.log(
        f"  Ẩn hoàn toàn {len(cold_cases)} user khỏi tập huấn luyện SVD; mỗi user mới chỉ có 5 lượt chấm + 3 thể loại.\n"
    )

    modes = [
        ("1. TopPopular (Không cá nhân hóa)", "pop"),
        ("2. Biased SVD thuần (Chưa retrain)", "svd_only"),
        ("3. Content-Based (5 ratings + genres)", "content"),
        ("4. Hybrid + Online Folding-in [CHỌN]", "auto"),
    ]

    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+")
    out.log("  | Chiến lược cho User mới (n=5)        |  HR@10↑ | Prec@10↑|  Rec@10↑| NDCG@10↑|  ILD ↑ | Coverage |")
    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+")

    for label, mode in modes:
        hr_l, p_l, r_l, ndcg_l, ild_l = [], [], [], [], []
        unique_rec: set[int] = set()

        for uid, seed_ratings, liked_genres, rel_set in cold_cases:
            if mode == "pop":
                ranked = [m for m in pop_order if m not in seed_ratings][:10]
            elif mode == "svd_only":
                # SVD chuẩn không có folding-in: không biết user này -> trả rỗng
                ranked = []
            else:
                rec = hybrid_cold.recommend(
                    user_id=uid,
                    ratings=seed_ratings,
                    liked_genres=liked_genres,
                    limit=10,
                    method=mode,
                    diversity=0.0,
                )
                ranked = [it.movie_id for it in rec.items]

            unique_rec.update(ranked[:10])
            hits = sum(1 for m in ranked[:10] if m in rel_set)
            hr_l.append(1.0 if hits > 0 else 0.0)
            p_l.append(hits / 10.0)
            r_l.append(hits / max(1, len(rel_set)))
            ndcg_l.append(ndcg_at_k(ranked, rel_set, k=10))
            ild_l.append(real_ild_at_k(ranked, embedding_index, k=10))

        cov_pct = (len(unique_rec) / total_catalog_size) * 100.0
        ild_mean = float(np.nanmean(ild_l)) if any(not math.isnan(x) for x in ild_l) else 0.0
        out.log(
            f"  | {label:<36} | {np.mean(hr_l):6.4f}  | {np.mean(p_l):6.4f}  | "
            f"{np.mean(r_l):6.4f}  | {np.mean(ndcg_l):6.4f}  | {ild_mean:5.1f}% |  {cov_pct:5.2f}%  |"
        )

    out.log("  +--------------------------------------+---------+---------+---------+---------+--------+----------+\n")


def run_test_1d_search_weight_sweep(
    movies_df: pd.DataFrame,
    title_map: dict[int, str],
    tfidf_index: TfidfContentIndex,
    embedding_index: EmbeddingContentIndex,
    out: _TeeLogger,
) -> None:
    out.banner("TEST 1D: THỰC NGHIỆM CHỐT TRỌNG SỐ TÌM KIẾM CỐT TRUYỆN (MINILM vs. TF-IDF)")

    # 20 câu mô tả cốt truyện KHÔNG chứa từ khóa trong tên phim
    raw_queries = [
        ("theme park on a remote island filled with cloned prehistoric dinosaurs breaks down", "Jurassic Park"),
        ("timid clownfish crosses the ocean to rescue his captured son from a dentist aquarium in Sydney", "Finding Nemo"),
        ("thief enters people subconscious dreams to plant an idea inside a businessman mind", "Inception"),
        ("astronaut stranded alone on Mars grows potatoes to survive until rescue", "The Martian"),
        ("elderly widower ties thousands of balloons to his house to fly to South America with a boy scout", "Up"),
        ("cowboy doll feels jealous when a new spaceman action figure becomes a boy favorite", "Toy Story"),
        ("poor artist and wealthy woman fall in love aboard a doomed luxury ocean liner hitting an iceberg", "Titanic"),
        ("wrongly imprisoned banker forms a decades long friendship and secretly digs a tunnel to escape", "Shawshank Redemption"),
        ("computer hacker discovers reality is a simulated world controlled by machines", "Matrix"),
        ("kind hearted man with low IQ accidentally witnesses historic American events while loving his childhood friend", "Forrest Gump"),
        ("explorers travel through a wormhole in space to find a new habitable planet for humanity", "Interstellar"),
        ("lonely waste collecting robot on abandoned Earth follows a sleek probe into outer space", "WALL·E"),
        ("federal marshal investigates a missing patient at a psychiatric hospital on a remote island", "Shutter Island"),
        ("young girl wanders into a magical bathhouse world of spirits after her parents turn into pigs", "Spirited Away"),
        ("masked vigilante in Gotham City faces a chaotic criminal mastermind clown", "Dark Knight"),
        ("betrayed Roman general forced into slavery fights in the arena to avenge his murdered family", "Gladiator"),
        ("young lion cub flees his kingdom after his wicked uncle kills his father and returns as an adult", "Lion King"),
        ("intertwined stories of hitmen a boxer and gangsters in Los Angeles crime underworld", "Pulp Fiction"),
        ("insomniac office worker forms an underground bare knuckle brawling club with a soap salesman", "Fight Club"),
        ("teenager accidentally travels thirty years into the past inside a time machine sports car", "Back to the Future"),
    ]

    valid_queries: list[tuple[str, str]] = []
    titles_lower = movies_df["title"].fillna("").str.lower()
    for q, target in raw_queries:
        if titles_lower.str.contains(target.lower(), regex=False).any():
            valid_queries.append((q, target))

    out.log(f"  Số câu truy vấn cốt truyện hợp lệ (khớp CSDL): {len(valid_queries)} câu (không chứa tên phim).\n")

    if not np.array_equal(embedding_index.movie_ids, tfidf_index.movie_ids):
        out.log("  [Cảnh báo] movie_ids của Embedding và TF-IDF không khớp thứ tự -> bỏ qua Test 1D.")
        return

    # Warm-up 1 câu truy vấn trước vòng lặp đo thời gian để tránh dính chi phí khởi tạo
    _w_emb = embedding_index.profile_from_text("warmup query")
    _w_tf = tfidf_index.profile_from_text("warmup query")
    if _w_emb is not None and _w_tf is not None:
        _ = embedding_index._top(0.50 * embedding_index.score_all(_w_emb) + 0.50 * tfidf_index.score_all(_w_tf), limit=10)

    weights = [0.0, 0.3, 0.5, 0.7, 0.8, 1.0]
    out.log("  +-------------------------------+-----------+-----------+-----------+-------------+")
    out.log("  | Cấu hình (MiniLM / TF-IDF)    | HitRate@1 | HitRate@5 |  MRR@10 ↑ | Latency(ms) |")
    out.log("  +-------------------------------+-----------+-----------+-----------+-------------+")

    for w_emb in weights:
        w_tf = round(1.0 - w_emb, 2)
        embedding_index.clear_cache()
        hr1_l, hr5_l, mrr_l, lat_l = [], [], [], []
        for q, target in valid_queries:
            t0 = time.perf_counter()
            scores = None
            if w_emb > 0.0:
                q_emb = embedding_index.profile_from_text(q)
                if q_emb is not None:
                    scores = w_emb * embedding_index.score_all(q_emb)
            if w_tf > 0.0:
                q_tf = tfidf_index.profile_from_text(q)
                if q_tf is not None:
                    s_tf = w_tf * tfidf_index.score_all(q_tf)
                    scores = s_tf if scores is None else (scores + s_tf)
            top10 = (tfidf_index if w_emb == 0.0 else embedding_index)._top(scores, limit=10) if scores is not None else []
            lat_l.append((time.perf_counter() - t0) * 1000.0)

            rank_found = None
            for r_idx, item in enumerate(top10, 1):
                if target.lower() in title_map.get(item.movie_id, "").lower():
                    rank_found = r_idx
                    break
            hr1_l.append(1.0 if rank_found == 1 else 0.0)
            hr5_l.append(1.0 if (rank_found is not None and rank_found <= 5) else 0.0)
            mrr_l.append((1.0 / rank_found) if rank_found is not None else 0.0)

        tag = " [CHỌN]" if abs(w_emb - 0.5) < 1e-6 else ""
        label = f"{w_emb:.2f} MiniLM + {w_tf:.2f} TF-IDF{tag}"
        out.log(
            f"  | {label:<29} |  {np.mean(hr1_l)*100:6.1f}%  |  {np.mean(hr5_l)*100:6.1f}%  |  "
            f"{np.mean(mrr_l):7.4f}  |   {np.mean(lat_l):6.2f}    |"
        )

    out.log("  +-------------------------------+-----------+-----------+-----------+-------------+\n")


def main() -> None:
    out_path = ROOT_DIR / "benchmark_tier1_results.txt"
    out = _TeeLogger(out_path)
    out.banner("BỘ KIỂM CHỨNG TẦNG 1 — HỆ THỐNG GỢI Ý PHIM HYBRID AI")

    movies_df, ratings_df, title_map, genre_map, tfidf_index, embedding_index = load_environment(out)
    train_df, test_df = per_user_train_test_split(ratings_df, test_ratio=0.2, min_ratings_to_split=5, seed=42)

    svd_model = run_test_1a_rating_prediction(train_df, test_df, out)
    run_test_1b_topk_ranking(
        train_df, test_df, svd_model, tfidf_index, embedding_index, len(movies_df), out
    )
    run_test_1c_cold_start(
        ratings_df, genre_map, tfidf_index, embedding_index, len(movies_df), out, seed=42
    )
    run_test_1d_search_weight_sweep(movies_df, title_map, tfidf_index, embedding_index, out)

    out.save()
    print(f"[HOÀN TẤT] Đã lưu toàn bộ bảng kết quả vào: {out_path}")


if __name__ == "__main__":
    main()