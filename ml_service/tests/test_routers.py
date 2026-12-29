from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from ml_service.config import Settings, settings as global_settings
from ml_service.main import app
from ml_service.services.collab_service import train_numpy
from ml_service.services.content_service import (
    EmbeddingContentIndex,
    TfidfContentIndex,
    compose_text,
)
from ml_service.services.hybrid_service import HybridService
from ml_service.services.model_manager import ModelManager
from ml_service.tests.conftest import fake_encoder, make_dataset


@pytest.fixture(scope="module")
def fake_state():
    movies, ratings, genre_of = make_dataset()
    texts = [compose_text(g, o) for g, o in zip(movies.genres, movies.overview)]
    tfidf = TfidfContentIndex.build(movies.movieId.tolist(), texts)
    emb = EmbeddingContentIndex.build(movies.movieId.tolist(), texts, fake_encoder)
    collab = train_numpy(ratings, "test-v1", n_factors=10, n_epochs=30)
    s = Settings(n0=20, database_url="", internal_api_key="")
    hybrid_svc = HybridService(tfidf, collab, s)
    manager = ModelManager(settings=s, hybrid_service=hybrid_svc)
    manager.init_version("test-v1")
    return {
        "tfidf_index": tfidf,
        "embedding_index": emb,
        "hybrid_service": hybrid_svc,
        "model_manager": manager,
        "last_retrain_ts": 0.0,
        "ready_state": {"ready": True, "model_version": "test-v1"},
    }


@pytest.fixture(scope="module")
def client(fake_state):
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def _noop_lifespan(_app):
        yield

    original_lifespan = app.router.lifespan_context
    original_key = global_settings.internal_api_key
    app.router.lifespan_context = _noop_lifespan
    global_settings.internal_api_key = ""
    for key, val in fake_state.items():
        setattr(app.state, key, val)
    try:
        with TestClient(app, raise_server_exceptions=True) as c:
            yield c
    finally:
        global_settings.internal_api_key = original_key
        app.router.lifespan_context = original_lifespan


