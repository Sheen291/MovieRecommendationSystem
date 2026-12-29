package com.movierecsys.repository;

import com.movierecsys.entity.Movie;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MovieRepository extends JpaRepository<Movie, Integer> {

    @EntityGraph(attributePaths = "genres")
    @Query("SELECT m FROM Movie m ORDER BY m.webRatingCount DESC, m.voteAverage DESC")
    List<Movie> findAllCatalogWithGenres(Pageable pageable);

    @Query("SELECT DISTINCT m FROM Movie m LEFT JOIN FETCH m.genres WHERE m.id IN :ids")
    List<Movie> findAllWithGenresByIdIn(@Param("ids") Collection<Integer> ids);

    @Query("SELECT m FROM Movie m LEFT JOIN FETCH m.genres WHERE m.id = :id")
    Optional<Movie> findByIdWithGenres(@Param("id") Integer id);

    @Query(value = """
            SELECT m.id
            FROM movies m
            ORDER BY (m.web_rating_count * COALESCE(m.vote_average, 0.0)) DESC
            LIMIT :limit
            """, nativeQuery = true)
    List<Integer> findPopularMovieIds(@Param("limit") int limit);

    @Query(value = """
            SELECT m.id
            FROM movies m
            LEFT JOIN movie_genres mg ON m.id = mg.movie_id
            LEFT JOIN user_genres ug  ON mg.genre_id = ug.genre_id AND ug.user_id = :userId
            WHERE NOT EXISTS (
                SELECT 1 FROM ratings wr WHERE wr.user_id = :userId AND wr.movie_id = m.id
            )
            GROUP BY m.id, m.web_rating_count, m.vote_average
            ORDER BY (m.web_rating_count * COALESCE(m.vote_average, 0.0)
                      + 20.0 * COUNT(DISTINCT ug.genre_id)) DESC
            LIMIT :limit
            """, nativeQuery = true)
    List<Integer> findPopularMovieIdsForUser(@Param("userId") Integer userId,
                                             @Param("limit") int limit);

    @Query(value = """
            SELECT m.id
            FROM movies m
            JOIN movie_genres mg ON m.id = mg.movie_id
            WHERE mg.genre_id = :genreId
            ORDER BY (m.web_rating_count * COALESCE(m.vote_average, 0.0)) DESC
            LIMIT :limit
            """, nativeQuery = true)
    List<Integer> findPopularMovieIdsByGenre(@Param("genreId") Integer genreId,
                                             @Param("limit") int limit);

    @Query(value = """
            SELECT DISTINCT m.id
            FROM movies m
            LEFT JOIN movie_genres mg ON m.id = mg.movie_id
            WHERE (:genreId IS NULL OR mg.genre_id = :genreId)
              AND (:yearFrom IS NULL OR m.release_year >= :yearFrom)
              AND (:yearTo IS NULL OR m.release_year <= :yearTo)
              AND (:minImdb IS NULL OR COALESCE(m.vote_average, 0.0) >= :minImdb)
              AND (:minWeb IS NULL OR COALESCE(m.web_rating_avg, 0.0) >= :minWeb)
              AND (:hasTrailer IS NULL OR :hasTrailer = false OR (m.trailer_key IS NOT NULL AND TRIM(m.trailer_key) <> ''))
            ORDER BY
              CASE WHEN :sortBy = 'newest' THEN COALESCE(m.release_year, 0) ELSE 0 END DESC,
              CASE WHEN :sortBy = 'imdb' THEN COALESCE(m.vote_average, 0.0) ELSE 0.0 END DESC,
              CASE WHEN :sortBy = 'web' THEN COALESCE(m.web_rating_avg, 0.0) ELSE 0.0 END DESC,
              (m.web_rating_count * COALESCE(m.vote_average, 0.0)) DESC
            LIMIT :limit
            """, nativeQuery = true)
    List<Integer> findFilteredMovieIds(
            @Param("genreId") Integer genreId,
            @Param("yearFrom") Integer yearFrom,
            @Param("yearTo") Integer yearTo,
            @Param("minImdb") Double minImdb,
            @Param("minWeb") Double minWeb,
            @Param("hasTrailer") Boolean hasTrailer,
            @Param("sortBy") String sortBy,
            @Param("limit") int limit
    );

    @Modifying
    @Query(value = """
            UPDATE movies m
            SET m.web_rating_avg = COALESCE((SELECT ROUND(AVG(r.score), 1) FROM ratings r WHERE r.movie_id = :movieId), 0.0),
                m.web_rating_count = (SELECT COUNT(r.score) FROM ratings r WHERE r.movie_id = :movieId)
            WHERE m.id = :movieId
            """, nativeQuery = true)
    void refreshMovieRatingStats(@Param("movieId") Integer movieId);

    @Query(value = """
            SELECT DISTINCT m.id
            FROM movies m
            JOIN movie_genres mg ON m.id = mg.movie_id
            WHERE mg.genre_id IN (
                SELECT mg2.genre_id FROM movie_genres mg2 WHERE mg2.movie_id = :movieId
            )
            AND m.id != :movieId
            ORDER BY COALESCE(m.vote_average, 0.0) DESC
            LIMIT :limit
            """, nativeQuery = true)
    List<Integer> findSimilarMovieIdsByGenre(@Param("movieId") Integer movieId,
                                             @Param("limit") int limit);

    @Query("""
            SELECT DISTINCT m FROM Movie m LEFT JOIN FETCH m.genres
            WHERE LOWER(m.title)    LIKE LOWER(CONCAT('%', :query, '%'))
               OR LOWER(m.overview) LIKE LOWER(CONCAT('%', :query, '%'))
            ORDER BY COALESCE(m.voteAverage, 0.0) DESC
            """)
    List<Movie> searchByTitleOrOverview(@Param("query") String query,
                                        Pageable pageable);
}
