import React from 'react';

export interface GenreItem {
  id: number;
  name: string;
}

interface GenreGradientSectionProps {
  genres: GenreItem[];
  selectedGenreId: number | null;
  onSelectGenre: (genreId: number | null) => void;
}

export const GenreGradientSection: React.FC<GenreGradientSectionProps> = ({
  genres,
  selectedGenreId,
  onSelectGenre,
}) => {
  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">
          Browse by Genre
        </h2>
        {selectedGenreId !== null && (
          <button
            type="button"
            onClick={() => onSelectGenre(null)}
            className="text-xs font-semibold text-purple-400 hover:text-pink-400 transition"
          >
            Clear Filter
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectGenre(null)}
          className={`px-4 py-2 rounded-full text-xs font-bold tracking-wide transition-all duration-200 select-none ${
            selectedGenreId === null
              ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow-md shadow-purple-600/25'
              : 'bg-[#1A1826]/90 hover:bg-[#242134] text-slate-300 hover:text-white border border-white/[0.08] hover:border-purple-500/40'
          }`}
        >
          All Movies
        </button>

        {genres.map((genre) => {
          const isSelected = selectedGenreId === genre.id;

          return (
            <button
              key={genre.id}
              type="button"
              onClick={() => onSelectGenre(isSelected ? null : genre.id)}
              className={`px-4 py-2 rounded-full text-xs font-semibold tracking-wide transition-all duration-200 select-none ${
                isSelected
                  ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow-md shadow-purple-600/25 scale-[1.02]'
                  : 'bg-[#1A1826]/90 hover:bg-[#242134] text-slate-300 hover:text-white border border-white/[0.08] hover:border-purple-500/40'
              }`}
            >
              {genre.name}
            </button>
          );
        })}
      </div>
    </section>
  );
};
