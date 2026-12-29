package com.movierecsys.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@ConfigurationProperties(prefix = "app")
@Getter
@Setter
public class AppProperties {

    private Jwt jwt = new Jwt();
    private MlService mlService = new MlService();
    private Cors cors = new Cors();
    private Cache cache = new Cache();
    private Google google = new Google();
    private Mail mail = new Mail();

    @Getter @Setter
    public static class Jwt {
        private String secret = "";
        private long expirationMs = 86400000L;
    }

    @Getter @Setter
    public static class MlService {
        private String baseUrl = "http://localhost:8000";
        private String internalKey = "";
        private int connectTimeoutMs = 2000;
        private int readTimeoutMs = 5000;
    }

    @Getter @Setter
    public static class Cors {
        private List<String> allowedOrigins = List.of(
            "http://localhost:5173", "http://localhost:3000");
    }

    @Getter @Setter
    public static class Cache {
        private long recommendationsTtlMinutes = 10;
        private long similarMoviesTtlHours     = 1;
        private long popularMoviesTtlHours     = 1;
        private long genresTtlHours            = 24;
    }

    @Getter @Setter
    public static class Google {
        private String clientId = "";
        private String clientSecret = "";
        private String redirectUri = "http://localhost:8081/api/auth/google/callback";
    }

    @Getter @Setter
    public static class Mail {
        private boolean enabled = false;
        private String from = "noreply@movierecsys.local";
        private String frontendBaseUrl = "http://localhost:5173";
    }
}
