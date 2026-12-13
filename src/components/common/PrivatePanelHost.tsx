import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ConsolePanelDescriptor, UserProfile } from '../../types/aurix';

interface PrivatePanelModule {
  mountConsole?: (
    container: HTMLElement,
    props: {
      onExit: () => void;
      user: UserProfile | null;
      panelPath: string;
    }
  ) => () => void;
}

export const PrivatePanelHost: React.FC<{
  panel: ConsolePanelDescriptor;
  user: UserProfile | null;
  onExit: () => void;
}> = ({ panel, user, onExit }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unmount: (() => void) | undefined;

    const cssId = 'aurix-private-panel-css';
    let linkEl = document.getElementById(cssId) as HTMLLinkElement | null;
    if (!linkEl && panel.cssUrl) {
      linkEl = document.createElement('link');
      linkEl.id = cssId;
      linkEl.rel = 'stylesheet';
      linkEl.href = panel.cssUrl;
      document.head.appendChild(linkEl);
    }

    const load = async () => {
      setStatus('loading');
      setErrorMsg(null);
      try {
        if (!panel.scriptUrl) {
          throw new Error('Workspace bundle URL is unavailable.');
        }
        const mod = (await import(/* @vite-ignore */ panel.scriptUrl)) as PrivatePanelModule;
        if (cancelled) return;
        if (!mod?.mountConsole || !hostRef.current) {
          throw new Error('Panel bundle did not initialize.');
        }
        unmount = mod.mountConsole(hostRef.current, {
          onExit: () => onExitRef.current(),
          user,
          panelPath: panel.path,
        });
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to load workspace right now.'
        );
      }
    };

    void load();

    return () => {
      cancelled = true;
      try {
        unmount?.();
      } catch {
        // Ignore cleanup error
      }
    };
  }, [panel.scriptUrl, panel.cssUrl, panel.path, user?.id]);

  return (
    <div className="min-h-screen w-full relative">
      {status === 'loading' && (
        <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-sm text-[#B8B8C2] px-4">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Opening workspace…</span>
        </div>
      )}
      {status === 'error' && (
        <div className="min-h-[70vh] flex flex-col items-center justify-center px-4">
          <div className="liquid-glass-elevated rounded-[28px] p-7 max-w-md w-full text-center space-y-4">
            <h1 className="text-lg font-semibold text-[#F5F5F7]">Workspace unavailable</h1>
            <p className="text-xs text-[#A8A8B2] leading-relaxed">
              {errorMsg || 'Please rebuild the private workspace bundle and refresh.'}
            </p>
            <button
              type="button"
              onClick={onExit}
              className="glass-tap min-h-[44px] px-5 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold"
            >
              Return to AURIX
            </button>
          </div>
        </div>
      )}
      <div
        ref={hostRef}
        className={status === 'ready' ? 'w-full' : 'hidden'}
      />
    </div>
  );
};
