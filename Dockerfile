# syntax=docker/dockerfile:1

FROM python:3.11-slim AS builder

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/opt/hf_cache

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

RUN pip install --no-cache-dir --upgrade pip setuptools wheel "cython<3.1" "numpy>=1.26.0,<2.0.0"

RUN pip install --no-cache-dir \
    "torch>=2.6.0" \
    --index-url https://download.pytorch.org/whl/cpu


COPY ml_service/requirements.txt requirements.txt
RUN pip install --no-cache-dir --no-build-isolation -r requirements.txt

ARG EMBEDDING_MODEL="sentence-transformers/all-MiniLM-L6-v2"
RUN python -c "import torch, numpy; print(' Torch:', torch.__version__, '| NumPy:', numpy.__version__); from sentence_transformers import SentenceTransformer; SentenceTransformer('${EMBEDDING_MODEL}')"



FROM python:3.11-slim AS runtime

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    HF_HOME=/opt/hf_cache

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder /opt/hf_cache /opt/hf_cache

COPY ml_service/ ./ml_service/

RUN useradd --create-home --shell /bin/bash appuser \
    && mkdir -p /app/artifacts \
    && chown -R appuser:appuser /app /opt/hf_cache

USER appuser

EXPOSE 8000

CMD ["uvicorn", "ml_service.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]