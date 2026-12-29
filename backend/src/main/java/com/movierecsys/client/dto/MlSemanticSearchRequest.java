package com.movierecsys.client.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class MlSemanticSearchRequest {
    private String query;
    private Integer limit;
}

