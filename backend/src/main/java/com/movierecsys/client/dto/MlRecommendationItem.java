package com.movierecsys.client.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class MlRecommendationItem {
    private Integer movieId;
    private Double score;
    private List<Integer> becauseOf;
}

