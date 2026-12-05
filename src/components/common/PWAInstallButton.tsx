import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install AURIX app"
        className={`flex items-center justify-center gap-2 rounded-full liquid-glass-pill text-[#F5F5F5] hover:bg-white/[0.18] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3.5 py-2 text-xs font-medium' : 'w-full px-3.5 py-2.5 text-xs font-medium'
        }`}
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>{isInstallable ? 'Install AURIX' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xl p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="liquid-glass-floating w-full max-w-sm rounded-[32px] p-6 relative">
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              aria-label="Close install instructions"
              className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 id="pwa-guide-title" className="text-base font-semibold text-[#F5F5F5]">
              Install AURIX on Your Device
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A0A0A0]">
              {isIOS
                ? 'In Safari, tap the Share button in the browser bar, scroll down, and select "Add to Home Screen" for full-screen standalone playback and offline caching.'
                : 'Use your browser menu ("Install AURIX" or "Add to Home Screen") to run AURIX as a standalone app with offline audio caching and media-key support.'}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
