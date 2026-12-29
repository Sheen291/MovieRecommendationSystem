package com.movierecsys.dto.user;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserProfileResponse {
    private Integer id;
    private String username;
    private String displayName;
    private String avatarUrl;
    private String email;
    private Integer movielensUserId;
    private long ratingCount;
    private List<String> likedGenres;
    private double computedAlpha;
    private boolean needsOnboarding;
}
