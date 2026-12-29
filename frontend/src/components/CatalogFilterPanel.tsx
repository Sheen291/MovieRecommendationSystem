import React, { useState, useEffect } from 'react';
import { SlidersHorizontal, ArrowRight, RotateCcw, Loader2 } from 'lucide-react';
import { GenreDto, CatalogFilterParams } from '../types/api';

interface CatalogFilterPanelProps {
  genres: GenreDto[];
  filters: CatalogFilterParams;
  isFiltering?: boolean;
  onApplyFilters: (newFilters: CatalogFilterParams) => void;
  onResetFilters: () => void;
}

const YEAR_PRESETS: { label: string; from: number | null; to: number | null }[] = [
  { label: 'All', from: null, to: null },
  { label: '2018', from: 2018, to: 2018 },
  { label: '2017', from: 2017, to: 2017 },
  { label: '2016', from: 2016, to: 2016 },
  { label: '2015', from: 2015, to: 2015 },
  { label: '2010\u20132014', from: 2010, to: 2014 },
  { label: '2000\u20132009', from: 2000, to: 2009 },
  { label: '1990\u20131999', from: 1990, to: 1999 },
  { label: 'Before 1990', from: null, to: 1989 },
];

export const CatalogFilterPanel: React.FC<CatalogFilterPanelProps> = ({
  genres,
  filters,
  isFiltering = false,
  onApplyFilters,
  onResetFilters,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<CatalogFilterParams>(filters);
  const [customYear, setCustomYear] = useState('');

  useEffect(() => {
    setDraft(filters);
  }, [filters]);

  const hasActiveFilters = Boolean(
    filters.genreId ||
      filters.yearFrom ||
      filters.yearTo ||
      filters.minImdb ||
      filters.minWeb ||
      filters.hasTrailer ||
      (filters.sortBy && filters.sortBy !== 'popular')
  );

  const selectGenreImmediate = (genreId: number | null) => {
    const next = { ...filters, genreId };
    setDraft(next);
    onApplyFilters(next);
  };

  const pillClass = (active: boolean) =>
    `px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer select-none ${
      active
        ? 'bg-white text-zinc-950 font-bold'
        : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
    }`;

  const handleApply = () => {
    const next = { ...draft };
    if (customYear.trim()) {
      const y = parseInt(customYear.trim(), 10);
      if (!Number.isNaN(y) && y >= 1900 && y <= 2030) {
        next.yearFrom = y;
        next.yearTo = y;
      }
    }
    onApplyFilters(next);
  };

  const handleReset = () => {
    const clean: CatalogFilterParams = {
      genreId: null,
      yearFrom: null,
      yearTo: null,
      minImdb: null,
      minWeb: null,
      hasTrailer: false,
      sortBy: 'popular',
    };
    setDraft(clean);
    setCustomYear('');
    onResetFilters();
  };

  return (
    <div className="mb-6 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-400">
          Browse by Genre
        </h2>

        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-semibold hover:bg-rose-500/20 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold border transition ${
              isOpen
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-[#121216] text-zinc-300 border-white/10 hover:border-white/25 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => selectGenreImmediate(null)}
          className={`h-8 px-3.5 rounded-md text-xs font-semibold transition-all duration-150 select-none active:scale-95 ${
            !filters.genreId
              ? 'bg-white text-zinc-950 font-bold shadow-sm'
              : 'bg-[#121216] hover:bg-zinc-800/80 text-zinc-300 hover:text-white border border-white/[0.08]'
          }`}
        >
          All Films
        </button>

        {genres.map((g) => {
          const isSelected = filters.genreId === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => selectGenreImmediate(isSelected ? null : g.id)}
              className={`h-8 px-3.5 rounded-md text-xs font-semibold transition-all duration-150 select-none active:scale-95 ${
                isSelected
                  ? 'bg-white text-zinc-950 font-bold shadow-sm'
                  : 'bg-[#121216] hover:bg-zinc-800/80 text-zinc-300 hover:text-white border border-white/[0.08]'
              }`}
            >
              {g.name}
            </button>
          );
        })}
      </div>

      <div
        className={`grid transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen ? 'grid-rows-[1fr] opacity-100 pt-2' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div className="rounded-lg bg-[#121216] border border-white/10 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 pb-3 border-b border-white/[0.06]">
              <span className="w-28 shrink-0 text-xs font-bold text-zinc-400">Quality & Media:</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({ ...d, minImdb: null, minWeb: null, hasTrailer: false }))
                  }
                  className={pillClass(!draft.minImdb && !draft.minWeb && !draft.hasTrailer)}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, hasTrailer: !d.hasTrailer }))}
                  className={pillClass(Boolean(draft.hasTrailer))}
                >
                  Has Trailer
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({ ...d, minImdb: d.minImdb === 8.0 ? null : 8.0 }))
                  }
                  className={pillClass(draft.minImdb === 8.0)}
                >
                  {'IMDb \u2265 8.0'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({ ...d, minImdb: d.minImdb === 7.0 ? null : 7.0 }))
                  }
                  className={pillClass(draft.minImdb === 7.0)}
                >
                  {'IMDb \u2265 7.0'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({ ...d, minWeb: d.minWeb === 4.0 ? null : 4.0 }))
                  }
                  className={pillClass(draft.minWeb === 4.0)}
                >
                  {'Community \u2265 4.0\u2605'}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 pb-3 border-b border-white/[0.06]">
              <span className="w-28 shrink-0 text-xs font-bold text-zinc-400">Release Year:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {YEAR_PRESETS.map((yp) => {
                  const active =
                    !customYear && draft.yearFrom === yp.from && draft.yearTo === yp.to;
                  return (
                    <button
                      key={yp.label}
                      type="button"
                      onClick={() => {
                        setCustomYear('');
                        setDraft((d) => ({ ...d, yearFrom: yp.from, yearTo: yp.to }));
                      }}
                      className={pillClass(active)}
                    >
                      {yp.label}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1900}
                  max={2030}
                  value={customYear}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomYear(val);
                    const y = parseInt(val.trim(), 10);
                    if (!Number.isNaN(y) && y >= 1900 && y <= 2030) {
                      setDraft((d) => ({ ...d, yearFrom: y, yearTo: y }));
                    } else if (!val.trim()) {
                      setDraft((d) => ({ ...d, yearFrom: null, yearTo: null }));
                    }
                  }}
                  placeholder="Year..."
                  className="w-24 h-8 px-2.5 rounded-md bg-[#09090B] border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-white/40"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 pb-2">
              <span className="w-28 shrink-0 text-xs font-bold text-zinc-400">Sort By:</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: 'popular', label: 'Most Popular' },
                  { key: 'newest', label: 'Newest Releases' },
                  { key: 'imdb', label: 'IMDb Score' },
                  { key: 'web', label: 'Community Rating' },
                ].map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        sortBy: s.key as CatalogFilterParams['sortBy'],
                      }))
                    }
                    className={pillClass((draft.sortBy || 'popular') === s.key)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={isFiltering}
                onClick={handleApply}
                className="h-9 px-4 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs flex items-center gap-1.5 transition active:scale-95 disabled:opacity-60"
              >
                {isFiltering ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Applying...</span>
                  </>
                ) : (
                  <>
                    <span>Apply Filters</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="h-9 px-4 rounded-md bg-transparent border border-white/15 hover:bg-white/5 text-zinc-300 font-semibold text-xs transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
