from __future__ import annotations

import logging
import numpy as np

from fastapi import APIRouter, HTTPException, Request

from ml_service.models.request import SemanticSearchRequest
from ml_service.models.response import MovieResult, SearchResponse
from ml_service.routers._auth import require_internal_key

logger = logging.getLogger(__name__)
router = APIRouter(tags=["search"])


@router.post("/search/semantic", response_model=SearchResponse)
def semantic_search(body: SemanticSearchRequest, request: Request) -> SearchResponse:
    """Hybrid search (50% MiniLM + 50% TF-IDF) with automatic fallback to TF-IDF."""
    require_internal_key(request)

    emb = getattr(request.app.state, "embedding_index", None)
    tfidf = getattr(request.app.state, "tfidf_index", None)

    if emb is None and tfidf is None:
        raise HTTPException(
            status_code=503,
            detail="Chưa có chỉ mục tìm kiếm nào sẵn sàng (cả Embedding và TF-IDF đều trống).",
        )

    results = None
    if emb is not None:
        try:
            if tfidf is not None and np.array_equal(emb.movie_ids, tfidf.movie_ids):
                q_emb = emb.profile_from_text(body.query)
                q_tfidf = tfidf.profile_from_text(body.query)
                if q_emb is not None and q_tfidf is not None:
                    scores = 0.50 * emb.score_all(q_emb) + 0.50 * tfidf.score_all(q_tfidf)
                    results = emb._top(scores, body.limit)
            if results is None:
                results = emb.search(body.query, limit=body.limit)
        except Exception as e:
            logger.warning(
                "Lỗi khi tìm kiếm bằng Embedding (%s); đang fallback sang TF-IDF cho truy vấn: %r",
                e,
                body.query,
            )

    if results is None:
        if tfidf is None:
            raise HTTPException(
                status_code=503,
                detail="Embedding tìm kiếm thất bại và TF-IDF index chưa sẵn sàng.",
            )
        if emb is None:
            logger.info(
                "Embedding index chưa sẵn sàng; đang fallback sang TF-IDF cho truy vấn: %r",
                body.query,
            )
        results = tfidf.search(body.query, limit=body.limit)

    return SearchResponse(
        items=[MovieResult(movieId=r.movie_id, score=round(r.score, 6)) for r in results]
    )
