package com.movierecsys.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.concurrent.TimeUnit;

@Configuration
@RequiredArgsConstructor
public class CacheConfig {

    private final AppProperties props;

    @Bean
    public CacheManager cacheManager() {
        CaffeineCacheManager manager = new CaffeineCacheManager();

        manager.registerCustomCache("genres",
                Caffeine.newBuilder()
                        .expireAfterWrite(props.getCache().getGenresTtlHours(), TimeUnit.HOURS)
                        .maximumSize(20)
                        .build());

        manager.registerCustomCache("popularMovies",
                Caffeine.newBuilder()
                        .expireAfterWrite(30, TimeUnit.MINUTES)
                        .maximumSize(500)
                        .build());

        manager.registerCustomCache("similarMovies",
                Caffeine.newBuilder()
                        .expireAfterWrite(props.getCache().getSimilarMoviesTtlHours(), TimeUnit.HOURS)
                        .maximumSize(5000)
                        .build());

        manager.registerCustomCache("userRecommendations",
                Caffeine.newBuilder()
                        .expireAfterWrite(props.getCache().getRecommendationsTtlMinutes(), TimeUnit.MINUTES)
                        .maximumSize(10000)
                        .build());

        return manager;
    }

    public static void evictUserCacheByPrefix(CacheManager cacheManager, String cacheName, Integer userId) {
        if (cacheManager == null || userId == null)
            return;
        Cache cache = cacheManager.getCache(cacheName);
        if (cache instanceof CaffeineCache caffeineCache) {
            String prefix = userId + ":";
            caffeineCache.getNativeCache().asMap().keySet()
                    .removeIf(key -> String.valueOf(key).startsWith(prefix));
        }
    }
}
