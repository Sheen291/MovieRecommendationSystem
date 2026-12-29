import React, { useState } from 'react';
import { Play, Star } from 'lucide-react';

export interface BecauseOfItem {
  id: number;
  title: string;
}

export interface MovieCardProps {
  id: number;
  title: string;
  releaseYear?: number | null;
  posterUrl?: string | null;
  voteAverage?: number | null;
  webRatingAvg?: number | null;
  webRatingCount?: number | null;
  genres?: string[];
  matchScore?: number | null;
  becauseOf?: BecauseOfItem[];
  userRating?: number | null;
  onSelectMovie: (movieId: number) => void;
  onWhatIfLike?: (movieId: number, title: string) => void;
  onDislikeMovie?: (movieId: number, title: string) => void;
}

const FALLBACK_POSTER =
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=500&q=80';

export const MovieCard: React.FC<MovieCardProps> = ({
  id,
  title,
  releaseYear,
  posterUrl,
  voteAverage,
  webRatingAvg,
  webRatingCount,
  genres = [],
  matchScore,
  becauseOf = [],
  userRating,
  onSelectMovie,
  onWhatIfLike,
  onDislikeMovie,
}) => {
  const [imgLoaded, setImgLoaded] = useState(false);

  const hasWebRating = typeof webRatingAvg === 'number' && webRatingAvg > 0;
  const displayRating = hasWebRating
    ? Number(webRatingAvg).toFixed(1)
    : voteAverage && voteAverage > 0
    ? Number(voteAverage).toFixed(1)
    : 'New';
  const ratingTooltip = hasWebRating
    ? `Community Rating: ${Number(webRatingAvg).toFixed(1)}/5 \u2605 (${webRatingCount ?? 0} reviews)`
    : voteAverage
    ? `IMDb ${Number(voteAverage).toFixed(1)}/10`
    : 'No ratings yet';
  const primaryGenre = genres.length > 0 ? genres[0] : 'Film';

  return (
    <div
      onClick={() => onSelectMovie(id)}
      className="group flex flex-col cursor-pointer select-none"
    >
      <div className="relative w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#121216] ring-1 ring-white/10 group-hover:ring-white/35 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-1">
        {!imgLoaded && <div className="absolute inset-0 skeleton" />}
        <img
          src={posterUrl || FALLBACK_POSTER}
          alt={title}
          loading="lazy"
          onLoad={() => setImgLoaded(true)}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
            setImgLoaded(true);
          }}
          className={`w-full h-full object-cover group-hover:scale-[1.04] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            imgLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.03]'
          }`}
        />

        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
          <div className="w-11 h-11 rounded-full bg-[#F5C518] text-zinc-950 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform duration-200">
            <Play className="w-5 h-5 fill-zinc-950 ml-0.5" />
          </div>
        </div>

        {(onWhatIfLike || onDislikeMovie) && (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            {onWhatIfLike && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onWhatIfLike(id, title);
                }}
                title="What-If +5\u2605: Immediately boost films similar to this movie"
                className="px-2 py-0.5 rounded bg-zinc-950/90 hover:bg-[#F5C518] text-[#F5C518] hover:text-zinc-950 border border-[#F5C518]/50 font-mono text-[10px] font-bold shadow transition-colors"
              >
                {'+5\u2605'}
              </button>
            )}
            {onDislikeMovie && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDislikeMovie(id, title);
                }}
                title="Not interested: Hide this film and penalize similar vectors"
                className="px-2 py-0.5 rounded bg-zinc-950/90 hover:bg-rose-500 text-zinc-300 hover:text-white border border-white/20 font-mono text-[10px] font-bold shadow transition-colors"
              >
                Hide
              </button>
            )}
          </div>
        )}

        {typeof matchScore === 'number' && matchScore > 0 && (
          <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-zinc-950/85 border border-white/15 font-mono text-[11px] font-bold text-emerald-400">
            {Math.round(matchScore * 100)}% Match
          </div>
        )}

        {typeof userRating === 'number' && userRating > 0 && !onWhatIfLike && (
          <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#F5C518] text-zinc-950 font-mono font-extrabold text-[11px]">
            {`\u2605 ${userRating.toFixed(1)}`}
          </div>
        )}

        {becauseOf && becauseOf.length > 0 && (
          <div className="absolute bottom-2 inset-x-2">
            <div
              className="px-2 py-1 rounded bg-zinc-950/90 border border-white/10 text-[10px] text-zinc-300 truncate"
              title={`Because you liked: ${becauseOf.map((b) => b.title).join(', ')}`}
            >
              <span className="text-zinc-400">Similar to </span>
              <span className="text-[#F5C518] font-semibold">{becauseOf[0].title}</span>
            </div>
          </div>
        )}
      </div>

      <h3
        className="font-semibold text-zinc-100 text-sm leading-snug truncate mt-2.5 group-hover:text-[#F5C518] transition-colors"
        title={title}
      >
        {title}
      </h3>

      <div className="flex items-center justify-between text-xs text-zinc-400 mt-0.5">
        <span className="truncate max-w-[68%]">{releaseYear || primaryGenre}</span>
        <div
          className="flex items-center gap-1 shrink-0 text-zinc-200 font-mono font-semibold"
          title={ratingTooltip}
        >
          <Star className="w-3 h-3 fill-[#F5C518] text-[#F5C518]" />
          <span>{displayRating}</span>
        </div>
      </div>
    </div>
  );
};
