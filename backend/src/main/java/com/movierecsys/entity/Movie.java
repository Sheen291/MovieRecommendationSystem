package com.movierecsys.entity;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "movies")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class Movie {

    @Id
    @Column(name = "id")
    private Integer id;

    @Column(name = "title")
    private String title;

    @Column(name = "release_year")
    @JdbcTypeCode(SqlTypes.SMALLINT)
    private Integer releaseYear;

    @Column(name = "tmdb_id", unique = true)
    private Integer tmdbId;

    @Column(name = "imdb_id")
    private String imdbId;

    @Column(name = "overview", columnDefinition = "TEXT")
    private String overview;

    @Column(name = "poster_path")
    private String posterPath;

    @Column(name = "trailer_key")
    private String trailerKey;

    @Column(name = "vote_average", precision = 3, scale = 1)
    @JdbcTypeCode(SqlTypes.DECIMAL)
    private Double voteAverage;

    @Column(name = "web_rating_avg", nullable = false)
    private Double webRatingAvg = 0.0;

    @Column(name = "web_rating_count", nullable = false)
    private Integer webRatingCount = 0;

    @ManyToMany(fetch = FetchType.LAZY)
    @JoinTable(
            name = "movie_genres",
            joinColumns = @JoinColumn(name = "movie_id"),
            inverseJoinColumns = @JoinColumn(name = "genre_id")
    )
    private Set<Genre> genres = new HashSet<>();
}

