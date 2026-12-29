# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────────────────
# Stage 1: Builder – Cài đặt build tools, dependencies và tải sẵn model AI
# ─────────────────────────────────────────────────────────────────────────────
FROM python:3.11-slim AS builder

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/opt/hf_cache

WORKDIR /build

# Cài công cụ biên dịch C/C++ ở stage builder (để build scikit-surprise)
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Tạo môi trường ảo tách biệt tại /opt/venv
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# 1. Cài đặt nền tảng biên dịch và khóa cứng NumPy < 2.0 trước tiên
RUN pip install --no-cache-dir --upgrade pip setuptools wheel "cython<3.1" "numpy>=1.26.0,<2.0.0"

# 2. Cài đặt PyTorch CPU >= 2.6.0 từ kho CPU wheel chính thức (nhẹ, không dính CUDA)
RUN pip install --no-cache-dir \
    "torch>=2.6.0" \
    --index-url https://download.pytorch.org/whl/cpu

# 3. Cài đặt các thư viện còn lại trong requirements.txt
# Dùng --no-build-isolation để scikit-surprise biên dịch khớp với numpy<2.0 đã cài ở bước 1
COPY ml_service/requirements.txt requirements.txt
RUN pip install --no-cache-dir --no-build-isolation -r requirements.txt

# 4. Kiểm tra nhanh phiên bản torch & numpy và tải sẵn model all-MiniLM-L6-v2 vào /opt/hf_cache
ARG EMBEDDING_MODEL="sentence-transformers/all-MiniLM-L6-v2"
RUN python -c "import torch, numpy; print(' Torch:', torch.__version__, '| NumPy:', numpy.__version__); from sentence_transformers import SentenceTransformer; SentenceTransformer('${EMBEDDING_MODEL}')"


# ─────────────────────────────────────────────────────────────────────────────
# Stage 2: Runtime – Image chạy thực tế nhẹ, sạch, không chứa trình biên dịch
# ─────────────────────────────────────────────────────────────────────────────
FROM python:3.11-slim AS runtime

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    HF_HOME=/opt/hf_cache

WORKDIR /app

# Sao chép virtualenv và cache mô hình đã tải từ stage builder
COPY --from=builder /opt/venv /opt/venv
COPY --from=builder /opt/hf_cache /opt/hf_cache

# Sao chép mã nguồn của dịch vụ học máy
COPY ml_service/ ./ml_service/

# Tạo thư mục chứa artifacts và tài khoản chạy ứng dụng (non-root)
RUN useradd --create-home --shell /bin/bash appuser \
    && mkdir -p /app/artifacts \
    && chown -R appuser:appuser /app /opt/hf_cache

USER appuser

EXPOSE 8000

# Bắt buộc chạy 1 worker vì trạng thái mô hình nằm trong RAM
CMD ["uvicorn", "ml_service.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]