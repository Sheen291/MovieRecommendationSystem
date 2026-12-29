from __future__ import annotations

import logging
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator

logger = logging.getLogger(__name__)

RecommendMethod = Literal["auto", "hybrid", "content", "collab"]

_METHOD_ALIASES: dict[str, RecommendMethod] = {
    "auto": "auto",
    "hybrid": "hybrid",
    "content": "content",
    "content-based": "content",
    "cb": "content",
    "collab": "collab",
    "collaborative": "collab",
    "cf": "collab",
}


class RatingItem(BaseModel):
    movieId: int
    score: float = Field(ge=0.5, le=5.0)


class HybridRecommendRequest(BaseModel):
    userId: int
    ratings: list[RatingItem] = Field(default_factory=list)
    likedGenres: list[str] = Field(default_factory=list)
    limit: int = Field(default=20, ge=1, le=100)
    method: RecommendMethod = Field(default="auto")
    alpha: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    dislikedMovieIds: list[int] = Field(default_factory=list)
    whatIfLikedIds: list[int] = Field(default_factory=list)
    diversity: float = Field(default=0.0, ge=0.0, le=1.0)

    @field_validator("method", mode="before")
    @classmethod
    def _normalize_method(cls, v: Any) -> RecommendMethod:
        if v is None:
            return "auto"
        if isinstance(v, str):
            key = v.strip().lower()
            if key in _METHOD_ALIASES:
                return _METHOD_ALIASES[key]
        raise ValueError(f"Invalid method: {v!r}. Allowed: auto, hybrid, content, collab.")

    @field_validator("ratings", mode="after")
    @classmethod
    def _deduplicate_ratings(cls, items: list[RatingItem]) -> list[RatingItem]:
        if len(items) <= 1:
            return items

        counts: dict[int, int] = {}
        deduped: dict[int, RatingItem] = {}
        for item in items:
            mid = item.movieId
            counts[mid] = counts.get(mid, 0) + 1
            deduped[mid] = item

        duplicates = [mid for mid, cnt in counts.items() if cnt > 1]
        if duplicates:
            logger.warning(
                "Detected %d duplicate movieIds in request ratings %s; deduplicated automatically.",
                len(duplicates),
                duplicates,
            )
        return list(deduped.values())

    def rating_map(self) -> dict[int, float]:
        base = {r.movieId: r.score for r in self.ratings}
        for wid in self.whatIfLikedIds:
            base[int(wid)] = 5.0
        return base


class SemanticSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    limit: int = Field(default=20, ge=1, le=100)


class FeedbackRequest(BaseModel):
    userId: Optional[int] = None
    movieId: int
    strategy: str = Field(default="auto")
    eventType: Literal["click", "rating"] = Field(default="click")


class PredictRatingRequest(BaseModel):
    userId: Optional[int] = None
    movieId: int
    ratings: list[RatingItem] = Field(default_factory=list)
