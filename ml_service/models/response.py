from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator


class MovieResult(BaseModel):
    movieId: int
    score: float


class RecommendationItem(BaseModel):
    movieId: int
    score: float
    becauseOf: list[int] = Field(default_factory=list)

    @field_validator("becauseOf", mode="before")
    @classmethod
    def _coerce_because_of(cls, v: Any) -> list[int]:
        if v is None:
            return []
        if isinstance(v, (int, float)):
            return [int(v)]
        return [int(x) for x in v]


class RecommendationResponse(BaseModel):
    strategy: str
    alpha: float
    modelVersion: str
    items: list[RecommendationItem]
    ildScore: float = 0.0
    noveltyScore: float = 0.0


class PredictRatingResponse(BaseModel):
    movieId: int
    predictedScore: float
    confidence: int
    svdScore: Optional[float] = None
    contentScore: Optional[float] = None


class SimilarResponse(BaseModel):
    method: str
    items: list[MovieResult]


class SearchResponse(BaseModel):
    items: list[MovieResult]


class HealthResponse(BaseModel):
    status: Literal["ready", "loading"]
    modelVersion: Optional[str] = None


class RetrainResponse(BaseModel):
    status: str


class FeedbackResponse(BaseModel):
    status: str = "recorded"
    strategy: str
    ctrPercent: float = 0.0


class ModelStatusResponse(BaseModel):
    state: Literal["idle", "training", "failed"]
    modelVersion: Optional[str] = None
    trainedAt: Optional[str] = None
    rmse: Optional[float] = None
    lastError: Optional[str] = None
    totalRequests: int = 0
    avgLatencyMs: float = 0.0
    p50LatencyMs: float = 0.0
    p95LatencyMs: float = 0.0
    avgAlpha: float = 0.0
    embeddingCacheHits: int = 0
    embeddingCacheMisses: int = 0
    embeddingCacheHitRate: float = 0.0
    strategyCounts: dict[str, int] = Field(default_factory=dict)
    abStats: dict[str, Any] = Field(default_factory=dict)
