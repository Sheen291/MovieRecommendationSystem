package com.movierecsys.config;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration
@RequiredArgsConstructor
public class MlClientConfig {

    private final AppProperties props;

    @Bean
    public RestClient mlRestClient() {
        AppProperties.MlService ml = props.getMlService();

        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(ml.getConnectTimeoutMs());
        factory.setReadTimeout(ml.getReadTimeoutMs());

        RestClient.Builder builder = RestClient.builder()
                .baseUrl(ml.getBaseUrl())
                .requestFactory(factory)
                .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE);

        String key = ml.getInternalKey();
        if (key != null && !key.isBlank()) {
            builder.defaultHeader("X-Internal-Key", key);
        }

        return builder.build();
    }
}
