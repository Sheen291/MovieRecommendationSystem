package com.movierecsys.client.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MlRecommendRequest {
    private Integer userId;
    private List<MlRatingItem> ratings;
    private List<String> likedGenres;
    private Integer limit;
    private String method;
    private Double alpha;
    private List<Integer> dislikedMovieIds;
    private List<Integer> whatIfLikedIds;
    private Double diversity;
}
