import React, { useState, useCallback, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { Star, ArrowRight } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { ratingApi } from '../api/services';
import { MovieCard } from '../components/MovieCard';
import { ScrollRevealCard } from '../components/ScrollRevealCard';

const MovieDetailModal = React.lazy(() => import('../components/MovieDetailModal'));

export const MyRatingsPage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);

  const closeMovie = useCallback(() => setSelectedMovieId(null), []);

  const { data: ratedMovies = [], isLoading } = useQuery({
    queryKey: ['myRatedMovies', user?.id],
    queryFn: ({ signal }) => ratingApi.getMyRatedMovies(signal),
    staleTime: 15_000,
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h1 className="font-extrabold text-2xl sm:text-3xl uppercase tracking-tight text-white flex items-center gap-2.5 animate-title-slide">
            <Star className="w-6 h-6 text-[#F5C518] fill-[#F5C518]" />
            <span>Rated Films ({ratedMovies.length})</span>
          </h1>
          <span className="text-xs font-mono text-zinc-400">
            {`Active \u03B1 = ${user?.computedAlpha !== undefined ? user.computedAlpha.toFixed(2) : '0.00'}`}
          </span>
        </div>
        <div className="h-[1px] w-full bg-gradient-to-r from-white/10 via-[#F5C518]/40 to-white/10 animate-line-center" />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="aspect-[2/3] rounded-lg skeleton" />
          ))}
        </div>
      ) : ratedMovies.length === 0 ? (
        <div className="py-20 text-center rounded-xl bg-[#121216] border border-white/10 space-y-4">
          <h3 className="font-bold text-base text-zinc-200">You haven't rated any films yet</h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Rate films you've watched to unlock collaborative filtering and sharpen your recommendations.
          </p>
          <Link
            className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs transition"
            to="/"
          >
            <span>Browse Catalog</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 animate-fade-grid">
          {ratedMovies.map(({ movie, score }, index) => (
            <ScrollRevealCard key={movie.id} index={index} bidirectional>
              <MovieCard
                key={movie.id}
                id={movie.id}
                title={movie.title}
                releaseYear={movie.releaseYear}
                posterUrl={movie.posterUrl}
                voteAverage={movie.voteAverage}
                webRatingAvg={movie.webRatingAvg}
                webRatingCount={movie.webRatingCount}
                genres={movie.genres}
                userRating={score}
                onSelectMovie={setSelectedMovieId}
              />
            </ScrollRevealCard>
          ))}
        </div>
      )}

      <Suspense fallback={null}>
        {selectedMovieId && (
          <MovieDetailModal
            movieId={selectedMovieId}
            onClose={closeMovie}
            onRatingChanged={() => {
              queryClient.invalidateQueries({ queryKey: ['myRatedMovies'] });
              queryClient.invalidateQueries({ queryKey: ['myRatings'] });
              queryClient.invalidateQueries({ queryKey: ['recommendations'] });
              refreshProfile();
            }}
            onSelectMovie={setSelectedMovieId}
          />
        )}
      </Suspense>
    </div>
  );
};
