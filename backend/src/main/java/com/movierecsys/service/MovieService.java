package com.movierecsys.service;

import com.movierecsys.dto.movie.GenreDto;
import com.movierecsys.dto.movie.MovieCardDto;
import com.movierecsys.dto.movie.MovieDetailDto;
import com.movierecsys.dto.movie.MovieReviewDto;
import com.movierecsys.entity.Genre;
import com.movierecsys.entity.Movie;
import com.movierecsys.entity.Rating;
import com.movierecsys.entity.RatingId;
import com.movierecsys.exception.ResourceNotFoundException;
import com.movierecsys.repository.GenreRepository;
import com.movierecsys.repository.MovieRepository;
import com.movierecsys.repository.RatingRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class MovieService {

    private static final String TMDB_POSTER_PREFIX = "https://image.tmdb.org/t/p/w500";

    private final MovieRepository movieRepository;
    private final GenreRepository genreRepository;
    private final RatingRepository ratingRepository;

    public static String formatPosterUrl(String posterPath) {
        if (posterPath == null || posterPath.isBlank()) {
            return null;
        }
        String trimmed = posterPath.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return trimmed;
        }
        if (!trimmed.startsWith("/")) {
            trimmed = "/" + trimmed;
        }
        return TMDB_POSTER_PREFIX + trimmed;
    }

    public static MovieCardDto toCardDto(Movie movie) {
        if (movie == null) return null;
        List<String> genreNames = movie.getGenres() == null
                ? List.of()
                : movie.getGenres().stream().map(Genre::getName).sorted().toList();

        return MovieCardDto.builder()
                .id(movie.getId())
                .title(movie.getTitle())
                .releaseYear(movie.getReleaseYear())
                .tmdbId(movie.getTmdbId())
                .posterPath(movie.getPosterPath())
                .posterUrl(formatPosterUrl(movie.getPosterPath()))
                .trailerKey(movie.getTrailerKey())
                .overview(movie.getOverview())
                .voteAverage(movie.getVoteAverage())
                .webRatingAvg(movie.getWebRatingAvg())
                .webRatingCount(movie.getWebRatingCount())
                .genres(genreNames)
                .build();
    }

    @Transactional(readOnly = true)
    public MovieDetailDto getMovieDetail(Integer movieId, Integer currentUserId) {
        Movie movie = movieRepository.findByIdWithGenres(movieId)
                .orElseThrow(() -> new ResourceNotFoundException("Movie not found with id: " + movieId));

        List<String> genreNames = movie.getGenres() != null
                ? movie.getGenres().stream().map(Genre::getName).sorted().toList()
                : Collections.emptyList();

        Double userScore = null;
        String userComment = null;
        if (currentUserId != null) {
            Optional<Rating> userRatingOpt = ratingRepository.findById(new RatingId(currentUserId, movieId));
            if (userRatingOpt.isPresent()) {
                userScore = userRatingOpt.get().getScore();
                userComment = userRatingOpt.get().getComment();
            }
        }

        List<MovieReviewDto> reviews = ratingRepository
                .findReviewsByMovieId(movieId, PageRequest.of(0, 30))
                .stream()
                .map(r -> {
                    String uName = r.getUser() != null ? r.getUser().getUsername() : "User #" + r.getId().getUserId();
                    String dName = (r.getUser() != null && r.getUser().getDisplayName() != null && !r.getUser().getDisplayName().isBlank())
                            ? r.getUser().getDisplayName()
                            : uName;
                    String avUrl = r.getUser() != null ? r.getUser().getAvatarUrl() : null;
                    return MovieReviewDto.builder()
                            .userId(r.getId().getUserId())
                            .username(uName)
                            .displayName(dName)
                            .avatarUrl(avUrl)
                            .score(r.getScore())
                            .comment(r.getComment())
                            .ratedAt(r.getRatedAt())
                            .build();
                })
                .toList();

        return MovieDetailDto.builder()
                .id(movie.getId())
                .title(movie.getTitle())
                .releaseYear(movie.getReleaseYear())
                .tmdbId(movie.getTmdbId())
                .imdbId(movie.getImdbId())
                .overview(movie.getOverview())
                .posterPath(movie.getPosterPath())
                .posterUrl(formatPosterUrl(movie.getPosterPath()))
                .trailerKey(movie.getTrailerKey())
                .voteAverage(movie.getVoteAverage())
                .webRatingAvg(movie.getWebRatingAvg())
                .webRatingCount(movie.getWebRatingCount())
                .genres(genreNames)
                .userScore(userScore)
                .userComment(userComment)
                .reviews(reviews)
                .build();
    }

    @Cacheable(value = "genres")
    @Transactional(readOnly = true)
    public List<GenreDto> getAllGenres() {
        return genreRepository.findAll().stream()
                .map(g -> new GenreDto(g.getId(), g.getName()))
                .sorted(Comparator.comparing(GenreDto::getName))
                .toList();
    }

    @Cacheable(value = "popularMovies", key = "(#userId != null ? #userId : 0) + ':' + #limit")
    @Transactional(readOnly = true)
    public List<MovieCardDto> getPopularMovies(Integer userId, int limit) {
        List<Integer> ids;
        if (userId != null && userId > 0) {
            ids = movieRepository.findPopularMovieIdsForUser(userId, limit);
            if (ids.isEmpty()) {
                ids = movieRepository.findPopularMovieIds(limit);
            }
        } else {
            ids = movieRepository.findPopularMovieIds(limit);
        }

        return hydrateMoviesPreservingOrder(ids);
    }

    @Cacheable(value = "popularMovies", key = "'genre:' + #genreId + ':' + #limit")
    @Transactional(readOnly = true)
    public List<MovieCardDto> getPopularMoviesByGenre(Integer genreId, int limit) {
        List<Integer> ids = movieRepository.findPopularMovieIdsByGenre(genreId, limit);
        return hydrateMoviesPreservingOrder(ids);
    }

    @Transactional(readOnly = true)
    public List<MovieCardDto> getFilteredMovies(
            Integer genreId,
            Integer yearFrom,
            Integer yearTo,
            Double minImdb,
            Double minWeb,
            Boolean hasTrailer,
            String sortBy,
            int limit
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 500);
        List<Movie> candidates = movieRepository.findAllCatalogWithGenres(PageRequest.of(0, 3000));

        Comparator<Movie> comparator = switch (sortBy == null ? "popular" : sortBy.toLowerCase()) {
            case "newest" -> Comparator
                    .comparing((Movie m) -> m.getReleaseYear() != null ? m.getReleaseYear().intValue() : 0)
                    .reversed()
                    .thenComparing(m -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0, Comparator.reverseOrder());
            case "imdb" -> Comparator
                    .comparing((Movie m) -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0)
                    .reversed()
                    .thenComparing(m -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0, Comparator.reverseOrder());
            case "web" -> Comparator
                    .comparing((Movie m) -> m.getWebRatingAvg() != null ? m.getWebRatingAvg() : 0.0)
                    .reversed()
                    .thenComparing(m -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0, Comparator.reverseOrder());
            default -> Comparator
                    .comparing((Movie m) -> m.getWebRatingCount() != null ? m.getWebRatingCount() : 0)
                    .reversed()
                    .thenComparing(m -> m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0, Comparator.reverseOrder());
        };

        return candidates.stream()
                .filter(m -> {
                    if (genreId != null && genreId > 0) {
                        if (m.getGenres() == null || m.getGenres().stream().noneMatch(g -> genreId.equals(g.getId()))) {
                            return false;
                        }
                    }
                    if (yearFrom != null) {
                        if (m.getReleaseYear() == null || m.getReleaseYear().intValue() < yearFrom) {
                            return false;
                        }
                    }
                    if (yearTo != null) {
                        if (m.getReleaseYear() == null || m.getReleaseYear().intValue() > yearTo) {
                            return false;
                        }
                    }
                    if (minImdb != null && minImdb > 0) {
                        double imdb = m.getVoteAverage() != null ? m.getVoteAverage().doubleValue() : 0.0;
                        if (imdb < minImdb) {
                            return false;
                        }
                    }
                    if (minWeb != null && minWeb > 0) {
                        double web = m.getWebRatingAvg() != null ? m.getWebRatingAvg() : 0.0;
                        if (web < minWeb) {
                            return false;
                        }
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
                .map(MovieService::toCardDto)
                .toList();
    }

    private List<MovieCardDto> hydrateMoviesPreservingOrder(List<Integer> ids) {
        if (ids == null || ids.isEmpty()) {
            return Collections.emptyList();
        }
        Map<Integer, Movie> movieMap = movieRepository.findAllWithGenresByIdIn(ids).stream()
                .collect(Collectors.toMap(Movie::getId, m -> m));

        return ids.stream()
                .map(movieMap::get)
                .filter(Objects::nonNull)
                .map(MovieService::toCardDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<MovieCardDto> searchMovies(String query, int limit) {
        if (query == null || query.isBlank()) {
            return Collections.emptyList();
        }
        return movieRepository.searchByTitleOrOverview(query.trim(), PageRequest.of(0, limit)).stream()
                .map(MovieService::toCardDto)
                .toList();
    }
}
