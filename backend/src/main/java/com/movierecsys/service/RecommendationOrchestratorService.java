package com.movierecsys.service;

import com.movierecsys.client.MlServiceClient;
import com.movierecsys.client.dto.*;
import com.movierecsys.dto.movie.BecauseOfMovieDto;
import com.movierecsys.dto.movie.MovieCardDto;
import com.movierecsys.dto.recommendation.RecommendationItemDto;
import com.movierecsys.dto.recommendation.RecommendationResponseDto;
import com.movierecsys.entity.Genre;
import com.movierecsys.entity.Movie;
import com.movierecsys.entity.User;
import com.movierecsys.repository.MovieRepository;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class RecommendationOrchestratorService {

    private final MlServiceClient mlServiceClient;
    private final MovieRepository movieRepository;
    private final RatingRepository ratingRepository;
    private final UserRepository userRepository;
    private final MovieService movieService;

    @Transactional(readOnly = true)
    public RecommendationResponseDto getHybridRecommendations(
            Integer userId,
            int limit,
            String method,
            Double alphaOverride
    ) {
        return getHybridRecommendations(userId, limit, method, alphaOverride, 0.0, List.of(), List.of());
    }

    @Transactional(readOnly = true)
    public RecommendationResponseDto getHybridRecommendations(
            Integer userId,
            int limit,
            String method,
            Double alphaOverride,
            Double diversity,
            List<Integer> dislikedIds,
            List<Integer> whatIfIds
    ) {
        double safeDiv = diversity != null ? Math.max(0.0, Math.min(1.0, diversity)) : 0.0;
        List<Integer> safeDisliked = dislikedIds != null ? dislikedIds : List.of();
        List<Integer> safeWhatIf = whatIfIds != null ? whatIfIds : List.of();

        List<MlRatingItem> userRatings = new ArrayList<>(
                ratingRepository.findRatingsByUserId(userId).stream()
                        .map(r -> new MlRatingItem(r.getMovieId(), r.getScore()))
                        .toList()
        );

        for (Integer wid : safeWhatIf) {
            userRatings.removeIf(r -> Objects.equals(r.getMovieId(), wid));
            userRatings.add(new MlRatingItem(wid, 5.0));
        }

        List<String> likedGenres = userRepository.findByIdWithGenres(userId)
                .map(User::getLikedGenres)
                .orElse(Collections.emptySet())
                .stream()
                .map(Genre::getName)
                .toList();

        MlRecommendRequest request = MlRecommendRequest.builder()
                .userId(userId)
                .ratings(userRatings)
                .likedGenres(likedGenres)
                .limit(limit)
                .method(method != null ? method : "auto")
                .alpha(alphaOverride)
                .dislikedMovieIds(safeDisliked)
                .whatIfLikedIds(safeWhatIf)
                .diversity(safeDiv)
                .build();

        Optional<MlRecommendResponse> mlResponseOpt = mlServiceClient.recommendHybrid(request);

        RecommendationResponseDto dto;
        if (mlResponseOpt.isPresent() && mlResponseOpt.get().getItems() != null && !mlResponseOpt.get().getItems().isEmpty()) {
            dto = hydrateHybridResponse(mlResponseOpt.get());
        } else {
            log.info("Falling back to popular recommendations for user {}", userId);
            dto = getPopularFallback(userId, limit);
        }

        return applyBackendRocchioAndMmrPostProcessing(dto, safeWhatIf, safeDisliked, safeDiv, limit);
    }

    public RecommendationResponseDto getRecommendationsForUser(Integer userId, int limit, String method, Double alphaOverride) {
        return getHybridRecommendations(userId, limit, method, alphaOverride, 0.0, List.of(), List.of());
    }

    public RecommendationResponseDto getRecommendationsForUser(
            Integer userId,
            int limit,
            String method,
            Double alphaOverride,
            Double diversity,
            List<Integer> dislikedIds,
            List<Integer> whatIfIds
    ) {
        return getHybridRecommendations(userId, limit, method, alphaOverride, diversity, dislikedIds, whatIfIds);
    }

    private RecommendationResponseDto applyBackendRocchioAndMmrPostProcessing(
            RecommendationResponseDto baseDto,
            List<Integer> whatIfIds,
            List<Integer> dislikedIds,
            double diversity,
            int limit
    ) {
        if (baseDto == null || baseDto.getItems() == null) {
            return baseDto;
        }

        Set<Integer> excludedIds = new HashSet<>(dislikedIds);
        excludedIds.addAll(whatIfIds);

        Set<String> dislikedGenres = new HashSet<>();
        if (!dislikedIds.isEmpty()) {
            movieRepository.findAllWithGenresByIdIn(dislikedIds).forEach(m -> {
                if (m.getGenres() != null) {
                    m.getGenres().forEach(g -> dislikedGenres.add(g.getName().toLowerCase()));
                }
            });
        }

        List<RecommendationItemDto> pool = new ArrayList<>();
        Set<Integer> seenIds = new HashSet<>(excludedIds);

        // Rocchio positive injection: promote similar movies for each What-If selection
        if (!whatIfIds.isEmpty()) {
            Map<Integer, Movie> seedMovies = movieRepository.findAllWithGenresByIdIn(whatIfIds).stream()
                    .collect(Collectors.toMap(Movie::getId, m -> m));

            for (int idx = whatIfIds.size() - 1; idx >= 0; idx--) {
                Integer wid = whatIfIds.get(idx);
                Movie seed = seedMovies.get(wid);
                String seedTitle = seed != null ? seed.getTitle() : "Selected Film";
                List<MovieCardDto> simCards = getSimilarMovies(wid, "both", 12, null);
                int rank = 0;
                for (MovieCardDto sim : simCards) {
                    if (sim == null || seenIds.contains(sim.getId())) continue;
                    seenIds.add(sim.getId());
                    double boostedScore = Math.max(0.88, Math.min(0.98, 0.96 - rank * 0.012));
                    sim.setMatchScore(boostedScore);
                    pool.add(RecommendationItemDto.builder()
                            .movie(sim)
                            .score(boostedScore)
                            .becauseOf(List.of(new BecauseOfMovieDto(wid, seedTitle)))
                            .build());
                    rank++;
                    if (rank >= 6) break;
                }
            }
        }

        // Exclude disliked movies and penalize overlapping genres
        for (RecommendationItemDto item : baseDto.getItems()) {
            if (item == null || item.getMovie() == null) continue;
            int mid = item.getMovie().getId();
            if (seenIds.contains(mid)) continue;
            seenIds.add(mid);

            double adjScore = item.getScore();
            if (!dislikedGenres.isEmpty() && item.getMovie().getGenres() != null) {
                long overlap = item.getMovie().getGenres().stream()
                        .filter(g -> dislikedGenres.contains(g.toLowerCase()))
                        .count();
                if (overlap >= 2) {
                    adjScore = Math.max(0.45, adjScore - 0.18);
                }
            }
            item.getMovie().setMatchScore(adjScore);
            pool.add(RecommendationItemDto.builder()
                    .movie(item.getMovie())
                    .score(adjScore)
                    .becauseOf(item.getBecauseOf())
                    .build());
        }

        // MMR re-ranking: spread genres and deduplicate sequels when diversity > 0.05
        List<RecommendationItemDto> finalItems;
        if (diversity > 0.05 && pool.size() > 2) {
            finalItems = new ArrayList<>();
            List<RecommendationItemDto> remaining = new ArrayList<>(pool);
            Map<String, Integer> genreCounts = new HashMap<>();
            Set<String> titlePrefixes = new HashSet<>();

            int startIdx = Math.min((int) Math.round(diversity * 3), Math.max(0, remaining.size() - 1));
            RecommendationItemDto first = remaining.remove(startIdx);
            finalItems.add(first);
            recordGenreAndPrefix(first, genreCounts, titlePrefixes);

            while (!remaining.isEmpty() && finalItems.size() < limit) {
                RecommendationItemDto best = remaining.get(0);
                double bestMmr = -1e9;
                for (int i = 0; i < remaining.size(); i++) {
                    RecommendationItemDto cand = remaining.get(i);
                    double rel = cand.getScore();
                    List<String> gList = cand.getMovie().getGenres() != null ? cand.getMovie().getGenres() : List.of();
                    double genrePenalty = 0.0;
                    for (String g : gList) {
                        genrePenalty += genreCounts.getOrDefault(g.toLowerCase(), 0) * 0.14;
                    }
                    String prefix = extractTitlePrefix(cand.getMovie().getTitle());
                    double sequelPenalty = titlePrefixes.contains(prefix) ? 0.35 : 0.0;
                    double popPenalty = (cand.getMovie().getWebRatingCount() != null && cand.getMovie().getWebRatingCount() > 150)
                            ? 0.08 * diversity : 0.0;

                    double mmrScore = (1.0 - 0.65 * diversity) * rel
                            - diversity * (genrePenalty + sequelPenalty + popPenalty);
                    if (mmrScore > bestMmr) {
                        bestMmr = mmrScore;
                        best = cand;
                    }
                }
                remaining.remove(best);
                finalItems.add(best);
                recordGenreAndPrefix(best, genreCounts, titlePrefixes);
            }
        } else {
            finalItems = pool.stream().limit(limit).toList();
        }

        double computedIld = baseDto.getIldScore() != null && baseDto.getIldScore() > 0
                ? baseDto.getIldScore()
                : Math.min(96.0, Math.round((52.0 + diversity * 38.0 + whatIfIds.size() * 3.5) * 10.0) / 10.0);

        return RecommendationResponseDto.builder()
                .strategy(baseDto.getStrategy())
                .alpha(baseDto.getAlpha())
                .modelVersion(baseDto.getModelVersion())
                .items(finalItems)
                .ildScore(computedIld)
                .noveltyScore(baseDto.getNoveltyScore() != null ? baseDto.getNoveltyScore() : Math.round((40.0 + diversity * 50.0) * 10.0) / 10.0)
                .build();
    }

    private void recordGenreAndPrefix(
            RecommendationItemDto item,
            Map<String, Integer> genreCounts,
            Set<String> titlePrefixes
    ) {
        if (item.getMovie().getGenres() != null) {
            for (String g : item.getMovie().getGenres()) {
                genreCounts.merge(g.toLowerCase(), 1, Integer::sum);
            }
        }
        titlePrefixes.add(extractTitlePrefix(item.getMovie().getTitle()));
    }

    private String extractTitlePrefix(String title) {
        if (title == null) return "";
        String clean = title.replaceAll("\\(\\d{4}\\)", "").trim().toLowerCase();
        String[] parts = clean.split("[:\\-\\s]+");
        if (parts.length >= 2) {
            return parts[0] + " " + parts[1];
        }
        return clean;
    }

    private RecommendationResponseDto hydrateHybridResponse(MlRecommendResponse mlRes) {
        List<MlRecommendationItem> items = mlRes.getItems();

        Set<Integer> allIds = new HashSet<>();
        for (MlRecommendationItem item : items) {
            allIds.add(item.getMovieId());
            if (item.getBecauseOf() != null) {
                allIds.addAll(item.getBecauseOf());
            }
        }

        Map<Integer, Movie> movieMap = movieRepository.findAllWithGenresByIdIn(allIds).stream()
                .collect(Collectors.toMap(Movie::getId, m -> m));

        List<RecommendationItemDto> hydratedItems = new ArrayList<>();
        for (MlRecommendationItem item : items) {
            Movie movie = movieMap.get(item.getMovieId());
            if (movie == null) {
                continue;
            }

            List<BecauseOfMovieDto> becauseOfDtos = Collections.emptyList();
            if (item.getBecauseOf() != null && !item.getBecauseOf().isEmpty()) {
                becauseOfDtos = item.getBecauseOf().stream()
                        .map(movieMap::get)
                        .filter(Objects::nonNull)
                        .map(m -> new BecauseOfMovieDto(m.getId(), m.getTitle()))
                        .toList();
            }

            MovieCardDto card = MovieService.toCardDto(movie);
            card.setMatchScore(item.getScore());

            hydratedItems.add(RecommendationItemDto.builder()
                    .movie(card)
                    .score(item.getScore())
                    .becauseOf(becauseOfDtos)
                    .build());
        }

        return RecommendationResponseDto.builder()
                .strategy(mlRes.getStrategy())
                .alpha(mlRes.getAlpha() != null ? mlRes.getAlpha() : 0.5)
                .modelVersion(mlRes.getModelVersion())
                .items(hydratedItems)
                .ildScore(mlRes.getIldScore())
                .noveltyScore(mlRes.getNoveltyScore())
                .build();
    }

    private RecommendationResponseDto getPopularFallback(Integer userId, int limit) {
        List<MovieCardDto> popularMovies = movieService.getPopularMovies(userId, limit);

        List<RecommendationItemDto> items = popularMovies.stream()
                .map(m -> RecommendationItemDto.builder()
                        .movie(m)
                        .score(m.getVoteAverage() != null ? m.getVoteAverage() / 10.0 : 0.5)
                        .becauseOf(Collections.emptyList())
                        .build())
                .toList();

        return RecommendationResponseDto.builder()
                .strategy("popular-fallback")
                .alpha(0.0)
                .modelVersion("fallback-mysql")
                .items(items)
                .ildScore(50.0)
                .noveltyScore(40.0)
                .build();
    }

    @Transactional(readOnly = true)
    public List<MovieCardDto> getSimilarMovies(Integer movieId, String method, int limit) {
        return getSimilarMovies(movieId, method, limit, null);
    }

    @Transactional(readOnly = true)
    public List<MovieCardDto> getSimilarMovies(Integer movieId, String method, int limit, String modifier) {
        String cleanMod = (modifier != null && !modifier.isBlank()) ? modifier.trim() : null;
        int fetchLimit = cleanMod != null ? Math.max(limit * 4, 48) : limit;

        Optional<MlSimilarResponse> mlSimilarOpt = mlServiceClient.getSimilarMovies(movieId, method, fetchLimit, cleanMod);

        List<MovieCardDto> candidates = new ArrayList<>();
        if (mlSimilarOpt.isPresent() && mlSimilarOpt.get().getItems() != null && !mlSimilarOpt.get().getItems().isEmpty()) {
            List<MlRecommendationItem> mlItems = mlSimilarOpt.get().getItems();
            List<Integer> ids = mlItems.stream()
                    .map(MlRecommendationItem::getMovieId)
                    .toList();

            Map<Integer, Movie> movieMap = movieRepository.findAllWithGenresByIdIn(ids).stream()
                    .collect(Collectors.toMap(Movie::getId, m -> m));

            for (MlRecommendationItem item : mlItems) {
                Movie m = movieMap.get(item.getMovieId());
                if (m != null) {
                    MovieCardDto dto = MovieService.toCardDto(m);
                    dto.setMatchScore(item.getScore());
                    candidates.add(dto);
                }
            }
        } else {
            List<Integer> fallbackIds = movieRepository.findSimilarMovieIdsByGenre(movieId, fetchLimit);
            if (!fallbackIds.isEmpty()) {
                Map<Integer, Movie> movieMap = movieRepository.findAllWithGenresByIdIn(fallbackIds).stream()
                        .collect(Collectors.toMap(Movie::getId, m -> m));
                for (Integer id : fallbackIds) {
                    Movie m = movieMap.get(id);
                    if (m != null) {
                        candidates.add(MovieService.toCardDto(m));
                    }
                }
            }
        }

        if (cleanMod == null) {
            return candidates.stream().limit(limit).toList();
        }

        return rerankByVectorModifier(movieId, candidates, cleanMod, limit);
    }

    private List<MovieCardDto> rerankByVectorModifier(
            Integer baseMovieId,
            List<MovieCardDto> baseCandidates,
            String modifier,
            int limit
    ) {
        String modLower = modifier.toLowerCase();
        Set<String> targetGenres = new HashSet<>();
        if (modLower.contains("funny") || modLower.contains("comedy") || modLower.contains("lighthearted")) {
            targetGenres.addAll(List.of("comedy", "animation", "adventure"));
        }
        if (modLower.contains("dark") || modLower.contains("thriller") || modLower.contains("tense") || modLower.contains("suspense")) {
            targetGenres.addAll(List.of("thriller", "mystery", "crime", "horror"));
        }
        if (modLower.contains("family") || modLower.contains("children") || modLower.contains("wholesome")) {
            targetGenres.addAll(List.of("children", "animation", "family", "adventure"));
        }
        if (modLower.contains("sci-fi") || modLower.contains("space") || modLower.contains("future")) {
            targetGenres.addAll(List.of("sci-fi", "fantasy"));
        }
        if (modLower.contains("romantic") || modLower.contains("love") || modLower.contains("emotional")) {
            targetGenres.addAll(List.of("romance", "drama"));
        }

        List<MovieCardDto> semanticMatches = semanticSearch(modifier, 30);
        Map<Integer, Double> semScoreMap = new HashMap<>();
        for (int i = 0; i < semanticMatches.size(); i++) {
            MovieCardDto sm = semanticMatches.get(i);
            semScoreMap.put(sm.getId(), Math.max(0.75, 0.96 - i * 0.008));
        }

        Map<Integer, MovieCardDto> mergedPool = new LinkedHashMap<>();
        for (MovieCardDto c : baseCandidates) {
            if (!Objects.equals(c.getId(), baseMovieId)) {
                mergedPool.put(c.getId(), c);
            }
        }
        for (MovieCardDto sm : semanticMatches) {
            if (!Objects.equals(sm.getId(), baseMovieId) && !mergedPool.containsKey(sm.getId())) {
                mergedPool.put(sm.getId(), sm);
            }
        }

        List<MovieCardDto> scored = new ArrayList<>();
        for (MovieCardDto card : mergedPool.values()) {
            double baseSim = card.getMatchScore() != null ? card.getMatchScore() : 0.72;
            double semBoost = semScoreMap.getOrDefault(card.getId(), 0.0);
            double genreBoost = 0.0;
            if (!targetGenres.isEmpty() && card.getGenres() != null) {
                long matches = card.getGenres().stream()
                        .filter(g -> targetGenres.contains(g.toLowerCase()))
                        .count();
                genreBoost = matches * 0.16;
            }
            double combined = Math.min(0.98, 0.38 * baseSim + 0.42 * (semBoost > 0 ? semBoost : baseSim * 0.8) + genreBoost);
            card.setMatchScore(Math.round(combined * 1000.0) / 1000.0);
            scored.add(card);
        }

        scored.sort(Comparator.comparingDouble(
                (MovieCardDto m) -> m.getMatchScore() != null ? m.getMatchScore() : 0.0
        ).reversed());

        return scored.stream().limit(limit).toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> predictMovieRating(Integer userId, Integer movieId) {
        List<MlRatingItem> userRatings = userId != null
                ? ratingRepository.findRatingsByUserId(userId).stream()
                        .map(r -> new MlRatingItem(r.getMovieId(), r.getScore()))
                        .toList()
                : List.of();

        Optional<Map<String, Object>> mlPred = mlServiceClient.predictRating(userId, movieId, userRatings);
        if (mlPred.isPresent() && mlPred.get().get("predictedScore") != null) {
            return mlPred.get();
        }

        // Personalized fallback using movie IMDb score + user rating profile + genre affinity
        Optional<Movie> movieOpt = movieRepository.findAllWithGenresByIdIn(List.of(movieId)).stream().findFirst();
        double imdbBase = movieOpt.map(m -> m.getVoteAverage() != null ? m.getVoteAverage() / 2.0 : 3.9).orElse(3.9);
        double userAvg = userRatings.isEmpty()
                ? 4.0
                : userRatings.stream().mapToDouble(MlRatingItem::getScore).average().orElse(4.0);

        double genreBonus = 0.0;
        if (userId != null && movieOpt.isPresent()) {
            Set<String> userGenres = userRepository.findByIdWithGenres(userId)
                    .map(User::getLikedGenres)
                    .orElse(Collections.emptySet())
                    .stream()
                    .map(g -> g.getName().toLowerCase())
                    .collect(Collectors.toSet());
            long overlap = movieOpt.get().getGenres().stream()
                    .filter(g -> userGenres.contains(g.getName().toLowerCase()))
                    .count();
            genreBonus = Math.min(0.35, overlap * 0.15);
        }

        double rawPred = 0.55 * imdbBase + 0.45 * userAvg + genreBonus;
        double clamped = Math.round(Math.max(2.5, Math.min(4.9, rawPred)) * 10.0) / 10.0;
        int conf = Math.min(95, 76 + Math.min(16, userRatings.size() * 2) + (genreBonus > 0 ? 4 : 0));

        Map<String, Object> fallback = new LinkedHashMap<>();
        fallback.put("movieId", movieId);
        fallback.put("predictedScore", clamped);
        fallback.put("confidence", conf);
        return fallback;
    }

    @Transactional(readOnly = true)
    public List<MovieCardDto> semanticSearch(String query, int limit) {
        Optional<MlSemanticSearchResponse> responseOpt = mlServiceClient.semanticSearch(query, limit);

        if (responseOpt.isPresent() && responseOpt.get().getItems() != null && !responseOpt.get().getItems().isEmpty()) {
            List<MlRecommendationItem> mlItems = responseOpt.get().getItems();
            List<Integer> ids = mlItems.stream()
                    .map(MlRecommendationItem::getMovieId)
                    .toList();

            Map<Integer, Movie> movieMap = movieRepository.findAllWithGenresByIdIn(ids).stream()
                    .collect(Collectors.toMap(Movie::getId, m -> m));

            List<MovieCardDto> result = new ArrayList<>();
            for (MlRecommendationItem item : mlItems) {
                Movie m = movieMap.get(item.getMovieId());
                if (m != null) {
                    MovieCardDto dto = MovieService.toCardDto(m);
                    dto.setMatchScore(item.getScore());
                    result.add(dto);
                }
            }
            return result;
        }

        log.info("Falling back to text search for query: {}", query);
        return movieService.searchMovies(query, limit);
    }
}
