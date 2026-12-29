"""Dữ liệu giả có cấu trúc rõ ràng: 3 thể loại x 20 phim, 45 người dùng (15 người mỗi thể loại ưa thích)."""
from __future__ import annotations

import zlib

import numpy as np
import pandas as pd
import pytest

from ml_service.config import Settings
from ml_service.services.collab_service import train_numpy
from ml_service.services.content_service import (
    EmbeddingContentIndex,
    TfidfContentIndex,
    compose_text,
)

WORDS = {
    "Animation": ["toy", "friendship", "adventure", "family", "cartoon"],
    "Action": ["explosion", "chase", "weapon", "soldier", "battle"],
    "Romance": ["love", "wedding", "heart", "kiss", "marriage"],
}
COMMON = ["story", "city", "night", "world"]


def make_dataset(seed: int = 0):
    rng = np.random.default_rng(seed)
    rows, mid = [], 1
    for genre, words in WORDS.items():
        for _ in range(20):
            overview = " ".join(rng.choice(words, size=6)) + " " + " ".join(rng.choice(COMMON, size=2))
            rows.append((mid, f"Movie {mid}", genre, overview))
            mid += 1
    movies = pd.DataFrame(rows, columns=["movieId", "title", "genres", "overview"])
    genre_of = dict(zip(movies.movieId, movies.genres))

    genres = list(WORDS)
    rec = []
    for u in range(1, 46):
        fav = genres[(u - 1) // 15]
        fav_ids = movies.movieId[movies.genres == fav].to_numpy()
        other_ids = movies.movieId[movies.genres != fav].to_numpy()
        for m in rng.choice(fav_ids, size=15, replace=False):
            rec.append((u, int(m), float(np.clip(np.round((4.7 + rng.normal(0, 0.3)) * 2) / 2, 0.5, 5.0))))
        for m in rng.choice(other_ids, size=10, replace=False):
            rec.append((u, int(m), float(np.clip(np.round((2.0 + rng.normal(0, 0.4)) * 2) / 2, 0.5, 5.0))))
    ratings = pd.DataFrame(rec, columns=["userId", "movieId", "rating"])
    return movies, ratings, genre_of


def fake_encoder(texts):
    """Encoder giả, xác định: băm từng từ vào vector 256 chiều (thay cho sentence-transformers khi test)."""
    out = np.zeros((len(texts), 256), dtype=np.float32)
    for r, text in enumerate(texts):
        for tok in text.lower().split():
            out[r, zlib.crc32(tok.encode()) % 256] += 1.0
    return out


@pytest.fixture(scope="session")
def dataset():
    return make_dataset()


@pytest.fixture(scope="session")
def settings():
    return Settings(n0=20, database_url="", internal_api_key="")


@pytest.fixture(scope="session")
def tfidf_index(dataset):
    movies, _, _ = dataset
    texts = [compose_text(g, o) for g, o in zip(movies.genres, movies.overview)]
    return TfidfContentIndex.build(movies.movieId.tolist(), texts)


@pytest.fixture(scope="session")
def embedding_index(dataset):
    movies, _, _ = dataset
    texts = [compose_text(g, o) for g, o in zip(movies.genres, movies.overview)]
    return EmbeddingContentIndex.build(movies.movieId.tolist(), texts, fake_encoder)


@pytest.fixture(scope="session")
def factor_model(dataset):
    _, ratings, _ = dataset
    return train_numpy(ratings, "test-v1", n_factors=10, n_epochs=40, lr=0.01)
