package com.movierecsys.client.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MlModelStatusResponse {
    private String state;
    private String modelVersion;
    private String trainedAt;
    private Double rmse;
    private String lastError;

    private Integer totalRequests;
    private Double avgLatencyMs;
    private Double p95LatencyMs;
    private Integer embeddingCacheHits;
    private Integer embeddingCacheMisses;
    private Double embeddingCacheHitRate;
    private Map<String, Integer> strategyCounts;
    private Map<String, Object> abStats;

    private String status;
    private String currentModel;
    private Map<String, Object> details;
}
