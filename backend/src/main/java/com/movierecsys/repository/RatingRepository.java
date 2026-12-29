package com.movierecsys.repository;

import com.movierecsys.entity.Rating;
import com.movierecsys.entity.RatingId;
import com.movierecsys.repository.projection.RatingProjection;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface RatingRepository extends JpaRepository<Rating, RatingId> {

    @Query("SELECT r.id.movieId AS movieId, r.score AS score " +
           "FROM Rating r WHERE r.id.userId = :userId")
    List<RatingProjection> findRatingsByUserId(@Param("userId") Integer userId);

    @Query("SELECT r FROM Rating r JOIN FETCH r.movie m LEFT JOIN FETCH m.genres WHERE r.id.userId = :userId ORDER BY r.ratedAt DESC")
    List<Rating> findAllByUserIdWithMovie(@Param("userId") Integer userId);

    @Query("""
            SELECT r FROM Rating r
            JOIN FETCH r.user u
            WHERE r.id.movieId = :movieId
              AND r.comment IS NOT NULL
              AND TRIM(r.comment) <> ''
            ORDER BY r.ratedAt DESC
            """)
    List<Rating> findReviewsByMovieId(@Param("movieId") Integer movieId, Pageable pageable);

    @Query("SELECT COUNT(r) FROM Rating r WHERE r.id.userId = :userId")
    long countByUserId(@Param("userId") Integer userId);

    @Modifying
    @Query("DELETE FROM Rating r WHERE r.id.userId = :userId")
    void deleteAllByUserId(@Param("userId") Integer userId);
}
