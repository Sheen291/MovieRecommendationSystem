package com.movierecsys.controller;

import com.movierecsys.dto.user.UpdateGenresRequest;
import com.movierecsys.dto.user.UserProfileResponse;
import com.movierecsys.security.UserPrincipal;
import com.movierecsys.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/users/me")
@RequiredArgsConstructor
@SecurityRequirement(name = "bearerAuth")
@Tag(name = "User Profile", description = "Endpoints for user profile and genre preferences")
public class UserController {

    private final UserService userService;

    @GetMapping
    @Operation(summary = "Get current user profile, alpha score, and onboarding status")
    public ResponseEntity<UserProfileResponse> getMe(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(userService.getCurrentUserProfile(principal.getId()));
    }

    @PutMapping("/genres")
    @Operation(summary = "Update user favorite genres and evict recommendation caches")
    public ResponseEntity<UserProfileResponse> updateGenres(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody UpdateGenresRequest req
    ) {
        return ResponseEntity.ok(userService.updateLikedGenres(principal.getId(), req));
    }
}

