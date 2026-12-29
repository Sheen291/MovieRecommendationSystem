from __future__ import annotations

import threading
from contextlib import contextmanager
from unittest.mock import MagicMock

import numpy as np
import pandas as pd
import pytest
from pydantic import ValidationError

import ml_service.database as db_module
from ml_service.config import Settings
from ml_service.models.request import HybridRecommendRequest, RatingItem
from ml_service.services.collab_service import (
    FactorModel,
    top_n_for_user,
    train,
    train_numpy,
    train_surprise,
)
from ml_service.services.content_service import (
    EmbeddingContentIndex,
    SentenceEncoder,
    TfidfContentIndex,
    compose_text,
    similar_combined,
)
from ml_service.services.hybrid_service import (
    HybridService,
    _blend_weight,
    _calibrate_cf_affinity,
    compute_alpha,
    decide_alpha,
)
from ml_service.tests.conftest import fake_encoder


def test_alpha_rules():
    assert compute_alpha(0, True, 20) == 0.0
    assert compute_alpha(10, True, 20) == 0.5
    assert compute_alpha(20, True, 20) == 1.0
    assert compute_alpha(25, True, 20) == 1.0
    assert compute_alpha(25, False, 20) == 0.0
    with pytest.raises(ValueError):
        compute_alpha(5, True, 0)


def test_decide_alpha_modes():
    assert decide_alpha("content", 15, True, False, True, True, True, 20).alpha == 0.0
    assert decide_alpha("collab", 15, True, False, True, True, True, 20).alpha == 1.0
    assert decide_alpha("collab", 15, False, False, False, True, True, 20).alpha == 0.0
    assert decide_alpha("auto", 10, True, False, True, False, False, 20).alpha == pytest.approx(0.5)
    # With liked_genres + embedding active, auto caps alpha at 0.70 so genre preferences always contribute
    assert decide_alpha("auto", 20, True, False, True, True, True, 20).alpha == pytest.approx(0.70)


def test_blend_weight_decay():
    assert _blend_weight(0) == pytest.approx(0.55)
    assert _blend_weight(10) == pytest.approx(0.40)
    assert _blend_weight(20) == pytest.approx(0.25)
    assert _blend_weight(50) == pytest.approx(0.25)


def test_cf_calibration_preserves_rank_order():
    raw = np.array([3.2, 4.1, 4.8, 2.7, 4.1, 5.0, 4.95], dtype=np.float64)
    cal = _calibrate_cf_affinity(raw, 0.5, 5.0)
    assert np.all((cal >= 0.0) & (cal <= 0.97))
    for i in range(len(raw)):
        for j in range(i + 1, len(raw)):
            if raw[i] > raw[j]:
                assert cal[i] > cal[j], f"Rank inversion at ({i}, {j})"
            elif np.isclose(raw[i], raw[j]):
                assert np.isclose(cal[i], cal[j])


