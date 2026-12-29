package com.movierecsys.service;

import com.movierecsys.dto.auth.AuthResponse;
import com.movierecsys.dto.auth.LoginRequest;
import com.movierecsys.dto.auth.RegisterRequest;
import com.movierecsys.entity.User;
import com.movierecsys.exception.BadRequestException;
import com.movierecsys.repository.RatingRepository;
import com.movierecsys.repository.UserRepository;
import com.movierecsys.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.Collections;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RatingRepository ratingRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private JwtTokenProvider jwtTokenProvider;

    @InjectMocks
    private AuthService authService;

    private User sampleUser;

    @BeforeEach
    void setUp() {
        sampleUser = new User();
        sampleUser.setId(101);
        sampleUser.setUsername("alice");
        sampleUser.setEmail("alice@test.local");
        sampleUser.setPasswordHash("hashed_pwd");
        sampleUser.setLikedGenres(Collections.emptySet());
    }

    @Test
    @DisplayName("Register initiates Gmail verification and returns pendingVerification=true")
    void register_success() {
        RegisterRequest req = new RegisterRequest("alice", "alice@test.local", "secret123");

        when(userRepository.existsByUsername("alice")).thenReturn(false);
        when(userRepository.existsByEmail("alice@test.local")).thenReturn(false);
        when(passwordEncoder.encode("secret123")).thenReturn("hashed_pwd");
        when(jwtTokenProvider.generatePendingRegistrationToken(anyString(), anyString(), anyString(), any(), any()))
                .thenReturn("pending.verify.token");

        AuthResponse res = authService.register(req);

        assertNotNull(res);
        assertNull(res.getToken());
        assertTrue(res.isPendingVerification());
        assertEquals("alice", res.getUsername());
        verify(userRepository, never()).save(any(User.class));
    }

    @Test
    @DisplayName("Register with duplicate username throws BadRequestException")
    void register_duplicateUsername() {
        RegisterRequest req = new RegisterRequest("alice", "another@test.local", "secret123");
        when(userRepository.existsByUsername("alice")).thenReturn(true);

        assertThrows(BadRequestException.class, () -> authService.register(req));
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("Login with valid username & password -> returns token and correct status")
    void login_success() {
        LoginRequest req = new LoginRequest("alice", "secret123");

        when(userRepository.findByUsernameWithGenres("alice")).thenReturn(Optional.of(sampleUser));
        when(passwordEncoder.matches("secret123", "hashed_pwd")).thenReturn(true);
        when(ratingRepository.countByUserId(101)).thenReturn(0L);
        when(jwtTokenProvider.generateToken(101, "alice")).thenReturn("mock.jwt.token");

        AuthResponse res = authService.login(req);

        assertEquals("mock.jwt.token", res.getToken());
        assertTrue(res.isNeedsOnboarding());
    }

    @Test
    @DisplayName("Login with invalid password throws BadCredentialsException")
    void login_badCredentials() {
        LoginRequest req = new LoginRequest("alice", "wrong_pwd");

        when(userRepository.findByUsernameWithGenres("alice")).thenReturn(Optional.of(sampleUser));
        when(passwordEncoder.matches("wrong_pwd", "hashed_pwd")).thenReturn(false);

        assertThrows(BadCredentialsException.class, () -> authService.login(req));
    }
}
