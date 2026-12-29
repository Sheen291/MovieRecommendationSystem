package com.movierecsys.controller;

import com.movierecsys.client.MlServiceClient;
import com.movierecsys.client.dto.MlModelStatusResponse;
import com.movierecsys.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/admin/model")
@RequiredArgsConstructor
@SecurityRequirement(name = "bearerAuth")
@Tag(name = "Admin ML Model", description = "Admin-only endpoints for managing ML model lifecycle")
public class AdminModelController {

    private final MlServiceClient mlServiceClient;

    private boolean isAdmin(UserPrincipal principal) {
        return principal != null
                && (Integer.valueOf(1).equals(principal.getId())
                    || "admin".equalsIgnoreCase(principal.getUsername()));
    }

    @GetMapping("/status")
    @Operation(summary = "Get current ML service model status and artifact versions (Admin only)")
    public ResponseEntity<?> getStatus(@AuthenticationPrincipal UserPrincipal principal) {
        if (!isAdmin(principal)) {
            return ResponseEntity.status(403).body("Chỉ Quản trị viên (Admin) mới có quyền xem trạng thái AI Engine!");
        }
        return mlServiceClient.getModelStatus()
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.ok(
                        MlModelStatusResponse.builder()
                                .status("UNAVAILABLE")
                                .currentModel("none")
                                .details(Map.of())
                                .build()));
    }

    @PostMapping("/retrain")
    @Operation(summary = "Trigger ML service retraining (Admin only)")
    public ResponseEntity<String> retrain(@AuthenticationPrincipal UserPrincipal principal) {
        if (!isAdmin(principal)) {
            return ResponseEntity.status(403).body("Chỉ Quản trị viên (Admin) mới có quyền kích hoạt huấn luyện lại mô hình!");
        }
        return mlServiceClient.retrainModel();
    }
}
