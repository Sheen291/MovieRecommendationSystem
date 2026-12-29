package com.movierecsys.dto.movie;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MovieDetailDto {
    private Integer id;
    private String title;
    private Integer releaseYear;
    private Integer tmdbId;
    private String imdbId;
    private String overview;
    private String posterPath;
    private String posterUrl;
    private String trailerKey;
    private Double voteAverage;
    private Double webRatingAvg;
    private Integer webRatingCount;
    private List<String> genres;
    private Double userScore;
    private String userComment;
    private List<MovieReviewDto> reviews;
}
