import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import { Bell, ExternalLink, Settings, User, WifiOff, X } from 'lucide-react';
import { AurixLogo } from './components/common/AurixLogo';
import { AuthModal } from './components/common/AuthModal';
import { UserAvatar } from './components/common/UserAvatar';
import { MobileNavBar } from './components/navigation/MobileNavBar';
import { Sidebar } from './components/navigation/Sidebar';
import { DynamicIslandPlayer } from './components/player/DynamicIslandPlayer';
import { MobileFloatingPlayer } from './components/player/MobileFloatingPlayer';
import { NowPlayingOverlay } from './components/player/NowPlayingOverlay';
import { PersistentPlayerBar } from './components/player/PersistentPlayerBar';
import { QueueDrawer } from './components/player/QueueDrawer';
import { SleepTimerSheet } from './components/player/SleepTimerSheet';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { AccountPages } from './pages/AccountPages';
import { AdminPage } from './pages/AdminPage';
import { ArtistsPage } from './pages/ArtistsPage';
import { DiscoverAIPage } from './pages/DiscoverAIPage';
import { HomePage } from './pages/HomePage';
import { JamPage } from './pages/JamPage';
import { LibraryPlaylistsPage } from './pages/LibraryPlaylistsPage';
import { SearchExplorePage } from './pages/SearchExplorePage';
import { aurixApi } from './services/api';
import { audioPlayerService } from './services/audioPlayerService';
import { jamSyncService } from './services/jamSyncService';
import { useAurixStore } from './store/useAurixStore';
import { isRunningInIframe } from './utils/embeddedSession';

class AurixErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080808] text-[#F5F5F5] flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-xl font-semibold">AURIX encountered an unexpected error</h1>
          <p className="text-sm text-[#A0A0A0] mt-2">Reload the application to resume listening.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold"
          >
            Reload AURIX
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const AurixShell: React.FC = () => {
  const {
    activeNav,
    loading,
    error,
    bootstrap,
    setNav,
    setAuthModalOpen,
    guestId,
    authStatus,
    user,
    toasts,
    dismissToast,
    reduceEffects,
  } = useAurixStore();
  const { currentTrack } = usePlayer();
  const hasTrack = Boolean(currentTrack);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const isOnline = useOnlineStatus();
  const [headerCompact, setHeaderCompact] = useState(false);
  const [inIframe] = useState(() => isRunningInIframe());
  const [dismissedIframeNote, setDismissedIframeNote] = useState(false);

  // Keep a single tiny YouTube IFrame audio engine mounted at shell level so playback
  // continues across page navigation and Now Playing open/close transitions.
  useEffect(() => {
    if (!hasTrack) return;
    audioPlayerService.attachYouTubeHost(ytHostRef.current);
    return () => {
      audioPlayerService.attachYouTubeHost(null);
    };
  }, [hasTrack]);

  // Subtle rAF-throttled scroll refraction & header condensation without layout shift
  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = window.scrollY || 0;
        const factor = Math.min(1, y / 280);
        document.documentElement.style.setProperty('--aurix-scroll-refract', factor.toFixed(3));
        setHeaderCompact(y > 32);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    void bootstrap().then(() => {
      // Support deep-linked Jam Room invitation URLs (?room=AURX-01)
      const params = new URLSearchParams(window.location.search);
      const roomCode = params.get('room');
      if (roomCode) {
        aurixApi
          .findJamRoomByCode(roomCode)
          .then((res) => {
            setNav('jam');
            const latestUser = useAurixStore.getState().user;
            jamSyncService.connectToRoom({
              roomId: res.room.id,
              userId: latestUser?.id || guestId,
              displayName: latestUser?.displayName || 'Guest Listener',
              username: latestUser?.username || guestId,
              avatarUrl: latestUser?.avatarUrl || '',
            });
          })
          .catch(() => {});
      }
    });
  }, []);

  const renderPage = () => {
    if (loading) {
      return (
        <div className="space-y-6 py-4" aria-busy="true" aria-label="Loading AURIX">
          <div className="h-36 rounded-[28px] aurix-skeleton" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-square rounded-2xl aurix-skeleton" />
            ))}
          </div>
          <div className="space-y-2.5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-16 rounded-2xl aurix-skeleton" />
            ))}
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div className="p-8 rounded-2xl liquid-glass text-center space-y-3">
          <p className="text-sm font-medium text-[#F5F5F5]">{error}</p>
          <button
            type="button"
            onClick={() => void bootstrap()}
            className="glass-tap px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold"
          >
            Retry Connection
          </button>
        </div>
      );
    }

    switch (activeNav) {
      case 'home':
        return <HomePage />;
      case 'search':
        return <SearchExplorePage mode="search" />;
      case 'explore':
        return <SearchExplorePage mode="explore" />;
      case 'library':
        return <LibraryPlaylistsPage mode="library" />;
      case 'playlists':
        return <LibraryPlaylistsPage mode="playlists" />;
      case 'artists':
        return <ArtistsPage />;
      case 'discover-ai':
        return <DiscoverAIPage />;
      case 'jam':
        return <JamPage />;
      case 'profile':
        return <AccountPages mode="profile" />;
      case 'settings':
        return <AccountPages mode="settings" />;
      case 'notifications':
        return <AccountPages mode="notifications" />;
      case 'admin':
        return <AdminPage />;
      default:
        return <HomePage />;
    }
  };

  const unreadCount = useAurixStore((s) => (s.notifications ?? []).filter((n) => !n.isRead).length);

  return (
    <MotionConfig reducedMotion={reduceEffects ? 'always' : 'user'}>
      <LayoutGroup>
        <div className="min-h-screen overflow-x-clip aurix-ambient-canvas aurix-glass-everywhere text-[#F5F5F5]">
          <Sidebar />
          <DynamicIslandPlayer />

          {/* Desktop Top-Right Floating Liquid Glass Utility Pills */}
          <div
            className={`hidden md:flex fixed top-4 right-5 z-30 items-center gap-2.5 transition-transform duration-200 ${
              headerCompact ? 'scale-[0.96]' : 'scale-100'
            }`}
          >
            <button
              type="button"
              onClick={() => setNav('notifications')}
              aria-label="Notifications"
              className="glass-tap relative w-10 h-10 rounded-full liquid-glass-floating flex items-center justify-center text-[#E5E5E5] hover:text-white"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-white" />
              )}
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => setNav('profile')}
                aria-label="Open profile"
                className="glass-tap flex items-center gap-2 pl-1.5 pr-3.5 py-1 rounded-full liquid-glass-floating hover:border-white/30"
              >
                <UserAvatar
                  avatarUrl={user.avatarUrl}
                  avatarId={user.avatarId}
                  avatarUpdatedAt={user.avatarUpdatedAt}
                  displayName={user.displayName}
                  username={user.username}
                  seed={user.id}
                  className="w-7 h-7"
                  textClassName="text-[11px]"
                />
                <span className="text-xs font-medium text-[#F5F5F5] max-w-[100px] truncate">
                  {user.displayName}
                </span>
              </button>
            ) : authStatus === 'checking' ? (
              <div
                aria-label="Restoring session"
                className="w-24 h-9 rounded-full aurix-skeleton liquid-glass-floating"
              />
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="glass-tap flex items-center gap-2 px-4 py-2 rounded-full liquid-glass-floating text-xs font-medium text-[#F5F5F5] hover:border-white/30"
              >
                <User className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>

          <main className="md:pl-[272px] lg:pl-[288px] pb-[calc(11.5rem+env(safe-area-inset-bottom))] md:pb-32 pt-3 sm:pt-4 md:pt-[72px]">
            <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-10">
              {/* Minimal floating glass mobile brand capsule (non-sticky to preserve <15% fixed chrome cap) */}
              <div
                className={`md:hidden flex items-center justify-between gap-2 mb-5 px-3.5 py-2 rounded-full liquid-glass-floating transition-transform duration-200 ${
                  headerCompact ? 'scale-[0.985]' : 'scale-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setNav('home')}
                  className="glass-tap flex items-center gap-2 font-display text-sm font-bold tracking-[0.22em] text-[#F5F5F5] shrink-0"
                >
                  <AurixLogo className="w-5 h-5 text-[#F5F5F5]" />
                  <span>AURIX</span>
                </button>
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setNav('discover-ai')}
                    className="glass-tap px-2.5 py-1.5 rounded-full liquid-glass-pill text-xs text-[#F5F5F5] shrink-0"
                  >
                    AI
                  </button>
                  <button
                    type="button"
                    onClick={() => setNav('settings')}
                    aria-label="Settings"
                    className="glass-tap w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center text-[#E5E5E5] shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                  {user ? (
                    <button
                      type="button"
                      onClick={() => setNav('profile')}
                      aria-label="Open profile"
                      className="glass-tap flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full liquid-glass-pill text-xs text-[#F5F5F5] max-w-[120px]"
                    >
                      <UserAvatar
                        avatarUrl={user.avatarUrl}
                        avatarId={user.avatarId}
                        avatarUpdatedAt={user.avatarUpdatedAt}
                        displayName={user.displayName}
                        username={user.username}
                        seed={user.id}
                        className="w-6 h-6"
                        textClassName="text-[10px]"
                      />
                      <span className="truncate">@{user.username}</span>
                    </button>
                  ) : authStatus === 'checking' ? (
                    <div
                      aria-label="Restoring session"
                      className="w-16 h-8 rounded-full aurix-skeleton shrink-0"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="glass-tap px-3 py-1.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold shrink-0"
                    >
                      Sign In
                    </button>
                  )}
                </div>
              </div>

              {inIframe && !dismissedIframeNote && (
                <div
                  role="note"
                  data-testid="iframe-open-tab-note"
                  className="mb-5 flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-2xl liquid-glass border border-white/15 text-xs text-[#E5E5E5]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#A0A0A0]" />
                    <span>For the best experience, open the app in its own tab.</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1 rounded-full bg-[#F5F5F5] text-[#080808] text-[11px] font-semibold hover:bg-white transition-colors"
                    >
                      Open in new tab
                    </a>
                    <button
                      type="button"
                      onClick={() => setDismissedIframeNote(true)}
                      aria-label="Dismiss embedded preview notice"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {!isOnline && (
                <div
                  role="status"
                  className="mb-5 flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass text-xs text-[#F5F5F5]"
                >
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>Offline mode — Playing cached catalog and audio streams.</span>
                </div>
              )}

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeNav}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                >
                  {renderPage()}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>

          <PersistentPlayerBar />
          <MobileFloatingPlayer />
          <QueueDrawer />
          <MobileNavBar />
          <NowPlayingOverlay />
          <SleepTimerSheet />
          <AuthModal />
          {hasTrack && (
            <div
              ref={ytHostRef}
              data-testid="youtube-audio-engine"
              aria-hidden="true"
              className="fixed bottom-1 left-1 z-[1] w-8 h-8 rounded-md overflow-hidden opacity-[0.08] pointer-events-none"
            />
          )}

          {/* Monochrome Glass Toast Stack */}
          <div
            aria-live="polite"
            className="fixed bottom-40 md:bottom-28 right-4 z-50 flex flex-col gap-2 pointer-events-none"
          >
            <AnimatePresence>
              {toasts.map((t) => (
                <motion.button
                  key={t.id}
                  type="button"
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                  onClick={() => dismissToast(t.id)}
                  className="pointer-events-auto glass-tap liquid-glass-floating px-4 py-2.5 rounded-full text-xs text-[#F5F5F5] text-left max-w-xs"
                >
                  {t.text}
                </motion.button>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
};

export default function App() {
  return (
    <AurixErrorBoundary>
      <PlayerProvider>
        <AurixShell />
      </PlayerProvider>
    </AurixErrorBoundary>
  );
}
