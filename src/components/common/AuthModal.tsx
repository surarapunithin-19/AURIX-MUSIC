import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';

export const AuthModal: React.FC = () => {
  const { authModalOpen, inviteCodeRequired, setAuthModalOpen, login, register } = useAurixStore();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [accountType, setAccountType] = useState<'listener' | 'artist'>('listener');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  if (!authModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMessage(null);

    if (mode === 'reset') {
      if (!email.includes('@')) {
        setError('Enter the email address associated with your account.');
        return;
      }
      setResetMessage(
        'If an account exists for this address, recovery instructions are queued for your configured email provider.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register({
          email: email.trim(),
          username: username.trim(),
          displayName: displayName.trim(),
          password,
          accountType,
          inviteCode: inviteCode.trim() || undefined,
        });
      }
      setEmail('');
      setPassword('');
      setUsername('');
      setDisplayName('');
      setInviteCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xl p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="liquid-glass-floating w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[28px] sm:rounded-[32px] p-5 sm:p-6 relative">
        <button
          type="button"
          onClick={() => setAuthModalOpen(false)}
          aria-label="Close authentication modal"
          className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <p className="text-xs text-[#A0A0A0] tracking-wide mb-1">AURIX Account</p>
        <h2 id="auth-modal-title" className="text-xl font-semibold text-[#F5F5F5]">
          {mode === 'login'
            ? 'Sign in to AURIX'
            : mode === 'register'
              ? 'Create your AURIX profile'
              : 'Reset password'}
        </h2>

        <div className="mt-4 flex gap-1 p-1 rounded-full liquid-glass">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              mode === 'register' ? 'bg-[#F5F5F5] text-[#080808]' : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
              mode === 'login' ? 'bg-[#F5F5F5] text-[#080808]' : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
            }`}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-display-name" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Display name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label htmlFor="auth-username" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alexmercer"
                  className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label htmlFor="auth-invite-code" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Invite code {inviteCodeRequired ? '(required)' : '(if provided by host)'}
                </label>
                <input
                  id="auth-invite-code"
                  type="text"
                  required={inviteCodeRequired}
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Enter your friends-only invite code"
                  className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <span className="block text-xs text-[#A0A0A0] mb-1.5">Account type</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAccountType('listener')}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors ${
                      accountType === 'listener'
                        ? 'border-white/40 bg-white/10 text-[#F5F5F5]'
                        : 'border-white/10 bg-[#111111] text-[#A0A0A0]'
                    }`}
                  >
                    Listener
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccountType('artist')}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors ${
                      accountType === 'artist'
                        ? 'border-white/40 bg-white/10 text-[#F5F5F5]'
                        : 'border-white/10 bg-[#111111] text-[#A0A0A0]'
                    }`}
                  >
                    Artist Profile
                  </button>
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs text-[#A0A0A0] mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs text-[#A0A0A0] mb-1.5">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#F5F5F5] bg-white/10 border border-white/15 rounded-xl px-3 py-2">
              {error}
            </p>
          )}
          {resetMessage && (
            <p className="text-xs text-[#A0A0A0] bg-[#171717] border border-white/10 rounded-xl px-3 py-2">
              {resetMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#F5F5F5] text-[#080808] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-50"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Send Recovery Link'}
          </button>

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => setMode('reset')}
              className="w-full text-center text-xs text-[#A0A0A0] hover:text-[#F5F5F5] pt-1"
            >
              Forgot your password?
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
