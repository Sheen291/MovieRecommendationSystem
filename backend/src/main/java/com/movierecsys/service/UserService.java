package com.movierecsys.service;

import com.movierecsys.config.CacheConfig;
import com.movierecsys.dto.user.UpdateGenresRequest;
import com.movierecsys.dto.user.UserProfileResponse;
import com.movierecsys.entity.Genre;
import com.movierecsys.entity.User;
import com.movierecsys.exception.ResourceNotFoundException;
import com.movierecsys.repository.GenreRepository;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;

@Service
@RequiredArgsConstructor
@Slf4j
public class UserService {

    private static final java.util.regex.Pattern HTML_TAGS = java.util.regex.Pattern.compile("<[^>]*>");

    private final UserRepository userRepository;
    private final RatingRepository ratingRepository;
    private final GenreRepository genreRepository;

    @Autowired(required = false)
    private CacheManager cacheManager;

    public static String validateAndSanitizeDisplayName(String rawName) {
        if (rawName == null) {
            return null;
        }
        String cleaned = HTML_TAGS.matcher(rawName).replaceAll("").replaceAll("\\s+", " ").trim();
        if (cleaned.isEmpty()) {
            return null;
        }
        if (cleaned.length() > 60) {
            cleaned = cleaned.substring(0, 60);
        }
        return cleaned;
    }

    public static String validateSafeAvatarUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return null;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.length() > 500) {
            throw new com.movierecsys.exception.BadRequestException("Avatar URL exceeds maximum allowed length.");
        }
        // Only allow trusted HTTPS avatar providers (DiceBear presets or Google profile pictures)
        if (!trimmed.startsWith("https://api.dicebear.com/")
                && !trimmed.startsWith("https://lh3.googleusercontent.com/")) {
            throw new com.movierecsys.exception.BadRequestException(
                    "Invalid avatar URL provider. Only official preset avatars are permitted."
            );
        }
        return trimmed;
    }

    @Transactional(readOnly = true)
    public UserProfileResponse getCurrentUserProfile(Integer userId) {
        User user = userRepository.findByIdWithGenres(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with id: " + userId));

        long ratingCount = ratingRepository.countByUserId(userId);
        List<String> likedGenres = user.getLikedGenres().stream()
                .map(Genre::getName)
                .sorted()
                .toList();

        double computedAlpha = Math.min(1.0, ratingCount / 20.0);
        boolean needsOnboarding = (ratingCount == 0 && likedGenres.isEmpty());
        String effectiveDisplayName = (user.getDisplayName() != null && !user.getDisplayName().isBlank())
                ? user.getDisplayName()
                : user.getUsername();

        return UserProfileResponse.builder()
                .id(user.getId())
                .username(user.getUsername())
                .displayName(effectiveDisplayName)
                .avatarUrl(user.getAvatarUrl())
                .email(user.getEmail())
                .movielensUserId(user.getMovielensUserId())
                .ratingCount(ratingCount)
                .likedGenres(likedGenres)
                .computedAlpha(computedAlpha)
                .needsOnboarding(needsOnboarding)
                .build();
    }

    @Transactional
    public UserProfileResponse updateLikedGenres(Integer userId, UpdateGenresRequest req) {
        User user = userRepository.findByIdWithGenres(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with id: " + userId));

        if (req.getLikedGenres() != null) {
            List<Genre> matchedGenres = genreRepository.findByNameIn(req.getLikedGenres());
            user.setLikedGenres(new HashSet<>(matchedGenres));
        }

        if (req.getDisplayName() != null) {
            String sanitizedName = validateAndSanitizeDisplayName(req.getDisplayName());
            user.setDisplayName(sanitizedName != null ? sanitizedName : user.getUsername());
        }

        if (req.getAvatarUrl() != null) {
            String safeAvatar = validateSafeAvatarUrl(req.getAvatarUrl());
            user.setAvatarUrl(safeAvatar);
        }

        userRepository.save(user);

        CacheConfig.evictUserCacheByPrefix(cacheManager, "userRecommendations", userId);
        CacheConfig.evictUserCacheByPrefix(cacheManager, "popularMovies", userId);

        log.info("Updated profile & genres for user {}: displayName={}, genres={}",
                userId, user.getDisplayName(), req.getLikedGenres());
        return getCurrentUserProfile(userId);
    }
}
