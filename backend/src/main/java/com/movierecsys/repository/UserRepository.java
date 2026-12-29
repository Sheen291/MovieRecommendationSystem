package com.movierecsys.repository;

import com.movierecsys.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

// *WithGenres queries use JOIN FETCH to avoid LazyInitializationException outside transactions.
public interface UserRepository extends JpaRepository<User, Integer> {

    Optional<User> findByUsername(String username);

    Optional<User> findByEmail(String email);

    boolean existsByUsername(String username);

    boolean existsByEmail(String email);

    @Query("SELECT u FROM User u LEFT JOIN FETCH u.likedGenres WHERE u.id = :id")
    Optional<User> findByIdWithGenres(@Param("id") Integer id);

    @Query("SELECT u FROM User u LEFT JOIN FETCH u.likedGenres WHERE u.username = :username")
    Optional<User> findByUsernameWithGenres(@Param("username") String username);
}

