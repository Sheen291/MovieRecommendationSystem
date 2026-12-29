import React, { useState } from 'react';
import { Film } from 'lucide-react';
import { MovieCardDto } from '../../types/api';

export type SimilarMethod = 'tfidf' | 'embedding' | 'both';

interface SimilarMoviesCarouselProps {
  currentGenres: string[];
  similarMethod: SimilarMethod;
  similarMovies: MovieCardDto[];
  loading: boolean;
  activeModifier?: string;
  onChangeMethod: (m: SimilarMethod) => void;
  onChangeModifier?: (mod: string) => void;
  onSelectMovie?: (movieId: number) => void;
}

const FALLBACK_POSTER =
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=500&q=80';

const METHOD_TABS: { key: SimilarMethod; label: string; hint: string }[] = [
  { key: 'tfidf', label: 'TF-IDF', hint: 'Keywords & 3x Genre Weighting' },
  { key: 'embedding', label: 'Embedding', hint: 'Deep Plot Semantics (MiniLM-L6-v2)' },
  { key: 'both', label: 'Hybrid', hint: 'Balanced 45% TF-IDF + 55% Embedding' },
];

const VECTOR_MODIFIERS: { label: string; query: string }[] = [
  { label: 'Default', query: '' },
  { label: 'Lighter & Funny', query: 'lighthearted funny comedy uplifting cheerful' },
  { label: 'Darker & Tense', query: 'dark psychological thriller intense suspense mystery' },
  { label: 'Family Friendly', query: 'family wholesome heartwarming children adventure' },
  { label: 'Sci-Fi & Future', query: 'sci-fi futuristic space time travel technology' },
  { label: 'Emotional & Romantic', query: 'romantic emotional love story poignant drama' },
];

export const SimilarMoviesCarousel: React.FC<SimilarMoviesCarouselProps> = React.memo(
  ({
    currentGenres,
    similarMethod,
    similarMovies,
    loading,
    activeModifier = '',
    onChangeMethod,
    onChangeModifier,
    onSelectMovie,
  }) => {
    const [customDraft, setCustomDraft] = useState('');

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm uppercase tracking-wider text-zinc-200 flex items-center gap-2">
              <Film className="w-4 h-4 text-[#F5C518]" />
              <span>Similar Films</span>
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              {activeModifier
                ? `Vector Shift Active: 35% Seed Film + 65% Tone ("${activeModifier}")`
                : METHOD_TABS.find((t) => t.key === similarMethod)?.hint}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#09090B] rounded-md border border-white/[0.08]">
            {METHOD_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                title={tab.hint}
                onClick={() => onChangeMethod(tab.key)}
                className={`px-3 py-1 rounded text-xs font-semibold transition-all active:scale-95 ${
                  similarMethod === tab.key
                    ? 'bg-white text-zinc-950 font-bold shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {onChangeModifier && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-[#09090B] border border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-mono text-zinc-400 px-2">Steer Tone:</span>
              {VECTOR_MODIFIERS.map((mod) => {
                const isSelected = activeModifier === mod.query;
                return (
                  <button
                    key={mod.label}
                    type="button"
                    onClick={() => onChangeModifier(mod.query)}
                    className={`h-7 px-2.5 rounded text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? 'bg-[#F5C518] text-zinc-950 font-bold'
                        : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    {mod.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (customDraft.trim()) {
                  onChangeModifier(customDraft.trim());
                }
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                placeholder="Custom tone (e.g. heist, space)..."
                className="h-7 w-44 px-2.5 rounded bg-[#121216] border border-white/10 text-[11px] text-white placeholder-zinc-500 focus:outline-none focus:border-white/30"
              />
              {customDraft.trim() && (
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded bg-[#F5C518] text-zinc-950 text-[11px] font-bold"
                >
                  Apply
                </button>
              )}
            </form>
          </div>
        )}

        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center space-y-3 rounded-lg bg-[#09090B] border border-white/[0.07]">
            <div className="relative w-8 h-8 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-2 border-white/10" />
              <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-rose-500 border-r-[#F5C518] animate-spin [animation-duration:1.1s]" />
              <div className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
            </div>
            <span className="text-[11px] text-zinc-400">
              Computing vector-shifted similarity...
            </span>
          </div>
        ) : similarMovies.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3">No similar films found.</p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto pb-2 cinema-scrollbar transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] animate-fade-grid">
            {similarMovies.map((sim) => {
              const sharedGenres = (sim.genres || []).filter((g) => currentGenres.includes(g));
              const subtitleGenre =
                sharedGenres[0] || (sim.genres && sim.genres[0]) || 'Film';

              return (
                <button
                  key={sim.id}
                  type="button"
                  onClick={() => onSelectMovie?.(sim.id)}
                  className="w-32 shrink-0 text-left group"
                >
                  <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-[#09090B] ring-1 ring-white/10 group-hover:ring-white/35 transition-all">
                    <img
                      src={sim.posterUrl || FALLBACK_POSTER}
                      alt={sim.title}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    {typeof sim.matchScore === 'number' && sim.matchScore > 0 && (
                      <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-zinc-950/85 border border-white/15 font-mono text-[10px] font-bold text-emerald-400">
                        {Math.round(sim.matchScore * 100)}% Match
                      </div>
                    )}
                  </div>
                  <p
                    className="text-xs text-zinc-100 font-semibold mt-1.5 line-clamp-1 group-hover:text-[#F5C518] transition-colors"
                    title={sim.title}
                  >
                    {sim.title}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate">
                    {sim.releaseYear ? `${sim.releaseYear} \u2022 ` : ''}
                    {subtitleGenre}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