def test_sentence_encoder_thread_safe_warmup(monkeypatch):
    load_count = 0
    enc = SentenceEncoder("fake-model")

    class _DummyModel:
        def encode(self, texts, **kwargs):
            return np.ones((len(texts), 8), dtype=np.float32)

    def _mock_load():
        nonlocal load_count
        load_count += 1
        return _DummyModel()

    monkeypatch.setattr(enc, "_load_model", _mock_load)

    threads = [threading.Thread(target=enc.warmup) for _ in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert load_count == 1
    out = enc(["hello world"])
    assert out.shape == (1, 8)


def test_tfidf_similar_returns_same_genre(tfidf_index, dataset):
    _, _, genre_of = dataset
    top = tfidf_index.similar(1, limit=5)
    assert len(top) == 5 and all(s.movie_id != 1 for s in top)
    assert sum(genre_of[s.movie_id] == "Animation" for s in top) >= 4


def test_similar_unknown_movie_raises(tfidf_index):
    with pytest.raises(KeyError):
        tfidf_index.similar(999999)


def test_similar_combined_service(tfidf_index, embedding_index):
    top = similar_combined(tfidf_index, embedding_index, 1, limit=5)
    assert len(top) == 5
    assert all(s.movie_id != 1 for s in top)


def test_embedding_search_by_description(embedding_index, dataset):
    _, _, genre_of = dataset
    top = embedding_index.search("love wedding heart", limit=5)
    assert sum(genre_of[s.movie_id] == "Romance" for s in top) >= 4
    assert embedding_index.search("   ", limit=5) == []


def test_embedding_lru_cache_hits(embedding_index):
    embedding_index.clear_cache()
    v1 = embedding_index.encode_text("  Love   Wedding Heart ")
    v2 = embedding_index.encode_text("love wedding heart")
    info = embedding_index.cache_info()
    assert info["misses"] == 1
    assert info["hits"] == 1
    assert np.allclose(v1, v2)


def test_profile_from_movies_weighted_average(tfidf_index, embedding_index, dataset):
    _, _, genre_of = dataset
    anim_id = next(m for m, g in genre_of.items() if g == "Animation")
    rom_id = next(m for m, g in genre_of.items() if g == "Romance")

    for index in (tfidf_index, embedding_index):
        vec_anim = index._row_vector(index.row_of(anim_id))
        vec_rom = index._row_vector(index.row_of(rom_id))

        prof_equal = index.profile_from_movies([anim_id, rom_id])
        prof_weighted_seq = index.profile_from_movies([anim_id, rom_id], weights=[5.0, 1.0])
        prof_weighted_map = index.profile_from_movies([anim_id, rom_id], weights={anim_id: 5.0, rom_id: 1.0})

        assert prof_equal is not None and prof_weighted_seq is not None and prof_weighted_map is not None
        assert np.allclose(prof_weighted_seq, prof_weighted_map)
        assert np.isclose(np.linalg.norm(prof_weighted_seq), 1.0)

        sim_anim_weighted = float(prof_weighted_seq @ vec_anim)
        sim_anim_equal = float(prof_equal @ vec_anim)
        sim_rom_weighted = float(prof_weighted_seq @ vec_rom)
        assert sim_anim_weighted > sim_anim_equal
        assert sim_anim_weighted > sim_rom_weighted

        with pytest.raises(ValueError):
            index.profile_from_movies([anim_id, rom_id], weights=[5.0])


def test_content_index_save_load(tmp_path, tfidf_index, embedding_index):
    tfidf_custom = TfidfContentIndex(
        tfidf_index.movie_ids,
        tfidf_index.matrix,
        tfidf_index.vectorizer,
        rating_min=1.0,
        rating_max=10.0,
    )
    tfidf_custom.save(tmp_path / "tfidf.joblib")
    loaded = TfidfContentIndex.load(tmp_path / "tfidf.joblib")
    assert loaded.rating_min == 1.0 and loaded.rating_max == 10.0
    assert [s.movie_id for s in loaded.similar(1, 5)] == [s.movie_id for s in tfidf_index.similar(1, 5)]

    embedding_index.save(tmp_path / "emb")
    loaded_e = EmbeddingContentIndex.load(tmp_path / "emb", fake_encoder)
    assert [s.movie_id for s in loaded_e.search("toy friendship", 5)] == [
        s.movie_id for s in embedding_index.search("toy friendship", 5)
    ]


def test_load_movies_df_with_mock_db(monkeypatch):
    mock_conn = MagicMock()
    mock_conn.dialect.name = "mysql"

    fake_rows = [
        (1, "Toy Story", "Adventure|Animation|Children", "A cowboy doll is profoundly threatened."),
        (2, "Jumanji", "Adventure|Children|Fantasy", "A magical board game unleashes jungle perils."),
        (3, "Silence", "", ""),
    ]
    mock_result = MagicMock()
    mock_result.fetchall.return_value = fake_rows
    mock_conn.execute.return_value = mock_result

    @contextmanager
    def _fake_get_connection():
        yield mock_conn

    monkeypatch.setattr(db_module, "get_connection", _fake_get_connection)

    df = db_module.load_movies_df()
    assert isinstance(df, pd.DataFrame)
    assert list(df.columns) == ["id", "title", "genres", "overview"]
    assert len(df) == 3
    assert df.loc[0, "title"] == "Toy Story"
    assert df.loc[0, "genres"] == "Adventure|Animation|Children"

    executed_sqls = [str(call.args[0]) for call in mock_conn.execute.call_args_list]
    assert any("group_concat_max_len" in sql for sql in executed_sqls)
    assert any("GROUP_CONCAT" in sql for sql in executed_sqls)


def test_load_ratings_df_with_mock_db(monkeypatch):
    mock_conn = MagicMock()
    mock_result = MagicMock()
    mock_result.fetchall.return_value = [(1, 10, 4.5), (2, 20, 5.0)]
    mock_conn.execute.return_value = mock_result

    @contextmanager
    def _fake_get_connection():
        yield mock_conn

    monkeypatch.setattr(db_module, "get_connection", _fake_get_connection)

    df = db_module.load_ratings_df()
    assert list(df.columns) == ["userId", "movieId", "rating"]
    assert len(df) == 2
    assert float(df.loc[0, "rating"]) == 4.5


def test_factor_model_fits_better_than_mean(factor_model, dataset):
    _, ratings, _ = dataset
    baseline = float(np.sqrt(np.mean((ratings.rating - ratings.rating.mean()) ** 2)))
    assert factor_model.rmse(ratings) < baseline


def test_factor_model_knows_user_and_roundtrip(tmp_path, factor_model):
    assert factor_model.knows_user(1) and not factor_model.knows_user(9999)
    path = factor_model.save(tmp_path / "svd_test.npz")
    loaded = FactorModel.load(path)
    assert loaded.version == "test-v1"
    ids = [1, 2, 3, 61]
    assert np.allclose(loaded.predict_many(1, ids), factor_model.predict_many(1, ids))


def test_unknown_user_gets_same_scores_for_everyone(factor_model):
    a = factor_model.predict_many(9998, [1, 21, 41])
    b = factor_model.predict_many(9999, [1, 21, 41])
    assert np.allclose(a, b)


def test_top_n_excludes_and_unknown_user(factor_model):
    top = top_n_for_user(factor_model, 1, range(1, 61), exclude_ids=[1, 2, 3], limit=5)
    assert len(top) == 5 and not {1, 2, 3} & {s.movie_id for s in top}
    assert top_n_for_user(factor_model, 9999, range(1, 61)) == []


def test_surprise_trainer_matches_interface(dataset):
    pytest.importorskip("surprise")
    _, ratings, _ = dataset
    model = train_surprise(ratings, "surprise-v1", n_factors=10, n_epochs=30)
    baseline = float(np.sqrt(np.mean((ratings.rating - ratings.rating.mean()) ** 2)))
    assert model.knows_user(1) and model.rmse(ratings) < baseline
    assert train(ratings, "auto-v1", backend="numpy").version == "auto-v1"


def _service(content, model, settings):
    return HybridService(content, model, settings)


def test_cold_start_uses_genres_and_alpha_zero(tfidf_index, factor_model, settings, dataset):
    _, _, genre_of = dataset
    res = _service(tfidf_index, factor_model, settings).recommend(7777, {}, ["Action"], limit=10)
    assert res.alpha == 0.0 and res.strategy == "content-based"
    assert sum(genre_of[i.movie_id] == "Action" for i in res.items) >= 8


def test_empty_profile_returns_empty(tfidf_index, factor_model, settings):
    res = _service(tfidf_index, factor_model, settings).recommend(7777, {}, [], limit=10)
    assert res.items == [] and res.alpha == 0.0


def test_unknown_user_with_many_ratings_still_alpha_zero(tfidf_index, factor_model, settings, dataset):
    _, _, genre_of = dataset
    romance = [m for m, g in genre_of.items() if g == "Romance"][:8]
    ratings = {m: 5.0 for m in romance}
    res = _service(tfidf_index, factor_model, settings).recommend(9999, ratings, [], limit=10)
    assert res.alpha == 0.0 and res.strategy == "content-based"
    assert not set(ratings) & {i.movie_id for i in res.items}
    assert sum(genre_of[i.movie_id] == "Romance" for i in res.items) >= 8
    assert all(isinstance(i.because_of, list) and 1 <= len(i.because_of) <= 3 for i in res.items)
    assert all(set(i.because_of).issubset(set(romance)) for i in res.items)


def test_known_user_hybrid(request, factor_model, dataset):
    movies, ratings, genre_of = dataset
    content = request.getfixturevalue("tfidf_index")
    s = Settings(n0=20, score_normalization="rating_range")
    user_ratings = dict(zip(*ratings[ratings.userId == 1][["movieId", "rating"]].to_numpy().T))
    user_ratings = {int(m): float(r) for m, r in user_ratings.items()}
    res = _service(content, factor_model, s).recommend(1, user_ratings, [], limit=5)
    assert res.strategy == "hybrid" and res.alpha == 1.0
    assert res.model_version == "test-v1" and len(res.items) == 5
    assert not set(user_ratings) & {i.movie_id for i in res.items}
    assert sum(genre_of[i.movie_id] == "Animation" for i in res.items) >= 4


def test_known_user_with_few_ratings_blends(tfidf_index, factor_model, settings):
    res = _service(tfidf_index, factor_model, settings).recommend(1, {1: 5.0, 2: 5.0}, [], limit=5)
    assert res.alpha == pytest.approx(0.1) and res.strategy == "hybrid"
    scores = [i.score for i in res.items]
    assert scores == sorted(scores, reverse=True)


def test_hot_swap_model(tfidf_index, factor_model, settings):
    svc = _service(tfidf_index, None, settings)
    assert svc.recommend(1, {1: 5.0}, [], 3).model_version == "none"
    svc.set_collab(factor_model)
    assert svc.recommend(1, {1: 5.0}, [], 3).model_version == "test-v1"


def test_request_schema_validation_and_dedup():
    req = HybridRecommendRequest(
        userId=1,
        ratings=[
            RatingItem(movieId=5, score=3.5),
            RatingItem(movieId=10, score=4.0),
            RatingItem(movieId=5, score=5.0),
        ],
        method="cb",
        alpha=0.3,
    )
    assert len(req.ratings) == 2
    assert req.rating_map() == {5: 5.0, 10: 4.0}
    assert req.method == "content"
    assert req.alpha == pytest.approx(0.3)

    with pytest.raises(ValidationError):
        RatingItem(movieId=5, score=9.0)
    with pytest.raises(ValidationError):
        HybridRecommendRequest(userId=1, limit=0)
