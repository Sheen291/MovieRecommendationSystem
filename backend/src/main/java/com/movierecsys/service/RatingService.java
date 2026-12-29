package com.movierecsys.service;

import com.movierecsys.config.CacheConfig;
import com.movierecsys.dto.movie.RatingBroadcastEvent;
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
import com.movierecsys.repository.projection.RatingProjection;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
@Slf4j
public class RatingService {

    private static final long DUPLICATE_COMMENT_COOLDOWN_MS = 2_000L;

    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("<[^>]*>");
    private static final Pattern PROFANITY_PATTERN = Pattern.compile(
            "(?iU)\\b(fuck|shit|bitch|asshole|bastard|dick|cunt|dm|vcl|vl|cc|đm|đéo)\\b"
    );

    private record LastCommentEntry(String normalizedComment, long timestampMs) {}

    private final RatingRepository ratingRepository;
    private final MovieRepository movieRepository;
    private final UserRepository userRepository;

    private final Map<Integer, LastCommentEntry> lastCommentByUser = new ConcurrentHashMap<>();

    @Autowired(required = false)
    private CacheManager cacheManager;

    @Autowired(required = false)
    private RatingEventBroadcaster ratingEventBroadcaster;

    @Autowired(required = false)
    private EntityManager entityManager;

    private void evictCachesForUser(Integer userId) {
        CacheConfig.evictUserCacheByPrefix(cacheManager, "userRecommendations", userId);
        CacheConfig.evictUserCacheByPrefix(cacheManager, "popularMovies", userId);
    }

    private void broadcastMovieStats(Integer movieId) {
        if (ratingEventBroadcaster == null) {
            return;
        }
        try {
            if (entityManager != null) {
                entityManager.clear();
            }
            movieRepository.findById(movieId).ifPresent(m -> {
                RatingBroadcastEvent evt = RatingBroadcastEvent.builder()
                        .movieId(movieId)
                        .webRatingAvg(m.getWebRatingAvg())
                        .webRatingCount(m.getWebRatingCount())
                        .updatedAt(LocalDateTime.now())
                        .build();
                ratingEventBroadcaster.broadcastRatingUpdate(evt);
            });
        } catch (Exception e) {
            log.debug("Non-critical error broadcasting SSE rating update for movie {}: {}", movieId, e.getMessage());
        }
    }

    public static String sanitizeAndModerateComment(String rawComment) {
        if (rawComment == null) {
            return null;
        }
        String withoutHtml = HTML_TAG_PATTERN.matcher(rawComment).replaceAll("");
        String normalized = withoutHtml.replaceAll("\\s+", " ").trim();
        if (normalized.isEmpty()) {
            return null;
        }
        return PROFANITY_PATTERN.matcher(normalized).replaceAll("***");
    }

    @Transactional
    public RatingResponse rateMovie(Integer userId, RatingRequest request) {
        if (!movieRepository.existsById(request.getMovieId())) {
            throw new ResourceNotFoundException("Movie not found with id: " + request.getMovieId());
        }

        RatingId ratingId = new RatingId(userId, request.getMovieId());
        User userRef = userRepository.getReferenceById(userId);
        Movie movieRef = movieRepository.getReferenceById(request.getMovieId());

        String finalComment = null;
        if (request.getComment() != null) {
            finalComment = sanitizeAndModerateComment(request.getComment());
            if (finalComment != null) {
                long nowMs = System.currentTimeMillis();
                LastCommentEntry prev = lastCommentByUser.get(userId);
                if (prev != null
                        && prev.normalizedComment().equalsIgnoreCase(finalComment)
                        && (nowMs - prev.timestampMs()) < DUPLICATE_COMMENT_COOLDOWN_MS) {
                    throw new BadRequestException("Duplicate review detected. Please wait a moment before reposting.");
                }
                lastCommentByUser.put(userId, new LastCommentEntry(finalComment, nowMs));
            }
        } else {
            Optional<Rating> existing = ratingRepository.findById(ratingId);
            if (existing.isPresent()) {
                finalComment = existing.get().getComment();
            }
        }

        LocalDateTime now = LocalDateTime.now();
        Rating rating = new Rating(ratingId, userRef, movieRef, request.getScore(), finalComment, now);
        ratingRepository.saveAndFlush(rating);

        movieRepository.refreshMovieRatingStats(request.getMovieId());
        evictCachesForUser(userId);
        broadcastMovieStats(request.getMovieId());

        log.info("User {} rated movie {} with score {}", userId, request.getMovieId(), request.getScore());
        return RatingResponse.builder()
                .movieId(request.getMovieId())
                .score(request.getScore())
                .comment(finalComment)
                .ratedAt(now)
                .build();
    }

    @Transactional
    public void deleteRating(Integer userId, Integer movieId) {
        RatingId ratingId = new RatingId(userId, movieId);
        if (ratingRepository.existsById(ratingId)) {
            ratingRepository.deleteById(ratingId);
            ratingRepository.flush();
            movieRepository.refreshMovieRatingStats(movieId);
            evictCachesForUser(userId);
            broadcastMovieStats(movieId);
            log.info("User {} deleted rating for movie {}", userId, movieId);
        }
    }

    @Transactional(readOnly = true)
    public List<RatingProjection> getUserRatings(Integer userId) {
        return ratingRepository.findRatingsByUserId(userId);
    }

    @Transactional(readOnly = true)
    public List<com.movierecsys.dto.rating.UserRatedMovieDto> getUserRatedMovies(Integer userId) {
        return ratingRepository.findAllByUserIdWithMovie(userId).stream()
                .map(r -> com.movierecsys.dto.rating.UserRatedMovieDto.builder()
                        .movie(MovieService.toCardDto(r.getMovie()))
                        .score(r.getScore())
                        .ratedAt(r.getRatedAt())
                        .build())
                .toList();
    }
}
