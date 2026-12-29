package com.movierecsys.dto.rating;

import com.movierecsys.dto.movie.MovieCardDto;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserRatedMovieDto {
    private MovieCardDto movie;
    private Double score;
    private LocalDateTime ratedAt;
}

