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
public class MovieCardDto {
    private Integer id;
    private String title;
    private Integer releaseYear;
    private Integer tmdbId;
    private String posterPath;
    private String posterUrl;
    private String trailerKey;
    private String overview;
    private Double voteAverage;
    private Double webRatingAvg;
    private Integer webRatingCount;
    private Double matchScore;
    private List<String> genres;
}