def test_health_ready(client):
    r = client.get("/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ready"
    assert data["modelVersion"] == "test-v1"


def test_correlation_id_header_propagation(client):
    r = client.get("/health", headers={"X-Request-Id": "req-phase4-123"})
    assert r.status_code == 200
    assert r.headers.get("X-Request-Id") == "req-phase4-123"
    assert "X-Process-Time-Ms" in r.headers


def test_prometheus_metrics_endpoint(client):
    r = client.get("/metrics")
    assert r.status_code == 200
    assert "ml_recommendation_requests_total" in r.text
    assert "ml_ab_impressions_total" in r.text
    assert "ml_ab_clicks_total" in r.text


def test_ab_feedback_and_bandit_status(client):
    fb = client.post(
        "/recommend/feedback",
        json={"userId": 1, "movieId": 10, "strategy": "hybrid", "eventType": "click"},
    )
    assert fb.status_code == 200
    fb_data = fb.json()
    assert fb_data["status"] == "recorded"
    assert fb_data["strategy"] == "hybrid"
    assert fb_data["ctrPercent"] > 0.0

    st = client.get("/model/status")
    assert st.status_code == 200
    ab = st.json()["abStats"]
    assert "hybrid" in ab
    assert ab["hybrid"]["clicks"] >= 1


def test_health_loading(fake_state):
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def _noop_lifespan(_app):
        yield

    original_lifespan = app.router.lifespan_context
    app.router.lifespan_context = _noop_lifespan
    app.state.ready_state = {"ready": False, "model_version": None}
    try:
        with TestClient(app) as c:
            r = c.get("/health")
            assert r.json()["status"] == "loading"
    finally:
        app.router.lifespan_context = original_lifespan
        app.state.ready_state = fake_state["ready_state"]


def test_similar_tfidf(client):
    r = client.get("/similar/1?method=tfidf&limit=5")
    assert r.status_code == 200
    data = r.json()
    assert data["method"] == "tfidf"
    assert len(data["items"]) == 5
    assert all(item["movieId"] != 1 for item in data["items"])


def test_similar_embedding(client):
    r = client.get("/similar/1?method=embedding&limit=5")
    assert r.status_code == 200
    assert r.json()["method"] == "embedding"


def test_similar_both(client):
    r = client.get("/similar/1?method=both&limit=5")
    assert r.status_code == 200
    assert r.json()["method"] == "both"
    assert len(r.json()["items"]) == 5


def test_similar_unknown_movie_404(client):
    r = client.get("/similar/999999?method=tfidf")
    assert r.status_code == 404


def test_similar_when_embedding_index_is_none(client, monkeypatch):
    monkeypatch.setattr(app.state, "embedding_index", None)

    r_emb = client.get("/similar/1?method=embedding&limit=5")
    assert r_emb.status_code == 503

    r_both = client.get("/similar/1?method=both&limit=5")
    assert r_both.status_code == 503

    r_tfidf = client.get("/similar/1?method=tfidf&limit=5")
    assert r_tfidf.status_code == 200
    assert r_tfidf.json()["method"] == "tfidf"


def test_semantic_search(client):
    r = client.post("/search/semantic", json={"query": "love wedding heart", "limit": 5})
    assert r.status_code == 200
    items = r.json()["items"]
    assert len(items) >= 1
    assert all("movieId" in item and "score" in item for item in items)


def test_semantic_search_fallback_tfidf_when_embedding_is_none(client, monkeypatch):
    monkeypatch.setattr(app.state, "embedding_index", None)

    r = client.post("/search/semantic", json={"query": "love wedding heart", "limit": 5})
    assert r.status_code == 200
    items = r.json()["items"]
    assert len(items) == 5
    expected = [m.movie_id for m in app.state.tfidf_index.search("love wedding heart", limit=5)]
    assert [item["movieId"] for item in items] == expected


def test_semantic_search_503_when_both_indices_none(client, monkeypatch):
    monkeypatch.setattr(app.state, "embedding_index", None)
    monkeypatch.setattr(app.state, "tfidf_index", None)

    r = client.post("/search/semantic", json={"query": "love wedding heart", "limit": 5})
    assert r.status_code == 503


def test_semantic_search_empty_query_rejected(client):
    r = client.post("/search/semantic", json={"query": "", "limit": 5})
    assert r.status_code == 422


def test_hybrid_cold_start(client):
    payload = {
        "userId": 9999,
        "ratings": [],
        "likedGenres": ["Action"],
        "limit": 10,
    }
    r = client.post("/recommend/hybrid", json=payload)
    assert r.status_code == 200
    data = r.json()
    assert data["strategy"] == "content-based"
    assert data["alpha"] == 0.0


def test_hybrid_boundary_exact_20_ratings(client):
    _, ratings, _ = make_dataset()
    u1_ratings = ratings[ratings.userId == 1][["movieId", "rating"]].head(20)
    assert len(u1_ratings) == 20

    payload_20 = {
        "userId": 1,
        "ratings": [
            {"movieId": int(row.movieId), "score": float(row.rating)}
            for _, row in u1_ratings.iterrows()
        ],
        "likedGenres": [],
        "limit": 5,
    }
    r_20 = client.post("/recommend/hybrid", json=payload_20)
    assert r_20.status_code == 200
    data_20 = r_20.json()
    assert data_20["strategy"] == "hybrid"
    assert data_20["alpha"] == pytest.approx(1.0)
    assert all(isinstance(item["becauseOf"], list) for item in data_20["items"])

    payload_19 = {
        "userId": 1,
        "ratings": payload_20["ratings"][:19],
        "likedGenres": [],
        "limit": 5,
    }
    r_19 = client.post("/recommend/hybrid", json=payload_19)
    assert r_19.status_code == 200
    assert r_19.json()["alpha"] == pytest.approx(19 / 20)


def test_hybrid_known_user(client):
    movies, ratings, _ = make_dataset()
    u1_ratings = ratings[ratings.userId == 1][["movieId", "rating"]]
    payload = {
        "userId": 1,
        "ratings": [{"movieId": int(r.movieId), "score": float(r.rating)} for _, r in u1_ratings.iterrows()],
        "likedGenres": [],
        "limit": 5,
    }
    r = client.post("/recommend/hybrid", json=payload)
    assert r.status_code == 200
    data = r.json()
    assert data["strategy"] == "hybrid"
    assert data["alpha"] == 1.0
    rated_ids = {int(x["movieId"]) for x in payload["ratings"]}
    result_ids = {item["movieId"] for item in data["items"]}
    assert not rated_ids & result_ids


def test_hybrid_excludes_rated_movies(client):
    payload = {
        "userId": 1,
        "ratings": [{"movieId": 1, "score": 5.0}],
        "likedGenres": [],
        "limit": 10,
    }
    r = client.post("/recommend/hybrid", json=payload)
    result_ids = {item["movieId"] for item in r.json()["items"]}
    assert 1 not in result_ids


def test_hybrid_scores_sorted_descending(client):
    payload = {"userId": 1, "ratings": [{"movieId": 1, "score": 5.0}], "likedGenres": [], "limit": 10}
    items = client.post("/recommend/hybrid", json=payload).json()["items"]
    scores = [i["score"] for i in items]
    assert scores == sorted(scores, reverse=True)


def test_hybrid_invalid_score_rejected(client):
    r = client.post("/recommend/hybrid", json={
        "userId": 1, "ratings": [{"movieId": 1, "score": 99.0}], "likedGenres": [], "limit": 5
    })
    assert r.status_code == 422


def test_hybrid_503_when_service_is_none(client, monkeypatch):
    monkeypatch.setattr(app.state, "hybrid_service", None)
    r = client.post("/recommend/hybrid", json={"userId": 1, "ratings": [], "likedGenres": ["Action"]})
    assert r.status_code == 503


def test_collab_known_user(client):
    r = client.get("/recommend/collaborative/1?limit=5")
    assert r.status_code == 200
    data = r.json()
    assert data["strategy"] == "collaborative"
    assert len(data["items"]) == 5


def test_collab_unknown_user_empty(client):
    r = client.get("/recommend/collaborative/99999?limit=5")
    assert r.status_code == 200
    assert r.json()["items"] == []


def test_model_status_idle(client):
    r = client.get("/model/status")
    assert r.status_code == 200
    data = r.json()
    assert data["state"] in ("idle", "training", "failed")
    assert data["modelVersion"] == "test-v1"
    assert "totalRequests" in data
    assert "abStats" in data


def test_retrain_no_db_raises_503(client, fake_state):
    app.state.last_retrain_ts = 0.0
    r = client.post("/model/retrain")
    assert r.status_code == 503


def test_retrain_409_when_already_running(client, fake_state):
    manager: ModelManager = fake_state["model_manager"]

    with manager._lock:
        manager._state = "training"

    try:
        r = client.post("/model/retrain")
        assert r.status_code == 409
        assert r.json()["detail"] == "already_running"
    finally:
        with manager._lock:
            manager._state = "idle"


def test_model_manager_hot_swap(fake_state):
    hybrid_svc: HybridService = fake_state["hybrid_service"]
    old_version = hybrid_svc.collab.version

    movies, ratings, _ = make_dataset(seed=1)
    new_model = train_numpy(ratings, "new-v2", n_factors=5, n_epochs=5)
    hybrid_svc.set_collab(new_model)
    assert hybrid_svc.collab.version == "new-v2"

    movies, ratings, _ = make_dataset()
    original = train_numpy(ratings, old_version, n_factors=10, n_epochs=30)
    hybrid_svc.set_collab(original)


def test_model_manager_failed_state(fake_state):
    manager: ModelManager = fake_state["model_manager"]
    hybrid_svc: HybridService = fake_state["hybrid_service"]
    old_collab = hybrid_svc.collab

    class _FakeFuture:
        def cancelled(self):
            return False

        def exception(self):
            return RuntimeError("DB down")

        def result(self):
            return {}

    manager._on_done(_FakeFuture())  # type: ignore[arg-type]
    assert manager.get_status()["state"] == "failed"
    assert hybrid_svc.collab is old_collab

    with manager._lock:
        manager._state = "idle"
