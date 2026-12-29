import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Sparkles,
  RotateCcw,
  Minimize2,
  Maximize2,
  Move,
  MoveHorizontal,
  MoreVertical,
  Play,
  Star,
  ChevronDown,
  ChevronUp,
  MapPin,
  Lock,
  LogIn,
} from 'lucide-react';
import { movieApi } from '../api/services';
import { MovieCardDto } from '../types/api';

interface AiConciergeSidebarProps {
  username?: string;
  isAuthenticated?: boolean;
  onOpenAuth?: () => void;
  isOpen: boolean;
  isDocked: boolean;
  onToggleOpen: (open: boolean) => void;
  onToggleDocked: (docked: boolean) => void;
  onSelectMovie: (movieId: number) => void;
}

interface ChatTurn {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  badge?: string;
  translatedQuery?: string | null;
  matchedGenres?: string[];
  movies?: MovieCardDto[];
  timestamp: string;
  shouldStream?: boolean;
}

const FALLBACK_POSTER =
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=300&q=80';

const STARTER_PROMPTS = [
  'H\u00F4m nay m\u00ECnh \u0111ang bu\u1ED3n ch\u00E1n qu\u00E1, c\u00F3 b\u1ED9 phim n\u00E0o cu\u1ED1n h\u00FAt gi\u00FAp l\u1EA5y l\u1EA1i tinh th\u1EA7n kh\u00F4ng?',
  '\u00D4ng gi\u00E0 bu\u1ED9c h\u00E0ng ng\u00E0n qu\u1EA3 b\u00F3ng bay l\u00EAn n\u00F3c nh\u00E0 \u0111\u1EC3 bay t\u1EDBi v\u00F9ng \u0111\u1EA5t m\u1EDBi',
  'M\u00ECnh v\u1EEBa th\u1EA5t t\u00ECnh, mu\u1ED1n t\u00ECm m\u1ED9t b\u1ED9 phim t\u00ECnh c\u1EA3m ho\u1EB7c du h\u00E0nh th\u1EDDi gian th\u1EADt s\u00E2u l\u1EAFng',
  'T\u00ECm phim t\u01B0\u01A1ng t\u1EF1 c\u00E1i t\u00F4i h\u1ECFi l\u1EA7n tr\u01B0\u1EDBc nh\u01B0ng b\u1EA3n ho\u1EA1t h\u00ECnh',
];

const DEFAULT_FLOATING_POS = { x: 28, y: 84 };

