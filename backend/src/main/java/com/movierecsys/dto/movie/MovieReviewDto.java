package com.movierecsys.dto.movie;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MovieReviewDto {
    private Integer userId;
    private String username;
    private String displayName;
    private String avatarUrl;
    private Double score;
    private String comment;
    private LocalDateTime ratedAt;
}
