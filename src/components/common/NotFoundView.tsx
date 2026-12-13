import React from 'react';
import { Compass } from 'lucide-react';

export const NotFoundView: React.FC<{ onGoHome: () => void }> = ({ onGoHome }) => (
  <div
    data-testid="not-found-view"
    className="min-h-[65vh] flex flex-col items-center justify-center text-center px-4 py-12"
  >
    <div className="liquid-glass-elevated rounded-[28px] p-8 sm:p-10 max-w-md w-full space-y-4">
      <div className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.08] border border-white/18 flex items-center justify-center">
        <Compass className="w-5 h-5 text-[#F5F5F7]" />
      </div>
      <p className="text-xs font-mono-tabular uppercase tracking-[0.25em] text-[#8E8E98]">404</p>
      <h1 className="text-2xl font-semibold text-[#F5F5F7]">Page not found</h1>
      <p className="text-sm text-[#A8A8B2] leading-relaxed">
        The page you requested does not exist or may have moved.
      </p>
      <div className="pt-2">
        <button
          type="button"
          onClick={onGoHome}
          className="glass-tap min-h-[44px] px-6 py-2.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors"
        >
          Back to AURIX
        </button>
      </div>
    </div>
  </div>
);
