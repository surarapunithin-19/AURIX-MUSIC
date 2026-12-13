import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import { ApiError } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import {
  validateRegistrationInput,
  validateSignInInput,
} from '../../utils/authValidation';
import { AurixLogo } from './AurixLogo';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';

type AuthTab = 'login' | 'register';

interface AuthFieldErrors {
  identifier?: string;
  displayName?: string;
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  inviteCode?: string;
}

export const AuthModal: React.FC = () => {
  const { authModalOpen, setAuthModalOpen, login, register, signupPolicy } = useAurixStore();

  const [tab, setTab] = useState<AuthTab>('login');

  // Sign In state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Create Account state
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});

  const resetAllState = () => {
    setIdentifier('');
    setLoginPassword('');
    setShowLoginPassword(false);
    setDisplayName('');
    setUsername('');
    setEmail('');
    setRegisterPassword('');
    setConfirmPassword('');
    setInviteCode('');
    setHoneypotWebsite('');
    setShowRegisterPassword(false);
    setShowConfirmPassword(false);
    setFormError(null);
    setFieldErrors({});
  };

  useEffect(() => {
    if (!authModalOpen) {
      resetAllState();
    }
  }, [authModalOpen]);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingRef.current) {
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, setAuthModalOpen]);

  const switchTab = (next: AuthTab) => {
    if (submitting) return;
    setTab(next);
    setFormError(null);
    setFieldErrors({});
  };

  const clearFieldError = (field: keyof AuthFieldErrors) => {
    setFormError(null);
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const handleClose = () => {
    if (submittingRef.current) return;
    setAuthModalOpen(false);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const check = validateSignInInput({ identifier, password: loginPassword });
    if (!check.ok) {
      setFieldErrors(check.fieldErrors);
      setFormError(null);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    try {
      await login(check.identifier, check.password);
      resetAllState();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) {
          setFieldErrors(err.fieldErrors as AuthFieldErrors);
        }
        setFormError(err.message);
      } else {
        setFormError('Unable to sign in right now. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCreateAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    if (!signupPolicy.allowSignups) {
      setFormError('New sign-ups are currently paused. Please try again later.');
      return;
    }

    const check = validateRegistrationInput(
      {
        displayName,
        username,
        email,
        password: registerPassword,
        confirmPassword,
      },
      { requireConfirmMatch: true }
    );

    if (!check.ok) {
      setFieldErrors(check.fieldErrors);
      setFormError(null);
      return;
    }

    if (signupPolicy.requireInviteCode && !inviteCode.trim()) {
      setFieldErrors({ inviteCode: 'Enter your invite code' });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    try {
      await register({
        displayName: check.sanitized.displayName,
        username: check.sanitized.username,
        email: check.sanitized.email,
        password: check.sanitized.password,
        confirmPassword,
        ...(signupPolicy.requireInviteCode ? { inviteCode: inviteCode.trim() } : {}),
        ...(honeypotWebsite ? { website: honeypotWebsite } : {}),
      });
      resetAllState();
    } catch (err) {
      if (err instanceof ApiError) {
        const visibleFieldKeys = [
          'displayName',
          'username',
          'email',
          'password',
          'confirmPassword',
          'inviteCode',
        ] as const;
        const matchedVisibleField = Boolean(
          err.fieldErrors && visibleFieldKeys.some((k) => Boolean(err.fieldErrors?.[k]))
        );
        if (err.fieldErrors) {
          setFieldErrors(err.fieldErrors as AuthFieldErrors);
        }
        if (!matchedVisibleField || err.status === 429 || err.status >= 500) {
          setFormError(err.message);
        }
      } else {
        setFormError('Unable to create account right now. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const confirmMismatchLive =
    confirmPassword.length > 0 && confirmPassword !== registerPassword
      ? "Passwords don't match"
      : undefined;
  const effectiveConfirmError = fieldErrors.confirmPassword || confirmMismatchLive;

  const inputBaseClass =
    'w-full min-h-[44px] rounded-xl liquid-glass-input border px-3.5 py-2.5 text-base sm:text-sm text-[#F5F5F5] placeholder-[#737373] focus:outline-none';

  const inputBorderClass = (hasError?: string) =>
    hasError
      ? 'border-red-400/60 focus:border-red-400'
      : 'border-white/14 focus:border-white/38';

  return (
    <AnimatePresence>
      {authModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black/75 backdrop-blur-xl sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <motion.div
            initial={{ y: 24, opacity: 0.9, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="liquid-glass-sheet w-full h-[100dvh] sm:h-auto sm:max-h-[92dvh] sm:max-w-md rounded-none sm:rounded-[30px] flex flex-col overflow-hidden relative"
          >
            {/* Sticky Top Header so mobile virtual keyboard never causes header jump */}
            <div className="shrink-0 px-5 sm:px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/[0.07] border border-white/15 flex items-center justify-center shrink-0">
                <AurixLogo className="w-5 h-5 text-[#F5F5F5]" />
              </div>
              <div>
                <p className="font-display text-xs font-bold tracking-[0.22em] text-[#F5F5F5]">
                  AURIX
                </p>
                <h2 id="auth-modal-title" className="text-sm text-[#A0A0A0] leading-snug">
                  {tab === 'login'
                    ? 'Welcome back to your private music circle.'
                    : 'Create your account to join your friends on AURIX.'}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close authentication sheet"
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Two clear tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-full liquid-glass"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => switchTab('login')}
              className={`min-h-[44px] px-3 text-xs sm:text-sm font-semibold rounded-full transition-colors whitespace-nowrap ${
                tab === 'login'
                  ? 'bg-[#F5F5F5] text-[#080808]'
                  : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => switchTab('register')}
              className={`min-h-[44px] px-3 text-xs sm:text-sm font-semibold rounded-full transition-colors whitespace-nowrap ${
                tab === 'register'
                  ? 'bg-[#F5F5F5] text-[#080808]'
                  : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
              }`}
            >
              Create Account
            </button>
          </div>
        </div>

        {/* Independently scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {tab === 'login' ? (
            <form onSubmit={handleSignInSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="signin-identifier" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Username or email
                </label>
                <input
                  id="signin-identifier"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    clearFieldError('identifier');
                  }}
                  aria-invalid={Boolean(fieldErrors.identifier)}
                  aria-describedby={fieldErrors.identifier ? 'signin-identifier-error' : undefined}
                  placeholder="username or you@example.com"
                  className={`${inputBaseClass} ${inputBorderClass(fieldErrors.identifier)}`}
                />
                {fieldErrors.identifier && (
                  <p id="signin-identifier-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signin-password" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signin-password"
                    name="password"
                    type={showLoginPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'signin-password-error' : undefined}
                    placeholder="Enter your password"
                    className={`${inputBaseClass} ${inputBorderClass(fieldErrors.password)} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="signin-password-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.password}
                  </p>
                )}
                <p className="mt-2 text-xs text-[#8E8E93]">
                  Forgot password? Contact support to reset it.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/10 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#F5F5F5] text-[#080808] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{submitting ? 'Signing in…' : 'Sign In'}</span>
              </button>

              <div className="pt-1 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => switchTab('register')}
                  className="min-h-[44px] px-3 text-xs text-[#D4D4D4] hover:text-white underline underline-offset-4"
                >
                  New here? Create account
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-4 rounded-full text-xs text-[#A0A0A0] hover:text-[#F5F5F5] border border-white/10 hover:border-white/25 transition-colors"
                >
                  Continue as guest
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCreateAccountSubmit} noValidate className="space-y-4">
              {!signupPolicy.allowSignups && (
                <div
                  role="status"
                  className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-200"
                >
                  New account sign-ups are currently paused. Existing members can still sign in.
                </div>
              )}
              {/* 1. Display name */}
              <div>
                <label htmlFor="signup-display-name" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Display name
                </label>
                <input
                  id="signup-display-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    clearFieldError('displayName');
                  }}
                  aria-invalid={Boolean(fieldErrors.displayName)}
                  aria-describedby={fieldErrors.displayName ? 'signup-display-name-error' : undefined}
                  placeholder="Alex Mercer"
                  className={`${inputBaseClass} ${inputBorderClass(fieldErrors.displayName)}`}
                />
                {fieldErrors.displayName && (
                  <p id="signup-display-name-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.displayName}
                  </p>
                )}
              </div>

              {/* 2. Username */}
              <div>
                <label htmlFor="signup-username" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Username
                </label>
                <input
                  id="signup-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={20}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    clearFieldError('username');
                  }}
                  aria-invalid={Boolean(fieldErrors.username)}
                  aria-describedby={fieldErrors.username ? 'signup-username-error' : undefined}
                  placeholder="alex_mercer"
                  className={`${inputBaseClass} ${inputBorderClass(fieldErrors.username)}`}
                />
                {fieldErrors.username ? (
                  <p id="signup-username-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.username}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#737373]">
                    3–20 characters: letters, numbers, and underscores only.
                  </p>
                )}
              </div>

              {/* 3. Email */}
              <div>
                <label htmlFor="signup-email" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Email
                </label>
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={120}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
                  placeholder="you@example.com"
                  className={`${inputBaseClass} ${inputBorderClass(fieldErrors.email)}`}
                />
                {fieldErrors.email && (
                  <p id="signup-email-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              {/* 4. Password + strength meter + checklist */}
              <div>
                <label htmlFor="signup-password" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    name="new-password"
                    type={showRegisterPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={72}
                    value={registerPassword}
                    onChange={(e) => {
                      setRegisterPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'signup-password-error' : undefined}
                    placeholder="At least 8 characters"
                    className={`${inputBaseClass} ${inputBorderClass(fieldErrors.password)} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPassword((prev) => !prev)}
                    aria-label={showRegisterPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    {showRegisterPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="signup-password-error" role="alert" className="mt-1.5 text-xs text-red-300">
                    {fieldErrors.password}
                  </p>
                )}
                <PasswordStrengthMeter password={registerPassword} />
              </div>

              {/* 5. Confirm password */}
              <div>
                <label htmlFor="signup-confirm-password" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="signup-confirm-password"
                    name="confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={72}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      clearFieldError('confirmPassword');
                    }}
                    aria-invalid={Boolean(effectiveConfirmError)}
                    aria-describedby={
                      effectiveConfirmError ? 'signup-confirm-password-error' : undefined
                    }
                    placeholder="Re-enter your password"
                    className={`${inputBaseClass} ${inputBorderClass(effectiveConfirmError)} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {effectiveConfirmError && (
                  <p
                    id="signup-confirm-password-error"
                    role="alert"
                    className="mt-1.5 text-xs text-red-300"
                  >
                    {effectiveConfirmError}
                  </p>
                )}
              </div>

              {signupPolicy.requireInviteCode && (
                <div>
                  <label htmlFor="signup-invite-code" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                    Invite code
                  </label>
                  <input
                    id="signup-invite-code"
                    name="inviteCode"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={64}
                    value={inviteCode}
                    onChange={(e) => {
                      setInviteCode(e.target.value);
                      clearFieldError('inviteCode');
                    }}
                    aria-invalid={Boolean(fieldErrors.inviteCode)}
                    aria-describedby={fieldErrors.inviteCode ? 'signup-invite-code-error' : undefined}
                    placeholder="Enter invite code"
                    className={`${inputBaseClass} ${inputBorderClass(fieldErrors.inviteCode)}`}
                  />
                  {fieldErrors.inviteCode && (
                    <p id="signup-invite-code-error" role="alert" className="mt-1.5 text-xs text-red-300">
                      {fieldErrors.inviteCode}
                    </p>
                  )}
                </div>
              )}

              {/* Hidden anti-bot honeypot field (never visible to real users) */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="signup-website">Website</label>
                <input
                  id="signup-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotWebsite}
                  onChange={(e) => setHoneypotWebsite(e.target.value)}
                />
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/10 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !signupPolicy.allowSignups}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#F5F5F5] text-[#080808] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{submitting ? 'Creating account…' : 'Create Account'}</span>
              </button>

              <div className="pt-1 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="min-h-[44px] px-3 text-xs text-[#D4D4D4] hover:text-white underline underline-offset-4"
                >
                  Already have an account? Sign in
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-4 rounded-full text-xs text-[#A0A0A0] hover:text-[#F5F5F5] border border-white/10 hover:border-white/25 transition-colors"
                >
                  Continue as guest
                </button>
              </div>
            </form>
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
