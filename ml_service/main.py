from __future__ import annotations

import asyncio
import glob
import logging
import logging.handlers
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from ml_service.config import settings

_LOG_DIR = Path(__file__).resolve().parent.parent / "logs"
_LOG_DIR.mkdir(parents=True, exist_ok=True)

_LOG_FORMAT = "%(asctime)s %(levelname)-8s %(name)s [%(filename)s:%(lineno)d]: %(message)s"
_DATE_FORMAT = "%Y-%m-%d %H:%M:%S"

logging.basicConfig(level=logging.INFO, format=_LOG_FORMAT, datefmt=_DATE_FORMAT)

_file_handler = logging.handlers.RotatingFileHandler(
    _LOG_DIR / "ml_service.log",
    maxBytes=10 * 1024 * 1024,
    backupCount=7,
    encoding="utf-8",
)
_file_handler.setLevel(logging.INFO)
_file_handler.setFormatter(logging.Formatter(_LOG_FORMAT, datefmt=_DATE_FORMAT))

_err_handler = logging.handlers.RotatingFileHandler(
    _LOG_DIR / "ml_service_errors.log",
    maxBytes=5 * 1024 * 1024,
    backupCount=5,
    encoding="utf-8",
)
_err_handler.setLevel(logging.ERROR)
_err_handler.setFormatter(logging.Formatter(_LOG_FORMAT, datefmt=_DATE_FORMAT))

# Attach file handlers to root logger so uvicorn/fastapi logs also persist to disk.
logging.getLogger().addHandler(_file_handler)
logging.getLogger().addHandler(_err_handler)

logger = logging.getLogger(__name__)
logger.info("Logging initialised — log directory: %s", _LOG_DIR)


async def _warmup_encoder_with_retry(
    encoder,
    *,
    retries: int = 3,
    timeout_sec: float = 30.0,
    backoff_sec: float = 2.0,
) -> bool:
    for attempt in range(1, retries + 1):
        try:
            logger.info(
                "Warming up SentenceEncoder (%s) [attempt %d/%d, timeout=%.0fs]…",
                settings.embedding_model_name,
                attempt,
                retries,
                timeout_sec,
            )
            await asyncio.wait_for(asyncio.to_thread(encoder.warmup), timeout=timeout_sec)
            logger.info("SentenceEncoder ready.")
            return True
        except Exception as e:
            logger.warning("Warmup SentenceEncoder attempt %d/%d failed: %s", attempt, retries, e)
        if attempt < retries:
            await asyncio.sleep(backoff_sec * (2 ** (attempt - 1)))
    return False


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.tfidf_index = None
    app.state.embedding_index = None
    app.state.hybrid_service = None
    app.state.model_manager = None
    app.state.last_retrain_ts = 0.0
    app.state.ready_state = {"ready": False, "model_version": None}

    artifacts = Path(settings.artifacts_dir)
    artifacts.mkdir(parents=True, exist_ok=True)

    tfidf_path = artifacts / "tfidf.joblib"
    tfidf_index = None
    if tfidf_path.exists():
        try:
            from ml_service.services.content_service import TfidfContentIndex
            tfidf_index = TfidfContentIndex.load(tfidf_path)
            logger.info("Loaded TF-IDF index: %d movies", len(tfidf_index))
        except Exception as e:
            logger.warning("Could not load TF-IDF index: %s", e)

    from ml_service.services.content_service import SentenceEncoder
    encoder = SentenceEncoder(settings.embedding_model_name)

    embedding_index = None
    emb_npy = artifacts / "embeddings.npy"
    emb_ids = artifacts / "embedding_movie_ids.npy"
    if emb_npy.exists() and emb_ids.exists():
        try:
            from ml_service.services.content_service import EmbeddingContentIndex
            embedding_index = EmbeddingContentIndex.load(artifacts, encoder)
            logger.info("Loaded Embedding index: %d movies", len(embedding_index))
        except Exception as e:
            logger.warning("Could not load Embedding index: %s", e)

    await _warmup_encoder_with_retry(
        encoder,
        retries=int(getattr(settings, "warmup_retries", 3)),
        timeout_sec=float(getattr(settings, "warmup_timeout_seconds", 30.0)),
    )

    collab_model = None
    model_version: Optional[str] = None
    svd_files = sorted(glob.glob(str(artifacts / "svd*.npz")))
    if svd_files:
        latest = svd_files[-1]
        try:
            from ml_service.services.collab_service import FactorModel
            collab_model = FactorModel.load(latest)
            model_version = collab_model.version
            logger.info(
                "Loaded SVD model: %s (%d users, %d items)",
                model_version,
                len(collab_model.user_ids),
                len(collab_model.item_ids),
            )
        except Exception as e:
            logger.warning("Could not load SVD model from %s: %s", latest, e)

    primary_content = tfidf_index or embedding_index
    secondary_embedding = embedding_index if tfidf_index is not None else None

    from ml_service.services.hybrid_service import HybridService
    hybrid_svc = (
        HybridService(
            content=primary_content,
            collab=collab_model,
            settings=settings,
            embedding_content=secondary_embedding,
        )
        if primary_content is not None
        else None
    )

    from ml_service.services.model_manager import ModelManager
    manager = ModelManager(settings=settings, hybrid_service=hybrid_svc)
    manager.init_version(model_version)

    if collab_model is None and settings.database_url:
        try:
            logger.info("No SVD model found in artifacts; triggering initial background SVD training...")
            manager.start_retrain()
        except Exception as e:
            logger.warning("Could not auto-start initial SVD training: %s", e)

    app.state.tfidf_index = tfidf_index
    app.state.embedding_index = embedding_index
    app.state.hybrid_service = hybrid_svc
    app.state.model_manager = manager

    is_ready = primary_content is not None
    app.state.ready_state = {"ready": is_ready, "model_version": model_version}
    logger.info("ml_service startup %s (artifacts: %s)", "READY" if is_ready else "LOADING", artifacts)

    yield

    manager.shutdown()
    logger.info("ml_service stopped.")


app = FastAPI(
    title="ML Service – Movie Recommendation",
    description="Hybrid Movie Recommendation Service (SVD Collaborative + MiniLM Semantic Embedding + TF-IDF).",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = getattr(
    settings,
    "cors_origins",
    ["http://localhost:8080", "http://localhost:5173", "http://localhost:3000"],
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Internal-Key", "X-Request-Id"],
)


@app.middleware("http")
async def correlation_and_timing_middleware(request: Request, call_next):
    req_id = request.headers.get("X-Request-Id") or str(uuid.uuid4())
    t0 = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    response.headers["X-Request-Id"] = req_id
    response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, (StarletteHTTPException, RequestValidationError)):
        raise exc
    logger.exception("Unhandled 500 error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error in ML Service.", "error": type(exc).__name__},
    )


from ml_service.routers import health, model, recommend, search, similarity  # noqa: E402

app.include_router(health.router)
app.include_router(similarity.router)
app.include_router(search.router)
app.include_router(recommend.router)
app.include_router(model.router)
