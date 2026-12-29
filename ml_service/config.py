from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, model_validator

try:
    from pydantic_settings import BaseSettings as _PydanticBaseSettings
    from pydantic_settings import SettingsConfigDict

    _HAS_PYDANTIC_SETTINGS = True
except ImportError:
    _PydanticBaseSettings = BaseModel  # type: ignore[misc,assignment]
    _HAS_PYDANTIC_SETTINGS = False


def _read_dotenv(dotenv_path: str | Path = ".env") -> dict[str, str]:
    """Bộ đọc file .env dự phòng khi môi trường chưa cài đặt gói pydantic-settings."""
    root_dir = Path(__file__).resolve().parent.parent
    pkg_dir = Path(__file__).resolve().parent
    candidates = (
        [root_dir / ".env", pkg_dir / ".env", Path(".env")]
        if str(dotenv_path) == ".env"
        else [Path(dotenv_path)]
    )
    env_vars: dict[str, str] = {}
    seen: set[Path] = set()
    for candidate in candidates:
        resolved = candidate.resolve()
        if resolved in seen or not candidate.is_file():
            continue
        seen.add(resolved)
        for raw_line in candidate.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env_vars[k.strip()] = v.strip().strip("'").strip('"')
    return env_vars


_ENV_MAP: dict[str, tuple[str, ...]] = {
    "n0": ("HYBRID_N0", "N0"),
    "like_threshold": ("LIKE_THRESHOLD",),
    "rating_min": ("RATING_MIN",),
    "rating_max": ("RATING_MAX",),
    "score_normalization": ("SCORE_NORMALIZATION",),
    "default_limit": ("DEFAULT_LIMIT",),
    "artifacts_dir": ("ARTIFACTS_DIR",),
    "embedding_model_name": ("EMBEDDING_MODEL", "EMBEDDING_MODEL_NAME"),
    "internal_api_key": ("INTERNAL_API_KEY",),
    "database_url": ("DATABASE_URL",),
    "warmup_timeout_seconds": ("WARMUP_TIMEOUT_SECONDS",),
    "warmup_retries": ("WARMUP_RETRIES",),
    "recommend_rate_limit": ("RECOMMEND_RATE_LIMIT",),
    "recommend_rate_window_seconds": ("RECOMMEND_RATE_WINDOW_SECONDS",),
    "retrain_cooldown_seconds": ("RETRAIN_COOLDOWN_SECONDS",),
    "retrain_timeout_seconds": ("RETRAIN_TIMEOUT_SECONDS",),
    "max_kept_models": ("MAX_KEPT_MODELS",),
    "db_connect_timeout": ("DB_CONNECT_TIMEOUT",),
    "db_read_timeout": ("DB_READ_TIMEOUT",),
    "db_write_timeout": ("DB_WRITE_TIMEOUT",),
    "db_pool_timeout": ("DB_POOL_TIMEOUT",),
}


class Settings(_PydanticBaseSettings):
    if _HAS_PYDANTIC_SETTINGS:
        model_config = SettingsConfigDict(
            env_file=(str(Path(__file__).resolve().parent.parent / ".env"), ".env"),
            env_file_encoding="utf-8",
            extra="ignore",
            populate_by_name=True,
            validate_assignment=True,
        )
    else:
        model_config = ConfigDict(
            extra="ignore",
            populate_by_name=True,
            validate_assignment=True,
        )

    # N0: số đánh giá để tin hoàn toàn vào CF.
    n0: int = Field(
        default=20,
        gt=0,
        validation_alias=AliasChoices("n0", "HYBRID_N0", "N0"),
    )
    # Phim được coi là "người dùng thích" nếu điểm >= ngưỡng này.
    like_threshold: float = Field(
        default=4.0,
        ge=0.5,
        le=5.0,
        validation_alias=AliasChoices("like_threshold", "LIKE_THRESHOLD"),
    )
    rating_min: float = Field(
        default=0.5,
        ge=0.0,
        validation_alias=AliasChoices("rating_min", "RATING_MIN"),
    )
    rating_max: float = Field(
        default=5.0,
        gt=0.0,
        validation_alias=AliasChoices("rating_max", "RATING_MAX"),
    )
    # "rating_range": CF~ = (r - rmin)/(rmax - rmin), CB giữ nguyên cosine.
    # "minmax": min-max cả CF lẫn CB trên tập ứng viên.
    score_normalization: Literal["rating_range", "minmax"] = Field(
        default="rating_range",
        validation_alias=AliasChoices("score_normalization", "SCORE_NORMALIZATION"),
    )
    default_limit: int = Field(
        default=20,
        ge=1,
        le=100,
        validation_alias=AliasChoices("default_limit", "DEFAULT_LIMIT"),
    )

    artifacts_dir: str = Field(
        default="artifacts",
        validation_alias=AliasChoices("artifacts_dir", "ARTIFACTS_DIR"),
    )
    embedding_model_name: str = Field(
        default="sentence-transformers/all-MiniLM-L6-v2",
        validation_alias=AliasChoices("embedding_model_name", "EMBEDDING_MODEL", "EMBEDDING_MODEL_NAME"),
    )

    internal_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("internal_api_key", "INTERNAL_API_KEY"),
    )
    database_url: str = Field(
        default="",
        validation_alias=AliasChoices("database_url", "DATABASE_URL"),
    )

    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:8080",
            "http://localhost:5173",
            "http://localhost:3000",
        ]
    )
    warmup_timeout_seconds: float = Field(default=30.0, gt=0.0)
    warmup_retries: int = Field(default=3, ge=1)
    recommend_rate_limit: int = Field(default=120, ge=0)
    recommend_rate_window_seconds: float = Field(default=60.0, gt=0.0)
    retrain_cooldown_seconds: float = Field(default=60.0, ge=0.0)
    retrain_timeout_seconds: float = Field(default=300.0, gt=0.0)
    max_kept_models: int = Field(default=3, ge=1)
    db_connect_timeout: int = Field(default=10, gt=0)
    db_read_timeout: int = Field(default=60, gt=0)
    db_write_timeout: int = Field(default=60, gt=0)
    db_pool_timeout: int = Field(default=15, gt=0)

    @model_validator(mode="before")
    @classmethod
    def _inject_env_and_dotenv(cls, values: Any) -> Any:
        """Đảm bảo đọc biến môi trường và file .env kể cả khi khởi tạo trực tiếp hoặc thiếu pydantic-settings."""
        if not isinstance(values, dict):
            return values
        dotenv_vals = _read_dotenv(".env")
        for field_name, env_keys in _ENV_MAP.items():
            if field_name in values:
                continue
            for env_key in env_keys:
                if env_key in values:
                    break
                if env_key in os.environ:
                    values[field_name] = os.environ[env_key]
                    break
                if env_key in dotenv_vals:
                    values[field_name] = dotenv_vals[env_key]
                    break
        return values

    @model_validator(mode="after")
    def _validate_rating_bounds(self) -> "Settings":
        if self.rating_min >= self.rating_max:
            raise ValueError(f"rating_min ({self.rating_min}) phải nhỏ hơn rating_max ({self.rating_max})")
        return self

    def override(self, **kwargs: Any) -> "Settings":
        return self.model_copy(update=kwargs, deep=True)


def load_settings(**overrides: Any) -> Settings:
    return Settings(**overrides)


settings = load_settings()