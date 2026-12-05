import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Settings, User, WifiOff } from 'lucide-react';
import { Artwork } from './components/common/Artwork';
import { AurixLogo } from './components/common/AurixLogo';
import { AuthModal } from './components/common/AuthModal';
import { MobileNavBar } from './components/navigation/MobileNavBar';
import { Sidebar } from './components/navigation/Sidebar';
import { DynamicIslandPlayer } from './components/player/DynamicIslandPlayer';
import { MobileFloatingPlayer } from './components/player/MobileFloatingPlayer';
import { NowPlayingOverlay } from './components/player/NowPlayingOverlay';
import { PersistentPlayerBar } from './components/player/PersistentPlayerBar';
import { QueueDrawer } from './components/player/QueueDrawer';
import { PlayerProvider } from './context/PlayerContext';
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
import { jamSyncService } from './services/jamSyncService';
import { useAurixStore } from './store/useAurixStore';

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
    user,
    toasts,
    dismissToast,
  } = useAurixStore();
  const isOnline = useOnlineStatus();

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
            jamSyncService.connectToRoom({
              roomId: res.room.id,
              userId: user?.id || guestId,
              displayName: user?.displayName || 'Guest Listener',
              username: user?.username || guestId,
              avatarUrl:
                user?.avatarUrl || '/src/assets/images/album_nocturne_glass_1796450253769.jpg',
            });
          })
          .catch(() => {});
      }
    });
  }, []);

  const renderPage = () => {
    if (loading) {
      return (
        <div className="space-y-6 py-4" aria-busy="true">
          <div className="h-44 rounded-2xl bg-[#111111] animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-square rounded-2xl bg-[#111111] animate-pulse" />
            ))}
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div className="p-8 rounded-2xl bg-[#111111] border border-white/10 text-center space-y-3">
          <p className="text-sm font-medium text-[#F5F5F5]">{error}</p>
          <button
            type="button"
            onClick={() => void bootstrap()}
            className="px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold"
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

  const unreadCount = useAurixStore((s) => s.notifications.filter((n) => !n.isRead).length);

  return (
    <div className="min-h-screen overflow-x-clip aurix-ambient-canvas aurix-glass-everywhere text-[#F5F5F5]">
      <Sidebar />
      <DynamicIslandPlayer />

      {/* Desktop Top-Right Floating Liquid Glass Utility Pills */}
      <div className="hidden md:flex fixed top-4 right-5 z-30 items-center gap-2.5">
        <button
          type="button"
          onClick={() => setNav('notifications')}
          aria-label="Notifications"
          className="relative w-10 h-10 rounded-full liquid-glass-floating flex items-center justify-center text-[#E5E5E5] hover:text-white transition-transform hover:scale-105"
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
            className="flex items-center gap-2 pl-1.5 pr-3.5 py-1 rounded-full liquid-glass-floating hover:border-white/30 transition-all"
          >
            <Artwork src={user.avatarUrl} alt={user.displayName} className="w-7 h-7" rounded="full" />
            <span className="text-xs font-medium text-[#F5F5F5] max-w-[100px] truncate">
              {user.displayName}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-full liquid-glass-floating text-xs font-medium text-[#F5F5F5] hover:border-white/30 transition-all"
          >
            <User className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>

      <main className="md:pl-[272px] lg:pl-[288px] pb-[calc(11.5rem+env(safe-area-inset-bottom))] md:pb-32 pt-3 sm:pt-4 md:pt-[72px]">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-10">
          {/* Minimal non-sticky floating glass mobile brand capsule (preserves <15% fixed chrome cap) */}
          <div className="md:hidden flex items-center justify-between gap-2 mb-5 px-3.5 py-2 rounded-full liquid-glass-floating">
            <button
              type="button"
              onClick={() => setNav('home')}
              className="flex items-center gap-2 font-display text-sm font-bold tracking-[0.22em] text-[#F5F5F5] shrink-0"
            >
              <AurixLogo className="w-5 h-5 text-[#F5F5F5]" />
              <span>AURIX</span>
            </button>
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => setNav('discover-ai')}
                className="px-2.5 py-1.5 rounded-full liquid-glass-pill text-xs text-[#F5F5F5] shrink-0"
              >
                AI
              </button>
              <button
                type="button"
                onClick={() => setNav('settings')}
                aria-label="Settings"
                className="w-8 h-8 rounded-full liquid-glass-pill flex items-center justify-center text-[#E5E5E5] shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              {user ? (
                <button
                  type="button"
                  onClick={() => setNav('profile')}
                  className="px-3 py-1.5 rounded-full liquid-glass-pill text-xs text-[#F5F5F5] max-w-[100px] truncate"
                >
                  @{user.username}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3 py-1.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold shrink-0"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          {!isOnline && (
            <div
              role="status"
              className="mb-5 flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass text-xs text-[#F5F5F5]"
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>Offline mode — Playing cached catalog and audio streams.</span>
            </div>
          )}

          <motion.div
            key={activeNav}
            initial={{ opacity: 0.88, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderPage()}
          </motion.div>
        </div>
      </main>

      <PersistentPlayerBar />
      <MobileFloatingPlayer />
      <QueueDrawer />
      <MobileNavBar />
      <NowPlayingOverlay />
      <AuthModal />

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
