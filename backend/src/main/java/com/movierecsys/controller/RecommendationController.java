package com.movierecsys.controller;

import com.movierecsys.client.MlServiceClient;
import com.movierecsys.dto.movie.MovieCardDto;
import com.movierecsys.dto.recommendation.RecommendationResponseDto;
import com.movierecsys.dto.recommendation.SemanticSearchRequestDto;
import com.movierecsys.security.UserPrincipal;
import com.movierecsys.service.RecommendationOrchestratorService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Tag(name = "AI Recommendations & Semantic Search", description = "Hybrid recommendations, Rocchio What-If, MMR Diversity, rating prediction, and semantic search")
public class RecommendationController {

    private final RecommendationOrchestratorService orchestratorService;

    @Autowired(required = false)
    private MlServiceClient mlServiceClient;

    @GetMapping("/recommendations/for-you")
    @SecurityRequirement(name = "bearerAuth")
    @Operation(summary = "Get personalized hybrid recommendations with Rocchio What-If and MMR Diversity")
    public ResponseEntity<RecommendationResponseDto> getRecommendationsForYou(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(name = "limit", defaultValue = "20") int limit,
            @RequestParam(name = "method", defaultValue = "auto") String method,
            @RequestParam(name = "alpha", required = false) Double alpha,
            @RequestParam(name = "diversity", required = false) Double diversity,
            @RequestParam(name = "dislikedIds", required = false) String dislikedIdsCsv,
            @RequestParam(name = "whatIfIds", required = false) String whatIfIdsCsv
    ) {
        List<Integer> dislikedIds = parseCsvIds(dislikedIdsCsv);
        List<Integer> whatIfIds = parseCsvIds(whatIfIdsCsv);
        return ResponseEntity.ok(
                orchestratorService.getHybridRecommendations(
                        principal.getId(),
                        limit,
                        method,
                        alpha,
                        diversity,
                        dislikedIds,
                        whatIfIds
                )
        );
    }

    @GetMapping("/recommendations/predict/{movieId}")
    @Operation(summary = "Predict personalized star rating (1.0 - 5.0) and confidence for a movie")
    public ResponseEntity<Map<String, Object>> predictMovieRating(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("movieId") Integer movieId
    ) {
        Integer userId = principal != null ? principal.getId() : null;
        return ResponseEntity.ok(orchestratorService.predictMovieRating(userId, movieId));
    }

    @PostMapping("/recommendations/feedback")
    @SecurityRequirement(name = "bearerAuth")
    @Operation(summary = "Record A/B Testing & Contextual Bandit click/engagement reward")
    public ResponseEntity<Map<String, Object>> recordRecommendationFeedback(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body
    ) {
        if (mlServiceClient == null) {
            return ResponseEntity.ok(Map.of("status", "noop"));
        }
        Map<String, Object> payload = new HashMap<>(body);
        if (principal != null) {
            payload.put("userId", principal.getId());
        }
        return ResponseEntity.ok(mlServiceClient.recordFeedback(payload));
    }

    @PostMapping("/search/semantic")
    @Operation(summary = "Natural language semantic movie search using MiniLM-L6-v2 embeddings")
    public ResponseEntity<List<MovieCardDto>> semanticSearch(
            @Valid @RequestBody SemanticSearchRequestDto req
    ) {
        int limit = req.getLimit() != null ? req.getLimit() : 20;
        return ResponseEntity.ok(orchestratorService.semanticSearch(req.getQuery(), limit));
    }

    private List<Integer> parseCsvIds(String csv) {
        if (csv == null || csv.isBlank()) {
            return List.of();
        }
        List<Integer> out = new ArrayList<>();
        for (String part : csv.split(",")) {
            try {
                int val = Integer.parseInt(part.trim());
                if (val > 0) out.add(val);
            } catch (NumberFormatException ignored) {
            }
        }
        return out;
    }
}
