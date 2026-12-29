import React, { useState } from 'react';
import { Search, Cpu, LogOut, Star, SlidersHorizontal } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';

interface NavbarProps {
  userId?: number;
  username?: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  ratingCount: number;
  computedAlpha: number;
  onSearch: (query: string, mode: 'keyword' | 'semantic') => void;
  onClearSearch?: () => void;
  onOpenAiStatus: () => void;
  onOpenOnboarding: () => void;
  onOpenTaste?: () => void;
  onOpenProfile?: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  userId,
  username,
  displayName,
  avatarUrl,
  ratingCount,
  computedAlpha,
  onSearch,
  onClearSearch,
  onOpenAiStatus,
  onOpenOnboarding,
  onOpenTaste,
  onOpenProfile,
  onLogout,
}) => {
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'keyword' | 'semantic'>('semantic');
  const navigate = useNavigate();

  const isAuthenticated = Boolean(username);
  const isAdmin = isAuthenticated && (userId === 1 || username?.toLowerCase() === 'admin');
  const shownName = displayName && displayName.trim().length > 0 ? displayName : username;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    onSearch(query.trim(), searchMode);
    navigate('/');
  };

  const handleLogoClick = () => {
    setQuery('');
    onClearSearch?.();
  };

  return (
    <header className="sticky top-0 z-40 w-full backdrop-blur-md bg-[#09090B]/90 border-b border-white/[0.08]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <Link to="/" onClick={handleLogoClick} className="shrink-0">
          <BrandLogo size="md" showIcon={false} />
        </Link>

        <form onSubmit={handleSubmit} className="flex-1 max-w-lg mx-2">
          <div className="relative flex items-center w-full h-9 rounded-md bg-[#121216] border border-white/10 focus-within:border-white/35 transition-colors">
            <div className="pl-3 pr-1.5 text-zinc-400">
              <Search className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                searchMode === 'semantic'
                  ? 'Search by plot, mood, or theme (e.g. time loop thriller)...'
                  : 'Search film title...'
              }
              className="w-full bg-transparent py-1.5 px-2 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setSearchMode(searchMode === 'semantic' ? 'keyword' : 'semantic')}
              title="Toggle between Plot/Semantic search and exact Title search"
              className={`mr-1 px-2.5 py-1 rounded text-[11px] font-bold transition-colors shrink-0 ${
                searchMode === 'semantic'
                  ? 'bg-white text-zinc-950'
                  : 'bg-zinc-800 text-zinc-300 hover:text-white'
              }`}
            >
              {searchMode === 'semantic' ? 'Plot' : 'Title'}
            </button>
          </div>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated && (
            <>
              <Link
                to="/my-ratings"
                className="hidden md:flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/[0.06] transition"
              >
                <Star className="w-3.5 h-3.5 text-[#F5C518] fill-[#F5C518]" />
                <span>Rated ({ratingCount})</span>
              </Link>

              <button
                type="button"
                onClick={onOpenTaste || onOpenOnboarding}
                className="hidden lg:flex items-center gap-2 h-9 px-3 rounded-md bg-[#121216] border border-white/10 hover:border-white/25 text-xs font-semibold text-zinc-200 transition"
                title="Favorite Genres & Taste Calibration"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                <span>Taste</span>
                <span className="text-[11px] font-mono text-[#F5C518]">
                  {`\u03B1=${computedAlpha.toFixed(2)}`}
                </span>
              </button>
            </>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAiStatus}
              className="h-9 w-9 flex items-center justify-center rounded-md bg-[#121216] border border-white/10 text-zinc-300 hover:text-white hover:border-white/25 transition"
              title="System Telemetry & Model Retrain"
            >
              <Cpu className="w-4 h-4" />
            </button>
          )}

          {isAuthenticated ? (
            <div className="flex items-center gap-1.5 pl-2 border-l border-white/10">
              <button
                type="button"
                onClick={onOpenProfile || onOpenOnboarding}
                title="Profile & Avatar Settings"
                className="h-9 pl-1.5 pr-3 rounded-md bg-[#121216] hover:bg-zinc-800/80 border border-white/10 text-white font-semibold text-xs flex items-center gap-2 transition"
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={shownName}
                    className="w-6 h-6 rounded object-cover bg-zinc-800 shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 rounded bg-[#F5C518] text-zinc-950 font-black text-[11px] flex items-center justify-center uppercase shrink-0">
                    {(shownName || 'U').charAt(0)}
                  </span>
                )}
                <span className="max-w-[110px] truncate">{shownName}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="h-9 w-9 flex items-center justify-center rounded-md text-zinc-400 hover:text-rose-400 hover:bg-white/[0.06] transition"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="h-9 px-4 inline-flex items-center rounded-md bg-[#F5C518] text-zinc-950 font-bold text-xs hover:bg-[#eab308] transition"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};
