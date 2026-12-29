package com.movierecsys.controller;

import com.movierecsys.dto.auth.AuthResponse;
import com.movierecsys.dto.auth.GoogleLoginRequest;
import com.movierecsys.dto.auth.LoginRequest;
import com.movierecsys.dto.auth.RegisterRequest;
import com.movierecsys.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Tag(name = "Authentication", description = "Endpoints for registration, login, Google OAuth2 account chooser, and Gmail verification")
public class AuthController {

    private final AuthService authService;

    @PostMapping("/register")
    @Operation(summary = "Register a new user (with 6-digit code or Gmail verification link)")
    public ResponseEntity<AuthResponse> register(@Valid @RequestBody RegisterRequest req) {
        AuthResponse res = authService.register(req);
        return ResponseEntity.status(HttpStatus.CREATED).body(res);
    }

    @PostMapping("/login")
    @Operation(summary = "Login with username/email and password")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest req) {
        AuthResponse res = authService.login(req);
        return ResponseEntity.ok(res);
    }

    @GetMapping("/google")
    @Operation(summary = "Redirect to Google OAuth2 Account Chooser")
    public void googleAuthRedirect(HttpServletResponse response) throws IOException {
        String authUrl = authService.getGoogleAuthUrl();
        response.sendRedirect(authUrl);
    }

    @GetMapping("/google/callback")
    @Operation(summary = "Handle Google OAuth2 callback, send Gmail verification link/code, and redirect to frontend")
    public void googleAuthCallback(
            @RequestParam(value = "code", required = false) String code,
            HttpServletResponse response
    ) throws IOException {
        if (code == null || code.isBlank()) {
            response.sendRedirect("http://localhost:5173/login?error=missing_code");
            return;
        }
        String redirectUrl = authService.handleGoogleCallback(code);
        response.sendRedirect(redirectUrl);
    }

    @PostMapping("/google")
    @Operation(summary = "Initiate Google Gmail verification from Google credential or chooser")
    public ResponseEntity<AuthResponse> googleLogin(@Valid @RequestBody GoogleLoginRequest req) {
        AuthResponse res = authService.loginWithGoogle(req);
        return ResponseEntity.ok(res);
    }

    @PostMapping("/send-code")
    @Operation(summary = "Send 6-digit verification code & activation link to Gmail")
    public ResponseEntity<AuthResponse> sendVerificationCode(@RequestBody Map<String, String> body) {
        String email = body.getOrDefault("email", "");
        String username = body.getOrDefault("username", "");
        return ResponseEntity.ok(authService.sendRegisterOtpCode(email, username));
    }

    @PostMapping("/verify-code")
    @Operation(summary = "Verify 6-digit OTP code from Gmail and complete sign-in/registration")
    public ResponseEntity<AuthResponse> verifyOtpCode(@RequestBody Map<String, String> body) {
        String email = body.getOrDefault("email", "");
        String code = body.getOrDefault("code", "");
        return ResponseEntity.ok(authService.verifyOtpCode(email, code));
    }

    @GetMapping("/verify-email")
    @Operation(summary = "Verify Gmail confirmation token from email link and return JWT")
    public ResponseEntity<AuthResponse> verifyEmail(@RequestParam("token") String token) {
        AuthResponse res = authService.verifyEmailToken(token);
        return ResponseEntity.ok(res);
    }
}
