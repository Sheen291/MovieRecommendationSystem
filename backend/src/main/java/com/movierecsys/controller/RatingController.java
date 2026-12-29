package com.movierecsys.controller;

import com.movierecsys.dto.rating.RatingRequest;
import com.movierecsys.dto.rating.RatingResponse;
import com.movierecsys.repository.projection.RatingProjection;
import com.movierecsys.security.UserPrincipal;
import com.movierecsys.service.RatingService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/ratings")
@RequiredArgsConstructor
@SecurityRequirement(name = "bearerAuth")
@Tag(name = "Ratings", description = "Endpoints for rating movies and viewing rating history")
public class RatingController {

    private final RatingService ratingService;

    @PostMapping
    @Operation(summary = "Upsert a rating for a movie [0.5 - 5.0] and evict user recommendation cache")
    public ResponseEntity<RatingResponse> rateMovie(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody RatingRequest request
    ) {
        return ResponseEntity.ok(ratingService.rateMovie(principal.getId(), request));
    }

    @DeleteMapping("/{movieId}")
    @Operation(summary = "Delete a user rating for a movie")
    public ResponseEntity<Void> deleteRating(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("movieId") Integer movieId
    ) {
        ratingService.deleteRating(principal.getId(), movieId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    @Operation(summary = "Get list of movies rated by current user")
    public ResponseEntity<List<RatingProjection>> getMyRatings(
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(ratingService.getUserRatings(principal.getId()));
    }

    @GetMapping("/me/details")
    @Operation(summary = "Get full movie details rated by current user")
    public ResponseEntity<List<com.movierecsys.dto.rating.UserRatedMovieDto>> getMyRatedMovies(
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(ratingService.getUserRatedMovies(principal.getId()));
    }
}

