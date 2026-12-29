package com.movierecsys.service;

import com.movierecsys.config.AppProperties;
import com.movierecsys.dto.auth.AuthResponse;
import com.movierecsys.dto.auth.GoogleLoginRequest;
import com.movierecsys.dto.auth.LoginRequest;
import com.movierecsys.dto.auth.RegisterRequest;
import com.movierecsys.entity.Genre;
import com.movierecsys.entity.User;
import com.movierecsys.exception.BadRequestException;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import com.movierecsys.security.JwtTokenProvider;
import io.jsonwebtoken.Claims;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
@Slf4j
public class AuthService {

    private final UserRepository userRepository;
    private final RatingRepository ratingRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;

    @Autowired(required = false)
    private AppProperties appProperties;

    @Autowired(required = false)
    private EmailService emailService;

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public record PendingOtpEntry(
            String otpCode,
            String pendingToken,
            long expiresAtMs
    ) {}

    private final Map<String, PendingOtpEntry> otpStore = new ConcurrentHashMap<>();

    private String generateSixDigitCode() {
        int num = 100000 + SECURE_RANDOM.nextInt(900000);
        return String.valueOf(num);
    }

    private String deriveUniqueUsername(String baseCandidate) {
        String clean = baseCandidate == null ? "" : baseCandidate.replaceAll("[^a-zA-Z0-9_]", "");
        if (clean.length() < 3) {
            clean = "user_" + (clean.isEmpty() ? "movie" : clean);
        }
        if (clean.length() > 40) {
            clean = clean.substring(0, 40);
        }
        String candidate = clean;
        int suffix = 1;
        while (userRepository.existsByUsername(candidate)) {
            candidate = clean + "_" + suffix;
            suffix++;
        }
        return candidate;
    }

