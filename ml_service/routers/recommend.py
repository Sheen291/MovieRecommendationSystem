from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query, Request

from ml_service.config import settings
from ml_service.models.request import (
    FeedbackRequest,
    HybridRecommendRequest,
    PredictRatingRequest,
)
from ml_service.models.response import (
    FeedbackResponse,
    PredictRatingResponse,
    RecommendationItem,
    RecommendationResponse,
)
from ml_service.routers._auth import require_internal_key
from ml_service.telemetry import telemetry

router = APIRouter(tags=["recommend"])


class _SlidingWindowRateLimiter:
    def __init__(self, max_requests: int = 120, window_seconds: float = 60.0):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        if self.max_requests <= 0:
            return
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (now - q[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Too many recommendation requests. Please retry shortly.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)


_rate_limiter = _SlidingWindowRateLimiter(
    max_requests=int(getattr(settings, "recommend_rate_limit", 120)),
    window_seconds=float(getattr(settings, "recommend_rate_window_seconds", 60.0)),
)


def _get_ready_hybrid_service(request: Request):
    hybrid_svc = getattr(request.app.state, "hybrid_service", None)
    if hybrid_svc is None:
        raise HTTPException(
            status_code=503,
            detail="HybridService is not ready (content index not loaded yet).",
        )
    return hybrid_svc


@router.post("/recommend/hybrid", response_model=RecommendationResponse)
def hybrid_recommend(body: HybridRecommendRequest, request: Request) -> RecommendationResponse:
    require_internal_key(request)

    client_ip = request.client.host if request.client else "local"
    _rate_limiter.check(f"hybrid:{client_ip}:{body.userId}")

    hybrid_svc = _get_ready_hybrid_service(request)
    t0 = time.perf_counter()
    result = hybrid_svc.recommend(
        user_id=body.userId,
        ratings=body.rating_map(),
        liked_genres=body.likedGenres,
        limit=body.limit,
        method=body.method,
        alpha_override=body.alpha,
        disliked_movie_ids=body.dislikedMovieIds,
        what_if_liked_ids=body.whatIfLikedIds,
        diversity=body.diversity,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    telemetry.record_recommendation(
        method=body.method,
        strategy=result.strategy,
        alpha=result.alpha,
        latency_ms=elapsed_ms,
    )

    items = [
        RecommendationItem(
            movieId=item.movie_id,
            score=round(item.score, 6),
            becauseOf=item.because_of,
        )
        for item in result.items
    ]
    return RecommendationResponse(
        strategy=result.strategy,
        alpha=result.alpha,
        modelVersion=result.model_version,
        items=items,
        ildScore=result.ild_score,
        noveltyScore=result.novelty_score,
    )


@router.post("/recommend/predict-rating", response_model=PredictRatingResponse)
def predict_rating(body: PredictRatingRequest, request: Request) -> PredictRatingResponse:
    require_internal_key(request)
    hybrid_svc = _get_ready_hybrid_service(request)
    rmap = {r.movieId: r.score for r in body.ratings}
    pred, conf, svd_sc, cb_sc = hybrid_svc.predict_user_rating(
        user_id=body.userId,
        movie_id=body.movieId,
        ratings=rmap,
    )
    return PredictRatingResponse(
        movieId=body.movieId,
        predictedScore=pred,
        confidence=conf,
        svdScore=round(svd_sc, 2) if svd_sc is not None else None,
        contentScore=round(cb_sc, 2) if cb_sc is not None else None,
    )


@router.post("/recommend/feedback", response_model=FeedbackResponse)
def record_ab_feedback(body: FeedbackRequest, request: Request) -> FeedbackResponse:
    require_internal_key(request)
    stats = telemetry.record_feedback(body.strategy, body.eventType)
    return FeedbackResponse(
        status="recorded",
        strategy=stats["strategy"],
        ctrPercent=stats["ctrPercent"],
    )


@router.get("/recommend/collaborative/{user_id}", response_model=RecommendationResponse)
def collab_recommend(
    user_id: int,
    request: Request,
    limit: int = Query(default=20, ge=1, le=100),
) -> RecommendationResponse:
    require_internal_key(request)

    client_ip = request.client.host if request.client else "local"
    _rate_limiter.check(f"collab:{client_ip}:{user_id}")

    from ml_service.services.collab_service import top_n_for_user

    hybrid_svc = _get_ready_hybrid_service(request)
    collab = hybrid_svc.collab
    if collab is None:
        return RecommendationResponse(strategy="collaborative", alpha=1.0, modelVersion="none", items=[])

    t0 = time.perf_counter()
    results = top_n_for_user(collab, user_id, collab.item_ids, limit=limit)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    telemetry.record_recommendation(
        method="collab",
        strategy="collaborative",
        alpha=1.0,
        latency_ms=elapsed_ms,
    )

    return RecommendationResponse(
        strategy="collaborative",
        alpha=1.0,
        modelVersion=collab.version,
        items=[RecommendationItem(movieId=r.movie_id, score=round(r.score, 6)) for r in results],
    )
