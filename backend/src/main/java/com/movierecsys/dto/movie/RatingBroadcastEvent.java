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
public class RatingBroadcastEvent {
    private Integer movieId;
    private Double webRatingAvg;
    private Integer webRatingCount;
    private LocalDateTime updatedAt;
}

