import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Lock,
  Mail,
  User,
  KeyRound,
  Eye,
  EyeOff,
  MailCheck,
  ExternalLink,
  UserPlus,
  ArrowLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { authApi } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';

const SAVED_GOOGLE_ACCOUNTS_KEY = 'movie_ai_google_accounts';

const DEFAULT_DEMO_ACCOUNTS: { name: string; email: string }[] = (() => {
  const rawEmails = String(import.meta.env.VITE_DEMO_GOOGLE_EMAILS || '').trim();
  const defaultName = String(import.meta.env.VITE_DEMO_GOOGLE_NAME || '').trim();
  if (!rawEmails) {
    return [{ name: 'Demo User', email: 'demo.user@gmail.com' }];
  }
  return rawEmails
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
    .map((email) => ({
      name: defaultName || email.split('@')[0],
      email,
    }));
})();

const GoogleColorIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [slideDir, setSlideDir] = useState<'left' | 'right'>('left');
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null);
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);

  const [isGoogleChooserOpen, setIsGoogleChooserOpen] = useState(false);
  const [customGoogleEmail, setCustomGoogleEmail] = useState('');
  const [showCustomEmailInput, setShowCustomEmailInput] = useState(false);
  const [googleAccounts, setGoogleAccounts] = useState<{ name: string; email: string }[]>(() => {
    try {
      const saved = localStorage.getItem(SAVED_GOOGLE_ACCOUNTS_KEY);
      return saved ? JSON.parse(saved) : DEFAULT_DEMO_ACCOUNTS;
    } catch {
      return DEFAULT_DEMO_ACCOUNTS;
    }
  });

  const [searchParams, setSearchParams] = useSearchParams();
  const { login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  useEffect(() => {
    if (!isGoogleChooserOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsGoogleChooserOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isGoogleChooserOpen]);

  useEffect(() => {
    const verifyToken = searchParams.get('verifyToken');
    const cbPendingEmail = searchParams.get('pendingEmail');
    const cbDevUrl = searchParams.get('devVerifyUrl');
    const cbDevOtp = searchParams.get('devOtpCode');
    const openChooser = searchParams.get('googleChooser');

    if (openChooser === '1') {
      setIsGoogleChooserOpen(true);
      setSearchParams({});
      return;
    }

    if (cbPendingEmail) {
      setPendingEmail(cbPendingEmail);
      if (cbDevUrl) setDevVerifyUrl(cbDevUrl);
      if (cbDevOtp) setDevOtpCode(cbDevOtp);
      setSuccessMsg(`Verification link & code sent to ${cbPendingEmail}. Please check your Gmail.`);
      setSearchParams({});
      return;
    }

    if (!verifyToken) return;

    setLoading(true);
    setError(null);
    authApi
      .verifyEmail(verifyToken)
      .then(async (res) => {
        if (!res.token) {
          setError('Verification failed: No session token returned.');
          return;
        }
        setPendingEmail(null);
        setSuccessMsg('Gmail verified. Signing you in...');
        await login(res.token, {
          id: res.userId,
          username: res.username,
          displayName: res.displayName,
          avatarUrl: res.avatarUrl,
          ratingCount: res.ratingCount ?? 0,
          likedGenres: res.likedGenres ?? [],
          needsOnboarding: res.needsOnboarding ?? true,
        });
        setTimeout(() => navigate('/'), 600);
      })
      .catch((err: unknown) => {
        const axiosErr = err as { response?: { data?: { message?: string } } };
        setError(axiosErr.response?.data?.message || 'Verification link is invalid or has expired.');
      })
      .finally(() => setLoading(false));
  }, [searchParams, login, navigate, setSearchParams]);

  const handleSendVerificationCode = async () => {
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid Gmail address first.');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setSendingCode(true);
    try {
      const res = await authApi.sendCode(email.trim(), username.trim() || undefined);
      setCountdown(60);
      setSuccessMsg(res.message || `Verification code sent to ${email.trim()}.`);
      if (res.devVerifyUrl) setDevVerifyUrl(res.devVerifyUrl);
      if (res.devOtpCode) setDevOtpCode(res.devOtpCode);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message || 'Failed to send verification code.');
    } finally {
      setSendingCode(false);
    }
  };

  const handleSelectGoogleAccount = async (selectedEmail: string) => {
    const clean = selectedEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setError('Please enter a valid Gmail address.');
      return;
    }

    if (!googleAccounts.some((a) => a.email.toLowerCase() === clean)) {
      const updated = [...googleAccounts, { name: clean.split('@')[0], email: clean }];
      setGoogleAccounts(updated);
      try {
        localStorage.setItem(SAVED_GOOGLE_ACCOUNTS_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
    }

    setIsGoogleChooserOpen(false);
    setShowCustomEmailInput(false);
    setCustomGoogleEmail('');
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await authApi.googleLogin(`chooser-email:${clean}`);
      setPendingEmail(clean);
      setSuccessMsg(
        res.message ||
          `A confirmation link & 6-digit code have been sent to ${clean}. Open your Gmail to complete sign-in.`
      );
      setDevVerifyUrl(res.devVerifyUrl || null);
      setDevOtpCode(res.devOtpCode || null);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message || 'Could not initiate Google Gmail verification.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmWaitingOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEmail || !otpInput.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.verifyCode(pendingEmail, otpInput.trim());
      if (res.token) {
        await login(res.token, {
          id: res.userId,
          username: res.username,
          displayName: res.displayName,
          avatarUrl: res.avatarUrl,
          ratingCount: res.ratingCount ?? 0,
          likedGenres: res.likedGenres ?? [],
          needsOnboarding: res.needsOnboarding ?? true,
        });
        navigate('/');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message || 'Invalid or expired verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!isLogin && password !== confirmPassword) {
      setError('Password confirmation does not match password.');
      return;
    }

    setLoading(true);
    try {
      if (isLogin) {
        const res = await authApi.login(usernameOrEmail, password);
        if (!res.token) {
          setError('Authentication failed.');
          return;
        }
        await login(res.token, {
          id: res.userId,
          username: res.username,
          displayName: res.displayName,
          avatarUrl: res.avatarUrl,
          ratingCount: res.ratingCount ?? 0,
          likedGenres: res.likedGenres ?? [],
          needsOnboarding: res.needsOnboarding ?? false,
        });
        navigate('/');
      } else {
        const res = await authApi.register(
          username,
          email,
          password,
          verificationCode.trim() || undefined
        );
        if (res.pendingVerification || !res.token) {
          setPendingEmail(email.trim().toLowerCase());
          setSuccessMsg(
            res.message ||
              `Verification link & code sent to ${email}. Check your Gmail to activate your account.`
          );
          setDevVerifyUrl(res.devVerifyUrl || null);
          setDevOtpCode(res.devOtpCode || null);
          return;
        }
        await login(res.token, {
          id: res.userId,
          username: res.username,
          displayName: res.displayName,
          avatarUrl: res.avatarUrl,
          ratingCount: 0,
          likedGenres: [],
          needsOnboarding: true,
        });
        navigate('/');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(
        axiosErr.response?.data?.message ||
          'Authentication failed. Please check your credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (toLogin: boolean) => {
    if (toLogin === isLogin && !pendingEmail) return;
    setSlideDir(toLogin ? 'left' : 'right');
    setIsLogin(toLogin);
    setPendingEmail(null);
    setError(null);
    setSuccessMsg(null);
    setDevVerifyUrl(null);
    setDevOtpCode(null);
  };

  return (
    <div className="min-h-[78vh] flex items-center justify-center p-4 animate-route-page">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6 flex flex-col items-center">
          <BrandLogo size="lg" />
          <p
            key={pendingEmail ? 'subtitle-otp' : isLogin ? 'subtitle-login' : 'subtitle-register'}
            className="text-xs text-zinc-400 mt-2.5 animate-fade-grid"
          >
            {pendingEmail
              ? 'Verify your Gmail inbox to continue'
              : isLogin
              ? 'Sign in to your account'
              : 'Create a new account'}
          </p>
          <div className="h-[1px] w-24 mx-auto mt-3 bg-gradient-to-r from-transparent via-[#F5C518]/60 to-transparent animate-line-center" />
        </div>

        <div className="rounded-xl p-6 sm:p-7 bg-[#121216] border border-white/10 shadow-2xl overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]">
          {!pendingEmail && (
            <div className="relative grid grid-cols-2 p-1 rounded-lg bg-[#09090B] border border-white/[0.08] mb-6 text-xs font-semibold">
              <div
                aria-hidden="true"
                className={`absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-md bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isLogin ? 'translate-x-0' : 'translate-x-full'
                }`}
              />
              <button
                type="button"
                onClick={() => switchMode(true)}
                className={`relative z-10 py-2 rounded-md transition-colors duration-200 ${
                  isLogin ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode(false)}
                className={`relative z-10 py-2 rounded-md transition-colors duration-200 ${
                  !isLogin ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Register
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs leading-relaxed animate-ppt-zoom-in">
              {error}
            </div>
          )}

          {successMsg && !pendingEmail && (
            <div className="mb-4 p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs leading-relaxed animate-ppt-zoom-in">
              {successMsg}
            </div>
          )}

          {pendingEmail ? (
            <div key="view-otp" className="space-y-4 text-center py-1 animate-ppt-zoom-in">
              <div className="w-11 h-11 rounded-lg bg-[#F5C518]/15 border border-[#F5C518]/30 flex items-center justify-center mx-auto">
                <MailCheck className="w-5 h-5 text-[#F5C518]" />
              </div>

              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">Check Your Gmail</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  We sent an activation link and a 6-digit verification code to:
                </p>
                <p className="text-xs font-mono font-bold text-[#F5C518]">{pendingEmail}</p>
              </div>

              <form onSubmit={handleConfirmWaitingOtp} className="space-y-3 pt-1">
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit code"
                  className="input-field text-center tracking-[0.45em] font-mono text-base font-bold"
                />
                <button
                  type="submit"
                  disabled={loading || otpInput.length < 6}
                  className="w-full h-10 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs transition active:scale-[0.99] disabled:opacity-40"
                >
                  {loading ? 'Verifying...' : 'Verify & Sign In'}
                </button>
              </form>

              {devVerifyUrl && (
                <div className="p-3 rounded-lg bg-[#09090B] border border-[#F5C518]/30 space-y-2 text-left animate-fade-grid">
                  <p className="text-[11px] text-[#F5C518] font-semibold">
                    Local Dev Verification Shortcut:
                  </p>
                  {devOtpCode && (
                    <p className="text-xs text-zinc-300">
                      6-Digit Code:{' '}
                      <strong className="font-mono text-[#F5C518]">{devOtpCode}</strong>
                    </p>
                  )}
                  <a
                    href={devVerifyUrl}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#F5C518] text-zinc-950 font-bold text-xs hover:bg-[#eab308] transition"
                  >
                    <span>Activate Account Directly</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleSelectGoogleAccount(pendingEmail)}
                  className="text-[#F5C518] hover:underline font-semibold transition"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSlideDir('left');
                    setPendingEmail(null);
                  }}
                  className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              key={isLogin ? 'form-login' : 'form-register'}
              className={
                slideDir === 'right' ? 'animate-ppt-push-right' : 'animate-ppt-push-left'
              }
            >
              <form onSubmit={handleSubmit} className="space-y-3">
                {isLogin ? (
                  <div className="relative">
                    <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      placeholder="Username or Email"
                      value={usernameOrEmail}
                      onChange={(e) => setUsernameOrEmail(e.target.value)}
                      className="input-field pl-10 text-sm"
                    />
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        minLength={3}
                        placeholder="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        className="input-field pl-10 text-sm"
                      />
                    </div>

                    <div className="relative">
                      <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        required
                        placeholder="Email address (Gmail)"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="input-field pl-10 text-sm"
                      />
                    </div>

                    <div className="relative flex items-center">
                      <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="6-digit verification code"
                        value={verificationCode}
                        onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                        className="input-field pl-10 pr-20 text-sm font-mono"
                      />
                      <div className="absolute right-3 flex items-center">
                        <span className="h-4 w-px bg-white/15 mr-2.5" />
                        <button
                          type="button"
                          disabled={sendingCode || countdown > 0}
                          onClick={handleSendVerificationCode}
                          className="text-xs font-bold text-[#F5C518] hover:text-[#eab308] disabled:text-zinc-500 transition"
                        >
                          {countdown > 0 ? `${countdown}s` : sendingCode ? '...' : 'Send'}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder={isLogin ? 'Password' : 'Create password (6+ chars)'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {!isLogin && (
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="Confirm password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="input-field pl-10 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 h-10 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 font-bold text-xs flex items-center justify-center gap-2 active:scale-[0.99] transition-all disabled:opacity-50"
                >
                  {loading ? (
                    <div className="w-4 h-4 border-2 border-zinc-950/30 border-t-zinc-950 rounded-full animate-spin" />
                  ) : (
                    <span>{isLogin ? 'Sign In' : 'Create Account'}</span>
                  )}
                </button>
              </form>

              <div className="mt-5 space-y-3">
                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-white/[0.08]" />
                  <span className="flex-shrink mx-3 text-[11px] text-zinc-500 uppercase tracking-wider font-mono">
                    Or continue with
                  </span>
                  <div className="flex-grow border-t border-white/[0.08]" />
                </div>

                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(true)}
                  className="w-full h-10 px-4 rounded-md bg-[#18181E] hover:bg-zinc-800 border border-white/10 hover:border-white/25 text-zinc-100 text-xs font-semibold flex items-center justify-center gap-2.5 transition active:scale-[0.99]"
                >
                  <GoogleColorIcon className="w-4 h-4" />
                  <span>Continue with Google</span>
                </button>
              </div>

              {isLogin ? (
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/[0.06] text-xs">
                  <button
                    type="button"
                    onClick={() => setIsGoogleChooserOpen(true)}
                    className="text-zinc-400 hover:text-white transition"
                  >
                    Verify via Gmail?
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode(false)}
                    className="text-[#F5C518] hover:underline font-semibold transition"
                  >
                    Create account
                  </button>
                </div>
              ) : (
                <div className="text-center mt-4 pt-3 border-t border-white/[0.06] text-xs text-zinc-400">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode(true)}
                    className="text-[#F5C518] hover:underline font-semibold transition"
                  >
                    Sign In
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isGoogleChooserOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Choose a Google Account"
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsGoogleChooserOpen(false);
            }}
          >
            <div className="w-full max-w-md rounded-xl bg-[#121216] text-white border border-white/10 shadow-2xl overflow-hidden animate-modal-card">
              <div className="px-6 py-3.5 bg-[#09090B] border-b border-white/[0.08] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <GoogleColorIcon className="w-4 h-4" />
                  <span className="text-xs text-zinc-200 font-semibold tracking-wide">
                    Sign in with Google
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(false)}
                  className="w-7 h-7 rounded-md bg-white/[0.04] hover:bg-white/10 border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-extrabold text-white animate-title-slide">
                      Choose an account
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      to continue to <span className="font-bold text-[#F5C518]">MOVIE REC</span>
                    </p>
                  </div>
                  <BrandLogo size="sm" showWordmark={false} />
                </div>

                <div className="divide-y divide-white/[0.08] border-t border-b border-white/[0.08]">
                  {googleAccounts.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => handleSelectGoogleAccount(acc.email)}
                      className="w-full py-3 px-2.5 flex items-center gap-3 hover:bg-white/[0.05] transition text-left rounded-md group"
                    >
                      <div className="w-8 h-8 rounded-md bg-[#F5C518] text-zinc-950 font-black text-xs flex items-center justify-center uppercase shrink-0">
                        {acc.name.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{acc.name}</p>
                        <p className="text-[11px] font-mono text-zinc-400 truncate">{acc.email}</p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all" />
                    </button>
                  ))}

                  {!showCustomEmailInput ? (
                    <button
                      type="button"
                      onClick={() => setShowCustomEmailInput(true)}
                      className="w-full py-3 px-2.5 flex items-center gap-3 hover:bg-white/[0.05] transition text-left rounded-md group"
                    >
                      <div className="w-8 h-8 rounded-md bg-[#09090B] border border-white/10 flex items-center justify-center text-zinc-300 group-hover:text-[#F5C518] shrink-0 transition-colors">
                        <UserPlus className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-semibold text-zinc-200">
                        Use another Gmail account
                      </span>
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSelectGoogleAccount(customGoogleEmail);
                      }}
                      className="py-3.5 space-y-3 animate-ppt-zoom-in"
                    >
                      <input
                        type="email"
                        required
                        autoFocus
                        value={customGoogleEmail}
                        onChange={(e) => setCustomGoogleEmail(e.target.value)}
                        placeholder="Enter your Gmail address (e.g. yourname@gmail.com)"
                        className="input-field text-xs"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCustomEmailInput(false)}
                          className="h-8 px-3 rounded-md border border-white/10 text-xs font-semibold text-zinc-300 hover:bg-white/5 transition"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="h-8 px-3.5 rounded-md bg-[#F5C518] hover:bg-[#eab308] text-zinc-950 text-xs font-bold transition"
                        >
                          Send Verification Link
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Movie Rec will send a one-click verification link and 6-digit code to your selected Gmail inbox to confirm account ownership.
                </p>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
