from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException, Request

from ml_service.config import settings
from ml_service.models.response import ModelStatusResponse, RetrainResponse
from ml_service.routers._auth import _check_key, require_internal_key
from ml_service.telemetry import telemetry

router = APIRouter(tags=["model"])


@router.post("/model/retrain", response_model=RetrainResponse, status_code=202)
def retrain(request: Request) -> RetrainResponse:
    _check_key(request, force=True)

    manager = getattr(request.app.state, "model_manager", None)
    if manager is None:
        raise HTTPException(status_code=503, detail="ModelManager is not ready.")

    status = manager.get_status()
    if status.get("state") == "training":
        raise HTTPException(status_code=409, detail="already_running")

    cooldown_sec = float(getattr(settings, "retrain_cooldown_seconds", 60.0))
    now = time.monotonic()
    last_ts = float(getattr(request.app.state, "last_retrain_ts", 0.0))
    if last_ts > 0.0 and (now - last_ts) < cooldown_sec:
        retry_after = max(1, int(cooldown_sec - (now - last_ts)))
        raise HTTPException(
            status_code=429,
            detail=f"Please wait {retry_after}s before triggering retraining again.",
            headers={"Retry-After": str(retry_after)},
        )

    try:
        started = manager.start_retrain()
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))

    if not started:
        raise HTTPException(status_code=409, detail="already_running")

    request.app.state.last_retrain_ts = now
    return RetrainResponse(status="training_started")


@router.get("/model/status", response_model=ModelStatusResponse)
def model_status(request: Request) -> ModelStatusResponse:
    require_internal_key(request)

    manager = getattr(request.app.state, "model_manager", None)
    if manager is None:
        raise HTTPException(status_code=503, detail="ModelManager is not ready.")

    s = manager.get_status()
    emb = getattr(request.app.state, "embedding_index", None)
    cache_info = emb.cache_info() if emb is not None and hasattr(emb, "cache_info") else None
    snap = telemetry.snapshot(cache_info)

    return ModelStatusResponse(
        state=s["state"],
        modelVersion=s.get("modelVersion"),
        trainedAt=s.get("trainedAt"),
        rmse=s.get("rmse"),
        lastError=s.get("lastError"),
        totalRequests=snap["totalRequests"],
        avgLatencyMs=snap["avgLatencyMs"],
        p50LatencyMs=snap["p50LatencyMs"],
        p95LatencyMs=snap["p95LatencyMs"],
        avgAlpha=snap["avgAlpha"],
        embeddingCacheHits=snap["embeddingCacheHits"],
        embeddingCacheMisses=snap["embeddingCacheMisses"],
        embeddingCacheHitRate=snap["embeddingCacheHitRate"],
        strategyCounts=snap["strategyCounts"],
        abStats=snap["abStats"],
    )
