import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Check, X, User, SlidersHorizontal } from 'lucide-react';
import { movieApi, userApi } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { GenreDto } from '../types/api';

interface OnboardingModalProps {
  isOpen: boolean;
  initialTab?: 'taste' | 'profile';
  onClose: () => void;
  onCompleted?: () => void;
}

const PRESET_AVATARS = [
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Felix&backgroundColor=b6e3f4',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Aneka&backgroundColor=ffdfbf',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Liam&backgroundColor=c0aede',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Sophia&backgroundColor=ffd5dc',
  'https://api.dicebear.com/9.x/bottts/svg?seed=Cyber&backgroundColor=d1d4f9',
  'https://api.dicebear.com/9.x/fun-emoji/svg?seed=Star&backgroundColor=f5c518',
  'https://api.dicebear.com/9.x/avataaars/svg?seed=Jack&backgroundColor=b6e3f4',
  'https://api.dicebear.com/9.x/avataaars/svg?seed=Mimi&backgroundColor=ffdfbf',
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  initialTab = 'taste',
  onClose,
  onCompleted,
}) => {
  const { user, isAuthenticated, refreshProfile, setNeedsOnboarding } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'taste' | 'profile'>(initialTab);
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [displayName, setDisplayName] = useState<string>('');
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    movieApi.getGenres().then((data) => setGenres(data ?? [])).catch(console.error);
    if (user) {
      setSelectedGenres(user.likedGenres ?? []);
      setDisplayName(user.displayName || user.username || '');
      setSelectedAvatar(user.avatarUrl || null);
    }
  }, [isOpen, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleGenre = (name: string) => {
    setSelectedGenres((prev) =>
      prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name]
    );
  };

  const handleSave = async () => {
    if (!isAuthenticated) {
      onClose();
      navigate('/login');
      return;
    }

    if (activeTab === 'taste' && selectedGenres.length < 2) {
      setErrorMsg('Please select at least 2 favorite genres.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const genresToSave =
        activeTab === 'taste'
          ? selectedGenres
          : selectedGenres.length > 0
          ? selectedGenres
          : (user?.likedGenres ?? []);

      await userApi.updateGenres(genresToSave, displayName.trim() || null, selectedAvatar);
      setNeedsOnboarding(false);
      await refreshProfile();
      onCompleted?.();
      onClose();
    } catch {
      setErrorMsg('Could not save preferences. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeTab === 'taste' ? 'Favorite Genres Preferences' : 'Customize Profile & Avatar'}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-xl bg-[#121216] border border-white/10 rounded-xl p-6 sm:p-7 shadow-2xl overflow-y-auto max-h-[92vh] animate-modal-card">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 w-8 h-8 rounded-md bg-[#09090B] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition-colors z-10"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative grid grid-cols-2 p-1 rounded-lg bg-[#09090B] border border-white/[0.08] mb-5 text-xs font-semibold mr-10">
          <div
            aria-hidden="true"
            className={`absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-md bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              activeTab === 'taste' ? 'translate-x-0' : 'translate-x-full'
            }`}
          />
          <button
            type="button"
            onClick={() => {
              setActiveTab('taste');
              setErrorMsg(null);
            }}
            className={`relative z-10 py-1.5 flex items-center justify-center gap-1.5 rounded-md transition-colors ${
              activeTab === 'taste' ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Favorite Genres (Taste)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('profile');
              setErrorMsg(null);
            }}
            className={`relative z-10 py-1.5 flex items-center justify-center gap-1.5 rounded-md transition-colors ${
              activeTab === 'profile' ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Profile & Avatar</span>
          </button>
        </div>

        {activeTab === 'taste' ? (
          <div>
            <div className="mb-5">
              <h2 className="font-heading font-extrabold text-xl text-white">
                Taste Preferences & Genres
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Select at least 2 favorite genres to calibrate recommendations and hybrid scoring.
              </p>
            </div>

            {errorMsg && (
              <div className="mb-4 p-2.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {errorMsg}
              </div>
            )}

            <div className="mb-5">
              <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto p-1">
                {genres.map((g) => {
                  const selected = selectedGenres.includes(g.name);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleGenre(g.name)}
                      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold transition-all border ${
                        selected
                          ? 'bg-white text-zinc-950 border-white font-bold shadow-sm'
                          : 'bg-[#09090B] text-zinc-300 border-white/10 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span>{g.name}</span>
                      {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-5">
              <h2 className="font-heading font-extrabold text-xl text-white">
                Profile & Custom Avatar
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Personalize your display name and choose a custom avatar for reviews and comments.
              </p>
            </div>

            {errorMsg && (
              <div className="mb-4 p-2.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {errorMsg}
              </div>
            )}

            <div className="mb-5 p-4 rounded-lg bg-[#09090B] border border-white/[0.08] space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Display Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your display name..."
                    className="input-field pl-10 text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-zinc-300">Choose Avatar</label>
                  <button
                    type="button"
                    onClick={() => setSelectedAvatar(null)}
                    className={`text-[11px] font-semibold ${
                      selectedAvatar === null ? 'text-[#F5C518]' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Use Default Monogram
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
                  {PRESET_AVATARS.map((url, idx) => {
                    const isSelected = selectedAvatar === url;
                    return (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setSelectedAvatar(url)}
                        className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                          isSelected
                            ? 'border-[#F5C518] scale-105 shadow-md'
                            : 'border-white/10 opacity-70 hover:opacity-100'
                        }`}
                        title={`Avatar #${idx + 1}`}
                      >
                        <img src={url} alt={`Avatar ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-4 border-t border-white/[0.08]">
          {activeTab === 'taste' ? (
            <span className="text-xs text-zinc-400">
              Selected: <strong className="font-mono text-[#F5C518]">{selectedGenres.length}</strong> / 2+
            </span>
          ) : (
            <span className="text-xs text-zinc-400">
              Account: <strong className="text-zinc-200">{user?.username}</strong>
            </span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-md bg-transparent border border-white/15 hover:bg-white/5 text-zinc-300 text-xs font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={submitting || (activeTab === 'taste' && selectedGenres.length < 2)}
              className="h-9 px-5 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs disabled:opacity-40 transition active:scale-95"
            >
              {submitting
                ? 'Saving...'
                : activeTab === 'taste'
                ? 'Save Taste Preferences'
                : 'Save Profile'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
