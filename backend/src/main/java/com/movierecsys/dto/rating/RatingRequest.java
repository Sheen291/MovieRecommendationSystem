package com.movierecsys.dto.rating;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RatingRequest {

    @NotNull(message = "movieId is required")
    private Integer movieId;

    @NotNull(message = "score is required")
    @DecimalMin(value = "0.5", message = "Score must be at least 0.5")
    @DecimalMax(value = "5.0", message = "Score must be at most 5.0")
    private Double score;

    @Size(max = 2000, message = "Review comment must not exceed 2000 characters")
    private String comment;

    public RatingRequest(Integer movieId, Double score) {
        this.movieId = movieId;
        this.score = score;
        this.comment = null;
    }
}
