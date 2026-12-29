from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Request

from ml_service.models.response import MovieResult, SimilarResponse
from ml_service.routers._auth import require_internal_key
from ml_service.services.content_service import similar_combined

router = APIRouter(tags=["similarity"])


@router.get("/similar/{movie_id}", response_model=SimilarResponse)
def get_similar(
    movie_id: int,
    request: Request,
    method: Literal["tfidf", "embedding", "both"] = Query(default="tfidf"),
    limit: int = Query(default=10, ge=1, le=100),
    modifier: Optional[str] = Query(default=None, max_length=200),
) -> SimilarResponse:
    require_internal_key(request)

    tfidf = getattr(request.app.state, "tfidf_index", None)
    emb = getattr(request.app.state, "embedding_index", None)

    try:
        if modifier and modifier.strip():
            target_idx = emb if emb is not None else tfidf
            if target_idx is None:
                raise HTTPException(status_code=503, detail="Content index is not loaded.")
            results = target_idx.similar_with_modifier(
                movie_id=movie_id,
                modifier_text=modifier.strip(),
                weight=0.58,
                limit=limit,
            )
            return SimilarResponse(
                method=method,
                items=[MovieResult(movieId=r.movie_id, score=round(r.score, 6)) for r in results],
            )

        if method == "tfidf":
            if tfidf is None:
                raise HTTPException(status_code=503, detail="TF-IDF index is not loaded.")
            results = tfidf.similar(movie_id, limit=limit)
        elif method == "embedding":
            if emb is None:
                raise HTTPException(status_code=503, detail="Embedding index is not loaded.")
            results = emb.similar(movie_id, limit=limit)
        else:
            if tfidf is None or emb is None:
                raise HTTPException(status_code=503, detail="Content indices are not loaded.")
            results = similar_combined(tfidf, emb, movie_id, limit=limit)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Movie {movie_id} not found in index.")

    return SimilarResponse(
        method=method,
        items=[MovieResult(movieId=r.movie_id, score=round(r.score, 6)) for r in results],
    )
