from __future__ import annotations

import hmac

from fastapi import HTTPException, Request

from ml_service.config import settings


def _check_key(request: Request, *, force: bool = False) -> None:
    """Validate X-Internal-Key via constant-time comparison; skipped in dev when key is unset."""
    key = settings.internal_api_key
    if not key:
        return

    provided = request.headers.get("X-Internal-Key", "")
    is_valid = bool(provided) and hmac.compare_digest(
        provided.encode("utf-8"),
        key.encode("utf-8"),
    )
    if not is_valid:
        raise HTTPException(status_code=401, detail="Thiếu hoặc sai X-Internal-Key.")


def require_internal_key(request: Request) -> None:
    _check_key(request, force=False)