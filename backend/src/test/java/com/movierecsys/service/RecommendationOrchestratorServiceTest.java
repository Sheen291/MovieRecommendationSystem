package com.movierecsys.service;

import com.movierecsys.client.MlServiceClient;
import com.movierecsys.client.dto.MlRecommendRequest;
import com.movierecsys.client.dto.MlRecommendResponse;
import com.movierecsys.client.dto.MlRecommendationItem;
import com.movierecsys.dto.movie.MovieCardDto;
import com.movierecsys.dto.recommendation.RecommendationResponseDto;
import com.movierecsys.entity.Movie;
import com.movierecsys.repository.MovieRepository;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RecommendationOrchestratorServiceTest {

    @Mock
    private MlServiceClient mlServiceClient;

    @Mock
    private MovieRepository movieRepository;

    @Mock
    private RatingRepository ratingRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private MovieService movieService;

    @InjectMocks
    private RecommendationOrchestratorService orchestratorService;

    @Test
    @DisplayName("Hybrid recommendations: 1-query batch hydration & preserves ML ranking order and becauseOf")
    void getHybridRecommendations_successHydration() {
        Integer userId = 1;

        when(ratingRepository.findRatingsByUserId(userId)).thenReturn(Collections.emptyList());
        when(userRepository.findByIdWithGenres(userId)).thenReturn(Optional.empty());

        MlRecommendationItem item1 = new MlRecommendationItem(3114, 0.8123, List.of(1, 296));
        MlRecommendationItem item2 = new MlRecommendationItem(10, 0.7500, Collections.emptyList());
        MlRecommendResponse mlRes = new MlRecommendResponse("hybrid", 0.1, "svd-v1", List.of(item1, item2));

        when(mlServiceClient.recommendHybrid(any(MlRecommendRequest.class))).thenReturn(Optional.of(mlRes));

        Movie m3114 = new Movie(); m3114.setId(3114); m3114.setTitle("Toy Story 2");
        Movie m1 = new Movie(); m1.setId(1); m1.setTitle("Toy Story");
        Movie m296 = new Movie(); m296.setId(296); m296.setTitle("Pulp Fiction");
        Movie m10 = new Movie(); m10.setId(10); m10.setTitle("GoldenEye");

        when(movieRepository.findAllWithGenresByIdIn(argThat(set -> set.containsAll(List.of(3114, 1, 296, 10)))))
                .thenReturn(List.of(m3114, m1, m296, m10));

        RecommendationResponseDto res = orchestratorService.getHybridRecommendations(userId, 20, "auto", null);

        assertNotNull(res);
        assertEquals("hybrid", res.getStrategy());
        assertEquals(0.1, res.getAlpha());
        assertEquals("svd-v1", res.getModelVersion());
        assertEquals(2, res.getItems().size());

        assertEquals(3114, res.getItems().get(0).getMovie().getId());
        assertEquals(0.8123, res.getItems().get(0).getScore());
        assertEquals(2, res.getItems().get(0).getBecauseOf().size());
        assertEquals(1, res.getItems().get(0).getBecauseOf().get(0).getId());
        assertEquals("Toy Story", res.getItems().get(0).getBecauseOf().get(0).getTitle());

        assertEquals(10, res.getItems().get(1).getMovie().getId());
        assertTrue(res.getItems().get(1).getBecauseOf().isEmpty());
    }

    @Test
    @DisplayName("Fallback to popular recommendations when ML service is offline / returns empty")
    void getHybridRecommendations_fallbackWhenMlOffline() {
        Integer userId = 1;

        when(ratingRepository.findRatingsByUserId(userId)).thenReturn(Collections.emptyList());
        when(userRepository.findByIdWithGenres(userId)).thenReturn(Optional.empty());
        when(mlServiceClient.recommendHybrid(any(MlRecommendRequest.class))).thenReturn(Optional.empty());

        MovieCardDto pop1 = MovieCardDto.builder().id(260).title("Star Wars").voteAverage(8.2).build();
        when(movieService.getPopularMovies(userId, 20)).thenReturn(List.of(pop1));

        RecommendationResponseDto res = orchestratorService.getHybridRecommendations(userId, 20, "auto", null);

        assertNotNull(res);
        assertEquals("popular-fallback", res.getStrategy());
        assertEquals(0.0, res.getAlpha());
        assertEquals("fallback-mysql", res.getModelVersion());
        assertEquals(1, res.getItems().size());
        assertEquals(260, res.getItems().get(0).getMovie().getId());
    }
}

