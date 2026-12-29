import React, { useState, useEffect } from 'react';
import { Play, Info, Shuffle, ChevronLeft, ChevronRight } from 'lucide-react';
import { BecauseOfItem } from './MovieCard';
import { THEME_TOKENS } from '../config/themeTokens';

export interface HeroMovieItem {
  id: number;
  title: string;
  releaseYear?: number | null;
  overview?: string | null;
  posterUrl?: string | null;
  trailerKey?: string | null;
  voteAverage?: number | null;
  webRatingAvg?: number | null;
  genres?: string[];
  matchScore?: number | null;
  becauseOf?: BecauseOfItem[];
}

interface HeroRecommendationBannerProps {
  movies: HeroMovieItem[];
  isGuest?: boolean;
  strategy?: string;
  alpha?: number;
  batchOffset?: number;
  onSelectMovie: (id: number) => void;
  onRefreshRecommendations?: () => void;
}

const FALLBACK_POSTER =
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=800&q=80';

export const HeroRecommendationBanner: React.FC<HeroRecommendationBannerProps> = ({
  movies,
  isGuest = false,
  strategy = 'HYBRID',
  alpha = 0.5,
  batchOffset = 0,
  onSelectMovie,
  onRefreshRecommendations,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isRotatingBatch, setIsRotatingBatch] = useState(false);

  const topSlides = (movies || []).slice(0, 6);
  const slideCount = topSlides.length;

  useEffect(() => {
    if (activeIndex >= slideCount && slideCount > 0) {
      setActiveIndex(0);
    }
  }, [slideCount, activeIndex]);

  useEffect(() => {
    if (slideCount <= 1 || isPaused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slideCount);
    }, THEME_TOKENS.layout.heroAutoPlayMs);
    return () => clearInterval(timer);
  }, [slideCount, isPaused]);

  if (slideCount === 0) return null;

  const activeMovie = topSlides[activeIndex] || topSlides[0];
  const displayPickNumber = batchOffset + activeIndex + 1;

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + slideCount) % slideCount);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % slideCount);
  };

  const handleRotateSpotlight = () => {
    if (!onRefreshRecommendations) return;
    setIsRotatingBatch(true);
    setActiveIndex(0);
    onRefreshRecommendations();
    setTimeout(() => setIsRotatingBatch(false), 650);
  };

  return (
    <section
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="relative overflow-hidden rounded-xl bg-[#121216] border border-white/10 mb-8 shadow-2xl min-h-[380px] sm:min-h-[430px] flex items-end group"
    >
      {topSlides.map((slide, idx) => {
        const isCurrent = idx === activeIndex;
        return (
          <div
            key={slide.id}
            aria-hidden={!isCurrent}
            className={`absolute inset-0 bg-cover bg-center pointer-events-none transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isCurrent ? 'opacity-65 scale-105 z-0' : 'opacity-0 scale-100 -z-10'
            }`}
            style={{ backgroundImage: `url(${slide.posterUrl || FALLBACK_POSTER})` }}
          />
        );
      })}

      <div className="absolute inset-0 bg-gradient-to-r from-[#09090B] via-[#09090B]/80 to-transparent z-[1]" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/25 to-transparent z-[1]" />

      {slideCount > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-md bg-black/60 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-md bg-black/60 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      <div
        className={`relative z-10 w-full max-w-7xl mx-auto px-6 sm:px-12 py-8 sm:py-10 flex flex-col lg:flex-row items-start lg:items-end justify-between gap-6 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isRotatingBatch ? 'opacity-40 translate-y-2 blur-[1px]' : 'opacity-100 translate-y-0 blur-0'
        }`}
      >
        <div
          key={`info-${activeMovie.id}`}
          className="flex-1 max-w-2xl space-y-3.5 animate-hero-content"
        >
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-zinc-950/80 border border-white/15 text-zinc-200 text-[11px] font-mono font-semibold uppercase tracking-wider">
            {isGuest ? (
              <span>Featured Spotlight #{displayPickNumber}</span>
            ) : (
              <span>
                {`Featured Pick #${displayPickNumber} \u2022 ${strategy.toUpperCase()} (`}
                <span className="normal-case font-serif italic text-[#F5C518]">{'\u03B1'}</span>
                {`=${alpha.toFixed(2)})`}
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-black text-white drop-shadow-md tracking-tight leading-tight animate-title-slide">
            {activeMovie.title}
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            {activeMovie.voteAverage && activeMovie.voteAverage > 0 && (
              <span className="px-2 py-0.5 rounded bg-[#F5C518] text-zinc-950 font-black text-xs">
                IMDb {Number(activeMovie.voteAverage).toFixed(1)}
              </span>
            )}
            {activeMovie.webRatingAvg && activeMovie.webRatingAvg > 0 && (
              <span className="px-2 py-0.5 rounded bg-zinc-900/90 border border-white/15 text-zinc-100 font-mono font-bold text-xs">
                {`\u2605 ${Number(activeMovie.webRatingAvg).toFixed(1)}/5`}
              </span>
            )}
            {activeMovie.releaseYear && (
              <span className="px-2 py-0.5 rounded bg-zinc-900/80 border border-white/15 text-zinc-200 font-bold text-xs">
                {activeMovie.releaseYear}
              </span>
            )}
            {typeof activeMovie.matchScore === 'number' && activeMovie.matchScore > 0 && (
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-mono font-bold text-xs">
                {Math.round(activeMovie.matchScore * 100)}% Match
              </span>
            )}
            {(activeMovie.genres || []).slice(0, 4).map((g) => (
              <span
                key={g}
                className="px-2 py-0.5 rounded bg-zinc-900/75 border border-white/10 text-zinc-300 text-xs"
              >
                {g}
              </span>
            ))}
          </div>

          {activeMovie.overview && (
            <p className="text-zinc-200 text-xs sm:text-sm line-clamp-3 leading-relaxed max-w-xl drop-shadow">
              {activeMovie.overview}
            </p>
          )}

          {activeMovie.becauseOf && activeMovie.becauseOf.length > 0 && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-950/80 border border-white/10 text-[11px] text-zinc-300">
              <span className="text-[#F5C518] font-semibold">Because you liked:</span>
              <span className="font-semibold text-white">
                {activeMovie.becauseOf.map((b) => b.title).join(', ')}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onSelectMovie(activeMovie.id)}
              className="h-10 px-5 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs inline-flex items-center gap-2 shadow-lg transition active:scale-95"
            >
              <Play className="w-4 h-4 fill-zinc-950" />
              <span>Watch Trailer</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectMovie(activeMovie.id)}
              className="h-10 px-4 rounded-md bg-zinc-900/85 hover:bg-zinc-800 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
            >
              <Info className="w-4 h-4 text-zinc-300" />
              <span>Details</span>
            </button>

            {onRefreshRecommendations && (
              <button
                type="button"
                onClick={handleRotateSpotlight}
                title="Rotate to the next set of 6 featured recommendations"
                className="h-10 px-3.5 rounded-md bg-zinc-900/85 hover:bg-zinc-800 border border-white/15 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition active:scale-95"
              >
                <Shuffle
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-500 ${
                    isRotatingBatch ? 'rotate-180 text-[#F5C518]' : ''
                  }`}
                />
                <span>Next 6 Picks</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 bg-zinc-950/80 backdrop-blur-md p-1.5 rounded-lg border border-white/10">
            {topSlides.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`relative w-14 h-9 sm:w-16 sm:h-10 rounded overflow-hidden transition-all duration-300 ${
                  idx === activeIndex
                    ? 'ring-2 ring-[#F5C518] opacity-100'
                    : 'opacity-45 hover:opacity-80'
                }`}
                title={item.title}
              >
                <img
                  src={item.posterUrl || FALLBACK_POSTER}
                  alt={item.title}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                  }}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
