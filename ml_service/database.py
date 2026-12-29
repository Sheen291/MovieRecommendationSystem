"""Read-only SQLAlchemy Core connection used only at training/artifact build time (never on inference routes)."""
from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Generator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, Engine

from ml_service.config import settings

_engine: Engine | None = None

# Độ dài tối đa cho GROUP_CONCAT trong phiên làm việc (64 KB, tránh bị cắt ở mức mặc định 1024 byte)
GROUP_CONCAT_MAX_LEN = 65536


def _build_connect_args(db_url: str) -> dict[str, Any]:
    """Tạo cấu hình timeout cho PyMySQL (bỏ qua nếu dùng SQLite trong unit test)."""
    if db_url.startswith("sqlite"):
        return {"check_same_thread": False}

    connect_timeout = int(getattr(settings, "db_connect_timeout", 10))
    read_timeout = int(getattr(settings, "db_read_timeout", 60))
    write_timeout = int(getattr(settings, "db_write_timeout", 60))
    return {
        "connect_timeout": connect_timeout,
        "read_timeout": read_timeout,
        "write_timeout": write_timeout,
    }


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        if not settings.database_url:
            raise RuntimeError(
                "DATABASE_URL chưa được cấu hình. "
                "Thiết lập biến môi trường DATABASE_URL trước khi kết nối DB."
            )
        pool_timeout = int(getattr(settings, "db_pool_timeout", 15))
        _engine = create_engine(
            settings.database_url,
            pool_pre_ping=True,
            pool_recycle=3600,
            pool_timeout=pool_timeout,
            connect_args=_build_connect_args(settings.database_url),
            echo=False,
        )
    return _engine


@contextmanager
def get_connection() -> Generator[Connection, None, None]:
    engine = get_engine()
    with engine.connect() as conn:
        yield conn


def load_ratings_df():
    import pandas as pd

    with get_connection() as conn:
        rows = conn.execute(
            text("SELECT user_id AS userId, movie_id AS movieId, score AS rating FROM ratings")
        ).fetchall()
    return pd.DataFrame(rows, columns=["userId", "movieId", "rating"])


def load_movies_df():
    import pandas as pd

    sql = text("""
        SELECT
            m.id,
            m.title,
            COALESCE(GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR '|'), '') AS genres,
            COALESCE(m.overview, '') AS overview
        FROM movies m
        LEFT JOIN movie_genres mg ON mg.movie_id = m.id
        LEFT JOIN genres g        ON g.id = mg.genre_id
        GROUP BY m.id, m.title, m.overview
        ORDER BY m.id
    """)
    with get_connection() as conn:
        if conn.dialect.name in ("mysql", "mariadb"):
            conn.execute(text(f"SET SESSION group_concat_max_len = {int(GROUP_CONCAT_MAX_LEN)}"))
        rows = conn.execute(sql).fetchall()
    return pd.DataFrame(rows, columns=["id", "title", "genres", "overview"])