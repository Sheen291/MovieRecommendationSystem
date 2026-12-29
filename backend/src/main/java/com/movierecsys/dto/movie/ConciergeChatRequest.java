package com.movierecsys.dto.movie;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ConciergeChatRequest {

    @NotBlank(message = "Message must not be empty")
    @Size(max = 600, message = "Message must not exceed 600 characters")
    private String message;

    private List<ChatHistoryTurnDto> history;

    private Boolean resetMemory;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ChatHistoryTurnDto {
        private String sender; // "user" or "bot"
        private String text;
        private String translatedQuery;
        private List<String> matchedGenres;
        private List<String> movieTitles;
    }
}
