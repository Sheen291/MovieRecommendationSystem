package com.movierecsys.dto.recommendation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RecommendationResponseDto {
    private String strategy;
    private Double alpha;
    private String modelVersion;
    private List<RecommendationItemDto> items;
    private Double ildScore;
    private Double noveltyScore;
}
