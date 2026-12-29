from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ScoredMovie:
    """Một phim kèm điểm. movie_id luôn là mã nội bộ (= movieId của MovieLens), KHÔNG phải mã TMDb."""

    movie_id: int
    score: float
