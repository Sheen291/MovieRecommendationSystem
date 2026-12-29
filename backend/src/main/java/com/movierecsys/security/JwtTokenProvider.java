package com.movierecsys.security;

import com.movierecsys.config.AppProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Component
@RequiredArgsConstructor
@Slf4j
public class JwtTokenProvider {

    private final AppProperties props;

    private SecretKey signingKey() {
        return Keys.hmacShaKeyFor(
            props.getJwt().getSecret().getBytes(StandardCharsets.UTF_8));
    }

    public String generateToken(Integer userId, String username) {
        long now = System.currentTimeMillis();
        return Jwts.builder()
            .subject(username)
            .claim("userId", userId)
            .issuedAt(new Date(now))
            .expiration(new Date(now + props.getJwt().getExpirationMs()))
            .signWith(signingKey())
            .compact();
    }

    public String generateEmailVerificationToken(Integer userId, String username, String email) {
        long now = System.currentTimeMillis();
        return Jwts.builder()
            .subject(username)
            .claim("userId", userId)
            .claim("email", email)
            .claim("purpose", "email_verify")
            .issuedAt(new Date(now))
            .expiration(new Date(now + 86400000L))
            .signWith(signingKey())
            .compact();
    }

    public String generatePendingRegistrationToken(
            String username,
            String email,
            String passwordHash,
            String displayName,
            String avatarUrl
    ) {
        long now = System.currentTimeMillis();
        return Jwts.builder()
            .subject(username)
            .claim("email", email)
            .claim("passwordHash", passwordHash)
            .claim("displayName", displayName)
            .claim("avatarUrl", avatarUrl)
            .claim("purpose", "pending_register")
            .issuedAt(new Date(now))
            .expiration(new Date(now + 86400000L))
            .signWith(signingKey())
            .compact();
    }

    public Claims parseToken(String token) {
        return Jwts.parser()
            .verifyWith(signingKey())
            .build()
            .parseSignedClaims(token)
            .getPayload();
    }

    public boolean validateToken(String token) {
        try {
            parseToken(token);
            return true;
        } catch (JwtException | IllegalArgumentException e) {
            log.debug("Invalid JWT: {}", e.getMessage());
            return false;
        }
    }

    public String getUsernameFromToken(String token) {
        return parseToken(token).getSubject();
    }

    public Integer getUserIdFromToken(String token) {
        return parseToken(token).get("userId", Integer.class);
    }
}
