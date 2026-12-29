package com.movierecsys.service;

import com.movierecsys.dto.rating.RatingRequest;
import com.movierecsys.dto.rating.RatingResponse;
import com.movierecsys.entity.Movie;
import com.movierecsys.entity.Rating;
import com.movierecsys.entity.RatingId;
import com.movierecsys.entity.User;
import com.movierecsys.exception.BadRequestException;
import com.movierecsys.exception.ResourceNotFoundException;
import com.movierecsys.repository.MovieRepository;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class RatingServiceTest {

    @Mock
    private RatingRepository ratingRepository;

    @Mock
    private MovieRepository movieRepository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private RatingService ratingService;

    @Test
    @DisplayName("Rate movie successfully upserts rating with getReferenceById")
    void rateMovie_success() {
        Integer userId = 1;
        Integer movieId = 100;
        Double score = 4.5;
        RatingRequest req = new RatingRequest(movieId, score);

        when(movieRepository.existsById(movieId)).thenReturn(true);
        when(userRepository.getReferenceById(userId)).thenReturn(new User());
        when(movieRepository.getReferenceById(movieId)).thenReturn(new Movie());

        RatingResponse res = ratingService.rateMovie(userId, req);

        assertNotNull(res);
        assertEquals(movieId, res.getMovieId());
        assertEquals(score, res.getScore());
        assertNotNull(res.getRatedAt());

        verify(ratingRepository, times(1)).saveAndFlush(any(Rating.class));
    }

    @Test
    @DisplayName("Review comment strips XSS HTML tags and masks English & Vietnamese profanity words")
    void rateMovie_moderatesCommentXssAndProfanity() {
        Integer userId = 42;
        Integer movieId = 101;
        RatingRequest req = new RatingRequest(
                movieId,
                5.0,
                "<script>alert(1)</script>Great movie but holy shit and đéo tin nổi that ending!"
        );

        when(movieRepository.existsById(movieId)).thenReturn(true);
        when(userRepository.getReferenceById(userId)).thenReturn(new User());
        when(movieRepository.getReferenceById(movieId)).thenReturn(new Movie());

        RatingResponse res = ratingService.rateMovie(userId, req);

        assertNotNull(res);
        assertEquals("alert(1)Great movie but holy *** and *** tin nổi that ending!", res.getComment());
    }

    @Test
    @DisplayName("Rapid duplicate review comment within cooldown throws BadRequestException")
    void rateMovie_blocksRapidDuplicateSpam() {
        Integer userId = 77;
        Integer movieId = 102;
        RatingRequest req = new RatingRequest(movieId, 4.0, "Spamming the exact same review!");

        when(movieRepository.existsById(movieId)).thenReturn(true);
        when(userRepository.getReferenceById(userId)).thenReturn(new User());
        when(movieRepository.getReferenceById(movieId)).thenReturn(new Movie());

        ratingService.rateMovie(userId, req);
        assertThrows(BadRequestException.class, () -> ratingService.rateMovie(userId, req));
    }

    @Test
    @DisplayName("Rate non-existing movie throws ResourceNotFoundException")
    void rateMovie_movieNotFound() {
        Integer userId = 1;
        Integer movieId = 999999;
        RatingRequest req = new RatingRequest(movieId, 4.0);

        when(movieRepository.existsById(movieId)).thenReturn(false);

        assertThrows(ResourceNotFoundException.class, () -> ratingService.rateMovie(userId, req));
        verify(ratingRepository, never()).save(any());
    }

    @Test
    @DisplayName("Delete rating invokes deleteById when rating exists")
    void deleteRating_success() {
        Integer userId = 1;
        Integer movieId = 100;
        RatingId ratingId = new RatingId(userId, movieId);

        when(ratingRepository.existsById(ratingId)).thenReturn(true);

        ratingService.deleteRating(userId, movieId);

        verify(ratingRepository, times(1)).deleteById(ratingId);
    }
}
