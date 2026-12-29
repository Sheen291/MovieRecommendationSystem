import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  X,
  LogIn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { recommendApi, movieApi, ratingApi } from '../api/services';
import {
  MovieCardDto,
  CatalogFilterParams,
  RecommendationResponseDto,
} from '../types/api';
import { MovieCard, MovieCardProps } from '../components/MovieCard';
import { HeroRecommendationBanner, HeroMovieItem } from '../components/HeroRecommendationBanner';
import { CatalogFilterPanel } from '../components/CatalogFilterPanel';
import { HybridLabBar, RecommendMethod, SandboxTagItem } from '../components/HybridLabBar';
import { ScrollRevealSection } from '../components/ScrollRevealSection';
import { ScrollRevealCard } from '../components/ScrollRevealCard';
import { useMinLoadingTime } from '../hooks/useMinLoadingTime';
import { useLiveRatingStream } from '../hooks/useLiveRatingStream';
import { THEME_TOKENS } from '../config/themeTokens';

const MovieDetailModal = React.lazy(() => import('../components/MovieDetailModal'));

export interface SearchRequest {
  query: string;
  mode: 'keyword' | 'semantic';
}

interface HomePageProps {
  searchRequest: SearchRequest | null;
  onClearSearch: () => void;
}

const ITEMS_PER_PAGE = THEME_TOKENS.layout.itemsPerPage;

const ProcessingOverlay: React.FC<{ label?: string }> = ({ label = 'Updating catalog...' }) => (
  <div className="py-20 flex flex-col items-center justify-center space-y-3.5 rounded-lg bg-[#121216] border border-white/[0.07] animate-fade-grid">
    <div className="relative w-11 h-11 flex items-center justify-center">
      <div className="absolute inset-0 rounded-full border-2 border-white/10" />
      <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-rose-500 border-r-[#F5C518] animate-spin [animation-duration:1.1s]" />
      <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
    </div>
    <p className="text-xs font-medium text-zinc-400 tracking-wide">{label}</p>
  </div>
);

const toCardProps = (
  movie: MovieCardDto,
  extras: Partial<MovieCardProps> = {}
): MovieCardProps => ({
  id: movie.id,
  title: movie.title,
  releaseYear: movie.releaseYear,
  posterUrl: movie.posterUrl,
  voteAverage: movie.voteAverage,
  webRatingAvg: movie.webRatingAvg,
  webRatingCount: movie.webRatingCount,
  genres: movie.genres ?? [],
  onSelectMovie: extras.onSelectMovie ?? (() => undefined),
  ...extras,
});

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (newPage: number) => void;
}

