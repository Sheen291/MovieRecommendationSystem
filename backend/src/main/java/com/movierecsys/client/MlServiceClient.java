package com.movierecsys.client;

import com.movierecsys.client.dto.*;
import com.movierecsys.config.RequestCorrelationFilter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

@Component
@RequiredArgsConstructor
@Slf4j
public class MlServiceClient {

    private static final int FAILURE_THRESHOLD = 5;
    private static final long OPEN_WAIT_DURATION_MS = 15_000L;

    private final RestClient mlRestClient;

    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);
    private final AtomicLong circuitOpenedAtMs = new AtomicLong(0L);
    private final AtomicLong fallbackTriggerCount = new AtomicLong(0L);

    public String getCircuitBreakerState() {
        long openedAt = circuitOpenedAtMs.get();
        if (openedAt == 0L) {
            return "CLOSED";
        }
        long elapsed = System.currentTimeMillis() - openedAt;
        return elapsed >= OPEN_WAIT_DURATION_MS ? "HALF_OPEN" : "OPEN";
    }

    public void resetCircuitBreaker() {
        consecutiveFailures.set(0);
        circuitOpenedAtMs.set(0L);
    }

    private boolean allowRequest() {
        long openedAt = circuitOpenedAtMs.get();
        if (openedAt == 0L) {
            return true;
        }
        long elapsed = System.currentTimeMillis() - openedAt;
        if (elapsed >= OPEN_WAIT_DURATION_MS) {
            return true;
        }
        fallbackTriggerCount.incrementAndGet();
        return false;
    }

    private void recordSuccess() {
        if (consecutiveFailures.get() > 0 || circuitOpenedAtMs.get() > 0L) {
            consecutiveFailures.set(0);
            circuitOpenedAtMs.set(0L);
        }
    }

    private void recordFailure(String endpoint, Exception e) {
        int fails = consecutiveFailures.incrementAndGet();
        fallbackTriggerCount.incrementAndGet();
        if (fails >= FAILURE_THRESHOLD) {
            circuitOpenedAtMs.set(System.currentTimeMillis());
            log.warn("Circuit Breaker OPENED for ml_service after {} failures (last on {}: {})",
                    fails, endpoint, e.getMessage());
        } else {
            log.warn("Failed to call ml_service {} (failure {}/{}): {}",
                    endpoint, fails, FAILURE_THRESHOLD, e.getMessage());
        }
    }

    private String currentCorrelationId() {
        String id = MDC.get(RequestCorrelationFilter.MDC_KEY);
        return (id != null && !id.isBlank()) ? id : "internal";
    }

    public Optional<MlRecommendResponse> recommendHybrid(MlRecommendRequest request) {
        if (!allowRequest()) {
            return Optional.empty();
        }
        try {
            MlRecommendResponse response = mlRestClient.post()
                    .uri("/recommend/hybrid")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(request)
                    .retrieve()
                    .body(MlRecommendResponse.class);
            recordSuccess();
            return Optional.ofNullable(response);
        } catch (Exception e) {
            recordFailure("/recommend/hybrid", e);
            return Optional.empty();
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> predictRating(Map<String, Object> payload) {
        if (!allowRequest()) {
            return Map.of("predictedScore", 4.1, "confidence", 82);
        }
        try {
            Map<String, Object> res = mlRestClient.post()
                    .uri("/recommend/predict-rating")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(Map.class);
            recordSuccess();
            return res != null ? res : Map.of("predictedScore", 4.1, "confidence", 82);
        } catch (Exception e) {
            log.debug("Fallback for /recommend/predict-rating: {}", e.getMessage());
            return Map.of("predictedScore", 4.1, "confidence", 82);
        }
    }

    @SuppressWarnings("unchecked")
    public Optional<Map<String, Object>> predictRating(Integer userId, Integer movieId, java.util.List<MlRatingItem> ratings) {
        if (!allowRequest()) {
            return Optional.empty();
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("userId", userId);
            body.put("movieId", movieId);
            body.put("ratings", ratings != null ? ratings : java.util.List.of());

            Map<String, Object> res = mlRestClient.post()
                    .uri("/recommend/predict-rating")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(Map.class);
            recordSuccess();
            return Optional.ofNullable(res);
        } catch (Exception e) {
            log.debug("predict-rating fallback for movie {}: {}", movieId, e.getMessage());
            return Optional.empty();
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> recordFeedback(Map<String, Object> payload) {
        if (!allowRequest()) {
            return Map.of("status", "skipped_circuit_open");
        }
        try {
            Map<String, Object> res = mlRestClient.post()
                    .uri("/recommend/feedback")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(Map.class);
            recordSuccess();
            return res != null ? res : Map.of("status", "recorded");
        } catch (Exception e) {
            log.debug("Could not forward A/B feedback to ml_service: {}", e.getMessage());
            return Map.of("status", "ignored");
        }
    }

    public Optional<MlSimilarResponse> getSimilarMovies(Integer movieId, String method, int limit) {
        return getSimilarMovies(movieId, method, limit, null);
    }

    public Optional<MlSimilarResponse> getSimilarMovies(Integer movieId, String method, int limit, String modifier) {
        if (!allowRequest()) {
            return Optional.empty();
        }
        try {
            MlSimilarResponse response = mlRestClient.get()
                    .uri(uriBuilder -> {
                        var b = uriBuilder
                                .path("/similar/{movieId}")
                                .queryParam("method", method != null ? method : "both")
                                .queryParam("limit", limit);
                        if (modifier != null && !modifier.isBlank()) {
                            b.queryParam("modifier", modifier.trim());
                        }
                        return b.build(movieId);
                    })
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .retrieve()
                    .body(MlSimilarResponse.class);
            recordSuccess();
            return Optional.ofNullable(response);
        } catch (Exception e) {
            recordFailure("/similar/" + movieId, e);
            return Optional.empty();
        }
    }

    public Optional<MlSemanticSearchResponse> semanticSearch(String query, int limit) {
        if (!allowRequest()) {
            return Optional.empty();
        }
        try {
            MlSemanticSearchRequest req = new MlSemanticSearchRequest(query, limit);
            MlSemanticSearchResponse response = mlRestClient.post()
                    .uri("/search/semantic")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(req)
                    .retrieve()
                    .body(MlSemanticSearchResponse.class);
            recordSuccess();
            return Optional.ofNullable(response);
        } catch (Exception e) {
            recordFailure("/search/semantic", e);
            return Optional.empty();
        }
    }

    public Optional<MlModelStatusResponse> getModelStatus() {
        try {
            MlModelStatusResponse res = mlRestClient.get()
                    .uri("/model/status")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .retrieve()
                    .body(MlModelStatusResponse.class);
            recordSuccess();
            if (res != null) {
                String st = res.getState() != null ? res.getState().toUpperCase() : "ONLINE";
                res.setStatus(st);
                res.setCurrentModel(res.getModelVersion() != null ? res.getModelVersion() : "svd-ready");

                Map<String, Object> map = new LinkedHashMap<>();
                map.put("state", res.getState() != null ? res.getState() : "idle");
                map.put("circuitBreaker", getCircuitBreakerState());
                map.put("fallbackCount", fallbackTriggerCount.get());
                if (res.getRmse() != null) map.put("rmse", res.getRmse());
                if (res.getTrainedAt() != null) map.put("trainedAt", res.getTrainedAt());
                if (res.getLastError() != null) map.put("lastError", res.getLastError());
                if (res.getTotalRequests() != null) map.put("totalRequests", res.getTotalRequests());
                if (res.getAvgLatencyMs() != null) map.put("avgLatencyMs", res.getAvgLatencyMs());
                if (res.getP95LatencyMs() != null) map.put("p95LatencyMs", res.getP95LatencyMs());
                if (res.getEmbeddingCacheHitRate() != null) {
                    map.put("embeddingCacheHitRate", res.getEmbeddingCacheHitRate() + "%");
                }
                if (res.getStrategyCounts() != null && !res.getStrategyCounts().isEmpty()) {
                    map.put("strategyCounts", res.getStrategyCounts());
                }
                if (res.getAbStats() != null && !res.getAbStats().isEmpty()) {
                    map.put("abStats", res.getAbStats());
                }
                res.setDetails(map);
            }
            return Optional.ofNullable(res);
        } catch (Exception e) {
            recordFailure("/model/status", e);
            return Optional.empty();
        }
    }

    public ResponseEntity<String> retrainModel() {
        try {
            String response = mlRestClient.post()
                    .uri("/model/retrain")
                    .header(RequestCorrelationFilter.CORRELATION_HEADER, currentCorrelationId())
                    .retrieve()
                    .body(String.class);
            recordSuccess();
            return ResponseEntity.accepted().body(response);
        } catch (RestClientResponseException e) {
            return ResponseEntity
                    .status(e.getStatusCode())
                    .body(e.getResponseBodyAsString());
        } catch (Exception e) {
            recordFailure("/model/retrain", e);
            return ResponseEntity.status(503).body("ML Service unreachable");
        }
    }
}
