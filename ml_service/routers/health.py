from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse

from ml_service.models.response import HealthResponse
from ml_service.telemetry import telemetry

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    state: dict = getattr(request.app.state, "ready_state", {})
    is_ready = state.get("ready", False)
    version = state.get("model_version", None)
    return HealthResponse(
        status="ready" if is_ready else "loading",
        modelVersion=version,
    )


@router.get("/metrics", response_class=PlainTextResponse)
def prometheus_metrics(request: Request) -> PlainTextResponse:
    emb = getattr(request.app.state, "embedding_index", None)
    cache_info = emb.cache_info() if emb is not None and hasattr(emb, "cache_info") else None
    body = telemetry.format_prometheus(cache_info)
    return PlainTextResponse(content=body, media_type="text/plain; version=0.0.4; charset=utf-8")
