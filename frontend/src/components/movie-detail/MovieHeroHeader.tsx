import React, { useState, useEffect } from 'react';
import { Star, ExternalLink } from 'lucide-react';
import { MovieDetailDto } from '../../types/api';

interface MovieHeroHeaderProps {
  movie: MovieDetailDto;
}

const FALLBACK_POSTER =
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=500&q=80';

export const MovieHeroHeader: React.FC<MovieHeroHeaderProps> = React.memo(({ movie }) => {
  const [isOverviewExpanded, setIsOverviewExpanded] = useState(false);

  useEffect(() => {
    setIsOverviewExpanded(false);
  }, [movie.id]);

  const overviewText = movie.overview || '';
  const isLongOverview = overviewText.length > 220;
  const displayedOverview =
    !isLongOverview || isOverviewExpanded
      ? overviewText
      : `${overviewText.slice(0, 220).trim()}...`;

  return (
    <div className="relative overflow-hidden border-b border-white/[0.08]">
      {movie.posterUrl && (
        <div
          className="absolute inset-0 opacity-45 blur-[2px] scale-105 bg-cover bg-center pointer-events-none transition-all duration-700"
          style={{ backgroundImage: `url(${movie.posterUrl})` }}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-r from-[#121216] via-[#121216]/85 to-[#121216]/40 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-[#121216] pointer-events-none" />

      <div className="relative z-10 flex flex-col sm:flex-row gap-6 px-6 sm:px-8 pt-6 sm:pt-8 pb-6">
        <div className="w-32 sm:w-44 shrink-0 aspect-[2/3] rounded-lg overflow-hidden bg-[#09090B] shadow-2xl ring-1 ring-white/15 mx-auto sm:mx-0">
          <img
            src={movie.posterUrl || FALLBACK_POSTER}
            alt={movie.title}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
            }}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex-1 min-w-0 mt-1 sm:mt-2 pr-8">
          <h2 className="font-extrabold text-2xl sm:text-3xl text-white drop-shadow leading-tight mb-2.5">
            {movie.title}
          </h2>
          <div className="flex flex-wrap items-center gap-2 mb-3.5">
            {typeof movie.voteAverage === 'number' && movie.voteAverage > 0 && (
              <span className="px-2 py-0.5 rounded bg-[#F5C518] text-zinc-950 text-xs font-black flex items-center gap-1">
                <Star className="w-3 h-3 fill-zinc-950" />
                IMDb {movie.voteAverage.toFixed(1)}
              </span>
            )}
            {typeof movie.webRatingAvg === 'number' && movie.webRatingAvg > 0 && (
              <span className="px-2.5 py-0.5 rounded bg-zinc-950/85 border border-white/15 text-zinc-100 font-mono text-xs font-bold flex items-center gap-1">
                <Star className="w-3 h-3 fill-[#F5C518] text-[#F5C518]" />
                {movie.webRatingAvg.toFixed(1)}/5 ({movie.webRatingCount ?? 0})
              </span>
            )}
            {movie.releaseYear && (
              <span className="px-2.5 py-0.5 rounded bg-zinc-950/80 border border-white/15 text-zinc-200 text-xs font-bold">
                {movie.releaseYear}
              </span>
            )}
            {(movie.genres ?? []).map((g) => (
              <span
                key={g}
                className="px-2.5 py-0.5 rounded bg-zinc-950/75 text-zinc-300 border border-white/10 text-xs"
              >
                {g}
              </span>
            ))}
          </div>

          {overviewText && (
            <div className="text-sm text-zinc-200 leading-relaxed">
              <span>{displayedOverview}</span>
              {isLongOverview && (
                <button
                  type="button"
                  onClick={() => setIsOverviewExpanded((v) => !v)}
                  className="ml-1.5 text-xs font-bold text-[#F5C518] hover:underline"
                >
                  {isOverviewExpanded ? 'Show less' : 'Read more'}
                </button>
              )}
            </div>
          )}

          {movie.imdbId && (
            <a
              href={`https://www.imdb.com/title/${movie.imdbId.startsWith('tt') ? movie.imdbId : `tt${movie.imdbId}`}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 mt-4 h-8 px-3 rounded-md bg-zinc-950/85 text-[#F5C518] border border-[#F5C518]/35 text-xs font-bold hover:bg-[#F5C518]/15 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View on IMDb</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
});
