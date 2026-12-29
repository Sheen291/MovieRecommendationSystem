# Movie Rec — Hybrid Movie Recommendation System

A 3-tier hybrid movie recommendation platform combining Collaborative Filtering (**Biased SVD + Online Ridge Folding-in**), Deep Semantic Embeddings (**Sentence-Transformers `all-MiniLM-L6-v2`**), Lexical Indexing (**TF-IDF**), **Rocchio What-If Feedback**, **Maximal Marginal Relevance (MMR)** diversity re-ranking, and a multi-turn **AI Movie Concierge**.

---

## System Architecture

```text
MovieRecommendationSystem/
├── frontend/          # React 18 + TypeScript + Vite + Tailwind CSS + React Query (Port 5173)
├── backend/           # Java 17 + Spring Boot 3.3.5 + MySQL 8 + Caffeine Cache + SSE (Port 8081)
├── ml_service/        # Python 3.11 + FastAPI In-Memory Inference Engine (Port 8000)
│   ├── routers/       # /health, /metrics, /recommend, /similar, /search/semantic, /model
│   ├── services/      # content_service.py, collab_service.py, hybrid_service.py, model_manager.py
│   ├── scripts/       # build_artifacts.py, benchmark_ann.py
│   ├── tests/         # Unit & router integration tests (pytest)
│   └── benchmark_tier1.py
├── Dockerfile         # Multi-stage build for ml_service
├── docker-compose.yml # Full-stack orchestration (MySQL 8 + ML Service + Backend + Frontend)
└── .env.example       # Environment configuration template
```

### Core Capabilities
- **Dynamic Hybrid Ranking**: Smoothly blends Content-Based profiles (`all-MiniLM-L6-v2` + `TF-IDF`) with Collaborative Filtering (`Biased SVD`) via dynamic $\alpha = \min(1.0, n / N_0)$ and online Ridge folding-in for newly rated users before retraining.
- **Interactive Hybrid Lab**: Real-time custom $\alpha$ control, Rocchio positive/negative What-If spotlighting, and MMR discovery slider with live Intra-List Diversity (`ILD %`).
- **Hybrid Plot & Mood Search**: Combines `0.50 MiniLM + 0.50 TF-IDF` similarity for natural-language plot queries, plus an optional Gemini 2.5 Flash multi-turn conversational concierge with automatic offline fallback.
- **Production Resilience**: Atomic circuit breaker between Spring Boot and FastAPI, zero-downtime background SVD retraining in an isolated worker process, Caffeine prefix cache eviction, and Server-Sent Events (SSE) for live rating updates.

---

## Prerequisites

- **MySQL 8.0+** (with database `movie_recsys` populated)
- **Python 3.11+**
- **Java 17+** & **Maven 3.9+**
- **Node.js 20+** & **npm**

---

## Quick Start (Local Development)

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root and fill in your local MySQL credentials (and optional SMTP / Gemini keys):

```bash
cp .env.example .env
```

*(Both Spring Boot and `ml_service` automatically load `.env` from the project root.)*

### 2. Build & Start ML Service (`Port 8000`)

```bash
python -m venv venv
# Windows:
.\venv\Scripts\pip install -r ml_service/requirements.txt
# Build TF-IDF, MiniLM embeddings, and initial SVD artifacts into ./artifacts:
.\venv\Scripts\python -m ml_service.scripts.build_artifacts
# Start FastAPI inference engine:
.\venv\Scripts\python -m uvicorn ml_service.main:app --host 0.0.0.0 --port 8000
```

### 3. Start Spring Boot Backend (`Port 8081`)

```bash
cd backend
mvn spring-boot:run
```

- Swagger UI: `http://localhost:8081/swagger-ui.html`

### 4. Start React Frontend (`Port 5173`)

```bash
cd frontend
npm install
npm run dev
```

- Web UI: `http://localhost:5173`

---

## Running with Docker Compose

Ensure `.env` is configured in the project root, then run:

```bash
docker compose up --build -d
```

---

## Testing & Offline Evaluation

```bash
# 1. ML Service unit & router tests
pytest -q

# 2. Tier-1 offline benchmark (RMSE/MAE, Top-10 Ranking, Cold-Start Folding-in, Search Weight Sweep)
python ml_service/benchmark_tier1.py

# 3. Backend unit tests
cd backend && mvn test

# 4. Frontend TypeScript & production bundle check
cd frontend && npm run build
```
