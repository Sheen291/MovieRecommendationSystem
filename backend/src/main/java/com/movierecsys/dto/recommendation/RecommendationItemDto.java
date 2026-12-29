package com.movierecsys.dto.recommendation;

import com.movierecsys.dto.movie.BecauseOfMovieDto;
import com.movierecsys.dto.movie.MovieCardDto;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RecommendationItemDto {
    private MovieCardDto movie;
    private Double score;
    private List<BecauseOfMovieDto> becauseOf;
}

