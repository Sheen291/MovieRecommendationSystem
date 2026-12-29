import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { movieApi, ratingApi } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { useMinLoadingTime } from '../hooks/useMinLoadingTime';
import { MovieHeroHeader } from './movie-detail/MovieHeroHeader';
import { MovieRatingReviewBox } from './movie-detail/MovieRatingReviewBox';
import { MovieTrailerSection } from './movie-detail/MovieTrailerSection';
import { CommunityReviewsList } from './movie-detail/CommunityReviewsList';
import { SimilarMoviesCarousel, SimilarMethod } from './movie-detail/SimilarMoviesCarousel';

interface MovieDetailModalProps {
  movieId: number;
  onClose: () => void;
  onRatingChanged?: (movieId: number, newScore: number | null) => void;
  onSelectMovie?: (movieId: number) => void;
}

export const MovieDetailModal: React.FC<MovieDetailModalProps> = ({
  movieId,
  onClose,
  onRatingChanged,
  onSelectMovie,
}) => {
  const { isAuthenticated, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const [similarMethod, setSimilarMethod] = useState<SimilarMethod>('both');
  const [similarModifier, setSimilarModifier] = useState<string>('');
  const [optimisticScore, setOptimisticScore] = useState<number | null | undefined>(undefined);
  const [submittingRate, setSubmittingRate] = useState(false);
  const [reviewSavedMsg, setReviewSavedMsg] = useState<string | null>(null);
  const [rateErrorMsg, setRateErrorMsg] = useState<string | null>(null);
  const [isContentRevealed, setIsContentRevealed] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const savedMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setOptimisticScore(undefined);
    setReviewSavedMsg(null);
    setRateErrorMsg(null);
    setSimilarModifier('');
  }, [movieId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (savedMsgTimerRef.current) {
        clearTimeout(savedMsgTimerRef.current);
      }
    };
  }, []);

  const { data: movie, isLoading: rawLoading } = useQuery({
    queryKey: ['movieDetail', movieId],
    queryFn: ({ signal }) => movieApi.getMovieDetail(movieId, signal),
    staleTime: 30_000,
  });

  const { data: similarMovies = [], isFetching: rawLoadingSimilar } = useQuery({
    queryKey: ['similarMovies', movieId, similarMethod, similarModifier],
    queryFn: ({ signal }) =>
      movieApi.getSimilar(movieId, similarMethod, 12, signal, similarModifier),
    staleTime: 60_000,
  });

  const showDetailSpinner = useMinLoadingTime(rawLoading, 420);
  const showSimilarSpinner = useMinLoadingTime(rawLoadingSimilar, 380);

  useEffect(() => {
    if (showDetailSpinner) {
      setIsContentRevealed(false);
    } else if (movie) {
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsContentRevealed(true);
        });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [showDetailSpinner, movie]);

  const displayedUserScore =
    optimisticScore !== undefined ? optimisticScore : (movie?.userScore ?? null);

  const handleSaveReview = async (scoreToSave: number, commentToSave?: string) => {
    const previousScore = displayedUserScore;
    setOptimisticScore(scoreToSave);
    setSubmittingRate(true);
    setReviewSavedMsg('Saved');
    setRateErrorMsg(null);
    if (savedMsgTimerRef.current) {
      clearTimeout(savedMsgTimerRef.current);
    }
    onRatingChanged?.(movieId, scoreToSave);

    try {
      await ratingApi.rateMovie(movieId, scoreToSave, commentToSave);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['movieDetail', movieId] }),
        queryClient.invalidateQueries({ queryKey: ['myRatings'] }),
        queryClient.invalidateQueries({ queryKey: ['myRatedMovies'] }),
        refreshProfile(),
      ]);
      setOptimisticScore(undefined);
      savedMsgTimerRef.current = setTimeout(() => setReviewSavedMsg(null), 2200);
    } catch (err) {
      console.error(err);
      setOptimisticScore(previousScore);
      onRatingChanged?.(movieId, previousScore);
      setReviewSavedMsg(null);
      setRateErrorMsg('Could not save rating. Please try again.');
    } finally {
      setSubmittingRate(false);
    }
  };

  const handleDeleteRating = async () => {
    const previousScore = displayedUserScore;
    setOptimisticScore(null);
    setSubmittingRate(true);
    setReviewSavedMsg(null);
    setRateErrorMsg(null);
    onRatingChanged?.(movieId, null);

    try {
      await ratingApi.deleteRating(movieId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['movieDetail', movieId] }),
        queryClient.invalidateQueries({ queryKey: ['myRatings'] }),
        queryClient.invalidateQueries({ queryKey: ['myRatedMovies'] }),
        refreshProfile(),
      ]);
      setOptimisticScore(undefined);
    } catch (err) {
      console.error(err);
      setOptimisticScore(previousScore);
      onRatingChanged?.(movieId, previousScore);
      setRateErrorMsg('Could not remove rating.');
    } finally {
      setSubmittingRate(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={movie?.title || 'Film Details'}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full sm:max-w-4xl bg-[#121216] border border-white/10 rounded-xl shadow-[0_28px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden relative transition-[max-height,transform,opacity] duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          showDetailSpinner
            ? 'max-h-[230px]'
            : 'max-h-[92vh] sm:max-h-[88vh]'
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 z-30 w-8 h-8 rounded-md bg-zinc-950/80 hover:bg-zinc-900 border border-white/15 text-zinc-300 hover:text-white flex items-center justify-center transition-all"
        >
          <X className="w-4 h-4" />
        </button>

        {showDetailSpinner ? (
          <div className="h-[230px] flex flex-col items-center justify-center space-y-3.5 shrink-0">
            <div className="relative w-11 h-11 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-2 border-white/10" />
              <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-rose-500 border-r-[#F5C518] animate-spin [animation-duration:1.1s]" />
              <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            </div>
            <p className="text-xs font-medium text-zinc-400 tracking-wide">
              Loading film details...
            </p>
          </div>
        ) : movie ? (
          <div
            className={`overflow-y-auto transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isContentRevealed
                ? 'opacity-100 translate-y-0 scale-100 blur-0'
                : 'opacity-0 translate-y-4 scale-[0.985] blur-[2px]'
            }`}
          >
            <MovieHeroHeader movie={movie} />

            <div className="px-6 sm:px-8 pb-8 pt-2 space-y-7">
              {isAuthenticated && (
                <MovieRatingReviewBox
                  movieId={movie.id}
                  initialScore={displayedUserScore}
                  initialComment={movie.userComment ?? ''}
                  submitting={submittingRate}
                  savedMsg={reviewSavedMsg}
                  errorMsg={rateErrorMsg}
                  onSaveReview={handleSaveReview}
                  onDeleteRating={handleDeleteRating}
                />
              )}

              <MovieTrailerSection title={movie.title} trailerKey={movie.trailerKey} />

              <CommunityReviewsList reviews={movie.reviews} />

              <SimilarMoviesCarousel
                currentGenres={movie.genres ?? []}
                similarMethod={similarMethod}
                similarMovies={similarMovies}
                loading={showSimilarSpinner}
                activeModifier={similarModifier}
                onChangeMethod={setSimilarMethod}
                onChangeModifier={setSimilarModifier}
                onSelectMovie={onSelectMovie}
              />
            </div>
          </div>
        ) : (
          <div className="p-16 text-center space-y-3">
            <p className="text-sm text-zinc-300">Unable to load film details.</p>
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-md bg-[#F5C518] text-zinc-950 text-xs font-bold hover:bg-[#eab308] transition"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default MovieDetailModal;