    public String getGoogleAuthUrl() {
        String clientId = appProperties != null && appProperties.getGoogle() != null
                ? appProperties.getGoogle().getClientId()
                : "";
        String redirectUri = appProperties != null && appProperties.getGoogle() != null
                ? appProperties.getGoogle().getRedirectUri()
                : "http://localhost:8081/api/auth/google/callback";

        if (clientId == null || clientId.isBlank()) {
            String feUrl = appProperties != null && appProperties.getMail() != null
                    ? appProperties.getMail().getFrontendBaseUrl()
                    : "http://localhost:5173";
            return feUrl + "/login?googleChooser=1";
        }

        return UriComponentsBuilder.fromHttpUrl("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("client_id", clientId.trim())
                .queryParam("redirect_uri", redirectUri.trim())
                .queryParam("response_type", "code")
                .queryParam("scope", "openid email profile")
                .queryParam("access_type", "offline")
                .queryParam("prompt", "select_account")
                .build()
                .toUriString();
    }

    @SuppressWarnings("unchecked")
    public String handleGoogleCallback(String code) {
        String feUrl = appProperties != null && appProperties.getMail() != null
                ? appProperties.getMail().getFrontendBaseUrl()
                : "http://localhost:5173";

        try {
            String clientId = appProperties.getGoogle().getClientId().trim();
            String clientSecret = appProperties.getGoogle().getClientSecret().trim();
            String redirectUri = appProperties.getGoogle().getRedirectUri().trim();

            MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
            form.add("code", code);
            form.add("client_id", clientId);
            form.add("client_secret", clientSecret);
            form.add("redirect_uri", redirectUri);
            form.add("grant_type", "authorization_code");

            Map<String, Object> tokenRes = RestClient.create()
                    .post()
                    .uri("https://oauth2.googleapis.com/token")
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(Map.class);

            if (tokenRes == null || tokenRes.get("access_token") == null) {
                return feUrl + "/login?error=oauth_token_failed";
            }

            String accessToken = String.valueOf(tokenRes.get("access_token"));
            Map<String, Object> userInfo = RestClient.create()
                    .get()
                    .uri("https://www.googleapis.com/oauth2/v2/userinfo")
                    .header("Authorization", "Bearer " + accessToken)
                    .retrieve()
                    .body(Map.class);

            if (userInfo == null || userInfo.get("email") == null) {
                return feUrl + "/login?error=oauth_userinfo_failed";
            }

            String email = String.valueOf(userInfo.get("email")).trim().toLowerCase();
            String name = String.valueOf(userInfo.getOrDefault("name", email.split("@")[0])).trim();
            String picture = userInfo.get("picture") != null ? String.valueOf(userInfo.get("picture")).trim() : null;

            AuthResponse pending = initiateGmailVerification(email, name, picture, null);

            UriComponentsBuilder redirectBuilder = UriComponentsBuilder.fromHttpUrl(feUrl + "/login")
                    .queryParam("pendingEmail", email)
                    .queryParam("googleSelected", "1");
            if (pending.getDevVerifyUrl() != null) {
                redirectBuilder.queryParam("devVerifyUrl", pending.getDevVerifyUrl());
            }
            if (pending.getDevOtpCode() != null) {
                redirectBuilder.queryParam("devOtpCode", pending.getDevOtpCode());
            }
            return redirectBuilder.build().encode().toUriString();
        } catch (Exception e) {
            log.error("Google OAuth2 callback error: {}", e.getMessage());
            return feUrl + "/login?error=oauth_failed";
        }
    }

    public AuthResponse initiateGmailVerification(
            String rawEmail,
            String preferredName,
            String avatarUrl,
            String rawPassword
    ) {
        String email = rawEmail == null ? "" : rawEmail.trim().toLowerCase();
        if (email.isBlank() || !email.contains("@")) {
            throw new BadRequestException("Please enter a valid Gmail address.");
        }

        String baseUsername = (preferredName != null && !preferredName.isBlank())
                ? preferredName.trim()
                : email.split("@")[0];
        String passwordHash = (rawPassword != null && !rawPassword.isBlank())
                ? passwordEncoder.encode(rawPassword)
                : passwordEncoder.encode(UUID.randomUUID().toString());

        String verifyToken = jwtTokenProvider.generatePendingRegistrationToken(
                baseUsername,
                email,
                passwordHash,
                preferredName != null && !preferredName.isBlank() ? preferredName.trim() : baseUsername,
                avatarUrl
        );

        String otpCode = generateSixDigitCode();
        otpStore.put(email, new PendingOtpEntry(otpCode, verifyToken, System.currentTimeMillis() + 15 * 60 * 1000L));

        String devVerifyUrl = null;
        String devOtp = null;
        if (emailService != null) {
            emailService.sendVerificationEmail(email, baseUsername, verifyToken, otpCode);
            boolean mailEnabled = appProperties != null
                    && appProperties.getMail() != null
                    && appProperties.getMail().isEnabled();
            if (!mailEnabled) {
                devVerifyUrl = emailService.buildVerifyUrl(verifyToken);
                devOtp = otpCode;
            }
        }

        return AuthResponse.builder()
                .token(null)
                .username(baseUsername)
                .pendingVerification(true)
                .pendingEmail(email)
                .message("A verification link and 6-digit code have been sent to " + email + ". Please check your Gmail inbox to confirm!")
                .devVerifyUrl(devVerifyUrl)
                .devOtpCode(devOtp)
                .build();
    }

    public AuthResponse sendRegisterOtpCode(String email, String username) {
        String cleanEmail = email == null ? "" : email.trim().toLowerCase();
        if (cleanEmail.isBlank() || !cleanEmail.contains("@")) {
            throw new BadRequestException("Please enter a valid email address first.");
        }
        if (userRepository.existsByEmail(cleanEmail)) {
            throw new BadRequestException("This email is already registered. Please sign in instead.");
        }
        return initiateGmailVerification(cleanEmail, username, null, null);
    }

    @Transactional
    public AuthResponse register(RegisterRequest req) {
        String username = req.getUsername().trim();
        String email = req.getEmail().trim().toLowerCase();

        if (userRepository.existsByUsername(username)) {
            throw new BadRequestException("Username is already taken");
        }
        if (userRepository.existsByEmail(email)) {
            throw new BadRequestException("Email is already registered");
        }

        String providedCode = req.getVerificationCode() != null ? req.getVerificationCode().trim() : "";
        if (!providedCode.isEmpty()) {
            PendingOtpEntry entry = otpStore.get(email);
            if (entry == null || System.currentTimeMillis() > entry.expiresAtMs() || !entry.otpCode().equals(providedCode)) {
                throw new BadRequestException("Invalid or expired 6-digit verification code.");
            }
            otpStore.remove(email);

            User newUser = new User();
            newUser.setUsername(username);
            newUser.setDisplayName(username);
            newUser.setEmail(email);
            newUser.setPasswordHash(passwordEncoder.encode(req.getPassword()));
            newUser.setMovielensUserId(null);
            newUser.setCreatedAt(LocalDateTime.now());
            newUser.setLikedGenres(new HashSet<>());
            User saved = userRepository.save(newUser);
            return buildAuthResponse(saved);
        }

        return initiateGmailVerification(email, username, null, req.getPassword());
    }

    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest req) {
        String identifier = req.getUsernameOrEmail().trim();

        User user = userRepository.findByUsernameWithGenres(identifier)
                .or(() -> userRepository.findByEmail(identifier.toLowerCase())
                        .flatMap(u -> userRepository.findByIdWithGenres(u.getId())))
                .orElseThrow(() -> new BadCredentialsException("Invalid username or password"));

        if (!passwordEncoder.matches(req.getPassword(), user.getPasswordHash())) {
            throw new BadCredentialsException("Invalid username or password");
        }

        return buildAuthResponse(user);
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public AuthResponse loginWithGoogle(GoogleLoginRequest req) {
        String credential = req.getCredential().trim();
        String email;
        String name;
        String picture = null;

        if (credential.startsWith("chooser-email:")) {
            email = credential.substring("chooser-email:".length()).trim().toLowerCase();
            name = email.split("@")[0];
        } else {
            Map<String, Object> payload;
            try {
                payload = RestClient.create()
                        .get()
                        .uri("https://oauth2.googleapis.com/tokeninfo?id_token={token}", credential)
                        .retrieve()
                        .body(Map.class);
            } catch (Exception e) {
                log.warn("Google ID token verification failed: {}", e.getMessage());
                throw new BadCredentialsException("Invalid or expired Google token");
            }

            if (payload == null || payload.get("email") == null) {
                throw new BadCredentialsException("Could not retrieve Gmail address from Google token");
            }

            String configuredClientId = appProperties != null && appProperties.getGoogle() != null
                    ? appProperties.getGoogle().getClientId()
                    : "";
            String aud = String.valueOf(payload.getOrDefault("aud", ""));
            if (configuredClientId != null && !configuredClientId.isBlank() && !configuredClientId.equals(aud)) {
                throw new BadCredentialsException("Google Client ID mismatch");
            }

            email = String.valueOf(payload.get("email")).trim().toLowerCase();
            name = String.valueOf(payload.getOrDefault("name", email.split("@")[0])).trim();
            if (payload.get("picture") != null) {
                picture = String.valueOf(payload.get("picture"));
            }
        }

        return initiateGmailVerification(email, name, picture, null);
    }

    @Transactional
    public AuthResponse verifyOtpCode(String rawEmail, String rawCode) {
        String email = rawEmail == null ? "" : rawEmail.trim().toLowerCase();
        String code = rawCode == null ? "" : rawCode.trim();
        PendingOtpEntry entry = otpStore.get(email);
        if (entry == null || System.currentTimeMillis() > entry.expiresAtMs() || !entry.otpCode().equals(code)) {
            throw new BadRequestException("Invalid or expired 6-digit verification code.");
        }
        otpStore.remove(email);
        return verifyEmailToken(entry.pendingToken());
    }

    @Transactional
    public AuthResponse verifyEmailToken(String token) {
        if (!jwtTokenProvider.validateToken(token)) {
            throw new BadRequestException("Verification link is invalid or has expired (24h)");
        }
        Claims claims = jwtTokenProvider.parseToken(token);
        String purpose = claims.get("purpose", String.class);

        if ("pending_register".equals(purpose)) {
            String email = claims.get("email", String.class);
            String requestedUsername = claims.getSubject();
            String passwordHash = claims.get("passwordHash", String.class);
            String displayName = claims.get("displayName", String.class);
            String avatarUrl = claims.get("avatarUrl", String.class);

            if (email == null || email.isBlank()) {
                throw new BadRequestException("Invalid verification token payload");
            }
            otpStore.remove(email.toLowerCase());

            Optional<User> existingByEmail = userRepository.findByEmail(email.toLowerCase())
                    .flatMap(u -> userRepository.findByIdWithGenres(u.getId()));
            if (existingByEmail.isPresent()) {
                return buildAuthResponse(existingByEmail.get());
            }

            String finalUsername = deriveUniqueUsername(requestedUsername);

            User newUser = new User();
            newUser.setUsername(finalUsername);
            newUser.setDisplayName(displayName != null && !displayName.isBlank() ? displayName : finalUsername);
            newUser.setAvatarUrl(avatarUrl);
            newUser.setEmail(email.toLowerCase());
            newUser.setPasswordHash(
                    passwordHash != null && !passwordHash.isBlank()
                            ? passwordHash
                            : passwordEncoder.encode(UUID.randomUUID().toString())
            );
            newUser.setMovielensUserId(null);
            newUser.setCreatedAt(LocalDateTime.now());
            newUser.setLikedGenres(new HashSet<>());

            User savedUser = userRepository.save(newUser);
            log.info("Verified Gmail & created user account: {} ({})", savedUser.getUsername(), savedUser.getEmail());
            return buildAuthResponse(savedUser);
        }

        Integer userId = claims.get("userId", Integer.class);
        if (userId == null) {
            throw new BadRequestException("Verification token is missing user information");
        }

        User user = userRepository.findByIdWithGenres(userId)
                .orElseThrow(() -> new BadRequestException("User not found"));

        return buildAuthResponse(user);
    }

    private AuthResponse buildAuthResponse(User user) {
        long ratingCount = ratingRepository.countByUserId(user.getId());
        List<String> likedGenres = user.getLikedGenres() != null
                ? user.getLikedGenres().stream().map(Genre::getName).sorted().toList()
                : Collections.emptyList();

        boolean needsOnboarding = (ratingCount == 0 && likedGenres.isEmpty());
        String jwt = jwtTokenProvider.generateToken(user.getId(), user.getUsername());
        String effectiveDisplayName = (user.getDisplayName() != null && !user.getDisplayName().isBlank())
                ? user.getDisplayName()
                : user.getUsername();

        return AuthResponse.builder()
                .token(jwt)
                .tokenType("Bearer")
                .userId(user.getId())
                .username(user.getUsername())
                .displayName(effectiveDisplayName)
                .avatarUrl(user.getAvatarUrl())
                .ratingCount(ratingCount)
                .likedGenres(likedGenres)
                .needsOnboarding(needsOnboarding)
                .pendingVerification(false)
                .build();
    }
}
