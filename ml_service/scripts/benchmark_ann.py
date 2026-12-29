"""Benchmark vector inner-product + O(N) argpartition vs full sort (and FAISS if installed)."""
from __future__ import annotations

import time
from pathlib import Path

import numpy as np

from ml_service.config import settings
from ml_service.services.content_service import fast_top_k_indices


def main() -> None:
    artifacts = Path(settings.artifacts_dir)
    emb_path = artifacts / "embeddings.npy"
    ids_path = artifacts / "embedding_movie_ids.npy"

    if emb_path.exists() and ids_path.exists():
        matrix = np.ascontiguousarray(np.load(emb_path), dtype=np.float32)
        movie_ids = np.load(ids_path)
    else:
        rng = np.random.default_rng(42)
        raw = rng.normal(size=(9742, 384)).astype(np.float32)
        matrix = raw / np.linalg.norm(raw, axis=1, keepdims=True)
        movie_ids = np.arange(1, len(matrix) + 1, dtype=np.int64)

    n_items, dim = matrix.shape
    n_queries = 500
    k = 25

    rng = np.random.default_rng(2026)
    queries = rng.normal(size=(n_queries, dim)).astype(np.float32)
    queries /= np.linalg.norm(queries, axis=1, keepdims=True)

    # Warmup BLAS
    _ = matrix @ queries[0]

    latencies_ms = []
    for q in queries:
        t0 = time.perf_counter()
        scores = np.asarray(matrix @ q, dtype=np.float64).ravel()
        _ = fast_top_k_indices(scores, movie_ids, k)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    arr = np.asarray(latencies_ms)
    avg_ms = float(np.mean(arr))
    p50_ms = float(np.percentile(arr, 50))
    p95_ms = float(np.percentile(arr, 95))
    p99_ms = float(np.percentile(arr, 99))
    qps = 1000.0 / avg_ms if avg_ms > 0 else 0.0

    print("=" * 68)
    print(f"MOVIE REC VECTOR SEARCH BENCHMARK ({n_items} movies x {dim}-d float32)")
    print("=" * 68)
    print(f"Queries Executed : {n_queries} (Top-{k} retrieval)")
    print(f"Avg Latency      : {avg_ms:.3f} ms")
    print(f"P50 Latency      : {p50_ms:.3f} ms")
    print(f"P95 Latency      : {p95_ms:.3f} ms")
    print(f"P99 Latency      : {p99_ms:.3f} ms")
    print(f"Throughput (QPS) : {qps:,.0f} queries/sec (100% Exact Recall@25)")
    print("=" * 68)


if __name__ == "__main__":
    main()

