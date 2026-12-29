package com.movierecsys.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.lang.NonNull;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
@Slf4j
public class AuthRateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;
    private static final int MAX_LOGIN_ATTEMPTS_PER_MIN = 10;
    private static final int MAX_OTP_ATTEMPTS_PER_MIN = 5;

    private final Map<String, Deque<Long>> hitBuckets = new ConcurrentHashMap<>();

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain) throws ServletException, IOException {

        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
        response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
        response.setHeader(
                "Content-Security-Policy",
                "default-src 'self'; " +
                        "img-src 'self' data: https://image.tmdb.org https://images.unsplash.com https://api.dicebear.com https://lh3.googleusercontent.com; "
                        +
                        "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; " +
                        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
                        "font-src 'self' https://fonts.gstatic.com; " +
                        "connect-src 'self';");

        String path = request.getRequestURI();
        String method = request.getMethod();

        if ("POST".equalsIgnoreCase(method) && path != null && path.startsWith("/api/auth/")) {
            boolean isOtpEndpoint = path.endsWith("/send-code") || path.endsWith("/verify-code");
            int maxAllowed = isOtpEndpoint ? MAX_OTP_ATTEMPTS_PER_MIN : MAX_LOGIN_ATTEMPTS_PER_MIN;
            String bucketGroup = isOtpEndpoint ? "otp" : "auth";
            String clientIp = extractClientIp(request);
            String key = bucketGroup + ":" + clientIp;

            long retryAfterSec = checkAndRecordHit(key, maxAllowed);
            if (retryAfterSec > 0) {
                log.warn("Rate limit exceeded on {} from IP {}", path, clientIp);
                response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
                response.setHeader("Retry-After", String.valueOf(retryAfterSec));
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                response.getWriter().write(
                        "{\"status\":429,\"message\":\"Too many authentication attempts. Please wait "
                                + retryAfterSec + " seconds before trying again.\"}");
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private long checkAndRecordHit(String key, int maxAllowed) {
        long now = System.currentTimeMillis();
        long cutoff = now - WINDOW_MS;
        Deque<Long> q = hitBuckets.computeIfAbsent(key, k -> new ConcurrentLinkedDeque<>());

        synchronized (q) {
            while (!q.isEmpty() && q.peekFirst() <= cutoff) {
                q.pollFirst();
            }
            if (q.size() >= maxAllowed) {
                Long oldest = q.peekFirst();
                long waitMs = oldest != null ? Math.max(1000L, WINDOW_MS - (now - oldest)) : WINDOW_MS;
                return Math.max(1L, waitMs / 1000L);
            }
            q.addLast(now);
            return 0L;
        }
    }

    private String extractClientIp(HttpServletRequest request) {
        String cfIp = request.getHeader("CF-Connecting-IP");
        if (StringUtils.hasText(cfIp)) {
            return cfIp.trim();
        }
        String xff = request.getHeader("X-Forwarded-For");
        if (StringUtils.hasText(xff)) {
            return xff.split(",")[0].trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr() : "unknown";
    }
}
