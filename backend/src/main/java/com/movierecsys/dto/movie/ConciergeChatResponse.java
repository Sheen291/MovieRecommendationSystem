package com.movierecsys.dto.movie;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ConciergeChatResponse {
    private String reply;
    private String badge;
    private String translatedQuery;
    private List<String> matchedGenres;
    private List<MovieCardDto> movies;
}

