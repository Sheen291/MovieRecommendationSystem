package com.movierecsys.client.dto;

import lombok.Data;

import java.util.List;

@Data
public class MlRecommendResponse {
    private String strategy;
    private Double alpha;
    private String modelVersion;
    private List<MlRecommendationItem> items;
    private Double ildScore;
    private Double noveltyScore;

    public MlRecommendResponse() {
    }

    public MlRecommendResponse(
            String strategy,
            Double alpha,
            String modelVersion,
            List<MlRecommendationItem> items
    ) {
        this(strategy, alpha, modelVersion, items, null, null);
    }

    public MlRecommendResponse(
            String strategy,
            Double alpha,
            String modelVersion,
            List<MlRecommendationItem> items,
            Double ildScore,
            Double noveltyScore
    ) {
        this.strategy = strategy;
        this.alpha = alpha;
        this.modelVersion = modelVersion;
        this.items = items;
        this.ildScore = ildScore;
        this.noveltyScore = noveltyScore;
    }

    public String getStrategy() {
        return strategy;
    }

    public void setStrategy(String strategy) {
        this.strategy = strategy;
    }

    public Double getAlpha() {
        return alpha;
    }

    public void setAlpha(Double alpha) {
        this.alpha = alpha;
    }

    public String getModelVersion() {
        return modelVersion;
    }

    public void setModelVersion(String modelVersion) {
        this.modelVersion = modelVersion;
    }

    public List<MlRecommendationItem> getItems() {
        return items;
    }

    public void setItems(List<MlRecommendationItem> items) {
        this.items = items;
    }

    public Double getIldScore() {
        return ildScore;
    }

    public void setIldScore(Double ildScore) {
        this.ildScore = ildScore;
    }

    public Double getNoveltyScore() {
        return noveltyScore;
    }

    public void setNoveltyScore(Double noveltyScore) {
        this.noveltyScore = noveltyScore;
    }
}
