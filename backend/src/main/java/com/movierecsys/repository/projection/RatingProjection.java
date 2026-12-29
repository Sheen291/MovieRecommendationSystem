package com.movierecsys.repository.projection;

// Lightweight projection for ml_service payloads without loading full Rating entities.
public interface RatingProjection {
    Integer getMovieId();
    Double getScore();
}

