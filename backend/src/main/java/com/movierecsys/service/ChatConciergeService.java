package com.movierecsys.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.movierecsys.dto.movie.ConciergeChatRequest;
import com.movierecsys.dto.movie.ConciergeChatResponse;
import com.movierecsys.dto.movie.MovieCardDto;
import com.movierecsys.dto.recommendation.RecommendationResponseDto;
import com.movierecsys.entity.Genre;
import com.movierecsys.entity.User;
import com.movierecsys.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class ChatConciergeService {

    private static final int MAX_MEMORY_TURNS = 8;

    private final RecommendationOrchestratorService orchestratorService;
    private final MovieService movieService;
    private final UserRepository userRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final RestClient externalRestClient = RestClient.create();

    @Value("${gemini.api.key:${GEMINI_API_KEY:}}")
    private String geminiApiKey;

    @Value("${gemini.model:gemini-2.5-flash}")
    private String geminiModel;

    public enum ConversationScenario {
        PURE_GREETING,
        OUT_OF_SCOPE,
        BORED_OR_TIRED,
        SAD_OR_HEARTBROKEN,
        HAPPY_OR_RELAX,
        THRILL_OR_MIND,
        WATCH_WITH_COMPANY,
        PLOT_MEMORY_SEARCH,
        GENERAL_DISCOVERY
    }

    private record MemoryTurn(
            String userMessage,
            String englishSemanticQuery,
            List<String> genres,
            List<String> recommendedMovieTitles,
            Integer topMovieId) {
    }

    private final Map<String, Deque<MemoryTurn>> sessionMemory = new ConcurrentHashMap<>();

    private static final Pattern YEAR_PATTERN = Pattern.compile("\\b(19[5-9]\\d|20[0-2]\\d)\\b");
    private static final Pattern DECADE_90S = Pattern.compile("(thap nien 90|90s|199x)");
    private static final Pattern DECADE_2000S = Pattern.compile("(thap nien 2000|2000s|200x)");
    private static final Pattern DECADE_2010S = Pattern.compile("(thap nien 2010|2010s|201x)");
    private static final Pattern IMDB_PATTERN = Pattern
            .compile("imdb\\s*(?:tren|tu|>=|>|hon)?\\s*([6-9](?:\\.[0-9])?)");
    private static final Pattern SIMILAR_MOVIE_PATTERN = Pattern.compile(
            "(?:phim\\s+)?(?:giong|tuong tu|na na|nhu\\s+phim|similar to|like)\\s+([\\p{L}0-9\\s:'\\-]{2,45})$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern FOLLOW_UP_REFERENCE_PATTERN = Pattern.compile(
            "(lan truoc|luc nay|vua roi|vua hoi|vua tim|cau truoc|hoi nay|o tren|nhu vay|nhu the|giong cai|giong vay|giong the|phim do|bo do|phim dau|bo dau|phim thu nhat|nhung ban|nhung ma|nhung the loai|doi sang|chuyen sang|nhe nhang hon|hai huoc hon|buon hon|kich tinh hon|previous|last one|like that|but animated|but funny)",
            Pattern.CASE_INSENSITIVE);

    private record GenreRule(String canonicalGenre, String labelVi, List<String> explicitPhrasesNoAccent) {
    }

    private static final List<GenreRule> GENRE_RULES = List.of(
            new GenreRule("Animation", "Ho\u1EA1t h\u00ECnh",
                    List.of("phim hoat hinh", "the loai hoat hinh", "ban hoat hinh", "hoat hinh", "anime", "cartoon",
                            "pixar", "disney", "ghibli")),
            new GenreRule("Romance", "L\u00E3ng m\u1EA1n / T\u00ECnh c\u1EA3m",
                    List.of("phim tinh cam", "phim lang man", "tinh cam buon", "that tinh", "chia tay", "yeu xa",
                            "lang man")),
            new GenreRule("Sci-Fi", "Khoa h\u1ECDc vi\u1EC5n t\u01B0\u1EDFng",
                    List.of("khoa hoc vien tuong", "phim vien tuong", "vien tuong", "sci-fi", "scifi")),
            new GenreRule("Horror", "Kinh d\u1ECB",
                    List.of("phim kinh di", "the loai kinh di", "kinh di", "phim ma", "ma quy", "bong ma", "rung ron",
                            "am anh", "xac song", "zombie")),
            new GenreRule("Action", "H\u00E0nh \u0111\u1ED9ng",
                    List.of("phim hanh dong", "the loai hanh dong", "hanh dong", "vo thuat", "ban sung", "dac vu")),
            new GenreRule("Thriller", "Gi\u1EADt g\u00E2n / Hack n\u00E3o",
                    List.of("phim giat gan", "hack nao", "xoan nao", "tam ly toi pham", "plot twist", "kich tinh")),
            new GenreRule("Comedy", "H\u00E0i h\u01B0\u1EDBc",
                    List.of("phim hai", "hai huoc", "vui nhon", "xa stress", "hai")),
            new GenreRule("Drama", "Ch\u00EDnh k\u1ECBch / T\u00E2m l\u00FD",
                    List.of("phim tam ly", "chinh kich", "chua lanh", "healing", "tam ly")),
            new GenreRule("Mystery", "B\u00ED \u1EA9n / Trinh th\u00E1m",
                    List.of("phim trinh tham", "trinh tham", "pha an", "tham tu", "bi an")),
            new GenreRule("Fantasy", "Gi\u1EA3 t\u01B0\u1EDFng / Ph\u00E9p thu\u1EADt",
                    List.of("phim gia tuong", "gia tuong", "phep thuat", "phu thuy", "than thoai")),
            new GenreRule("Crime", "T\u1ED9i ph\u1EA1m / H\u00ECnh s\u1EF1",
                    List.of("phim hinh su", "phim toi pham", "bang dang", "mafia")),
            new GenreRule("Adventure", "Phi\u00EAu l\u01B0u",
                    List.of("phim phieu luu", "the loai phieu luu", "phieu luu")),
            new GenreRule("Children", "Gia \u0111\u00ECnh / Thi\u1EBFu nhi",
                    List.of("phim gia dinh", "phim thieu nhi", "phim tre em", "gia dinh")),
            new GenreRule("War", "Chi\u1EBFn tranh", List.of("phim chien tranh", "the chien", "chien tranh")),
            new GenreRule("Musical", "\u00C2m nh\u1EA1c", List.of("phim am nhac", "nhac kich", "ca nhac")),
            new GenreRule("Documentary", "T\u00E0i li\u1EC7u", List.of("phim tai lieu")));

    private static final Map<String, String> VIET_TO_ENGLISH_CONCEPTS = new LinkedHashMap<>();

    static {
        VIET_TO_ENGLISH_CONCEPTS.put("bong bay",
                "Up Carl Fredricksen 78-year-old elderly man boy Russell Wilderness Explorer tying thousands of balloons flying house South America adventure animation");
        VIET_TO_ENGLISH_CONCEPTS.put("nam my",
                "South America Paradise Falls balloons flying house Carl Russell exploration");
        VIET_TO_ENGLISH_CONCEPTS.put("sao hoa",
                "The Martian astronaut Mark Watney stranded alone on Mars growing potatoes survival space NASA");
        VIET_TO_ENGLISH_CONCEPTS.put("khoai tay", "astronaut stranded on Mars growing potatoes survival");
        VIET_TO_ENGLISH_CONCEPTS.put("do choi",
                "Toy Story Woody Buzz Lightyear Andy toys come to life animated children");
        VIET_TO_ENGLISH_CONCEPTS.put("giac mo",
                "Inception Dom Cobb stealing secrets subconscious dream sharing mind-bending heist");
        VIET_TO_ENGLISH_CONCEPTS.put("nhac cong",
                "La La Land jazz pianist Sebastian aspiring actress Mia Los Angeles musical romance");
        VIET_TO_ENGLISH_CONCEPTS.put("tau chim", "Titanic Jack and Rose iceberg sinking ocean liner tragic romance");
        VIET_TO_ENGLISH_CONCEPTS.put("vuot nguc",
                "The Shawshank Redemption Andy Dufresne Red prison escape hope banker");
        VIET_TO_ENGLISH_CONCEPTS.put("that tinh",
                "heartbreak breakup sad romance lost love separated lovers emotional tearjerker");
        VIET_TO_ENGLISH_CONCEPTS.put("chia tay", "breakup separated lovers emotional romance moving on");
        VIET_TO_ENGLISH_CONCEPTS.put("yeu xa", "long distance relationship separated lovers romance letters");
        VIET_TO_ENGLISH_CONCEPTS.put("khoc", "emotional tearjerker tragic sad crying moving drama");
        VIET_TO_ENGLISH_CONCEPTS.put("buon", "sad melancholic emotional tragic drama");
        VIET_TO_ENGLISH_CONCEPTS.put("cam dong", "touching heartwarming emotional tearjerker family bond");
        VIET_TO_ENGLISH_CONCEPTS.put("chua lanh", "healing heartwarming peaceful life feel-good comforting");
        VIET_TO_ENGLISH_CONCEPTS.put("du hanh thoi gian", "time travel timeline paradox future past sci-fi");
        VIET_TO_ENGLISH_CONCEPTS.put("vong lap thoi gian", "time loop repeating the same day temporal paradox");
        VIET_TO_ENGLISH_CONCEPTS.put("hack nao", "mind-bending psychological thriller plot twist mystery");
        VIET_TO_ENGLISH_CONCEPTS.put("plot twist", "unexpected twist ending mystery psychological thriller");
        VIET_TO_ENGLISH_CONCEPTS.put("vu tru", "outer space astronauts galaxy wormhole interstellar");
        VIET_TO_ENGLISH_CONCEPTS.put("gia dinh", "family bond parents children heartwarming home");
        VIET_TO_ENGLISH_CONCEPTS.put("hoc duong", "high school teen coming of age youth friendship first love");
        VIET_TO_ENGLISH_CONCEPTS.put("tinh ban", "friendship loyal companions journey bond");
        VIET_TO_ENGLISH_CONCEPTS.put("sinh ton", "survival wilderness stranded danger rescue");
        VIET_TO_ENGLISH_CONCEPTS.put("bao thu", "revenge vengeance action thriller justice");
        VIET_TO_ENGLISH_CONCEPTS.put("cuop", "heist bank robbery clever plan crime crew");
        VIET_TO_ENGLISH_CONCEPTS.put("tham tu", "detective murder mystery investigation crime whodunit");
        VIET_TO_ENGLISH_CONCEPTS.put("xac song", "zombie apocalypse undead virus survival horror");
        VIET_TO_ENGLISH_CONCEPTS.put("sieu anh hung", "superhero comic book powers villain avengers");
        VIET_TO_ENGLISH_CONCEPTS.put("tri tue nhan tao", "artificial intelligence sentient robot technology future");
    }

    private record ExtractedIntent(
            boolean isPersonalTasteRequest,
            String similarMovieTitle,
            String englishSemanticQuery,
            List<String> genres,
            List<String> genreLabelsVi,
            Integer yearFrom,
            Integer yearTo,
            Double minImdb,
            ConversationScenario scenario,
            String customReplyVi,
            boolean usedGemini,
            boolean usedConversationMemory,
            String referencedTopicLabel) {
    }

    @Transactional(readOnly = true)
    public ConciergeChatResponse chat(String rawMessage, Integer userId) {
        return chat(ConciergeChatRequest.builder().message(rawMessage).build(), userId);
    }

    @Transactional(readOnly = true)
    public ConciergeChatResponse chat(ConciergeChatRequest request, Integer userId) {
        if (userId == null) {
            return ConciergeChatResponse.builder()
                    .reply("Vui l\u00F2ng \u0111\u0103ng nh\u1EADp t\u00E0i kho\u1EA3n \u0111\u1EC3 b\u1EAft \u0111\u1EA7u tr\u00F2 chuy\u1EC7n c\u00F9ng tr\u1EE3 l\u00FD \u0111i\u1EC7n \u1EA3nh AI Echo nh\u00E9!")
                    .badge("Y\u00EAu c\u1EA7u \u0111\u0103ng nh\u1EADp")
                    .movies(List.of())
                    .build();
        }
        String sessionKey = "user:" + userId;
        if (Boolean.TRUE.equals(request.getResetMemory())) {
            sessionMemory.remove(sessionKey);
        }

        String message = request.getMessage() == null ? "" : request.getMessage().trim();
        if (message.isEmpty()) {
            return ConciergeChatResponse.builder()
                    .reply("B\u1EA1n h\u00E3y chia s\u1EBB t\u00E2m tr\u1EA1ng h\u00F4m nay ho\u1EB7c k\u1EC3 m\u1ED9t v\u00E0i chi ti\u1EBFt b\u1ED9 phim b\u1EA1n \u0111ang mu\u1ED1n t\u00ECm nh\u00E9, m\u00ECnh lu\u00F4n s\u1EB5n s\u00E0ng l\u1EAFng nghe!")
                    .badge("Hint")
                    .movies(List.of())
                    .build();
        }

        List<String> userLikedGenres = new ArrayList<>();
        String userDisplayName = null;
        if (userId != null) {
            Optional<User> userOpt = userRepository.findById(userId);
            if (userOpt.isPresent()) {
                User u = userOpt.get();
                userDisplayName = StringUtils.hasText(u.getDisplayName()) ? u.getDisplayName() : u.getUsername();
                if (u.getLikedGenres() != null) {
                    userLikedGenres = u.getLikedGenres().stream().map(Genre::getName).sorted().toList();
                }
            }
        }

        List<MemoryTurn> recentMemory = buildEffectiveMemory(sessionKey, request.getHistory());

        final List<String> finalLikedGenres = userLikedGenres;
        final String finalDisplayName = userDisplayName;

        ExtractedIntent intent = tryExtractWithGemini(message, finalLikedGenres, finalDisplayName, recentMemory)
                .orElseGet(() -> extractIntentWithTranslationFallback(message, finalLikedGenres, recentMemory));

        if (intent.scenario() == ConversationScenario.PURE_GREETING) {
            String greetingReply = composePureGreetingReply(userLikedGenres, userDisplayName);
            return ConciergeChatResponse.builder()
                    .reply(greetingReply)
                    .badge(intent.usedGemini() ? "Gemini 2.5 Flash" : "Echo")
                    .translatedQuery("")
                    .matchedGenres(userLikedGenres)
                    .movies(List.of())
                    .build();
        }

        if (intent.scenario() == ConversationScenario.OUT_OF_SCOPE) {
            return ConciergeChatResponse.builder()
                    .reply("Mình là **Echo**, trợ lý chuyên tìm kiếm và gợi ý phim nên chưa hỗ trợ các chủ đề ngoài điện ảnh (như lập trình, bài tập hay tin tức). Bạn muốn tìm phim theo thể loại, cốt truyện hay tâm trạng nào hôm nay không?")
                    .badge(intent.usedGemini() ? "Gemini 2.5 Flash" : "Echo")
                    .translatedQuery("")
                    .matchedGenres(List.of())
                    .movies(List.of())
                    .build();
        }

        // Skip direct seed-movie lookup when the user requests a genre override (e.g. animated version)
        if (StringUtils.hasText(intent.similarMovieTitle()) && intent.genres().isEmpty()) {
            List<MovieCardDto> foundSeeds = movieService.searchMovies(intent.similarMovieTitle(), 3);
            if (!foundSeeds.isEmpty()) {
                MovieCardDto seed = foundSeeds.get(0);
                List<MovieCardDto> simMovies = orchestratorService.getSimilarMovies(seed.getId(), "both", 5, null);
                recordTurnInMemory(sessionKey, message, "Similar to " + seed.getTitle(), seed.getGenres(), simMovies);
                return ConciergeChatResponse.builder()
                        .reply(String.format(
                                "D\u1EF1a tr\u00EAn c\u1ED1t truy\u1EC7n v\u00E0 th\u1EC3 lo\u1EA1i c\u1EE7a **%s (%s)**, \u0111\u00E2y l\u00E0 %d b\u1ED9 phim c\u00F3 \u0111\u1ED9 t\u01B0\u01A1ng \u0111\u1ED3ng ng\u1EEF ngh\u0129a cao nh\u1EA5t:",
                                seed.getTitle(),
                                seed.getReleaseYear() != null ? seed.getReleaseYear() : "Film",
                                simMovies.size()))
                        .badge(intent.usedGemini() ? "Gemini 2.5 Flash" : "Similar AI")
                        .translatedQuery("Similar to: " + seed.getTitle())
                        .matchedGenres(seed.getGenres())
                        .movies(simMovies)
                        .build();
            }
        }

        if (intent.isPersonalTasteRequest()) {
            if (userId != null) {
                RecommendationResponseDto recDto = orchestratorService.getRecommendationsForUser(userId, 12, "auto",
                        null);
                List<MovieCardDto> recMovies = (recDto != null && recDto.getItems() != null)
                        ? recDto.getItems().stream()
                                .limit(5)
                                .map(it -> {
                                    MovieCardDto card = it.getMovie();
                                    card.setMatchScore(it.getScore());
                                    return card;
                                })
                                .toList()
                        : List.of();

                recordTurnInMemory(sessionKey, message, "Personalized Hybrid Profile", userLikedGenres, recMovies);

                String genreNote = userLikedGenres.isEmpty()
                        ? "l\u1ECBch s\u1EED ch\u1EA5m \u0111i\u1EC3m c\u1EE7a b\u1EA1n"
                        : "gu th\u1EC3 lo\u1EA1i y\u00EAu th\u00EDch c\u1EE7a b\u1EA1n ("
                                + String.join(", ", userLikedGenres) + ")";
                String reply = String.format(
                        "D\u1EF1a tr\u00EAn %s v\u00E0 m\u00F4 h\u00ECnh Hybrid AI (\u03B1=%.2f), m\u00ECnh ch\u1ECDn ra %d b\u1ED9 phim h\u1EE3p gu b\u1EA1n nh\u1EA5t. B\u1EA1n b\u1EA5m v\u00E0o t\u1EEBng phim \u0111\u1EC3 xem chi ti\u1EBFt nh\u00E9!",
                        genreNote,
                        recDto != null ? recDto.getAlpha() : 0.5,
                        recMovies.size());

                return ConciergeChatResponse.builder()
                        .reply(reply)
                        .badge(intent.usedGemini() ? "Gemini 2.5 Flash" : "Hybrid AI")
                        .translatedQuery("Personalized Hybrid SVD + MiniLM Profile")
                        .matchedGenres(userLikedGenres)
                        .movies(recMovies)
                        .build();
            } else {
                List<MovieCardDto> topPopular = movieService.getPopularMovies(null, 5);
                recordTurnInMemory(sessionKey, message, "Top Popular Catalog", List.of(), topPopular);
                return ConciergeChatResponse.builder()
                        .reply("B\u1EA1n ch\u01B0a \u0111\u0103ng nh\u1EADp n\u00EAn m\u00ECnh g\u1EE3i \u00FD 5 b\u1ED9 phim th\u1ECBnh h\u00E0nh \u0111\u01B0\u1EE3c \u0111\u00E1nh gi\u00E1 cao nh\u1EA5t hi\u1EC7n nay. H\u00E3y \u0111\u0103ng nh\u1EADp \u0111\u1EC3 m\u00ECnh c\u00E1 nh\u00E2n h\u00F3a chu\u1EA9n x\u00E1c theo gu c\u1EE7a ri\u00EAng b\u1EA1n nh\u00E9!")
                        .badge("Trending")
                        .translatedQuery("Top Popular Catalog")
                        .movies(topPopular)
                        .build();
            }
        }

        String semanticQuery = StringUtils.hasText(intent.englishSemanticQuery())
                ? intent.englishSemanticQuery()
                : message;

        List<MovieCardDto> candidates = new ArrayList<>(
                orchestratorService.semanticSearch(semanticQuery, 60));

        calibrateAndRankSemanticCandidates(candidates, userLikedGenres);

        // Avoid repeating the previous turn's top movie on follow-up queries
        Set<String> prevTitlesLower = new HashSet<>();
        if (intent.usedConversationMemory() && !recentMemory.isEmpty()) {
            MemoryTurn lastTurn = recentMemory.get(recentMemory.size() - 1);
            if (lastTurn.recommendedMovieTitles() != null && !lastTurn.recommendedMovieTitles().isEmpty()) {
                prevTitlesLower.add(lastTurn.recommendedMovieTitles().get(0).toLowerCase());
            }
        }

        List<MovieCardDto> filtered = candidates.stream()
                .filter(m -> {
                    if (!prevTitlesLower.isEmpty() && m.getTitle() != null
                            && prevTitlesLower.contains(m.getTitle().toLowerCase())) {
                        return false;
                    }
                    if (!intent.genres().isEmpty()) {
                        List<String> mGenres = m.getGenres() != null ? m.getGenres() : List.of();
                        boolean anyMatch = intent.genres().stream()
                                .anyMatch(target -> mGenres.stream().anyMatch(g -> g.equalsIgnoreCase(target)));
                        if (!anyMatch)
                            return false;
                    }
                    if (intent.yearFrom() != null
                            && (m.getReleaseYear() == null || m.getReleaseYear() < intent.yearFrom())) {
                        return false;
                    }
                    if (intent.yearTo() != null
                            && (m.getReleaseYear() == null || m.getReleaseYear() > intent.yearTo())) {
                        return false;
                    }
                    if (intent.minImdb() != null
                            && (m.getVoteAverage() == null || m.getVoteAverage().doubleValue() < intent.minImdb())) {
                        return false;
                    }
                    return true;
                })
                .limit(4)
                .toList();

        if (filtered.isEmpty() && !candidates.isEmpty()) {
            filtered = candidates.stream().limit(4).toList();
        }

        recordTurnInMemory(sessionKey, message, semanticQuery, intent.genres(), filtered);

        ReplyOutcome replyOutcome = composeEmpatheticVietnameseReply(
                message,
                intent,
                filtered,
                userLikedGenres,
                userDisplayName,
                recentMemory);

        String activeBadge = (intent.usedGemini() || replyOutcome.usedGemini())
                ? "Gemini 2.5 Flash"
                : (intent.usedConversationMemory() ? "Memory + Semantic AI" : "Semantic AI");

        return ConciergeChatResponse.builder()
                .reply(replyOutcome.reply())
                .badge(activeBadge)
                .translatedQuery(semanticQuery)
                .matchedGenres(intent.genres())
                .movies(filtered)
                .build();
    }

    private record ReplyOutcome(String reply, boolean usedGemini) {
    }

    private List<MemoryTurn> buildEffectiveMemory(
            String sessionKey,
            List<ConciergeChatRequest.ChatHistoryTurnDto> clientHistory) {
        List<MemoryTurn> turns = new ArrayList<>();
        if (clientHistory != null && !clientHistory.isEmpty()) {
            String pendingUserMsg = null;
            for (ConciergeChatRequest.ChatHistoryTurnDto item : clientHistory) {
                if (item == null || !StringUtils.hasText(item.getText()))
                    continue;
                if ("user".equalsIgnoreCase(item.getSender())) {
                    pendingUserMsg = item.getText().trim();
                } else if ("bot".equalsIgnoreCase(item.getSender()) && pendingUserMsg != null) {
                    List<String> titles = item.getMovieTitles() != null ? item.getMovieTitles() : List.of();
                    List<String> genres = item.getMatchedGenres() != null ? item.getMatchedGenres() : List.of();
                    String tQuery = StringUtils.hasText(item.getTranslatedQuery()) ? item.getTranslatedQuery()
                            : pendingUserMsg;
                    turns.add(new MemoryTurn(pendingUserMsg, tQuery, genres, titles, null));
                    pendingUserMsg = null;
                }
            }
        }
        if (turns.isEmpty()) {
            Deque<MemoryTurn> serverDeque = sessionMemory.get(sessionKey);
            if (serverDeque != null) {
                synchronized (serverDeque) {
                    turns.addAll(serverDeque);
                }
            }
        }
        if (turns.size() > 6) {
            return turns.subList(turns.size() - 6, turns.size());
        }
        return turns;
    }

    private void recordTurnInMemory(
            String sessionKey,
            String userMsg,
            String englishSemanticQuery,
            List<String> genres,
            List<MovieCardDto> movies) {
        List<String> titles = movies == null
                ? List.of()
                : movies.stream().map(MovieCardDto::getTitle).filter(Objects::nonNull).limit(4).toList();
        Integer topId = (movies != null && !movies.isEmpty()) ? movies.get(0).getId() : null;

        Deque<MemoryTurn> deque = sessionMemory.computeIfAbsent(sessionKey, k -> new ArrayDeque<>());
        synchronized (deque) {
            deque.addLast(
                    new MemoryTurn(userMsg, englishSemanticQuery, genres != null ? genres : List.of(), titles, topId));
            while (deque.size() > MAX_MEMORY_TURNS) {
                deque.removeFirst();
            }
        }
    }

    // Supports both Google AI Studio and Vertex Express API keys; sets thinkingBudget=0 to prevent empty outputs.
    private Optional<String> executeGeminiGenerateContent(
            String promptText,
            double temperature,
            int maxOutputTokens,
            boolean jsonOutput) {
        if (!StringUtils.hasText(geminiApiKey)) {
            return Optional.empty();
        }
        String key = geminiApiKey.trim();
        if (key.contains("YourGeminiApiKeyHere") || key.length() < 15) {
            return Optional.empty();
        }

        Map<String, Object> genConfig = new LinkedHashMap<>();
        genConfig.put("temperature", temperature);
        genConfig.put("maxOutputTokens", maxOutputTokens);
        genConfig.put("thinkingConfig", Map.of("thinkingBudget", 0));
        if (jsonOutput) {
            genConfig.put("responseMimeType", "application/json");
        }

        Map<String, Object> body = Map.of(
                "contents", List.of(
                        Map.of("role", "user", "parts", List.of(Map.of("text", promptText)))),
                "generationConfig", genConfig);

        String modelName = StringUtils.hasText(geminiModel) ? geminiModel.trim() : "gemini-2.5-flash";
        List<String> candidateUrls = new ArrayList<>();
        if (key.startsWith("AQ.")) {
            candidateUrls.add("https://aiplatform.googleapis.com/v1/publishers/google/models/" + modelName
                    + ":generateContent?key=" + key);
            candidateUrls.add("https://generativelanguage.googleapis.com/v1beta/models/" + modelName
                    + ":generateContent?key=" + key);
        } else {
            candidateUrls.add("https://generativelanguage.googleapis.com/v1beta/models/" + modelName
                    + ":generateContent?key=" + key);
            candidateUrls.add("https://aiplatform.googleapis.com/v1/publishers/google/models/" + modelName
                    + ":generateContent?key=" + key);
        }

        for (String url : candidateUrls) {
            try {
                String rawJson = externalRestClient.post()
                        .uri(URI.create(url))
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(body)
                        .retrieve()
                        .body(String.class);

                if (!StringUtils.hasText(rawJson)) {
                    continue;
                }

                JsonNode root = objectMapper.readTree(rawJson);
                JsonNode partsNode = root.at("/candidates/0/content/parts");
                if (partsNode.isArray()) {
                    StringBuilder sb = new StringBuilder();
                    for (JsonNode part : partsNode) {
                        if (!part.path("thought").asBoolean(false) && part.hasNonNull("text")) {
                            sb.append(part.get("text").asText());
                        }
                    }
                    String textOut = sb.toString().trim();
                    if (StringUtils.hasText(textOut)) {
                        return Optional.of(textOut);
                    }
                }
            } catch (Exception e) {
                log.warn("Gemini endpoint {} returned error: {}",
                        url.substring(0, Math.min(url.indexOf("?key="), url.length())),
                        e.getMessage());
            }
        }
        return Optional.empty();
    }

    private String formatMemoryForPrompt(List<MemoryTurn> memory) {
        if (memory == null || memory.isEmpty()) {
            return "None (this is the first turn).";
        }
        StringBuilder sb = new StringBuilder();
        int idx = 1;
        for (MemoryTurn t : memory) {
            sb.append(String.format(
                    "Turn %d - User asked: \"%s\" | Extracted English Plot/Theme: \"%s\" | Recommended Movies: %s\n",
                    idx++,
                    t.userMessage(),
                    t.englishSemanticQuery(),
                    t.recommendedMovieTitles().isEmpty() ? "[]" : String.join(", ", t.recommendedMovieTitles())));
        }
        return sb.toString().trim();
    }

    private Optional<ExtractedIntent> tryExtractWithGemini(
            String userMessage,
            List<String> userLikedGenres,
            String userDisplayName,
            List<MemoryTurn> recentMemory) {
        if (!StringUtils.hasText(geminiApiKey)) {
            return Optional.empty();
        }
        try {
            String memoryContext = formatMemoryForPrompt(recentMemory);
            String systemPrompt = String.format(
                    """
                            You are the intent & memory analyzer for "Echo", an AI Movie Concierge.
                            Recent Conversation History:
                            %s

                            Current User Message: "%s"

                            CRITICAL RULES:
                            - SCOPE GUARDRAIL: If the user asks about topics completely unrelated to movies, cinema, or sharing a mood/weather/context to relax or watch something (for example: debugging code, programming, math/homework, writing emails, general trivia, politics, medical/legal advice), you MUST set "scenario": "OUT_OF_SCOPE" and leave "englishSemanticQuery" empty.
                            - Casual mood/context sharing (e.g., "hôm nay trời nắng quá", "đang chán quá", "mới chia tay") is IN-SCOPE: map it to an appropriate mood/discovery scenario and generate fitting English movie theme keywords.
                            - MULTI-TURN MEMORY: If the user refers to a previous turn (e.g., "tương tự cái tôi hỏi lần trước", "giống phim lúc nãy nhưng bản hoạt hình", "giống bộ đầu tiên nhưng hài hước hơn", "nhẹ nhàng hơn", "còn phim nào như vậy nữa không"), you MUST resolve what they asked or what movie was recommended in the Recent Conversation History above, and combine that previous plot/movie theme with their new constraint (such as adding "Animation" to `genres` or shifting the tone in `englishSemanticQuery`).
                            - Allowed canonical `genres` values ONLY: Animation, Romance, Sci-Fi, Horror, Action, Thriller, Comedy, Drama, Mystery, Fantasy, Crime, Adventure, Children, War, Musical, Documentary.

                            Return ONLY a valid JSON object:
                            {
                              "isPersonalTasteRequest": false,
                              "similarMovieTitle": null,
                              "englishSemanticQuery": "rich English plot keywords combining any referenced previous turn's movie/plot with the current request",
                              "genres": ["Animation"],
                              "yearFrom": null,
                              "yearTo": null,
                              "minImdb": null,
                              "scenario": "PLOT_MEMORY_SEARCH",
                              "usedConversationMemory": true,
                              "referencedTopicLabel": "short Vietnamese description of the previous topic/movie if referenced, or null"
                            }
                            Scenario must be one of: PURE_GREETING, OUT_OF_SCOPE, BORED_OR_TIRED, SAD_OR_HEARTBROKEN, HAPPY_OR_RELAX, THRILL_OR_MIND, WATCH_WITH_COMPANY, PLOT_MEMORY_SEARCH, GENERAL_DISCOVERY.
                            """,
                    memoryContext, userMessage);

            Optional<String> rawTextOpt = executeGeminiGenerateContent(systemPrompt, 0.15, 600, true);
            if (rawTextOpt.isEmpty()) {
                return Optional.empty();
            }

            String jsonText = rawTextOpt.get().trim();
            if (jsonText.startsWith("```")) {
                jsonText = jsonText.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }

            JsonNode parsed = objectMapper.readTree(jsonText);
            boolean isPersonal = parsed.path("isPersonalTasteRequest").asBoolean(false);
            String simTitle = parsed.path("similarMovieTitle").isTextual()
                    ? parsed.path("similarMovieTitle").asText(null)
                    : null;
            String engQuery = parsed.path("englishSemanticQuery").asText("");
            boolean usedMem = parsed.path("usedConversationMemory").asBoolean(false);
            String refLabel = parsed.path("referencedTopicLabel").isTextual()
                    ? parsed.path("referencedTopicLabel").asText(null)
                    : null;

            List<String> genres = new ArrayList<>();
            if (parsed.path("genres").isArray()) {
                for (JsonNode g : parsed.path("genres")) {
                    if (StringUtils.hasText(g.asText())) {
                        genres.add(g.asText());
                    }
                }
            }
            Integer yFrom = parsed.path("yearFrom").isNumber() ? parsed.path("yearFrom").asInt() : null;
            Integer yTo = parsed.path("yearTo").isNumber() ? parsed.path("yearTo").asInt() : null;
            Double mImdb = parsed.path("minImdb").isNumber() ? parsed.path("minImdb").asDouble() : null;

            String scStr = parsed.path("scenario").asText("GENERAL_DISCOVERY");
            ConversationScenario scenario;
            try {
                scenario = ConversationScenario.valueOf(scStr);
            } catch (Exception e) {
                scenario = ConversationScenario.GENERAL_DISCOVERY;
            }

            return Optional.of(new ExtractedIntent(
                    isPersonal,
                    simTitle,
                    engQuery,
                    genres,
                    genres,
                    yFrom,
                    yTo,
                    mImdb,
                    scenario,
                    null,
                    true,
                    usedMem,
                    refLabel));
        } catch (Exception e) {
            log.warn("Gemini intent extraction failed ({}); falling back to multi-turn neural translation parser.",
                    e.getMessage());
            return Optional.empty();
        }
    }

    private ExtractedIntent extractIntentWithTranslationFallback(
            String rawMessage,
            List<String> userLikedGenres,
            List<MemoryTurn> recentMemory) {
        String disambiguated = disambiguateVietnameseConjunctions(rawMessage);
        String norm = removeAccents(disambiguated.toLowerCase()).replaceAll("\\s+", " ").trim();

        List<String> matchedGenres = new ArrayList<>();
        List<String> matchedLabelsVi = new ArrayList<>();
        for (GenreRule rule : GENRE_RULES) {
            for (String phrase : rule.explicitPhrasesNoAccent()) {
                Pattern p = Pattern.compile("(?<![a-z0-9])" + Pattern.quote(phrase) + "(?![a-z0-9])");
                if (p.matcher(norm).find()) {
                    if (!matchedGenres.contains(rule.canonicalGenre())) {
                        matchedGenres.add(rule.canonicalGenre());
                        matchedLabelsVi.add(rule.labelVi());
                    }
                    break;
                }
            }
        }

        boolean hasFollowUpPhrase = FOLLOW_UP_REFERENCE_PATTERN.matcher(norm).find();
        boolean isShortRefinement = norm.split("\\s+").length <= 10
                && (norm.startsWith("nhung ") || norm.startsWith("con ") || norm.startsWith("the con ")
                        || norm.contains("ban hoat hinh") || norm.contains("nhu vay"));
        boolean useMemory = (hasFollowUpPhrase || isShortRefinement) && recentMemory != null && !recentMemory.isEmpty();

        if (!useMemory) {
            Matcher simMatcher = SIMILAR_MOVIE_PATTERN.matcher(norm);
            if (simMatcher.find()) {
                String candidateTitle = simMatcher.group(1)
                        .replaceAll("\\b(phim|bo phim|movie|film|cai|lan truoc|luc nay)\\b", "")
                        .trim();
                if (candidateTitle.length() >= 2 && candidateTitle.length() <= 40 && matchedGenres.isEmpty()) {
                    return new ExtractedIntent(
                            false, candidateTitle, candidateTitle, List.of(), List.of(),
                            null, null, null, ConversationScenario.PLOT_MEMORY_SEARCH, null,
                            false, false, null);
                }
            }
        }

        boolean personalRequest = !useMemory && (norm.contains("gu cua toi")
                || norm.contains("gu cua minh")
                || norm.contains("hop voi toi")
                || norm.contains("hop voi minh")
                || norm.contains("hop gu")
                || norm.contains("goi y cho toi")
                || norm.contains("goi y cho minh"));

        ConversationScenario scenario = detectConversationScenario(rawMessage, norm);

        if (scenario == ConversationScenario.OUT_OF_SCOPE) {
            return new ExtractedIntent(
                    false, null, "", List.of(), List.of(),
                    null, null, null, ConversationScenario.OUT_OF_SCOPE, null,
                    false, false, null);
        }

        Integer yearFrom = null;
        Integer yearTo = null;
        if (DECADE_90S.matcher(norm).find()) {
            yearFrom = 1990;
            yearTo = 1999;
        } else if (DECADE_2000S.matcher(norm).find()) {
            yearFrom = 2000;
            yearTo = 2009;
        } else if (DECADE_2010S.matcher(norm).find()) {
            yearFrom = 2010;
            yearTo = 2019;
        } else {
            Matcher ym = YEAR_PATTERN.matcher(norm);
            if (ym.find()) {
                int y = Integer.parseInt(ym.group(1));
                yearFrom = y;
                yearTo = y;
            }
        }

        Double minImdb = null;
        Matcher imdbMatcher = IMDB_PATTERN.matcher(norm);
        if (imdbMatcher.find()) {
            try {
                minImdb = Double.parseDouble(imdbMatcher.group(1));
            } catch (NumberFormatException ignored) {
            }
        } else if (norm.contains("diem cao") || norm.contains("kinh dien") || norm.contains("hay nhat")) {
            minImdb = 7.5;
        }

        List<String> semanticParts = new ArrayList<>();
        String referencedTopicLabel = null;

        if (useMemory) {
            MemoryTurn lastTurn = recentMemory.get(recentMemory.size() - 1);
            if (StringUtils.hasText(lastTurn.englishSemanticQuery())) {
                semanticParts.add(lastTurn.englishSemanticQuery());
            }
            if (lastTurn.recommendedMovieTitles() != null && !lastTurn.recommendedMovieTitles().isEmpty()) {
                String topPrevMovie = lastTurn.recommendedMovieTitles().get(0);
                semanticParts.add(topPrevMovie);
                referencedTopicLabel = topPrevMovie + " (\"" + lastTurn.userMessage() + "\")";
            } else {
                referencedTopicLabel = "\"" + lastTurn.userMessage() + "\"";
            }
            if (matchedGenres.isEmpty() && lastTurn.genres() != null && !lastTurn.genres().isEmpty()) {
                matchedGenres.addAll(lastTurn.genres());
            }
            scenario = ConversationScenario.PLOT_MEMORY_SEARCH;
        }

        String cleanedForTranslation = rawMessage.replaceAll(
                "(?ui)(t\u01B0\u01A1ng t\u1EF1 c\u00E1i t\u00F4i h\u1ECFi l\u1EA7n tr\u01B0\u1EDBc|c\u00E1i t\u00F4i h\u1ECFi l\u1EA7n tr\u01B0\u1EDBc|l\u1EA7n tr\u01B0\u1EDBc|l\u00FAc n\u00E3y|v\u1EEBa r\u1ED3i|v\u1EEBa h\u1ECFi|gi\u1ED1ng c\u00E1i tr\u01B0\u1EDBc|nh\u01B0ng b\u1EA3n|nh\u01B0ng m\u00E0|t\u00ECm phim)",
                " ").trim();

        if (StringUtils.hasText(cleanedForTranslation)) {
            translateVietnameseToEnglishFreeGtx(cleanedForTranslation).ifPresent(semanticParts::add);
        }

        String moodExpansion = buildMoodThemeExpansion(scenario, matchedGenres, userLikedGenres);
        if (scenario == ConversationScenario.BORED_OR_TIRED || scenario == ConversationScenario.SAD_OR_HEARTBROKEN) {
            semanticParts.add(moodExpansion);
        }

        for (Map.Entry<String, String> entry : VIET_TO_ENGLISH_CONCEPTS.entrySet()) {
            if (norm.contains(entry.getKey().trim())) {
                semanticParts.add(entry.getValue());
            }
        }

        if (!matchedGenres.isEmpty()) {
            semanticParts.add(String.join(" ", matchedGenres));
        }

        if (semanticParts.isEmpty()) {
            semanticParts.add(rawMessage);
        }

        String finalEnglishQuery = String.join(" ", semanticParts).replaceAll("\\s+", " ").trim();

        return new ExtractedIntent(
                personalRequest && matchedGenres.isEmpty(),
                null,
                finalEnglishQuery,
                matchedGenres,
                matchedLabelsVi,
                yearFrom,
                yearTo,
                minImdb,
                scenario,
                null,
                false,
                useMemory,
                referencedTopicLabel);
    }

    private ReplyOutcome composeEmpatheticVietnameseReply(
            String rawMessage,
            ExtractedIntent intent,
            List<MovieCardDto> movies,
            List<String> userLikedGenres,
            String userDisplayName,
            List<MemoryTurn> recentMemory) {
        if (StringUtils.hasText(intent.customReplyVi())) {
            return new ReplyOutcome(intent.customReplyVi(), intent.usedGemini());
        }
        if (movies.isEmpty()) {
            return new ReplyOutcome(
                    "\u0110\u1EEBng lo nh\u00E9, m\u00ECnh \u0111ang t\u00ECm k\u1EF9 trong kho phim nh\u01B0ng m\u00F4 t\u1EA3 n\u00E0y h\u01A1i hi\u1EBFm m\u1ED9t ch\u00FAt. B\u1EA1n th\u1EED k\u1EC3 th\u00EAm m\u1ED9t v\u00E0i chi ti\u1EBFt nh\u1ECF ho\u1EB7c t\u00E2m tr\u1EA1ng b\u1EA1n mong mu\u1ED1n \u0111\u1EC3 m\u00ECnh l\u1ECDc l\u1EA1i ngay cho b\u1EA1n nh\u00E9!",
                    false);
        }

        if (StringUtils.hasText(geminiApiKey)) {
            Optional<String> llmReplyOpt = callGeminiForConversationalReply(
                    rawMessage, movies, userLikedGenres, userDisplayName, recentMemory);
            if (llmReplyOpt.isPresent()) {
                return new ReplyOutcome(llmReplyOpt.get(), true);
            }
        }

        MovieCardDto topPick = movies.get(0);
        String secondPickTitle = movies.size() > 1 ? movies.get(1).getTitle() : null;
        int matchPercent = topPick.getMatchScore() != null ? (int) Math.round(topPick.getMatchScore() * 100) : 92;

        if (intent.usedConversationMemory() && StringUtils.hasText(intent.referencedTopicLabel())) {
            String genreDesc = intent.genreLabelsVi().isEmpty()
                    ? "theo \u00FD b\u1EA1n v\u1EEBa y\u00EAu c\u1EA7u"
                    : "phi\u00EAn b\u1EA3n **" + String.join(", ", intent.genreLabelsVi()) + "**";
            return new ReplyOutcome(
                    String.format(
                            "M\u00ECnh nh\u1EDB c\u00E2u h\u1ECFi l\u1EA7n tr\u01B0\u1EDBc c\u1EE7a b\u1EA1n v\u1EC1 **%s** r\u1ED3i! Gi\u1EEF nguy\u00EAn tinh th\u1EA7n v\u00E0 c\u1ED1t truy\u1EC7n \u0111\u00F3 nh\u01B0ng chuy\u1EC3n sang %s, m\u00ECnh g\u1EE3i \u00FD ngay **%s** (\u0111\u1ED9 kh\u1EDBp ng\u1EEF ngh\u0129a **%d%%**)%s. B\u1EA1n b\u1EA5m v\u00E0o xem th\u1EED ngay b\u00EAn d\u01B0\u1EDBi nh\u00E9!",
                            intent.referencedTopicLabel(),
                            genreDesc,
                            topPick.getTitle(),
                            matchPercent,
                            secondPickTitle != null ? " c\u00F9ng v\u1EDBi **" + secondPickTitle + "**" : ""),
                    false);
        }

        String personalTouch = "";
        if (userLikedGenres != null && !userLikedGenres.isEmpty()) {
            personalTouch = " (\u0111\u01B0\u1EE3c tinh ch\u1EC9nh th\u00EAm theo s\u1EDF th\u00EDch phim **"
                    + String.join(", ", userLikedGenres.stream().limit(2).toList()) + "** c\u1EE7a b\u1EA1n)";
        }

        String fallbackReply = switch (intent.scenario()) {
            case BORED_OR_TIRED -> String.format(
                    "\u0110\u1EEBng lo nh\u00E9! Nh\u1EEFng l\u00FAc \u0111ang c\u1EA3m th\u1EA5y bu\u1ED3n ch\u00E1n hay m\u1EC7t m\u1ECFi th\u1EBF n\u00E0y, ch\u1EC9 c\u1EA7n \u0111\u1EAFm m\u00ECnh v\u00E0o m\u1ED9t b\u1ED9 phim c\u00F3 nh\u1ECBp \u0111i\u1EC7u cu\u1ED1n h\u00FAt ngay t\u1EEB \u0111\u1EA7u l\u00E0 tinh th\u1EA7n s\u1EBD ph\u1EA5n ch\u1EA5n l\u00EAn h\u1EA3n. M\u00ECnh c\u00F3 nh\u1EEFng b\u1ED9 phim n\u00E0y ch\u1EAFc ch\u1EAFn s\u1EBD l\u00E0m v\u1EEBa l\u00F2ng b\u1EA1n%s \u2014 d\u1EABn \u0111\u1EA7u l\u00E0 **%s**%s. B\u1EA1n b\u1EA5m v\u00E0o xem th\u1EED Trailer ngay b\u00EAn d\u01B0\u1EDBi nh\u00E9!",
                    personalTouch,
                    topPick.getTitle(),
                    secondPickTitle != null ? " c\u00F9ng v\u1EDBi **" + secondPickTitle + "**" : "");
            case SAD_OR_HEARTBROKEN -> String.format(
                    "Nghe b\u1EA1n chia s\u1EBB m\u00E0 m\u00ECnh \u0111\u1ED3ng c\u1EA3m th\u1EADt s\u1EF1... \u0110\u1EEBng bu\u1ED3n qu\u00E1 nh\u00E9, h\u00E3y \u0111\u1EC3 nh\u1EEFng th\u01B0\u1EDBc phim d\u1ECBu d\u00E0ng v\u00E0 s\u00E2u l\u1EAFng l\u00E0m b\u1EA1n \u0111\u1ED3ng h\u00E0nh c\u00F9ng b\u1EA1n. M\u00ECnh \u0111\u00E3 ch\u1ECDn l\u1ECDc ri\u00EAng cho b\u1EA1n nh\u1EEFng t\u00E1c ph\u1EA9m ch\u1EA1m \u0111\u1EBFn tr\u00E1i tim nh\u1EA5t%s, \u0111\u1EB7c bi\u1EC7t l\u00E0 **%s** (\u0111\u1ED9 \u0111\u1ED3ng \u0111i\u1EC7u c\u1EA3m x\u00FAc **%d%%**).",
                    personalTouch,
                    topPick.getTitle(),
                    matchPercent);
            case HAPPY_OR_RELAX -> String.format(
                    "Tuy\u1EC7t v\u1EDDi lu\u00F4n! N\u1EBFu b\u1EA1n \u0111ang mu\u1ED1n x\u1EA3 h\u01A1i v\u00E0 n\u1EA1p \u0111\u1EA7y n\u0103ng l\u01B0\u1EE3ng t\u00EDch c\u1EF1c, danh s\u00E1ch phim d\u01B0\u1EDBi \u0111\u00E2y ch\u1EAFc ch\u1EAFn s\u1EBD l\u00E0m b\u1EA1n h\u00E0i l\u00F2ng%s. N\u1ED5i b\u1EADt nh\u1EA5t l\u00E0 **%s**!",
                    personalTouch,
                    topPick.getTitle());
            case THRILL_OR_MIND -> String.format(
                    "Chu\u1EA9n gu \u0111i\u1EC7n \u1EA3nh k\u1ECBch t\u00EDnh r\u1ED3i \u0111\u00E2y! **%s** (\u0111\u1ED9 kh\u1EDBp **%d%%**) v\u00E0 c\u00E1c b\u1ED9 phim b\u00EAn d\u01B0\u1EDBi%s ch\u1EAFc ch\u1EAFn s\u1EBD cu\u1ED1n b\u1EA1n v\u00E0o m\u1EA1ch truy\u1EC7n ngay t\u1EEB nh\u1EEFng ph\u00FAt \u0111\u1EA7u ti\u00EAn!",
                    topPick.getTitle(),
                    matchPercent,
                    personalTouch);
            case WATCH_WITH_COMPANY -> String.format(
                    "M\u1ED9t bu\u1ED5i xem phim c\u00F3 ng\u01B0\u1EDDi \u0111\u1ED3ng h\u00E0nh th\u00EC ch\u1ECDn \u0111\u00FAng b\u1ED9 phim s\u1EBD l\u00E0m c\u1EA3 bu\u1ED5i t\u1ED1i \u0111\u00E1ng nh\u1EDB h\u01A1n r\u1EA5t nhi\u1EC1u! M\u00ECnh g\u1EE3i \u00FD ngay cho b\u1EA1n **%s**%s.",
                    topPick.getTitle(),
                    personalTouch);
            case PLOT_MEMORY_SEARCH -> String.format(
                    "Nghe b\u1EA1n t\u1EA3 chi ti\u1EBFt c\u1ED1t truy\u1EC7n n\u00E0y l\u00E0 m\u00ECnh nh\u1EADn ra ngay! B\u1ED9 phim kh\u1EDBp nh\u1EA5t v\u1EDBi m\u00F4 t\u1EA3 c\u1EE7a b\u1EA1n trong kho d\u1EEF li\u1EC7u ch\u00EDnh l\u00E0 **%s** (\u0111\u1ED9 kh\u1EDBp ng\u1EEF ngh\u0129a l\u00EAn t\u1EDBi **%d%%**)%s.",
                    topPick.getTitle(),
                    matchPercent,
                    personalTouch);
            default -> String.format(
                    "M\u00ECnh hi\u1EC3u ngay \u00FD b\u1EA1n \u0111\u00E3 t\u00ECm ki\u1EBFm r\u1ED3i! M\u00ECnh \u0111\u1EC1 xu\u1EA5t ngay **%s** (\u0111\u1ED9 kh\u1EDBp AI **%d%%**) c\u00F9ng nh\u1EEFng b\u1ED9 phim \u0111\u1EB7c s\u1EAFc b\u00EAn d\u01B0\u1EDBi%s.",
                    topPick.getTitle(),
                    matchPercent,
                    personalTouch);
        };
        return new ReplyOutcome(fallbackReply, false);
    }

    private Optional<String> callGeminiForConversationalReply(
            String userMessage,
            List<MovieCardDto> matchedMovies,
            List<String> userLikedGenres,
            String userDisplayName,
            List<MemoryTurn> recentMemory) {
        String movieSummary = matchedMovies.stream()
                .map(m -> String.format("%s (%s, match %d%%)",
                        m.getTitle(),
                        m.getGenres() != null ? String.join("/", m.getGenres()) : "",
                        m.getMatchScore() != null ? Math.round(m.getMatchScore() * 100) : 90))
                .collect(Collectors.joining("; "));

        String memoryContext = formatMemoryForPrompt(recentMemory);

        String prompt = String.format(
                """
                        Bạn là "Echo", trợ lý điện ảnh AI (Movie Concierge) tinh tế, ấm áp và có trí nhớ hội thoại.
                        Lịch sử trò chuyện gần đây:
                        %s

                        Tin nhắn hiện tại của người dùng (%s, thích thể loại %s): "%s"
                        Các bộ phim thực tế tìm được trong cơ sở dữ liệu: [%s].

                        Hãy viết đoạn phản hồi ngắn gọn (2-3 câu, tối đa 80 từ) bằng Tiếng Việt tự nhiên:
                        1. Nếu người dùng đang hỏi nối tiếp câu trước (ví dụ "như lần trước nhưng bản hoạt hình"), hãy nhắc lại khéo léo mối liên hệ với câu hỏi/bộ phim ở lượt trước để họ thấy bạn nhớ rõ cuộc trò chuyện.
                        2. Giới thiệu bộ phim đứng đầu danh sách (in đậm bằng **Tên Phim**) và giải thích ngắn gọn vì sao nó hợp với yêu cầu của họ. Chỉ nhắc tới phim có trong danh sách đã cho.
                        """,
                memoryContext,
                userDisplayName != null ? userDisplayName : "bạn",
                (userLikedGenres != null && !userLikedGenres.isEmpty()) ? String.join(", ", userLikedGenres)
                        : "đa dạng",
                userMessage,
                movieSummary);

        return executeGeminiGenerateContent(prompt, 0.65, 800, false);
    }

    private ConversationScenario detectConversationScenario(String rawMessage, String normalized) {
        String[] words = normalized.split("\\s+");
        if (words.length <= 6 && (normalized.equals("xin chao")
                || normalized.equals("chao")
                || normalized.equals("hello")
                || normalized.equals("hi")
                || normalized.equals("alo")
                || normalized.contains("ban la ai")
                || normalized.contains("ten gi")
                || normalized.equals("cam on")
                || normalized.equals("thank you"))) {
            return ConversationScenario.PURE_GREETING;
        }

        boolean mentionsMovie = normalized.contains("phim")
                || normalized.contains("movie")
                || normalized.contains("film");
        if (!mentionsMovie && (normalized.contains("debug")
                || normalized.contains("code")
                || normalized.contains("java")
                || normalized.contains("python")
                || normalized.contains("sql")
                || normalized.contains("error")
                || normalized.contains("exception")
                || normalized.contains("giai toan")
                || normalized.contains("bai tap")
                || normalized.contains("viet mail"))) {
            return ConversationScenario.OUT_OF_SCOPE;
        }

        if (normalized.contains("buon chan") || normalized.contains("chan qua") || normalized.contains("chan nan")
                || normalized.contains("dang chan") || normalized.contains("met moi") || normalized.contains("stress")
                || normalized.contains("khong biet xem gi")) {
            return ConversationScenario.BORED_OR_TIRED;
        }
        if (normalized.contains("that tinh") || normalized.contains("chia tay") || normalized.contains("buon qua")
                || normalized.contains("dang buon") || normalized.contains("khoc") || normalized.contains("co don")) {
            return ConversationScenario.SAD_OR_HEARTBROKEN;
        }
        if (normalized.contains("nguoi yeu") || normalized.contains("ban gai") || normalized.contains("ban trai")
                || normalized.contains("gia dinh") || normalized.contains("ru ban")) {
            return ConversationScenario.WATCH_WITH_COMPANY;
        }
        if (normalized.contains("hai huoc") || normalized.contains("vui ve") || normalized.contains("cuoi")
                || normalized.contains("giai tri")) {
            return ConversationScenario.HAPPY_OR_RELAX;
        }
        if (normalized.contains("hack nao") || normalized.contains("cang thang") || normalized.contains("kich tinh")
                || normalized.contains("kinh di") || normalized.contains("bi an")
                || normalized.contains("plot twist")) {
            return ConversationScenario.THRILL_OR_MIND;
        }
        if (normalized.contains("phim gi") || normalized.contains("ke ve") || normalized.contains("co canh")
                || normalized.contains("ong gia") || normalized.contains("bong bay") || words.length >= 9) {
            return ConversationScenario.PLOT_MEMORY_SEARCH;
        }
        return ConversationScenario.GENERAL_DISCOVERY;
    }

    private String buildMoodThemeExpansion(
            ConversationScenario scenario,
            List<String> matchedGenres,
            List<String> userLikedGenres) {
        String userGenreHint = (userLikedGenres == null || userLikedGenres.isEmpty())
                ? ""
                : " " + String.join(" ", userLikedGenres.stream().limit(2).toList());

        return switch (scenario) {
            case BORED_OR_TIRED ->
                "exciting uplifting feel-good adventure comedy heartwarming entertaining movie to cure boredom"
                        + userGenreHint;
            case SAD_OR_HEARTBROKEN ->
                "emotional heartwarming comforting romance drama healing life-affirming tearjerker" + userGenreHint;
            case HAPPY_OR_RELAX ->
                "hilarious comedy fun lighthearted feel-good laugh adventure family";
            case THRILL_OR_MIND ->
                "mind-bending psychological thriller mystery suspense plot twist intense";
            case WATCH_WITH_COMPANY ->
                "romantic heartwarming family adventure crowd-pleaser emotional journey" + userGenreHint;
            default ->
                matchedGenres.isEmpty() ? ("popular acclaimed movie" + userGenreHint) : String.join(" ", matchedGenres);
        };
    }

    private void calibrateAndRankSemanticCandidates(List<MovieCardDto> candidates, List<String> userLikedGenres) {
        if (candidates == null || candidates.isEmpty()) {
            return;
        }
        double maxRaw = candidates.stream()
                .mapToDouble(m -> m.getMatchScore() != null ? m.getMatchScore() : 0.0)
                .max()
                .orElse(0.0);

        if (maxRaw <= 1e-6) {
            return;
        }

        Set<String> likedSet = userLikedGenres == null
                ? Set.of()
                : userLikedGenres.stream().map(String::toLowerCase).collect(Collectors.toSet());

        double ceiling = maxRaw >= 0.40 ? 0.96 : maxRaw >= 0.28 ? 0.92 : 0.88;

        for (MovieCardDto m : candidates) {
            double raw = m.getMatchScore() != null ? Math.max(0.0, m.getMatchScore()) : 0.0;
            double rel = raw / maxRaw;
            double calibrated = ceiling * Math.pow(rel, 0.45);

            if (!likedSet.isEmpty() && m.getGenres() != null) {
                long shared = m.getGenres().stream()
                        .filter(g -> likedSet.contains(g.toLowerCase()))
                        .count();
                calibrated = Math.min(0.97, calibrated + shared * 0.015);
            }
            m.setMatchScore(Math.round(calibrated * 1000.0) / 1000.0);
        }

        candidates.sort(Comparator.comparingDouble(
                (MovieCardDto m) -> m.getMatchScore() != null ? m.getMatchScore() : 0.0).reversed());
    }

    private Optional<String> translateVietnameseToEnglishFreeGtx(String textVi) {
        if (!StringUtils.hasText(textVi)) {
            return Optional.empty();
        }
        try {
            String encoded = URLEncoder.encode(textVi, StandardCharsets.UTF_8);
            URI uri = URI.create(
                    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=vi&tl=en&dt=t&q="
                            + encoded);
            String raw = externalRestClient.get()
                    .uri(uri)
                    .header("User-Agent", "Mozilla/5.0")
                    .retrieve()
                    .body(String.class);

            if (!StringUtils.hasText(raw)) {
                return Optional.of(textVi);
            }

            JsonNode root = objectMapper.readTree(raw);
            JsonNode sentences = root.get(0);
            if (sentences == null || !sentences.isArray()) {
                return Optional.of(textVi);
            }

            StringBuilder translated = new StringBuilder();
            for (JsonNode part : sentences) {
                if (part.isArray() && part.size() > 0 && part.get(0).isTextual()) {
                    translated.append(part.get(0).asText()).append(" ");
                }
            }

            String result = translated.toString().trim();
            if (result.contains("%20") || result.contains("%C") || result.contains("%E")) {
                result = URLDecoder.decode(result, StandardCharsets.UTF_8);
            }

            result = result
                    .replaceAll(
                            "(?i)\\b(can i ask what movie|what movie has|find me|i want to watch|recommend me|a movie about|movies about|film about)\\b",
                            " ")
                    .replaceAll("\\s+", " ")
                    .trim();

            return StringUtils.hasText(result) ? Optional.of(result) : Optional.of(textVi);
        } catch (Exception e) {
            log.debug("Fallback GTX translate failed ({}); using original query text.", e.getMessage());
            return Optional.of(textVi);
        }
    }

    private String composePureGreetingReply(List<String> userLikedGenres, String userDisplayName) {
        if (StringUtils.hasText(userDisplayName)) {
            return String.format(
                    "Ch\u00E0o %s nh\u00E9! M\u00ECnh l\u00E0 **Echo** \u2014 ng\u01B0\u1EDDi b\u1EA1n \u0111\u1ED3ng h\u00E0nh \u0111i\u1EC7n \u1EA3nh c\u1EE7a ri\u00EAng b\u1EA1n \u0111\u00E2y. H\u00F4m nay t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n th\u1EBF n\u00E0o, hay b\u1EA1n \u0111ang nh\u1EDB mang m\u00E1ng c\u1ED1t truy\u1EC7n b\u1ED9 phim n\u00E0o c\u1EA7n m\u00ECnh t\u00ECm gi\u00FAp kh\u00F4ng?",
                    userDisplayName);
        }
        return "Ch\u00E0o b\u1EA1n nh\u00E9! M\u00ECnh l\u00E0 **Echo** \u2014 tr\u1EE3 l\u00FD \u0111i\u1EC7n \u1EA3nh AI c\u1EE7a b\u1EA1n. B\u1EA5t k\u1EC3 h\u00F4m nay b\u1EA1n \u0111ang vui, \u0111ang bu\u1ED3n ch\u00E1n, hay ch\u1EC9 nh\u1EDB mang m\u00E1ng m\u1ED9t c\u1EA3nh phim, c\u1EE9 k\u1EC3 t\u1EF1 nhi\u00EAn cho m\u00ECnh nghe nh\u00E9!";
    }

    private static String disambiguateVietnameseConjunctions(String text) {
        if (text == null)
            return "";
        return text.replaceAll("(?ui)(?<=^|\\s)phim\\s+m\u00E0(?=\\s|$)", "phim")
                .replaceAll("(?ui)(?<=^|\\s)(m\u00E0|m\u00E1|m\u00E3|m\u1EA3|m\u1EA1)(?=\\s|$)", " ");
    }

    private static String removeAccents(String input) {
        if (input == null)
            return "";
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD);
        return normalized.replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('\u0111', 'd')
                .replace('\u0110', 'D');
    }
}