function buildPageNumbers(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

const PaginationControls: React.FC<PaginationControlsProps> = ({
  currentPage,
  totalPages,
  totalItems,
  onPageChange,
}) => {
  if (totalPages <= 1) return null;

  const startItem = (currentPage - 1) * ITEMS_PER_PAGE + 1;
  const endItem = Math.min(currentPage * ITEMS_PER_PAGE, totalItems);
  const pageTokens = buildPageNumbers(currentPage, totalPages);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 mt-6 border-t border-white/[0.08]">
      <div className="text-xs text-zinc-400">
        Showing <span className="text-white font-semibold">{`${startItem}\u2013${endItem}`}</span> of{' '}
        <span className="text-white font-semibold">{totalItems}</span> films
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Previous page"
          className="h-8 w-8 flex items-center justify-center rounded-md bg-[#121216] border border-white/10 text-zinc-300 hover:text-white disabled:opacity-40 transition active:scale-95"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {pageTokens.map((token, idx) =>
          token === 'ellipsis' ? (
            <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-zinc-500 select-none">
              ...
            </span>
          ) : (
            <button
              key={token}
              type="button"
              onClick={() => onPageChange(token)}
              className={`w-8 h-8 rounded-md text-xs font-semibold transition active:scale-95 ${
                token === currentPage
                  ? 'bg-white text-zinc-950 font-bold'
                  : 'bg-[#121216] border border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              {token}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          aria-label="Next page"
          className="h-8 w-8 flex items-center justify-center rounded-md bg-[#121216] border border-white/10 text-zinc-300 hover:text-white disabled:opacity-40 transition active:scale-95"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const HomePage: React.FC<HomePageProps> = ({ searchRequest, onClearSearch }) => {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  useLiveRatingStream();

  const [recPage, setRecPage] = useState(1);
  const [isRecExpanded, setIsRecExpanded] = useState(true);

  const [method, setMethod] = useState<RecommendMethod>('auto');
  const [alphaOverride, setAlphaOverride] = useState<number | null>(null);
  const [diversity, setDiversity] = useState<number>(0);
  const [whatIfLikes, setWhatIfLikes] = useState<SandboxTagItem[]>([]);
  const [dislikedItems, setDislikedItems] = useState<SandboxTagItem[]>([]);
  const [heroBatchOffset, setHeroBatchOffset] = useState<number>(0);

  const [catalogFilters, setCatalogFilters] = useState<CatalogFilterParams>({
    genreId: null,
    yearFrom: null,
    yearTo: null,
    minImdb: null,
    minWeb: null,
    hasTrailer: false,
    sortBy: 'popular',
  });
  const [popularPage, setPopularPage] = useState(1);
  const [isPopularExpanded, setIsPopularExpanded] = useState(true);
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);

  const openMovie = useCallback((id: number) => setSelectedMovieId(id), []);
  const closeMovie = useCallback(() => setSelectedMovieId(null), []);

  const openRecommendedMovie = useCallback(
    (id: number) => {
      setSelectedMovieId(id);
      if (isAuthenticated) {
        recommendApi.recordFeedback(id, method, 'click');
      }
    },
    [isAuthenticated, method]
  );

  useEffect(() => {
    setPopularPage(1);
  }, [catalogFilters]);

  const likedGenresKey = user?.likedGenres?.join(',') ?? '';
  const whatIfKey = whatIfLikes.map((x) => x.id).join(',');
  const dislikedKey = dislikedItems.map((x) => x.id).join(',');

  useEffect(() => {
    setRecPage(1);
    setHeroBatchOffset(0);
  }, [method, alphaOverride, diversity, likedGenresKey, whatIfKey, dislikedKey]);

  const { data: genres = [] } = useQuery({
    queryKey: ['genres'],
    queryFn: ({ signal }) => movieApi.getGenres(signal),
    staleTime: 1000 * 60 * 60,
  });

  const { data: rawCatalogMovies = [], isFetching: rawPopularLoading } = useQuery({
    queryKey: ['catalog', catalogFilters],
    queryFn: ({ signal }) => movieApi.getCatalog({ ...catalogFilters, limit: 200 }, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const { data: myRatingsRows = [] } = useQuery({
    queryKey: ['myRatings', user?.id],
    queryFn: ({ signal }) => ratingApi.getMyRatings(signal),
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const userRatings = useMemo(() => {
    const map: Record<number, number> = {};
    myRatingsRows.forEach((r) => {
      map[r.movieId] = r.score;
    });
    return map;
  }, [myRatingsRows]);

  const {
    data: recResponse = null,
    isFetching: rawRecLoading,
    refetch: refetchRecommendations,
  } = useQuery({
    queryKey: [
      'recommendations',
      user?.id,
      method,
      alphaOverride,
      diversity,
      likedGenresKey,
      whatIfKey,
      dislikedKey,
    ],
    queryFn: ({ signal }) =>
      recommendApi.getForYou(75, method, alphaOverride, signal, {
        diversity,
        dislikedIds: dislikedItems.map((x) => x.id),
        whatIfIds: whatIfLikes.map((x) => x.id),
      }),
    enabled: isAuthenticated,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const { data: searchResults = [], isFetching: rawSearchLoading } = useQuery({
    queryKey: ['search', searchRequest?.mode, searchRequest?.query],
    queryFn: ({ signal }) => {
      if (!searchRequest) return Promise.resolve([]);
      return searchRequest.mode === 'semantic'
        ? recommendApi.semanticSearch(searchRequest.query, 25, signal)
        : movieApi.searchMovies(searchRequest.query, 25, signal);
    },
    enabled: Boolean(searchRequest?.query),
    staleTime: 30_000,
  });

  const showSearchSpinner = useMinLoadingTime(
    rawSearchLoading,
    THEME_TOKENS.layout.minSpinnerMs
  );
  const showPopularSpinner = useMinLoadingTime(
    rawPopularLoading,
    THEME_TOKENS.layout.minSpinnerMs
  );
  const showRecSpinner = useMinLoadingTime(rawRecLoading, THEME_TOKENS.layout.minSpinnerMs);

  const selectedGenreName = useMemo(
    () => genres.find((g) => g.id === catalogFilters.genreId)?.name,
    [genres, catalogFilters.genreId]
  );

  const popularMovies = useMemo(() => {
    let list = [...rawCatalogMovies];

    if (selectedGenreName) {
      list = list.filter((m) =>
        (m.genres || []).some((g) => g.toLowerCase() === selectedGenreName.toLowerCase())
      );
    }
    if (catalogFilters.yearFrom) {
      list = list.filter((m) => (m.releaseYear ?? 0) >= (catalogFilters.yearFrom ?? 0));
    }
    if (catalogFilters.yearTo) {
      list = list.filter((m) => (m.releaseYear ?? 9999) <= (catalogFilters.yearTo ?? 9999));
    }
    if (catalogFilters.minImdb) {
      list = list.filter((m) => (m.voteAverage ?? 0) >= (catalogFilters.minImdb ?? 0));
    }
    if (catalogFilters.minWeb) {
      list = list.filter((m) => (m.webRatingAvg ?? 0) >= (catalogFilters.minWeb ?? 0));
    }
    if (catalogFilters.hasTrailer) {
      list = list.filter((m) => Boolean(m.trailerKey && m.trailerKey.trim().length > 0));
    }

    const sortBy = catalogFilters.sortBy || 'popular';
    if (sortBy === 'newest') {
      list.sort((a, b) => (b.releaseYear ?? 0) - (a.releaseYear ?? 0));
    } else if (sortBy === 'imdb') {
      list.sort((a, b) => (b.voteAverage ?? 0) - (a.voteAverage ?? 0));
    } else if (sortBy === 'web') {
      list.sort((a, b) => (b.webRatingAvg ?? 0) - (a.webRatingAvg ?? 0));
    }

    return list.slice(0, 100);
  }, [rawCatalogMovies, catalogFilters, selectedGenreName]);

  const handleAddWhatIfLike = useCallback((movieId: number, title: string) => {
    setDislikedItems((prev) => prev.filter((x) => x.id !== movieId));
    setWhatIfLikes((prev) =>
      prev.some((x) => x.id === movieId) ? prev : [...prev, { id: movieId, title }]
    );
  }, []);

  const handleAddDislike = useCallback((movieId: number, title: string) => {
    setWhatIfLikes((prev) => prev.filter((x) => x.id !== movieId));
    setDislikedItems((prev) =>
      prev.some((x) => x.id === movieId) ? prev : [...prev, { id: movieId, title }]
    );
  }, []);

  const handleRatingUpdatedSilent = useCallback(
    (ratedMovieId: number, newScore: number | null) => {
      if (isAuthenticated && newScore !== null && newScore >= 4.0) {
        recommendApi.recordFeedback(ratedMovieId, method, 'rating');
      }

      queryClient.setQueryData<{ movieId: number; score: number }[]>(
        ['myRatings', user?.id],
        (old = []) => {
          const filtered = old.filter((r) => r.movieId !== ratedMovieId);
          return newScore !== null
            ? [...filtered, { movieId: ratedMovieId, score: newScore }]
            : filtered;
        }
      );

      movieApi
        .getMovieDetail(ratedMovieId)
        .then((detail) => {
          queryClient.setQueryData<MovieCardDto[]>(['catalog', catalogFilters], (old) =>
            old
              ? old.map((m) =>
                  m.id === ratedMovieId
                    ? {
                        ...m,
                        webRatingAvg: detail.webRatingAvg,
                        webRatingCount: detail.webRatingCount,
                      }
                    : m
                )
              : old
          );
          queryClient.setQueriesData<RecommendationResponseDto | null>(
            { queryKey: ['recommendations'] },
            (old) =>
              old
                ? {
                    ...old,
                    items: old.items.map((it) =>
                      it.movie.id === ratedMovieId
                        ? {
                            ...it,
                            movie: {
                              ...it.movie,
                              webRatingAvg: detail.webRatingAvg,
                              webRatingCount: detail.webRatingCount,
                            },
                          }
                        : it
                    ),
                  }
                : old
          );
        })
        .catch(() => undefined);
    },
    [isAuthenticated, queryClient, user?.id, catalogFilters, method]
  );

  const allRecItems = useMemo(() => recResponse?.items ?? [], [recResponse]);

  const handleRotateHeroPicks = useCallback(() => {
    const poolLen = isAuthenticated && allRecItems.length > 0 ? allRecItems.length : popularMovies.length;
    if (poolLen <= 6) {
      refetchRecommendations();
      return;
    }
    const maxOffset = Math.min(poolLen - 6, 30);
    setHeroBatchOffset((prev) => (prev + 6 > maxOffset ? 0 : prev + 6));
  }, [isAuthenticated, allRecItems.length, popularMovies.length, refetchRecommendations]);

  const heroMovies: HeroMovieItem[] =
    isAuthenticated && allRecItems.length > 0
      ? allRecItems.slice(heroBatchOffset, heroBatchOffset + 6).map((item) => ({
          id: item.movie.id,
          title: item.movie.title,
          releaseYear: item.movie.releaseYear,
          overview: item.movie.overview ?? null,
          posterUrl: item.movie.posterUrl,
          trailerKey: item.movie.trailerKey ?? null,
          voteAverage: item.movie.voteAverage,
          webRatingAvg: item.movie.webRatingAvg,
          genres: item.movie.genres,
          matchScore: item.score,
          becauseOf: item.becauseOf,
        }))
      : popularMovies.slice(heroBatchOffset, heroBatchOffset + 6).map((m) => ({
          id: m.id,
          title: m.title,
          releaseYear: m.releaseYear,
          overview: m.overview ?? null,
          posterUrl: m.posterUrl,
          trailerKey: m.trailerKey ?? null,
          voteAverage: m.voteAverage,
          webRatingAvg: m.webRatingAvg,
          genres: m.genres,
        }));

  const gridClass = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5';

  const totalPopularPages = Math.max(1, Math.ceil(popularMovies.length / ITEMS_PER_PAGE));
  const displayedPopularMovies = popularMovies.slice(
    (popularPage - 1) * ITEMS_PER_PAGE,
    popularPage * ITEMS_PER_PAGE
  );

  const totalRecPages = Math.max(1, Math.ceil(allRecItems.length / ITEMS_PER_PAGE));
  const displayedRecItems = allRecItems.slice(
    (recPage - 1) * ITEMS_PER_PAGE,
    recPage * ITEMS_PER_PAGE
  );

  return (
    <>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-10 animate-route-page">
        {searchRequest ? (
          <section
            key={`search-${searchRequest.mode}-${searchRequest.query}`}
            className="space-y-4 animate-ppt-zoom-in"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-xl tracking-tight text-white flex items-center gap-2 animate-title-slide">
                <Search className="w-4 h-4 text-[#F5C518]" />
                <span>Search Results for {'\u201C'}{searchRequest.query}{'\u201D'}</span>
              </h2>
              <button
                type="button"
                onClick={onClearSearch}
                className="h-8 px-3 rounded-md text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 bg-[#121216] border border-white/10 transition"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
            <div className="h-[1px] w-full bg-white/15 animate-line-center" />
            {showSearchSpinner ? (
              <ProcessingOverlay label="Searching catalog..." />
            ) : searchResults.length === 0 ? (
              <div className="py-12 text-center rounded-lg bg-[#121216] border border-white/10 animate-fade-grid">
                <p className="text-zinc-400 text-xs">No matching films found.</p>
              </div>
            ) : (
              <div className={gridClass}>
                {searchResults.map((movie, index) => (
                  <ScrollRevealCard key={movie.id} index={index} bidirectional>
                    <MovieCard
                      key={movie.id}
                      {...toCardProps(movie, {
                        onSelectMovie: openMovie,
                        userRating: userRatings[movie.id],
                      })}
                    />
                  </ScrollRevealCard>
                ))}
              </div>
            )}
          </section>
        ) : (
          <div key="dashboard-view" className="space-y-10 animate-fade-grid">
            {heroMovies.length > 0 && (
              <HeroRecommendationBanner
                movies={heroMovies}
                isGuest={!isAuthenticated}
                strategy={recResponse?.strategy ?? 'auto'}
                alpha={recResponse?.alpha ?? user?.computedAlpha ?? 0}
                batchOffset={heroBatchOffset}
                onSelectMovie={isAuthenticated ? openRecommendedMovie : openMovie}
                onRefreshRecommendations={handleRotateHeroPicks}
              />
            )}

            <CatalogFilterPanel
              genres={genres}
              filters={catalogFilters}
              isFiltering={showPopularSpinner}
              onApplyFilters={(next) => setCatalogFilters(next)}
              onResetFilters={() =>
                setCatalogFilters({
                  genreId: null,
                  yearFrom: null,
                  yearTo: null,
                  minImdb: null,
                  minWeb: null,
                  hasTrailer: false,
                  sortBy: 'popular',
                })
              }
            />

            <ScrollRevealSection bidirectional={false}>
              <section className="space-y-3">
                <div
                  onClick={() => setIsPopularExpanded((prev) => !prev)}
                  className="flex items-center justify-between cursor-pointer select-none py-1 group"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <h2
                      key={`title-pop-${selectedGenreName || 'all'}`}
                      className="text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-white group-hover:text-[#F5C518] transition-colors animate-title-slide"
                    >
                      {selectedGenreName ? selectedGenreName : 'Trending & Catalog'}
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-zinc-900 border border-white/10 text-zinc-400 font-mono text-xs font-semibold">
                      {popularMovies.length}
                    </span>
                  </div>
                  <div className="w-8 h-8 rounded-md bg-[#121216] border border-white/10 flex items-center justify-center text-zinc-400 group-hover:text-white transition">
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isPopularExpanded ? 'rotate-180' : 'rotate-0'
                      }`}
                    />
                  </div>
                </div>

                <div
                  className={`h-[1px] w-full origin-center bg-gradient-to-r from-white/10 via-white/40 to-white/10 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isPopularExpanded ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
                  }`}
                />

                <div
                  className={`grid transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isPopularExpanded
                      ? 'grid-rows-[1fr] opacity-100 pt-4'
                      : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                  }`}
                >
                  <div className="overflow-hidden">
                    {showPopularSpinner ? (
                      <ProcessingOverlay label="Filtering catalog..." />
                    ) : popularMovies.length === 0 ? (
                      <div className="py-12 text-center rounded-lg bg-[#121216] border border-white/10 space-y-3">
                        <p className="text-zinc-400 text-xs">
                          No films match your selected filters.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setCatalogFilters({
                              genreId: null,
                              yearFrom: null,
                              yearTo: null,
                              minImdb: null,
                              minWeb: null,
                              hasTrailer: false,
                              sortBy: 'popular',
                            })
                          }
                          className="h-8 px-4 rounded-md bg-white text-zinc-950 text-xs font-bold hover:bg-zinc-200 transition"
                        >
                          Reset Filters
                        </button>
                      </div>
                    ) : (
                      <>
                        <div
                          key={`pop-page-${popularPage}-${catalogFilters.genreId ?? 'all'}-${catalogFilters.sortBy ?? 'pop'}`}
                          className={gridClass}
                        >
                          {displayedPopularMovies.map((movie, index) => (
                            <ScrollRevealCard key={movie.id} index={index} bidirectional>
                              <MovieCard
                                key={movie.id}
                                {...toCardProps(movie, {
                                  onSelectMovie: openMovie,
                                  userRating: userRatings[movie.id],
                                })}
                              />
                            </ScrollRevealCard>
                          ))}
                        </div>

                        <PaginationControls
                          currentPage={popularPage}
                          totalPages={totalPopularPages}
                          totalItems={popularMovies.length}
                          onPageChange={setPopularPage}
                        />
                      </>
                    )}
                  </div>
                </div>
              </section>
            </ScrollRevealSection>

            <ScrollRevealSection bidirectional={false} delayMs={60}>
              <section className="space-y-3">
                <div
                  onClick={() => setIsRecExpanded((prev) => !prev)}
                  className="flex items-center justify-between cursor-pointer select-none py-1 group"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <h2
                      key={`title-rec-${method}`}
                      className="text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-white group-hover:text-[#F5C518] transition-colors animate-title-slide"
                    >
                      Curated For You
                    </h2>
                    {isAuthenticated && allRecItems.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-zinc-900 border border-white/10 text-[#F5C518] font-mono text-xs font-semibold">
                        {allRecItems.length}
                      </span>
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-md bg-[#121216] border border-white/10 flex items-center justify-center text-zinc-400 group-hover:text-white transition">
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isRecExpanded ? 'rotate-180' : 'rotate-0'
                      }`}
                    />
                  </div>
                </div>

                <div
                  className={`h-[1px] w-full origin-center bg-gradient-to-r from-white/10 via-[#F5C518]/50 to-white/10 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isRecExpanded ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
                  }`}
                />

                <div
                  className={`grid transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isRecExpanded
                      ? 'grid-rows-[1fr] opacity-100 pt-4'
                      : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                  }`}
                >
                  <div className="overflow-hidden">
                    {isAuthenticated ? (
                      <>
                        <HybridLabBar
                          method={method}
                          onChangeMethod={setMethod}
                          alphaOverride={alphaOverride}
                          onChangeAlpha={setAlphaOverride}
                          diversity={diversity}
                          ildScore={recResponse?.ildScore}
                          whatIfLikes={whatIfLikes}
                          dislikedItems={dislikedItems}
                          onChangeDiversity={setDiversity}
                          onRemoveWhatIfLike={(id) =>
                            setWhatIfLikes((prev) => prev.filter((x) => x.id !== id))
                          }
                          onRemoveDislike={(id) =>
                            setDislikedItems((prev) => prev.filter((x) => x.id !== id))
                          }
                          onClearSandbox={() => {
                            setWhatIfLikes([]);
                            setDislikedItems([]);
                            setDiversity(0);
                          }}
                          onRefresh={() => refetchRecommendations()}
                          effectiveAlpha={recResponse?.alpha ?? user?.computedAlpha ?? 0}
                          strategy={recResponse?.strategy ?? 'auto'}
                          modelVersion={recResponse?.modelVersion ?? '\u2014'}
                        />

                        {showRecSpinner ? (
                          <ProcessingOverlay
                            label={`Curating ${method.toUpperCase()} recommendations...`}
                          />
                        ) : allRecItems.length > 0 ? (
                          <>
                            <div
                              key={`rec-page-${recPage}-${method}-${diversity}-${whatIfKey}-${dislikedKey}`}
                              className={`${gridClass} transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] animate-fade-grid`}
                            >
                              {displayedRecItems.map((item, index) => (
                                <ScrollRevealCard key={item.movie.id} index={index} bidirectional>
                                  <MovieCard
                                    key={item.movie.id}
                                    matchScore={item.score}
                                    becauseOf={item.becauseOf}
                                    onWhatIfLike={handleAddWhatIfLike}
                                    onDislikeMovie={handleAddDislike}
                                    {...toCardProps(item.movie, {
                                      onSelectMovie: openRecommendedMovie,
                                      userRating: userRatings[item.movie.id],
                                    })}
                                  />
                                </ScrollRevealCard>
                              ))}
                            </div>

                            <PaginationControls
                              currentPage={recPage}
                              totalPages={totalRecPages}
                              totalItems={allRecItems.length}
                              onPageChange={setRecPage}
                            />
                          </>
                        ) : (
                          <div className="py-12 text-center rounded-lg bg-[#121216] border border-white/10">
                            <p className="text-zinc-400 text-xs">
                              Rate a few films or choose your favorite genres to personalize your feed.
                            </p>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="rounded-lg p-6 border border-white/10 bg-[#121216] text-center space-y-3">
                        <p className="text-sm font-semibold text-white">
                          Sign in to unlock personalized film recommendations
                        </p>
                        <Link
                          className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-[#F5C518] text-zinc-950 font-bold text-xs hover:bg-[#eab308] transition"
                          to="/login"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Sign In / Register</span>
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </ScrollRevealSection>
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        {selectedMovieId && (
          <MovieDetailModal
            movieId={selectedMovieId}
            onClose={closeMovie}
            onRatingChanged={handleRatingUpdatedSilent}
            onSelectMovie={openMovie}
          />
        )}
      </Suspense>
    </>
  );
};
