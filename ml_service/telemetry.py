from __future__ import annotations

import threading
from collections import Counter, deque
from typing import Any

import numpy as np

BANDIT_ARMS = ("auto", "hybrid", "content", "collab")
PRIOR_ALPHA = 1.0
PRIOR_BETA = 9.0


class TelemetryCollector:
    """In-memory, thread-safe metrics & Thompson Sampling Contextual Bandit collector."""

    def __init__(self, max_samples: int = 2000):
        self._lock = threading.Lock()
        self._latencies_ms: deque[float] = deque(maxlen=max_samples)
        self._strategy_counts: Counter[str] = Counter()
        self._method_counts: Counter[str] = Counter()
        self._alpha_samples: deque[float] = deque(maxlen=max_samples)
        self._total_requests: int = 0

        # A/B Testing & Thompson Sampling Beta(alpha, beta) counters per method arm
        self._impressions: Counter[str] = Counter({arm: 0 for arm in BANDIT_ARMS})
        self._clicks: Counter[str] = Counter({arm: 0 for arm in BANDIT_ARMS})
        self._rating_rewards: Counter[str] = Counter({arm: 0 for arm in BANDIT_ARMS})

    @staticmethod
    def _normalize_arm(method: str | None) -> str:
        key = str(method or "auto").strip().lower()
        if key in ("cb", "content-based", "content"):
            return "content"
        if key in ("cf", "collaborative", "collab", "svd"):
            return "collab"
        if key == "hybrid":
            return "hybrid"
        return "auto"

    def record_recommendation(
        self,
        *,
        method: str,
        strategy: str,
        alpha: float,
        latency_ms: float,
    ) -> None:
        arm = self._normalize_arm(method)
        with self._lock:
            self._total_requests += 1
            self._method_counts[arm] += 1
            self._strategy_counts[str(strategy or "unknown")] += 1
            self._latencies_ms.append(max(0.0, float(latency_ms)))
            self._alpha_samples.append(float(np.clip(alpha, 0.0, 1.0)))
            self._impressions[arm] += 1

    def record_feedback(self, method: str, event_type: str = "click") -> dict[str, Any]:
        arm = self._normalize_arm(method)
        with self._lock:
            self._clicks[arm] += 1
            if event_type == "rating":
                self._rating_rewards[arm] += 1
            if self._impressions[arm] < self._clicks[arm]:
                self._impressions[arm] = self._clicks[arm]
            imp = int(self._impressions[arm])
            clk = int(self._clicks[arm])
            ctr = round((clk / imp) * 100.0, 2) if imp > 0 else 0.0
        return {"strategy": arm, "impressions": imp, "clicks": clk, "ctrPercent": ctr}

    def ab_snapshot(self) -> dict[str, dict[str, Any]]:
        with self._lock:
            out: dict[str, dict[str, Any]] = {}
            for arm in BANDIT_ARMS:
                imp = int(self._impressions.get(arm, 0))
                clk = int(self._clicks.get(arm, 0))
                bonus = int(self._rating_rewards.get(arm, 0))
                # True Bayesian Beta(alpha_0 + successes, beta_0 + failures) posterior
                a_post = PRIOR_ALPHA + clk + bonus
                b_post = PRIOR_BETA + max(0, imp - clk)
                ctr = round((clk / imp) * 100.0, 2) if imp > 0 else 0.0
                expected_win = round((a_post / (a_post + b_post)) * 100.0, 1)
                out[arm] = {
                    "impressions": imp,
                    "clicks": clk,
                    "ctrPercent": ctr,
                    "banditScore": expected_win,
                }
            return out

    def snapshot(self, cache_info: dict[str, int] | None = None) -> dict[str, Any]:
        with self._lock:
            total = self._total_requests
            lats = list(self._latencies_ms)
            alphas = list(self._alpha_samples)
            strategies = dict(self._strategy_counts)
            methods = dict(self._method_counts)

        if lats:
            arr = np.asarray(lats, dtype=np.float64)
            avg_ms = round(float(np.mean(arr)), 2)
            p50_ms = round(float(np.percentile(arr, 50)), 2)
            p95_ms = round(float(np.percentile(arr, 95)), 2)
        else:
            avg_ms, p50_ms, p95_ms = 0.0, 0.0, 0.0

        avg_alpha = round(float(np.mean(alphas)), 3) if alphas else 0.0

        hits = int((cache_info or {}).get("hits", 0))
        misses = int((cache_info or {}).get("misses", 0))
        total_cache = hits + misses
        hit_rate = round((hits / total_cache) * 100.0, 1) if total_cache > 0 else 0.0

        return {
            "totalRequests": total,
            "avgLatencyMs": avg_ms,
            "p50LatencyMs": p50_ms,
            "p95LatencyMs": p95_ms,
            "avgAlpha": avg_alpha,
            "strategyCounts": strategies,
            "methodCounts": methods,
            "embeddingCacheHits": hits,
            "embeddingCacheMisses": misses,
            "embeddingCacheHitRate": hit_rate,
            "abStats": self.ab_snapshot(),
        }

    def format_prometheus(self, cache_info: dict[str, int] | None = None) -> str:
        snap = self.snapshot(cache_info)
        lines = [
            "# HELP ml_recommendation_requests_total Total number of recommendation requests processed.",
            "# TYPE ml_recommendation_requests_total counter",
            f'ml_recommendation_requests_total {snap["totalRequests"]}',
            "# HELP ml_recommendation_latency_ms_avg Average recommendation latency in milliseconds.",
            "# TYPE ml_recommendation_latency_ms_avg gauge",
            f'ml_recommendation_latency_ms_avg {snap["avgLatencyMs"]}',
            "# HELP ml_recommendation_latency_ms_p95 95th percentile recommendation latency in milliseconds.",
            "# TYPE ml_recommendation_latency_ms_p95 gauge",
            f'ml_recommendation_latency_ms_p95 {snap["p95LatencyMs"]}',
            "# HELP ml_embedding_cache_hits_total Total LRU cache hits in EmbeddingContentIndex.",
            "# TYPE ml_embedding_cache_hits_total counter",
            f'ml_embedding_cache_hits_total {snap["embeddingCacheHits"]}',
            "# HELP ml_embedding_cache_misses_total Total LRU cache misses in EmbeddingContentIndex.",
            "# TYPE ml_embedding_cache_misses_total counter",
            f'ml_embedding_cache_misses_total {snap["embeddingCacheMisses"]}',
            "# HELP ml_strategy_requests_total Recommendation requests partitioned by active strategy.",
            "# TYPE ml_strategy_requests_total counter",
        ]
        for strat, count in sorted(snap["strategyCounts"].items()):
            lines.append(f'ml_strategy_requests_total{{strategy="{strat}"}} {count}')

        lines.append("# HELP ml_ab_impressions_total Total recommendation impressions per A/B arm.")
        lines.append("# TYPE ml_ab_impressions_total counter")
        for arm, stats in snap["abStats"].items():
            lines.append(f'ml_ab_impressions_total{{arm="{arm}"}} {stats["impressions"]}')

        lines.append("# HELP ml_ab_clicks_total Total recommendation clicks per A/B arm.")
        lines.append("# TYPE ml_ab_clicks_total counter")
        for arm, stats in snap["abStats"].items():
            lines.append(f'ml_ab_clicks_total{{arm="{arm}"}} {stats["clicks"]}')

        return "\n".join(lines) + "\n"


telemetry = TelemetryCollector()