const renderFormattedText = (rawText: string) => {
  const parts = rawText.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold text-amber-300">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={idx} className="italic text-rose-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

interface BotTurnItemProps {
  msg: ChatTurn;
  onSelectMovie: (movieId: number) => void;
  onProgressScroll: () => void;
  onStreamComplete: (id: string) => void;
}

const BotTurnItem: React.FC<BotTurnItemProps> = ({
  msg,
  onSelectMovie,
  onProgressScroll,
  onStreamComplete,
}) => {
  const words = useRef<string[]>(msg.text.split(' ')).current;
  const [visibleWordCount, setVisibleWordCount] = useState<number>(
    msg.shouldStream ? 0 : words.length
  );
  const [showMovieCards, setShowMovieCards] = useState<boolean>(!msg.shouldStream);

  useEffect(() => {
    if (!msg.shouldStream) {
      setVisibleWordCount(words.length);
      setShowMovieCards(true);
      return;
    }

    let currentCount = 0;
    const wordTimer = setInterval(() => {
      currentCount += 1;
      setVisibleWordCount(currentCount);
      if (currentCount % 4 === 0) {
        onProgressScroll();
      }

      if (currentCount >= words.length) {
        clearInterval(wordTimer);
        onProgressScroll();
        setTimeout(() => {
          setShowMovieCards(true);
          onStreamComplete(msg.id);
          setTimeout(() => onProgressScroll(), 120);
        }, 220);
      }
    }, 45);

    return () => clearInterval(wordTimer);
  }, [msg.id, msg.shouldStream, words.length]);

  const isStillTyping = msg.shouldStream && visibleWordCount < words.length;
  const displayedText = isStillTyping
    ? words.slice(0, visibleWordCount).join(' ')
    : msg.text;

  return (
    <div className="flex flex-col items-start transition-all duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)] animate-in fade-in slide-in-from-bottom-2">
      <div className="flex items-center gap-2 mb-1.5">
        <div className="w-5 h-5 relative rounded-xl bg-[#0d1522] border border-rose-500/50 flex items-center justify-center shadow-[0_0_12px_rgba(244,63,94,0.22)] shrink-0">
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[6px] border-b-rose-500 rotate-6" />
          <div className="flex items-center gap-0.5 mt-0.5">
            <span className="w-0.5 h-1.5 rounded-full bg-amber-400" />
            <span className="w-0.5 h-1.5 rounded-full bg-amber-400" />
          </div>
        </div>
        <span className="text-xs font-semibold text-slate-200">Echo</span>
        {msg.badge && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30">
            {msg.badge}
          </span>
        )}
        {msg.matchedGenres && msg.matchedGenres.length > 0 && (
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
            {msg.matchedGenres.join(', ')}
          </span>
        )}
      </div>

      <div className="max-w-[95%] text-[13px] leading-relaxed text-slate-100 pl-0.5">
        <p className="whitespace-pre-line">
          {renderFormattedText(displayedText)}
          {isStillTyping && (
            <span className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-rose-500 animate-pulse rounded-sm" />
          )}
        </p>
      </div>

      {showMovieCards && msg.movies && msg.movies.length > 0 && (
        <div className="w-full mt-3.5 space-y-2.5">
          {msg.movies.map((movie, index) => (
            <div
              key={movie.id}
              style={{
                animationDelay: `${index * 160}ms`,
                animationFillMode: 'both',
              }}
              onClick={() => onSelectMovie(movie.id)}
              className="group cursor-pointer rounded-xl bg-[#172235]/95 hover:bg-[#1e2c44] border border-slate-800 hover:border-rose-500/50 p-2.5 flex gap-3 transition-all duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)] shadow-md hover:shadow-rose-500/10 hover:-translate-y-0.5 animate-in fade-in slide-in-from-bottom-3"
            >
              <img
                src={movie.posterUrl || FALLBACK_POSTER}
                alt={movie.title}
                className="w-12 h-16 object-cover rounded-lg shrink-0 bg-slate-900"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-1">
                  <h4 className="text-xs font-bold text-white group-hover:text-rose-400 transition-colors duration-300 truncate">
                    {movie.title}
                  </h4>
                  {movie.voteAverage != null && (
                    <span className="flex items-center gap-0.5 text-[11px] font-semibold text-amber-400 shrink-0">
                      <Star className="w-3 h-3 fill-amber-400" />
                      {movie.voteAverage.toFixed(1)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1 mt-1">
                  {movie.releaseYear && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {movie.releaseYear}
                    </span>
                  )}
                  {movie.genres?.slice(0, 2).map((g) => (
                    <span
                      key={g}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300"
                    >
                      {g}
                    </span>
                  ))}
                  {movie.matchScore != null && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                      {Math.round(movie.matchScore * 100)}% Match
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between mt-1.5">
                  <span className="text-[10px] text-slate-400 truncate">
                    {movie.overview ? movie.overview.slice(0, 48) + '...' : 'Khớp ngữ nghĩa cốt truyện AI'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-400 group-hover:translate-x-0.5 transition-transform duration-300 shrink-0">
                    <Play className="w-2.5 h-2.5 fill-rose-400" /> Xem
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AiConciergeSidebar: React.FC<AiConciergeSidebarProps> = ({
  username,
  isAuthenticated = Boolean(username),
  onOpenAuth,
  isOpen,
  isDocked,
  onToggleOpen,
  onToggleDocked,
  onSelectMovie,
}) => {
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isHoveredLauncher, setIsHoveredLauncher] = useState(false);
  const [isFolded, setIsFolded] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const [wasMemoryReset, setWasMemoryReset] = useState(false);

  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number }>(DEFAULT_FLOATING_POS);
  const [isDragging, setIsDragging] = useState(false);
  const dragOffsetRef = useRef<{ offsetX: number; offsetY: number }>({ offsetX: 0, offsetY: 0 });
  const windowRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome-msg',
      sender: 'bot',
      text: username
        ? `Xin ch\u00E0o ${username}! M\u00ECnh l\u00E0 Echo, ng\u01B0\u1EDDi b\u1EA1n \u0111\u1ED3ng h\u00E0nh \u0111i\u1EC7n \u1EA3nh c\u1EE7a b\u1EA1n. H\u00F4m nay t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n th\u1EBF n\u00E0o, \u0111\u1EC3 m\u00ECnh ch\u1ECDn phim cho nh\u00E9?`
        : 'Xin ch\u00E0o! M\u00ECnh l\u00E0 Echo, tr\u1EE3 l\u00FD \u0111i\u1EC7n \u1EA3nh AI c\u1EE7a b\u1EA1n. H\u00F4m nay m\u00ECnh c\u00F3 th\u1EC3 gi\u00FAp g\u00EC cho b\u1EA1n?',
      timestamp: 'V\u1EEBa xong',
      shouldStream: false,
    },
    {
      id: 'hint-msg',
      sender: 'bot',
      badge: 'Hint',
      text: '\u0110\u1EEBng ng\u1EA1i chia s\u1EBB t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n h\u00F4m nay (v\u00ED d\u1EE5: "\u0111ang bu\u1ED3n ch\u00E1n qu\u00E1") ho\u1EB7c k\u1EC3 m\u1ED9t chi ti\u1EBFt phim b\u1EA1n nh\u1EDB mang m\u00E1ng \u2014 m\u00ECnh s\u1EBD tr\u00F2 chuy\u1EC7n v\u00E0 ch\u1ECDn ra nh\u1EEFng b\u1ED9 phim l\u00E0m b\u1EA1n h\u00E0i l\u00F2ng nh\u1EA5t!',
      timestamp: 'V\u1EEBa xong',
      shouldStream: false,
    },
  ]);

  useEffect(() => {
    setMessages([
      {
        id: 'welcome-msg',
        sender: 'bot',
        text: username
          ? `Xin ch\u00E0o ${username}! M\u00ECnh l\u00E0 Echo, ng\u01B0\u1EDDi b\u1EA1n \u0111\u1ED3ng h\u00E0nh \u0111i\u1EC7n \u1EA3nh c\u1EE7a b\u1EA1n. H\u00F4m nay t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n th\u1EBF n\u00E0o, \u0111\u1EC3 m\u00ECnh ch\u1ECDn phim cho nh\u00E9?`
          : 'Xin ch\u00E0o! M\u00ECnh l\u00E0 Echo, tr\u1EE3 l\u00FD \u0111i\u1EC7n \u1EA3nh AI c\u1EE7a b\u1EA1n. H\u00F4m nay m\u00ECnh c\u00F3 th\u1EC3 gi\u00FAp g\u00EC cho b\u1EA1n?',
        timestamp: 'V\u1EEBa xong',
        shouldStream: false,
      },
      {
        id: 'hint-msg',
        sender: 'bot',
        badge: 'Hint',
        text: '\u0110\u1EEBng ng\u1EA1i chia s\u1EBB t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n h\u00F4m nay (v\u00ED d\u1EE5: "\u0111ang bu\u1ED3n ch\u00E1n qu\u00E1") ho\u1EB7c k\u1EC3 m\u1ED9t chi ti\u1EBFt phim b\u1EA1n nh\u1EDB mang m\u00E1ng \u2014 m\u00ECnh s\u1EBD tr\u00F2 chuy\u1EC7n v\u00E0 ch\u1ECDn ra nh\u1EEFng b\u1ED9 phim l\u00E0m b\u1EA1n h\u00E0i l\u00F2ng nh\u1EA5t!',
        timestamp: 'V\u1EEBa xong',
        shouldStream: false,
      },
    ]);
    setWasMemoryReset(false);
  }, [isAuthenticated, username]);

  const scrollToBottomSmooth = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen && !isFolded) {
      const timer = setTimeout(() => {
        scrollToBottomSmooth();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [messages.length, isLoading, isOpen, isFolded]);

  useEffect(() => {
    const handleResize = () => {
      setFloatingPos((prev) => ({
        x: Math.max(12, Math.min(prev.x, window.innerWidth - 390)),
        y: Math.max(12, Math.min(prev.y, window.innerHeight - 100)),
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (isDocked) return;
    const target = e.target as HTMLElement;
    if (target.closest('button:not([data-drag-handle="true"])')) return;

    setIsDragging(true);
    setShowMoreMenu(false);
    dragOffsetRef.current = {
      offsetX: e.clientX - floatingPos.x,
      offsetY: e.clientY - floatingPos.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDragging || isDocked) return;
    const panelWidth = windowRef.current?.offsetWidth || 390;
    const maxX = Math.max(12, window.innerWidth - panelWidth - 12);
    const maxY = Math.max(12, window.innerHeight - 72);

    const nextX = Math.min(Math.max(12, e.clientX - dragOffsetRef.current.offsetX), maxX);
    const nextY = Math.min(Math.max(12, e.clientY - dragOffsetRef.current.offsetY), maxY);
    setFloatingPos({ x: nextX, y: nextY });
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleSend = async (customText?: string) => {
    if (!isAuthenticated) {
      onOpenAuth?.();
      return;
    }

    const queryText = (customText ?? input).trim();
    if (!queryText || isLoading) return;

    if (isFolded) {
      setIsFolded(false);
    }

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome-msg' && m.id !== 'hint-msg' && !m.id.startsWith('welcome-'))
      .slice(-6)
      .map((m) => ({
        sender: m.sender,
        text: m.text,
        translatedQuery: m.translatedQuery ?? null,
        matchedGenres: m.matchedGenres ?? [],
        movieTitles: m.movies ? m.movies.map((mv) => mv.title) : [],
      }));

    const userTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: queryText,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userTurn]);
    if (!customText) setInput('');
    setIsLoading(true);

    const shouldResetServer = wasMemoryReset;
    setWasMemoryReset(false);

    const startTime = Date.now();
    try {
      const res = await movieApi.askConcierge(queryText, historyPayload, shouldResetServer);

      const elapsed = Date.now() - startTime;
      const minThinkingMs = 850;
      if (elapsed < minThinkingMs) {
        await new Promise((resolve) => setTimeout(resolve, minThinkingMs - elapsed));
      }

      const botTurn: ChatTurn = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        badge: res.badge || 'Echo',
        text: res.reply,
        translatedQuery: res.translatedQuery,
        matchedGenres: res.matchedGenres,
        movies: res.movies,
        timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        shouldStream: true,
      };
      setMessages((prev) => [...prev, botTurn]);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403) {
        setMessages((prev) => [
          ...prev,
          {
            id: `auth-err-${Date.now()}`,
            sender: 'bot',
            badge: 'Auth',
            text: 'Phi\u00EAn \u0111\u0103ng nh\u1EADp \u0111\u00E3 h\u1EBFt h\u1EA1n ho\u1EB7c b\u1EA1n ch\u01B0a \u0111\u0103ng nh\u1EADp. Vui l\u00F2ng \u0111\u0103ng nh\u1EADp l\u1EA1i \u0111\u1EC3 ti\u1EBFp t\u1EE5c tr\u00F2 chuy\u1EC7n c\u00F9ng Echo nh\u00E9!',
            timestamp: 'V\u1EEBa xong',
            shouldStream: true,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: 'bot',
            badge: 'Hint',
            text: '\u0110\u1EEBng lo nh\u00E9, hi\u1EC7n t\u1EA1i k\u1EBFt n\u1ED1i \u0111ang b\u1EADn m\u1ED9t ch\u00FAt. B\u1EA1n th\u1EED g\u1EEFi l\u1EA1i tin nh\u1EAFn sau v\u00E0i gi\u00E2y nh\u00E9!',
            timestamp: 'V\u1EEBa xong',
            shouldStream: true,
          },
        ]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleMarkStreamDone = (id: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, shouldStream: false } : m))
    );
  };

  const handleReset = () => {
    setShowMoreMenu(false);
    setWasMemoryReset(true);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: 'bot',
        text: 'Xin ch\u00E0o! Cu\u1ED9c tr\u00F2 chuy\u1EC7n v\u00E0 tr\u00ED nh\u1EDB ng\u1EEF c\u1EA3nh \u0111\u00E3 \u0111\u01B0\u1EE3c l\u00E0m m\u1EDBi. H\u00F4m nay t\u00E2m tr\u1EA1ng c\u1EE7a b\u1EA1n th\u1EBF n\u00E0o, \u0111\u1EC3 m\u00ECnh ch\u1ECDn phim cho nh\u00E9?',
        timestamp: 'V\u1EEBa xong',
        shouldStream: true,
      },
    ]);
  };

  const handleResetPosition = () => {
    setShowMoreMenu(false);
    onToggleDocked(false);
    setFloatingPos(DEFAULT_FLOATING_POS);
  };

  const EchoAvatar = ({ size = 'md' }: { size?: 'sm' | 'md' }) => {
    const dim = size === 'sm' ? 'w-8 h-8' : 'w-11 h-11';
    return (
      <div
        className={`${dim} relative rounded-xl bg-[#0d1522] border border-rose-500/50 flex items-center justify-center shadow-[0_0_18px_rgba(244,63,94,0.25)] shrink-0`}
      >
        <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[8px] border-b-rose-500 rotate-6" />
        <div className="flex items-center gap-1 mt-0.5">
          <span className="w-1 h-2 rounded-full bg-amber-400 animate-pulse" />
          <span className="w-1 h-2 rounded-full bg-amber-400 animate-pulse" />
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        className={`fixed bottom-6 left-6 z-50 flex items-end gap-3.5 pointer-events-none transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isOpen
            ? 'opacity-0 invisible -translate-x-8 translate-y-4 scale-90'
            : 'opacity-100 translate-x-0 translate-y-0 scale-100'
          }`}
      >
        <button
          type="button"
          onClick={() => {
            onToggleOpen(true);
            setIsFolded(false);
          }}
          onMouseEnter={() => setIsHoveredLauncher(true)}
          onMouseLeave={() => setIsHoveredLauncher(false)}
          aria-label="Mở trợ lý điện ảnh AI Echo"
          className={`group relative flex items-center justify-center w-14 h-14 rounded-2xl bg-[#111927] border-2 border-rose-500/60 shadow-[0_12px_35px_rgba(0,0,0,0.8)] hover:border-amber-400 hover:scale-105 active:scale-95 transition-all duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isOpen ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          <EchoAvatar size="md" />
          <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
            <span className="animate-ping [animation-duration:3.5s] absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-500 border-2 border-[#0b111e]"></span>
          </span>
        </button>

        <div
          onClick={() => {
            onToggleOpen(true);
            setIsFolded(false);
          }}
          className={`cursor-pointer max-w-[300px] sm:max-w-[340px] rounded-2xl bg-[#162032]/95 backdrop-blur-xl border border-slate-700/80 px-4 py-3.5 text-xs sm:text-sm text-slate-100 shadow-[0_16px_40px_rgba(0,0,0,0.65)] transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] origin-bottom-left ${!isOpen && isHoveredLauncher
              ? 'opacity-100 translate-y-0 translate-x-0 scale-100 pointer-events-auto'
              : 'opacity-0 translate-y-3 -translate-x-4 scale-95 pointer-events-none invisible'
            }`}
        >
          <div className="flex items-center gap-2 mb-1">
            <span className="font-semibold text-rose-400 text-xs">Echo Concierge</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
              AI Tâm Lý & Cốt Truyện
            </span>
          </div>
          <p className="text-slate-200 leading-relaxed text-xs">
            {isAuthenticated
              ? 'Ch\u00E0o b\u1EA1n! \u0110ang bu\u1ED3n ch\u00E1n c\u1EA7n phim gi\u1EA3i khu\u00E2y hay mu\u1ED1n t\u00ECm phim theo c\u1ED1t truy\u1EC7n? B\u1EA5m v\u00E0o tr\u00F2 chuy\u1EC7n c\u00F9ng m\u00ECnh nh\u00E9!'
              : '\u0110\u0103ng nh\u1EADp t\u00E0i kho\u1EA3n \u0111\u1EC3 tr\u00F2 chuy\u1EC7n c\u00F9ng Echo \u2014 Tr\u1EE3 l\u00FD \u0111i\u1EC7n \u1EA3nh AI c\u00E1 nh\u00E2n h\u00F3a theo gu phim c\u1EE7a ri\u00EAng b\u1EA1n!'}
          </p>
        </div>
      </div>

      <aside
        ref={windowRef}
        style={
          isDocked
            ? {
              left: 0,
              top: 0,
              width: '385px',
              height: '100vh',
            }
            : {
              left: `${floatingPos.x}px`,
              top: `${floatingPos.y}px`,
              width: '390px',
              height: isFolded ? '64px' : 'min(590px, calc(100vh - 96px))',
            }
        }
        className={`fixed z-50 bg-[#111927]/95 backdrop-blur-2xl border border-slate-800/90 shadow-[0_24px_70px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden ${isDocked ? 'rounded-none border-y-0 border-l-0' : 'rounded-2xl'
          } ${isDragging
            ? 'transition-none select-none'
            : 'transition-[left,top,width,height,transform,opacity,border-radius] duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
          } ${isOpen
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto visible'
            : 'opacity-0 scale-95 translate-y-6 pointer-events-none invisible'
          }`}
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          className={`relative flex items-center justify-between px-4 py-3 border-b border-slate-800/80 bg-[#151f30]/95 shrink-0 ${!isDocked ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
        >
          <div className="flex items-center gap-3 pointer-events-none">
            <EchoAvatar size="sm" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white text-sm tracking-tight">Echo</h3>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  AI Beta
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Gemini 2.5 Flash {'\u2022'} Multi-Turn Memory</p>
            </div>
          </div>

          <div className="flex items-center gap-1 relative">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowMoreMenu((prev) => !prev)}
                onMouseEnter={() => setActiveTooltip('more')}
                onMouseLeave={() => setActiveTooltip(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/90 transition-colors duration-300"
                aria-label="Tùy chọn"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showMoreMenu && (
                <div className="absolute right-0 top-9 w-48 rounded-xl bg-[#182336] border border-slate-700/90 shadow-2xl py-1.5 z-50 text-xs text-slate-200 animate-in fade-in duration-300">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-700/60 flex items-center gap-2.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                    <span>Làm mới đoạn chat</span>
                  </button>
                  {!isDocked && (
                    <button
                      type="button"
                      onClick={handleResetPosition}
                      className="w-full px-3.5 py-2 text-left hover:bg-slate-700/60 flex items-center gap-2.5 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-amber-400" />
                      <span>Về vị trí mặc định</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                data-drag-handle="true"
                onClick={() => {
                  if (isDocked) {
                    onToggleDocked(false);
                    setIsFolded(false);
                  }
                }}
                onMouseEnter={() => setActiveTooltip('move')}
                onMouseLeave={() => setActiveTooltip(null)}
                className={`p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/90 transition-colors duration-300 ${!isDocked ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                  }`}
                aria-label="Giữ chuột để kéo cửa sổ"
              >
                <Move className="w-4 h-4" />
              </button>
              {activeTooltip === 'move' && !isDragging && (
                <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded bg-[#090d16] text-white text-[11px] font-medium shadow-lg border border-slate-800 whitespace-nowrap pointer-events-none z-50">
                  {isDocked ? 'Float & Drag' : 'Giữ để kéo'}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (isDocked) {
                    onToggleOpen(false);
                  } else {
                    setIsFolded((prev) => !prev);
                  }
                }}
                onMouseEnter={() => setActiveTooltip('fold')}
                onMouseLeave={() => setActiveTooltip(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/90 transition-colors duration-300"
                aria-label="Thu gọn cửa sổ"
              >
                {isFolded && !isDocked ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {activeTooltip === 'fold' && !isDragging && (
                <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded bg-[#090d16] text-white text-[11px] font-medium shadow-lg border border-slate-800 whitespace-nowrap pointer-events-none z-50">
                  {isDocked ? 'Minimize' : isFolded ? 'Unfold' : 'Collapse'}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (!isDocked) {
                    setIsFolded(false);
                    onToggleDocked(true);
                  } else {
                    onToggleDocked(false);
                  }
                }}
                onMouseEnter={() => setActiveTooltip('expand')}
                onMouseLeave={() => setActiveTooltip(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800/90 transition-colors duration-300"
                aria-label={isDocked ? 'Chuyển về cửa sổ nổi' : 'Mở rộng thành Sidebar bên trái'}
              >
                {isDocked ? (
                  <MoveHorizontal className="w-4 h-4 text-rose-400" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
              {activeTooltip === 'expand' && !isDragging && (
                <div className="absolute -bottom-8 right-0 px-2.5 py-1 rounded bg-[#090d16] text-white text-[11px] font-medium shadow-lg border border-slate-800 whitespace-nowrap pointer-events-none z-50">
                  {isDocked ? 'Floating Mode' : 'Expand'}
                </div>
              )}
            </div>

            {!isDocked && (
              <button
                type="button"
                onClick={() => onToggleOpen(false)}
                title="Thu về góc dưới trái"
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800/90 transition-colors duration-300"
                aria-label="Đóng cửa sổ chat"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div
          className={`flex-1 flex flex-col min-h-0 transition-opacity duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isFolded && !isDocked ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
        >
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 scrollbar-thin scrollbar-thumb-slate-800 flex flex-col">
            {!isAuthenticated ? (
              <div className="my-auto p-5 rounded-2xl bg-[#162032]/90 border border-rose-500/30 text-center space-y-4 shadow-xl animate-in fade-in duration-500">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold text-white">
                    Y{'\u00EA'}u c{'\u1EA7'}u {'\u0111\u0103'}ng nh{'\u1EAD'}p
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {'\u0110\u1EC3'} s{'\u1EED'} d{'\u1EE5'}ng{' '}
                    <span className="text-rose-400 font-semibold">Echo AI Concierge</span>, b{'\u1EA3'}o v{'\u1EC7'} h{'\u1EA1'}n ng{'\u1EA1'}ch AI v{'\u00E0'} l{'\u01B0'}u tr{'\u1EEF'} ng{'\u1EEF'} c{'\u1EA3'}nh h{'\u1ED9'}i tho{'\u1EA1'}i c{'\u00E1'} nh{'\u00E2'}n h{'\u00F3'}a theo gu phim, vui l{'\u00F2'}ng {'\u0111\u0103'}ng nh{'\u1EAD'}p t{'\u00E0'}i kho{'\u1EA3'}n.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.()}
                  className="w-full h-9 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white font-bold text-xs shadow-lg shadow-rose-500/25 transition active:scale-95 flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{'\u0110\u0103'}ng nh{'\u1EAD'}p ngay</span>
                </button>
              </div>
            ) : (
              <>
                {messages.map((msg) =>
                  msg.sender === 'user' ? (
                    <div
                      key={msg.id}
                      className="flex flex-col items-end transition-all duration-[700ms] ease-[cubic-bezier(0.22,1,0.36,1)] animate-in fade-in slide-in-from-bottom-2"
                    >
                      <div className="max-w-[90%] rounded-2xl rounded-br-sm px-3.5 py-2.5 bg-gradient-to-r from-rose-600 to-rose-500 text-white font-medium text-[13px] leading-relaxed shadow-[0_6px_20px_rgba(244,63,94,0.25)]">
                        <p className="whitespace-pre-line">{msg.text}</p>
                      </div>
                    </div>
                  ) : (
                    <BotTurnItem
                      key={msg.id}
                      msg={msg}
                      onSelectMovie={onSelectMovie}
                      onProgressScroll={scrollToBottomSmooth}
                      onStreamComplete={handleMarkStreamDone}
                    />
                  )
                )}

                {messages.length <= 2 && !isLoading && (
                  <div className="pt-1 space-y-1.5 animate-in fade-in duration-[850ms]">
                    <p className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      Th{'\u1EED'} t{'\u00E2'}m s{'\u1EF1'} ho{'\u1EB7'}c h{'\u1ECF'}i Echo b{'\u1EB1'}ng Ti{'\u1EBF'}ng Vi{'\u1EC7'}t:
                    </p>
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSend(prompt)}
                        className="w-full text-left text-xs text-slate-300 hover:text-white bg-[#162133]/80 hover:bg-[#1d2b42] border border-slate-800/90 hover:border-rose-500/40 rounded-xl px-3 py-2 transition-all duration-500 leading-snug"
                      >
                        {"\u201C"}{prompt}{"\u201D"}
                      </button>
                    ))}
                  </div>
                )}

                {isLoading && (
                  <div className="space-y-2 animate-in fade-in duration-500">
                    <div className="flex items-center gap-2">
                      <div className="w-5 h-5 relative rounded-xl bg-[#0d1522] border border-rose-500/50 flex items-center justify-center shrink-0">
                        <div className="flex items-center gap-0.5">
                          <span className="w-0.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                          <span className="w-0.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-slate-200">Echo</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Thinking...
                      </span>
                    </div>
                    <div className="inline-flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-[#162133]/90 border border-slate-800 text-xs text-slate-300 shadow-inner">
                      <div className="flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-bounce [animation-delay:-0.3s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:-0.15s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-bounce" />
                      </div>
                      <span>Echo {'\u0111'}ang l{'\u1EAF'}ng nghe v{'\u00E0'} ch{'\u1ECDn'} phim cho b{'\u1EA1'}n...</span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="px-4 py-3 border-t border-slate-800/90 bg-[#0e1522]/95 shrink-0"
          >
            <div
              onClick={() => {
                if (!isAuthenticated) onOpenAuth?.();
              }}
              className="relative flex items-center"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isAuthenticated
                    ? 'Type your message... (T\u00E2m s\u1EF1 ho\u1EB7c m\u00F4 t\u1EA3 phim)'
                    : 'Vui l\u00F2ng \u0111\u0103ng nh\u1EADp \u0111\u1EC3 tr\u00F2 chuy\u1EC7n c\u00F9ng Echo...'
                }
                disabled={!isAuthenticated || isLoading}
                className="w-full bg-transparent text-xs sm:text-[13px] text-white placeholder-slate-500 pr-9 py-1.5 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!isAuthenticated || !input.trim() || isLoading}
                aria-label="Gửi tin nhắn"
                className="absolute right-0 p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 disabled:opacity-30 transition-all duration-300"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      </aside>
    </>
  );
};
