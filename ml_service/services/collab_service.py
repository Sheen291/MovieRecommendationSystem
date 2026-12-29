"""Biased SVD collaborative filtering (r_hat = mu + b_u + b_i + q_i . p_u) with NumPy-only inference and online Ridge folding-in."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Mapping, Sequence

import numpy as np
import pandas as pd

from ml_service.services.types import ScoredMovie

REQUIRED_COLUMNS = ("userId", "movieId", "rating")


def _check_columns(ratings: pd.DataFrame) -> None:
    missing = [c for c in REQUIRED_COLUMNS if c not in ratings.columns]
    if missing:
        raise ValueError(f"Thiếu cột trong dữ liệu đánh giá: {missing}")
    if ratings.empty:
        raise ValueError("Dữ liệu đánh giá rỗng")


@dataclass(eq=False)
class FactorModel:
    mu: float
    bu: np.ndarray  # (n_users,)
    bi: np.ndarray  # (n_items,)
    pu: np.ndarray  # (n_users, k)
    qi: np.ndarray  # (n_items, k)
    user_ids: np.ndarray
    item_ids: np.ndarray
    version: str = "unversioned"
    rating_min: float = 0.5
    rating_max: float = 5.0
    _uidx: dict = field(init=False, repr=False, default_factory=dict)
    _iidx: dict = field(init=False, repr=False, default_factory=dict)

    def __post_init__(self) -> None:
        self._uidx = {int(u): i for i, u in enumerate(self.user_ids)}
        self._iidx = {int(m): i for i, m in enumerate(self.item_ids)}

    def knows_user(self, user_id: int) -> bool:
        return int(user_id) in self._uidx

    def knows_item(self, movie_id: int) -> bool:
        return int(movie_id) in self._iidx

    def predict_many(self, user_id: int, movie_ids: Sequence[int]) -> np.ndarray:
        movie_ids_arr = np.asarray(movie_ids, dtype=np.int64)
        est = np.full(len(movie_ids_arr), self.mu, dtype=np.float64)
        ii = np.fromiter((self._iidx.get(int(m), -1) for m in movie_ids_arr), dtype=np.int64, count=len(movie_ids_arr))
        item_known = ii >= 0
        est[item_known] += self.bi[ii[item_known]]
        ui = self._uidx.get(int(user_id))
        if ui is not None:
            est += self.bu[ui]
            est[item_known] += self.qi[ii[item_known]] @ self.pu[ui]
        return np.clip(est, self.rating_min, self.rating_max)

    def predict_for_ad_hoc_user(
        self, ratings: Mapping[int, float], movie_ids: Sequence[int], reg: float = 1.5
    ) -> np.ndarray:
        """Online Folding-in: Ước lượng nhanh (bu, pu) từ lịch sử ratings gửi kèm cho user mới chưa retrain."""
        movie_ids_arr = np.asarray(movie_ids, dtype=np.int64)
        est = np.full(len(movie_ids_arr), self.mu, dtype=np.float64)
        ii = np.fromiter((self._iidx.get(int(m), -1) for m in movie_ids_arr), dtype=np.int64, count=len(movie_ids_arr))
        item_known = ii >= 0
        est[item_known] += self.bi[ii[item_known]]

        rated_pairs = [(self._iidx[int(m)], float(r)) for m, r in ratings.items() if int(m) in self._iidx]
        if not rated_pairs:
            return np.clip(est, self.rating_min, self.rating_max)

        r_idx = np.array([idx for idx, _ in rated_pairs], dtype=np.int64)
        r_val = np.array([val for _, val in rated_pairs], dtype=np.float64)

        residuals = r_val - (self.mu + self.bi[r_idx])
        bu_hat = float(residuals.sum() / (len(r_val) + reg))
        residuals = residuals - bu_hat

        Q = self.qi[r_idx]
        k = Q.shape[1]
        pu_hat = np.linalg.solve(Q.T @ Q + reg * np.eye(k), Q.T @ residuals)

        est += bu_hat
        est[item_known] += self.qi[ii[item_known]] @ pu_hat
        return np.clip(est, self.rating_min, self.rating_max)

    def predict_pairs(self, user_ids: Sequence[int], movie_ids: Sequence[int]) -> np.ndarray:
        n = len(user_ids)
        ui = np.fromiter((self._uidx.get(int(u), -1) for u in user_ids), dtype=np.int64, count=n)
        ii = np.fromiter((self._iidx.get(int(m), -1) for m in movie_ids), dtype=np.int64, count=n)
        est = np.full(n, self.mu, dtype=np.float64)
        uk, ik = ui >= 0, ii >= 0
        est[uk] += self.bu[ui[uk]]
        est[ik] += self.bi[ii[ik]]
        both = uk & ik
        est[both] += np.einsum("ij,ij->i", self.pu[ui[both]], self.qi[ii[both]])
        return np.clip(est, self.rating_min, self.rating_max)

    def rmse(self, ratings: pd.DataFrame) -> float:
        _check_columns(ratings)
        pred = self.predict_pairs(ratings["userId"].to_numpy(), ratings["movieId"].to_numpy())
        err = ratings["rating"].to_numpy(dtype=np.float64) - pred
        return float(np.sqrt(np.mean(err**2)))

    def save(self, path: str | Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        meta = json.dumps({"version": self.version, "rating_min": self.rating_min, "rating_max": self.rating_max})
        np.savez_compressed(
            path,
            mu=np.float64(self.mu),
            bu=self.bu,
            bi=self.bi,
            pu=self.pu,
            qi=self.qi,
            user_ids=self.user_ids,
            item_ids=self.item_ids,
            meta=np.array(meta),
        )
        return path if path.suffix == ".npz" else path.with_suffix(path.suffix + ".npz")

    @classmethod
    def load(cls, path: str | Path) -> "FactorModel":
        with np.load(path, allow_pickle=False) as d:
            meta = json.loads(str(d["meta"]))
            return cls(
                mu=float(d["mu"]),
                bu=d["bu"],
                bi=d["bi"],
                pu=d["pu"],
                qi=d["qi"],
                user_ids=d["user_ids"],
                item_ids=d["item_ids"],
                version=meta["version"],
                rating_min=meta["rating_min"],
                rating_max=meta["rating_max"],
            )


def train_surprise(
    ratings: pd.DataFrame,
    version: str,
    *,
    n_factors: int = 100,
    n_epochs: int = 25,
    lr_all: float = 0.005,
    reg_all: float = 0.06,
    seed: int = 42,
    rating_min: float = 0.5,
    rating_max: float = 5.0,
) -> FactorModel:
    from surprise import SVD, Dataset, Reader

    _check_columns(ratings)
    data = Dataset.load_from_df(ratings[list(REQUIRED_COLUMNS)], Reader(rating_scale=(rating_min, rating_max)))
    trainset = data.build_full_trainset()
    algo = SVD(n_factors=n_factors, n_epochs=n_epochs, lr_all=lr_all, reg_all=reg_all, random_state=seed)
    algo.fit(trainset)
    return FactorModel(
        mu=float(trainset.global_mean),
        bu=np.asarray(algo.bu),
        bi=np.asarray(algo.bi),
        pu=np.asarray(algo.pu),
        qi=np.asarray(algo.qi),
        user_ids=np.array([int(trainset.to_raw_uid(i)) for i in trainset.all_users()], dtype=np.int64),
        item_ids=np.array([int(trainset.to_raw_iid(i)) for i in trainset.all_items()], dtype=np.int64),
        version=version,
        rating_min=rating_min,
        rating_max=rating_max,
    )


def _split_train_val_indices(
    u: np.ndarray, i: np.ndarray, val_ratio: float, rng: np.random.Generator
) -> tuple[np.ndarray, np.ndarray]:
    n = len(u)
    if val_ratio <= 0.0 or n < 50:
        return np.arange(n, dtype=np.int64), np.array([], dtype=np.int64)

    _, first_u = np.unique(u, return_index=True)
    _, first_i = np.unique(i, return_index=True)
    must_train = np.union1d(first_u, first_i)
    removable = np.setdiff1d(np.arange(n, dtype=np.int64), must_train, assume_unique=True)

    n_val = min(int(n * val_ratio), len(removable))
    if n_val <= 0:
        return np.arange(n, dtype=np.int64), np.array([], dtype=np.int64)

    val_idx = rng.choice(removable, size=n_val, replace=False)
    train_mask = np.ones(n, dtype=bool)
    train_mask[val_idx] = False
    return np.flatnonzero(train_mask), val_idx


def train_numpy(
    ratings: pd.DataFrame,
    version: str,
    *,
    n_factors: int = 50,
    n_epochs: int = 25,
    lr: float = 0.005,
    reg: float = 0.1,
    seed: int = 42,
    rating_min: float = 0.5,
    rating_max: float = 5.0,
    method: str = "als",
    patience: int = 3,
    min_delta: float = 1e-4,
    val_ratio: float = 0.1,
) -> FactorModel:
    _check_columns(ratings)
    if method not in ("als", "sgd"):
        raise ValueError("method phải là 'als' hoặc 'sgd'")

    rng = np.random.default_rng(seed)
    user_ids = np.sort(ratings["userId"].unique()).astype(np.int64)
    item_ids = np.sort(ratings["movieId"].unique()).astype(np.int64)
    n_users, n_items = len(user_ids), len(item_ids)

    uidx = {int(u_id): idx for idx, u_id in enumerate(user_ids)}
    iidx = {int(m_id): idx for idx, m_id in enumerate(item_ids)}
    u_all = ratings["userId"].map(uidx).to_numpy(dtype=np.int64)
    i_all = ratings["movieId"].map(iidx).to_numpy(dtype=np.int64)
    r_all = ratings["rating"].to_numpy(dtype=np.float64)

    tr_idx, val_idx = _split_train_val_indices(u_all, i_all, val_ratio, rng)
    u, i, r = u_all[tr_idx], i_all[tr_idx], r_all[tr_idx]
    has_val = val_idx.size > 0
    if has_val:
        u_val, i_val, r_val = u_all[val_idx], i_all[val_idx], r_all[val_idx]

    mu = float(r.mean())
    bu = np.zeros(n_users, dtype=np.float64)
    bi = np.zeros(n_items, dtype=np.float64)
    pu = rng.normal(0.0, 0.05, (n_users, n_factors))
    qi = rng.normal(0.0, 0.05, (n_items, n_factors))

    u_counts = np.bincount(u, minlength=n_users)
    i_counts = np.bincount(i, minlength=n_items)

    als_reg = max(float(reg) * 15.0, 1.5)

    best_rmse = np.inf
    best_state = (bu.copy(), bi.copy(), pu.copy(), qi.copy())
    wait = 0

    if method == "als":
        dot = np.einsum("ij,ij->i", pu[u], qi[i])
        err = r - (mu + bu[u] + bi[i] + dot)

        for _ in range(n_epochs):
            err += bu[u]
            bu = np.bincount(u, weights=err, minlength=n_users) / (u_counts + als_reg)
            err -= bu[u]

            err += bi[i]
            bi = np.bincount(i, weights=err, minlength=n_items) / (i_counts + als_reg)
            err -= bi[i]

            for f in range(n_factors):
                p_uf = pu[u, f]
                q_if = qi[i, f]
                err += p_uf * q_if

                num_u = np.bincount(u, weights=err * q_if, minlength=n_users)
                den_u = np.bincount(u, weights=q_if * q_if, minlength=n_users) + als_reg
                pu[:, f] = num_u / den_u
                p_uf = pu[u, f]

                num_i = np.bincount(i, weights=err * p_uf, minlength=n_items)
                den_i = np.bincount(i, weights=p_uf * p_uf, minlength=n_items) + als_reg
                qi[:, f] = num_i / den_i

                err -= p_uf * qi[i, f]

            if has_val:
                val_pred = np.clip(
                    mu + bu[u_val] + bi[i_val] + np.einsum("ij,ij->i", pu[u_val], qi[i_val]),
                    rating_min,
                    rating_max,
                )
                curr_rmse = float(np.sqrt(np.mean((r_val - val_pred) ** 2)))
            else:
                curr_rmse = float(np.sqrt(np.mean(err**2)))

            if best_rmse - curr_rmse > min_delta:
                best_rmse = curr_rmse
                best_state = (bu.copy(), bi.copy(), pu.copy(), qi.copy())
                wait = 0
            else:
                wait += 1
                if patience > 0 and wait >= patience:
                    break
    else:
        for _ in range(n_epochs):
            for idx in rng.permutation(len(r)):
                a, b = u[idx], i[idx]
                e = r[idx] - (mu + bu[a] + bi[b] + pu[a] @ qi[b])
                bu[a] += lr * (e - reg * bu[a])
                bi[b] += lr * (e - reg * bi[b])
                pa = pu[a].copy()
                pu[a] += lr * (e * qi[b] - reg * pu[a])
                qi[b] += lr * (e * pa - reg * qi[b])

            eval_u, eval_i, eval_r = (u_val, i_val, r_val) if has_val else (u, i, r)
            pred = np.clip(
                mu + bu[eval_u] + bi[eval_i] + np.einsum("ij,ij->i", pu[eval_u], qi[eval_i]),
                rating_min,
                rating_max,
            )
            curr_rmse = float(np.sqrt(np.mean((eval_r - pred) ** 2)))
            if best_rmse - curr_rmse > min_delta:
                best_rmse = curr_rmse
                best_state = (bu.copy(), bi.copy(), pu.copy(), qi.copy())
                wait = 0
            else:
                wait += 1
                if patience > 0 and wait >= patience:
                    break

    bu, bi, pu, qi = best_state
    return FactorModel(mu, bu, bi, pu, qi, user_ids, item_ids, version, rating_min, rating_max)


def train(ratings: pd.DataFrame, version: str, backend: str = "auto") -> FactorModel:
    if backend not in ("auto", "surprise", "numpy"):
        raise ValueError("backend phải là 'auto', 'surprise' hoặc 'numpy'")
    if backend in ("auto", "surprise"):
        try:
            import surprise  # noqa: F401
        except ImportError:
            if backend == "surprise":
                raise
        else:
            return train_surprise(ratings, version)
    return train_numpy(ratings, version)


def top_n_for_user(
    model: FactorModel,
    user_id: int,
    candidate_ids: Iterable[int],
    exclude_ids: Iterable[int] = (),
    limit: int = 20,
) -> list[ScoredMovie]:
    if not model.knows_user(user_id):
        return []
    exclude = {int(m) for m in exclude_ids}
    cand = np.array([int(m) for m in candidate_ids if int(m) not in exclude], dtype=np.int64)
    if cand.size == 0:
        return []
    scores = model.predict_many(user_id, cand)
    order = np.lexsort((cand, -scores))[: max(0, limit)]
    return [ScoredMovie(int(cand[k]), float(scores[k])) for k in order]
