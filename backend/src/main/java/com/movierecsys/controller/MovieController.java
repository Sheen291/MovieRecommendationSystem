package com.movierecsys.controller;

import com.movierecsys.dto.movie.*;
import com.movierecsys.security.UserPrincipal;
import com.movierecsys.service.ChatConciergeService;
import com.movierecsys.service.MovieService;
import com.movierecsys.service.RatingEventBroadcaster;
import com.movierecsys.service.RecommendationOrchestratorService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.Comparator;
import java.util.List;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Slf4j
@Tag(name = "Movies & Genres", description = "Public catalog, multi-criteria filter, similarity, real-time SSE stream, and AI concierge")
public class MovieController {

    private final MovieService movieService;
    private final RecommendationOrchestratorService orchestratorService;

    @Autowired(required = false)
    private RatingEventBroadcaster ratingEventBroadcaster;

    @Autowired(required = false)
    private ChatConciergeService chatConciergeService;

    @PostMapping("/movies/concierge/chat")
    @SecurityRequirement(name = "bearerAuth")
    @Operation(summary = "Vietnamese & English AI Movie Concierge powered by Gemini 2.5 Flash & Semantic Search (Requires Authentication)")
    public ResponseEntity<ConciergeChatResponse> conciergeChat(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody ConciergeChatRequest request
    ) {
        if (principal == null) {
            return ResponseEntity.status(org.springframework.http.HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(chatConciergeService.chat(request, principal.getId()));
    }

    @GetMapping(value = "/movies/events/ratings", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Subscribe to real-time movie rating updates via Server-Sent Events (SSE)")
    public SseEmitter streamRatingEvents(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache, no-transform");
        response.setHeader("X-Accel-Buffering", "no");
        if (ratingEventBroadcaster == null) {
            SseEmitter fallback = new SseEmitter(0L);
            fallback.complete();
            return fallback;
        }
        return ratingEventBroadcaster.subscribe();
    }

    @GetMapping("/movies/{id}")
    @Operation(summary = "Get movie details including genres, poster URL, user's rating/comment, and community reviews")
    public ResponseEntity<MovieDetailDto> getMovieDetail(
            @PathVariable("id") Integer id,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        Integer userId = principal != null ? principal.getId() : null;
        return ResponseEntity.ok(movieService.getMovieDetail(id, userId));
    }

    @GetMapping("/movies/popular")
    @Operation(summary = "Get popular movies or multi-criteria filtered catalog")
    public ResponseEntity<List<MovieCardDto>> getPopularMovies(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(name = "limit", defaultValue = "60") int limit,
            @RequestParam(name = "genreId", required = false) Integer genreId,
            @RequestParam(name = "yearFrom", required = false) Integer yearFrom,
            @RequestParam(name = "yearTo", required = false) Integer yearTo,
            @RequestParam(name = "minImdb", required = false) Double minImdb,
            @RequestParam(name = "minWeb", required = false) Double minWeb,
            @RequestParam(name = "hasTrailer", required = false) Boolean hasTrailer,
            @RequestParam(name = "sortBy", required = false) String sortBy
    ) {
        Integer userId = principal != null ? principal.getId() : null;
        boolean hasAdvancedFilter = yearFrom != null || yearTo != null
                || minImdb != null || minWeb != null
                || Boolean.TRUE.equals(hasTrailer)
                || (sortBy != null && !sortBy.equalsIgnoreCase("popular"));

        if (hasAdvancedFilter) {
            try {
                return ResponseEntity.ok(
                        movieService.getFilteredMovies(genreId, yearFrom, yearTo, minImdb, minWeb, hasTrailer, sortBy, limit)
                );
            } catch (Exception ex) {
                log.warn("movieService.getFilteredMovies failed ({}); executing null-safe fallback filter.", ex.getMessage());
                List<MovieCardDto> basePool = (genreId != null && genreId > 0)
                        ? movieService.getPopularMoviesByGenre(genreId, Math.max(limit, 500))
                        : movieService.getPopularMovies(userId, Math.max(limit, 500));
                return ResponseEntity.ok(
                        applySafeDtoFilter(basePool, yearFrom, yearTo, minImdb, minWeb, hasTrailer, sortBy, limit)
                );
            }
        }
        if (genreId != null && genreId > 0) {
            return ResponseEntity.ok(movieService.getPopularMoviesByGenre(genreId, limit));
        }
        return ResponseEntity.ok(movieService.getPopularMovies(userId, limit));
    }

    private List<MovieCardDto> applySafeDtoFilter(
            List<MovieCardDto> source,
            Integer yearFrom,
            Integer yearTo,
            Double minImdb,
            Double minWeb,
            Boolean hasTrailer,
            String sortBy,
            int limit
    ) {
        if (source == null || source.isEmpty()) {
            return List.of();
        }
        int safeLimit = Math.min(Math.max(limit, 1), 500);
        String sortKey = sortBy == null ? "popular" : sortBy.trim().toLowerCase();

        Comparator<MovieCardDto> comparator = switch (sortKey) {
            case "newest" -> Comparator
                    .comparing((MovieCardDto m) -> m.getReleaseYear() != null ? m.getReleaseYear() : 0)
                    .reversed()
                    .thenComparing(m -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0, Comparator.reverseOrder());
            case "imdb" -> Comparator
                    .comparing((MovieCardDto m) -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0)
                    .reversed()
                    .thenComparing(m -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0, Comparator.reverseOrder());
            case "web" -> Comparator
                    .comparing((MovieCardDto m) -> m.getWebRatingAvg() != null ? m.getWebRatingAvg() : 0.0)
                    .reversed()
                    .thenComparing(m -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0, Comparator.reverseOrder());
            default -> Comparator
                    .comparing((MovieCardDto m) -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0)
                    .reversed()
                    .thenComparing(m -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0, Comparator.reverseOrder());
        };

        return source.stream()
                .filter(m -> {
                    if (yearFrom != null && (m.getReleaseYear() == null || m.getReleaseYear() < yearFrom)) {
                        return false;
                    }
                    if (yearTo != null && (m.getReleaseYear() == null || m.getReleaseYear() > yearTo)) {
                        return false;
                    }
                    if (minImdb != null && minImdb > 0) {
                        double imdb = m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0;
                        if (imdb < minImdb) return false;
                    }
                    if (minWeb != null && minWeb > 0) {
                        double web = m.getWebRatingAvg() != null ? m.getWebRatingAvg() : 0.0;
                        if (web < minWeb) return false;
                    }
                    if (Boolean.TRUE.equals(hasTrailer)) {
                        if (m.getTrailerKey() == null || m.getTrailerKey().trim().isEmpty()) {
                            return false;
                        }
                    }
                    return true;
                })
                .sorted(comparator)
                .limit(safeLimit)
                .toList();
    }

    @GetMapping("/movies/{id}/similar")
    @Operation(summary = "Get similar movies by TF-IDF, embeddings, or both, with optional semantic vector modifier")
    public ResponseEntity<List<MovieCardDto>> getSimilarMovies(
            @PathVariable("id") Integer id,
            @RequestParam(name = "method", defaultValue = "both") String method,
            @RequestParam(name = "limit", defaultValue = "10") int limit,
            @RequestParam(name = "modifier", required = false) String modifier
    ) {
        return ResponseEntity.ok(orchestratorService.getSimilarMovies(id, method, limit, modifier));
    }

    @GetMapping("/genres")
    @Operation(summary = "Get list of all 19 movie genres")
    public ResponseEntity<List<GenreDto>> getGenres() {
        return ResponseEntity.ok(movieService.getAllGenres());
    }

    @GetMapping("/movies/search")
    @Operation(summary = "Search movies by title or overview")
    public ResponseEntity<List<MovieCardDto>> searchMovies(
            @RequestParam(name = "query") String query,
            @RequestParam(name = "limit", defaultValue = "20") int limit
    ) {
        return ResponseEntity.ok(movieService.searchMovies(query, limit));
    }
}
