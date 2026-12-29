from __future__ import annotations

import logging
import math
import threading
from concurrent.futures import CancelledError, Future, ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from ml_service.config import Settings

logger = logging.getLogger(__name__)


def _train_worker(database_url: str, artifacts_dir: str, version: str) -> dict:
    """Chạy trong subprocess riêng: đọc theo từng chunk (stream) với kiểu int32/float32 tiết kiệm 60% RAM."""
    import numpy as np
    import pandas as pd
    from sqlalchemy import create_engine, text

    from ml_service.services.collab_service import train

    connect_args = (
        {"connect_timeout": 10, "read_timeout": 120, "write_timeout": 120}
        if not database_url.startswith("sqlite")
        else {}
    )
    engine = create_engine(database_url, pool_pre_ping=True, connect_args=connect_args)
    chunks: list[pd.DataFrame] = []
    try:
        with engine.connect() as conn:
            result_proxy = conn.execution_options(stream_results=True).execute(
                text("SELECT user_id AS userId, movie_id AS movieId, score AS rating FROM ratings")
            )
            while True:
                batch = result_proxy.fetchmany(50000)
                if not batch:
                    break
                df_chunk = pd.DataFrame(batch, columns=["userId", "movieId", "rating"])
                df_chunk["userId"] = df_chunk["userId"].astype(np.int32)
                df_chunk["movieId"] = df_chunk["movieId"].astype(np.int32)
                df_chunk["rating"] = df_chunk["rating"].astype(np.float32)
                chunks.append(df_chunk)
    finally:
        engine.dispose()

    if not chunks:
        raise ValueError("Bảng ratings rỗng, không thể huấn luyện SVD.")

    ratings = pd.concat(chunks, ignore_index=True)
    del chunks

    rng = np.random.default_rng(seed=42)
    idx = rng.permutation(len(ratings))
    split = max(1, len(ratings) // 10)
    holdout = ratings.iloc[idx[:split]].copy()
    trainset = ratings.iloc[idx[split:]].copy()

    # Với tập dữ liệu lớn (> 250.000 ratings), ưu tiên dùng Vectorized ALS (numpy) để tránh nghẽn GIL/timeout
    chosen_backend = "numpy" if len(trainset) > 250_000 else "auto"
    model = train(trainset, version=version, backend=chosen_backend)

    rmse_val: Optional[float] = float(model.rmse(holdout))
    if rmse_val is not None and (math.isnan(rmse_val) or math.isinf(rmse_val)):
        rmse_val = None

    out_path = Path(artifacts_dir) / f"{version}.npz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    saved_path = model.save(out_path)

    return {"version": version, "rmse": rmse_val, "path": str(saved_path)}


class ModelManager:
    def __init__(self, settings: Settings, hybrid_service=None):
        self._settings = settings
        self._hybrid_service = hybrid_service
        self._executor = ProcessPoolExecutor(max_workers=1)
        self._future: Optional[Future] = None
        self._timeout_timer: Optional[threading.Timer] = None
        self._lock = threading.Lock()
        self._shutting_down = False

        self._train_timeout_sec = float(getattr(settings, "retrain_timeout_seconds", 300.0))
        self._max_kept_models = max(1, int(getattr(settings, "max_kept_models", 3)))

        self._state: str = "idle"
        self._model_version: Optional[str] = None
        self._trained_at: Optional[str] = None
        self._rmse: Optional[float] = None

    def set_hybrid_service(self, svc) -> None:
        with self._lock:
            self._hybrid_service = svc

    def init_version(self, version: Optional[str]) -> None:
        with self._lock:
            self._model_version = version

    @property
    def current_version(self) -> Optional[str]:
        with self._lock:
            return self._model_version

    def get_status(self) -> dict:
        with self._lock:
            return {
                "state": self._state,
                "modelVersion": self._model_version,
                "trainedAt": self._trained_at,
                "rmse": self._rmse,
            }

    def is_training(self) -> bool:
        with self._lock:
            return self._state == "training"

    def _cancel_timeout_timer_unlocked(self) -> None:
        if self._timeout_timer is not None:
            self._timeout_timer.cancel()
            self._timeout_timer = None

    def start_retrain(self) -> bool:
        with self._lock:
            if self._shutting_down:
                raise RuntimeError("ModelManager đang dừng hoạt động.")
            if self._state == "training":
                return False
            if not self._settings.database_url:
                raise RuntimeError("DATABASE_URL chưa cấu hình.")

            now_utc = datetime.now(timezone.utc)
            version = "svd-" + now_utc.strftime("%Y%m%d-%H%M%S-%f")[:22]
            self._state = "training"

            try:
                future = self._executor.submit(
                    _train_worker,
                    self._settings.database_url,
                    str(self._settings.artifacts_dir),
                    version,
                )
            except Exception as e:
                self._state = "failed"
                logger.error("Không thể khởi tạo tiến trình retrain: %s", e)
                raise RuntimeError(f"Không thể khởi tạo tiến trình retrain: {e}") from e

            self._future = future
            self._cancel_timeout_timer_unlocked()
            if self._train_timeout_sec > 0:
                timer = threading.Timer(
                    self._train_timeout_sec,
                    self._on_timeout,
                    args=(future, version),
                )
                timer.daemon = True
                timer.start()
                self._timeout_timer = timer

        future.add_done_callback(self._on_done)
        return True

    def _on_timeout(self, timed_out_future: Future, version: str) -> None:
        try:
            with self._lock:
                if self._shutting_down or self._future is not timed_out_future or self._state != "training":
                    return
                logger.error(
                    "Tiến trình retrain (%s) vượt quá thời gian giới hạn (%.0fs). Đang hủy và khởi tạo lại pool…",
                    version,
                    self._train_timeout_sec,
                )
                self._state = "failed"
                self._future = None
                self._timeout_timer = None
                old_executor = self._executor
                self._executor = ProcessPoolExecutor(max_workers=1)

            timed_out_future.cancel()
            old_executor.shutdown(wait=False, cancel_futures=True)
        except BaseException as e:  # noqa: BLE001
            logger.error("Lỗi trong _on_timeout: %s", e, exc_info=True)

    def _cleanup_old_artifacts(self, keep_version: str) -> None:
        try:
            artifacts_dir = Path(self._settings.artifacts_dir)
            if not artifacts_dir.exists():
                return
            svd_files = sorted(
                artifacts_dir.glob("svd*.npz"),
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            if len(svd_files) <= self._max_kept_models:
                return

            keep_filename = f"{keep_version}.npz"
            for old_file in svd_files[self._max_kept_models :]:
                if old_file.name == keep_filename:
                    continue
                try:
                    old_file.unlink(missing_ok=True)
                    logger.info("Đã dọn dẹp artifact SVD cũ: %s", old_file.name)
                except OSError as e:
                    logger.warning("Không thể xóa file artifact cũ %s: %s", old_file, e)
        except Exception as e:
            logger.warning("Lỗi khi dọn dẹp các file artifact cũ: %s", e)

    def _on_done(self, future: Future) -> None:
        try:
            with self._lock:
                if self._shutting_down:
                    return
                if self._future is not None and self._future is not future:
                    return
                self._cancel_timeout_timer_unlocked()

            if future.cancelled():
                logger.warning("Tác vụ retrain đã bị hủy (cancelled).")
                with self._lock:
                    if self._state == "training":
                        self._state = "failed"
                return

            exc = future.exception()
            if exc is not None:
                logger.error("Retrain thất bại: %s", exc, exc_info=exc)
                with self._lock:
                    self._state = "failed"
                return

            result = future.result()
            version = result["version"]
            path = result["path"]
            rmse_val = result.get("rmse")

            from ml_service.services.collab_service import FactorModel

            new_model = FactorModel.load(path)
            with self._lock:
                if self._shutting_down:
                    return
                if self._hybrid_service is not None:
                    self._hybrid_service.set_collab(new_model)
                self._state = "idle"
                self._model_version = version
                self._trained_at = datetime.now(timezone.utc).isoformat()
                self._rmse = rmse_val

            logger.info(
                "Retrain thành công: %s, RMSE=%s",
                version,
                f"{rmse_val:.4f}" if rmse_val is not None else "N/A",
            )
            self._cleanup_old_artifacts(keep_version=version)

        except CancelledError:
            with self._lock:
                if self._state == "training":
                    self._state = "failed"
        except BaseException as e:  # noqa: BLE001
            logger.error("Lỗi không mong đợi trong callback _on_done: %s", e, exc_info=True)
            with self._lock:
                self._state = "failed"

    def shutdown(self) -> None:
        with self._lock:
            self._shutting_down = True
            self._cancel_timeout_timer_unlocked()
            future = self._future
        if future is not None:
            future.cancel()
        self._executor.shutdown(wait=False, cancel_futures=True)

