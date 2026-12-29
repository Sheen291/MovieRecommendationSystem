package com.movierecsys.dto.auth;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AuthResponse {
    private String token;
    private String tokenType;
    private Integer userId;
    private String username;
    private String displayName;
    private String avatarUrl;
    private long ratingCount;
    private List<String> likedGenres;
    private boolean needsOnboarding;
    private boolean pendingVerification;
    private String pendingEmail;
    private String message;
    private String devVerifyUrl;
    private String devOtpCode;
}
