import React from 'react';
import { Sparkles, User } from 'lucide-react';
import { AurixLogo } from './AurixLogo';

export const MaintenanceScreen: React.FC<{
  message: string;
  signedIn: boolean;
  onSignIn: () => void;
}> = ({ message, signedIn, onSignIn }) => (
  <div
    data-testid="maintenance-screen"
    className="min-h-screen aurix-ambient-canvas text-[#F5F5F7] flex flex-col items-center justify-center px-5 py-12 text-center"
  >
    <div className="liquid-glass-elevated rounded-[30px] p-8 sm:p-10 max-w-md w-full space-y-5">
      <div className="flex items-center justify-center gap-2.5">
        <AurixLogo className="w-7 h-7 text-[#F5F5F7]" />
        <span className="font-display text-base font-bold tracking-[0.24em] text-[#F5F5F7]">
          AURIX
        </span>
      </div>

      <div className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.08] border border-white/18 flex items-center justify-center">
        <Sparkles className="w-5 h-5 text-[#FFB347]" />
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-[#F5F5F7]">Back soon</h1>
        <p className="text-sm text-[#B8B8C4] leading-relaxed">
          {message || 'AURIX is undergoing quick maintenance. We will be back shortly.'}
        </p>
      </div>

      {!signedIn && (
        <div className="pt-2">
          <button
            type="button"
            onClick={onSignIn}
            className="glass-tap inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full liquid-glass-pill text-xs font-medium text-[#E5E5EA] hover:text-white"
          >
            <User className="w-3.5 h-3.5" />
            <span>Sign in</span>
          </button>
        </div>
      )}
    </div>
  </div>
);
