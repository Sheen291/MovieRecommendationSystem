package com.movierecsys.client.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class MlSimilarResponse {
    private String method;
    private List<MlRecommendationItem> items;
}

