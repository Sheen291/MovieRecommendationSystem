import React, { useState, useEffect, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { HomePage, SearchRequest } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { AiConciergeSidebar } from './components/AiConciergeSidebar';

const MyRatingsPage = React.lazy(() =>
  import('./pages/MyRatingsPage').then((m) => ({ default: m.MyRatingsPage }))
);
const OnboardingModal = React.lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const ModelStatusModal = React.lazy(() =>
  import('./components/ModelStatusModal').then((m) => ({ default: m.ModelStatusModal }))
);
const MovieDetailModal = React.lazy(() => import('./components/MovieDetailModal'));

const PageLoader = () => (
  <div className="min-h-[60vh] flex items-center justify-center bg-[#09090B]">
    <div className="w-9 h-9 border-2 border-[#F5C518] border-t-transparent rounded-full animate-spin" />
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <PageLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const AppShell: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [onboardingTab, setOnboardingTab] = useState<'taste' | 'profile'>('taste');
  const [isModelStatusOpen, setIsModelStatusOpen] = useState(false);
  const [searchRequest, setSearchRequest] = useState<SearchRequest | null>(null);

  const [isConciergeOpen, setIsConciergeOpen] = useState(false);
  const [isConciergeDocked, setIsConciergeDocked] = useState(false);
  const [conciergeMovieId, setConciergeMovieId] = useState<number | null>(null);

  useEffect(() => {
    if (user && user.needsOnboarding) {
      setOnboardingTab('taste');
      setIsOnboardingOpen(true);
    }
  }, [user]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#09090B] text-zinc-100 antialiased selection:bg-[#F5C518] selection:text-zinc-950 transition-[padding] duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isConciergeOpen && isConciergeDocked ? 'lg:pl-[385px]' : ''
        }`}
    >
      <Navbar
        userId={isAuthenticated ? user?.id : undefined}
        username={isAuthenticated ? user?.username : undefined}
        displayName={isAuthenticated ? user?.displayName : undefined}
        avatarUrl={isAuthenticated ? user?.avatarUrl : undefined}
        ratingCount={user?.ratingCount ?? 0}
        computedAlpha={user?.computedAlpha ?? 0}
        onSearch={(query, mode) => setSearchRequest({ query, mode })}
        onClearSearch={() => setSearchRequest(null)}
        onOpenAiStatus={() => setIsModelStatusOpen(true)}
        onOpenOnboarding={() => {
          setOnboardingTab('taste');
          setIsOnboardingOpen(true);
        }}
        onOpenTaste={() => {
          setOnboardingTab('taste');
          setIsOnboardingOpen(true);
        }}
        onOpenProfile={() => {
          setOnboardingTab('profile');
          setIsOnboardingOpen(true);
        }}
        onLogout={handleLogout}
      />

      <main className="flex-1">
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <div key={location.pathname} className="animate-route-page">
              <Routes location={location}>
                <Route
                  path="/"
                  element={
                    <HomePage
                      searchRequest={searchRequest}
                      onClearSearch={() => setSearchRequest(null)}
                    />
                  }
                />
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/my-ratings"
                  element={
                    <ProtectedRoute>
                      <MyRatingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </Suspense>
        </ErrorBoundary>
      </main>

      <AiConciergeSidebar
        username={isAuthenticated ? (user?.displayName || user?.username) : undefined}
        isAuthenticated={isAuthenticated}
        onOpenAuth={() => navigate('/login')}
        isOpen={isConciergeOpen}
        isDocked={isConciergeDocked}
        onToggleOpen={setIsConciergeOpen}
        onToggleDocked={setIsConciergeDocked}
        onSelectMovie={(id) => setConciergeMovieId(id)}
      />

      <Suspense fallback={null}>
        {isOnboardingOpen && (
          <OnboardingModal
            isOpen={isOnboardingOpen}
            initialTab={onboardingTab}
            onClose={() => setIsOnboardingOpen(false)}
          />
        )}
        {isModelStatusOpen && (
          <ModelStatusModal
            isOpen={isModelStatusOpen}
            onClose={() => setIsModelStatusOpen(false)}
          />
        )}
        {conciergeMovieId && (
          <MovieDetailModal
            movieId={conciergeMovieId}
            onClose={() => setConciergeMovieId(null)}
            onSelectMovie={(id) => setConciergeMovieId(id)}
          />
        )}
      </Suspense>

      <footer className="border-t border-white/[0.08] bg-[#09090B] py-8 text-center text-xs text-zinc-500 mt-16">
        <div className="max-w-7xl mx-auto px-4 flex flex-col items-center gap-2">
          <BrandLogo size="sm" showIcon={false} />
          <p className="text-zinc-500 text-[11px] font-mono">
            Movie Recommendation System
          </p>
        </div>
      </footer>
    </div>
  );
};

export const App: React.FC = () => (
  <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <AppShell />
  </BrowserRouter>
);
