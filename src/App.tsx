import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import { Bell, ExternalLink, Settings, Sparkles, User, Users, WifiOff, X } from 'lucide-react';
import { AnnouncementBanner } from './components/common/AnnouncementBanner';
import { AurixLogo } from './components/common/AurixLogo';
import { AuthModal } from './components/common/AuthModal';
import { MaintenanceScreen } from './components/common/MaintenanceScreen';
import { NotFoundView } from './components/common/NotFoundView';
import { PrivatePanelHost } from './components/common/PrivatePanelHost';
import { UserAvatar } from './components/common/UserAvatar';
import { MobileNavBar } from './components/navigation/MobileNavBar';
import { Sidebar } from './components/navigation/Sidebar';
import { DynamicIslandPlayer } from './components/player/DynamicIslandPlayer';
import { MobileFloatingPlayer } from './components/player/MobileFloatingPlayer';
import { NowPlayingOverlay } from './components/player/NowPlayingOverlay';
import { PersistentPlayerBar } from './components/player/PersistentPlayerBar';
import { QueueDrawer } from './components/player/QueueDrawer';
import { SleepTimerSheet } from './components/player/SleepTimerSheet';
import { SongLinkPage } from './components/music/SongLinkPage';
import { SongSheetsHost, TrackDeepLinkModal } from './components/music/TrackSubSheets';
import { PlaylistInviteModal } from './components/playlists/PlaylistInviteModal';
import type { NavSection, Track } from './types/aurix';
import {
  clearPendingJamCode,
  clearPendingPlaylistInviteCode,
  getPendingJamCode,
  getPendingPlaylistInviteCode,
  parseSocialDeepLinkPath,
  savePendingJamCode,
  savePendingPlaylistInviteCode,
} from './utils/deepLinkRoutes';
import {
  getPendingShareCode,
  parseSongSharePath,
  type ParsedSharePath,
} from './utils/songShareLink';
import { screenWakeLock } from './utils/wakeLock';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { AccountPages } from './pages/AccountPages';
import { ArtistsPage } from './pages/ArtistsPage';
import { DiscoverAIPage } from './pages/DiscoverAIPage';
import { FriendsPage } from './pages/FriendsPage';
import { HomePage } from './pages/HomePage';
import { JamPage } from './pages/JamPage';
import { LibraryPlaylistsPage } from './pages/LibraryPlaylistsPage';
import { SearchExplorePage } from './pages/SearchExplorePage';
import { ApiError, aurixApi, getAuthToken, syncEmbeddedTokenExpiry } from './services/api';
import { audioPlayerService } from './services/audioPlayerService';
import { jamSyncService } from './services/jamSyncService';
import { liveSyncService } from './services/liveSyncService';
import { useAurixStore } from './store/useAurixStore';
import { isRunningInIframe, shouldClearSessionOnStatus } from './utils/embeddedSession';
import { SERVER_WAKE_MESSAGE } from './utils/homeCache';

const WHATS_NEW_SEEN_KEY = 'aurix_whats_new_v3_seen';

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
    consolePanel,
    consoleOpen,
    openConsolePanel,
    closeConsolePanel,
    announcement,
    maintenance,
    toasts,
    dismissToast,
    reduceEffects,
    keepScreenOn,
    setFriendsActivity,
    applySyncedPlaylist,
    pushToast,
    isSearchInputFocused,
    wakingServer,
    startServerWakeWatch,
    markServerAwake,
  } = useAurixStore();
  const { currentTrack, isPlaying } = usePlayer();
  const hasTrack = Boolean(currentTrack);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const isOnline = useOnlineStatus();
  const [headerCompact, setHeaderCompact] = useState(false);
  const [inIframe] = useState(() => isRunningInIframe());
  const [dismissedIframeNote, setDismissedIframeNote] = useState(false);
  const [deepLinkTrack, setDeepLinkTrack] = useState<Track | null>(null);
  const [playlistInviteCode, setPlaylistInviteCode] = useState<string | null>(null);
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(WHATS_NEW_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [shareRoute, setShareRoute] = useState<ParsedSharePath>(() =>
    typeof window !== 'undefined'
      ? parseSongSharePath(window.location.pathname)
      : { isShareRoute: false, code: null, isValid: false }
  );
  const [routePathname, setRoutePathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/'
  );

  const dismissWhatsNew = () => {
    setShowWhatsNew(false);
    try {
      window.localStorage.setItem(WHATS_NEW_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const joinJamCodeIfAuthed = (roomCode: string) => {
    const latestUser = useAurixStore.getState().user;
    if (!latestUser) {
      savePendingJamCode(roomCode);
      setAuthModalOpen(true);
      pushToast('Sign in to join this Jam session');
      return;
    }
    aurixApi
      .findJamRoomByCode(roomCode)
      .then((res) => {
        clearPendingJamCode();
        setNav('jam');
        jamSyncService.connectToRoom({
          roomId: res.room.id,
          userId: latestUser.id,
          displayName: latestUser.displayName,
          username: latestUser.username,
          avatarUrl: latestUser.avatarUrl || '',
        });
        pushToast(`Joined "${res.room.name}"`);
        void useAurixStore.getState().syncAchievements();
        try {
          if (window.location.pathname.startsWith('/j/')) {
            window.history.replaceState({}, '', '/');
          }
        } catch {
          // Ignore
        }
      })
      .catch((err) => {
        clearPendingJamCode();
        pushToast(err instanceof Error ? err.message : 'Jam room not found or ended.', 'error');
      });
  };

  // Sync /s/<code>, /j/<code>, /p/<code>, and private panel paths with browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const nextPath = window.location.pathname.replace(/\/+$/, '') || '/';
      setRoutePathname(nextPath);
      setShareRoute(parseSongSharePath(window.location.pathname));
      const social = parseSocialDeepLinkPath(window.location.pathname);
      if (social.kind === 'playlist' && social.code) {
        setPlaylistInviteCode(social.code);
      } else if (social.kind === 'jam' && social.code) {
        joinJamCodeIfAuthed(social.code);
      }
      const panel = useAurixStore.getState().consolePanel;
      if (panel && (nextPath === panel.path || nextPath.startsWith(`${panel.path}/`))) {
        useAurixStore.getState().openConsolePanel();
      } else if (useAurixStore.getState().consoleOpen) {
        useAurixStore.getState().closeConsolePanel();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Open isolated workspace when navigating directly to the server-confirmed private path
  useEffect(() => {
    if (authStatus === 'checking' || !consolePanel) return;
    const targetPath = consolePanel.path.replace(/\/+$/, '') || '/';
    if (
      targetPath !== '/' &&
      (routePathname === targetPath || routePathname.startsWith(`${targetPath}/`))
    ) {
      openConsolePanel();
    }
  }, [authStatus, consolePanel, routePathname, openConsolePanel]);

  // Sync browser URL when opening the private workspace from Profile
  useEffect(() => {
    if (!consoleOpen || !consolePanel?.path) return;
    try {
      const current = window.location.pathname.replace(/\/+$/, '') || '/';
      if (current !== consolePanel.path) {
        window.history.pushState({}, '', consolePanel.path);
        setRoutePathname(consolePanel.path);
      }
    } catch {
      // Ignore history restrictions
    }
  }, [consoleOpen, consolePanel?.path]);

  const handleExitConsole = () => {
    closeConsolePanel();
    setRoutePathname('/');
    try {
      window.history.pushState({}, '', '/');
    } catch {
      // Ignore
    }
    void bootstrap();
  };

  // Screen Wake Lock sync while playing
  useEffect(() => {
    void screenWakeLock.sync(keepScreenOn && isPlaying);
  }, [keepScreenOn, isPlaying]);

  useEffect(() => {
    return () => {
      void screenWakeLock.release();
    };
  }, []);

  // Live WebSocket sync for Friends Activity & Collaborative Playlists
  useEffect(() => {
    if (!user?.id) {
      liveSyncService.disconnect();
      return;
    }
    const unsubActivity = liveSyncService.onFriendsActivity((items) => {
      setFriendsActivity(items);
    });
    const unsubPlaylist = liveSyncService.onPlaylistSync((pl) => {
      applySyncedPlaylist(pl);
    });
    liveSyncService.connect(user.id);
    return () => {
      unsubActivity();
      unsubPlaylist();
    };
  }, [user?.id, setFriendsActivity, applySyncedPlaylist]);

  // Publish live listening presence (respects Private Session)
  useEffect(() => {
    if (!user?.id) return;
    if (user.preferences?.privateSession) {
      liveSyncService.publishPresence({ trackId: null, isPlaying: false, track: null });
      return;
    }
    liveSyncService.publishPresence({
      trackId: currentTrack?.id ?? null,
      isPlaying,
      track: currentTrack ?? null,
    });
  }, [user?.id, user?.preferences?.privateSession, currentTrack?.id, isPlaying]);

  // After sign-in or create-account, resume pending /s/, /j/, or /p/ codes stored in sessionStorage
  useEffect(() => {
    if (!user) return;
    const pendingCode = getPendingShareCode();
    if (pendingCode) {
      if (!shareRoute.isShareRoute || shareRoute.code !== pendingCode) {
        try {
          window.history.replaceState({}, '', `/s/${pendingCode}`);
        } catch {
          // Ignore history restrictions
        }
        setShareRoute({ isShareRoute: true, code: pendingCode, isValid: true });
      }
      return;
    }

    const pendingJam = getPendingJamCode();
    if (pendingJam) {
      joinJamCodeIfAuthed(pendingJam);
      return;
    }

    const pendingPl = getPendingPlaylistInviteCode();
    if (pendingPl) {
      setPlaylistInviteCode(pendingPl);
    }
  }, [user?.id, shareRoute.isShareRoute, shareRoute.code]);

  const handleExitShareRoute = () => {
    setShareRoute({ isShareRoute: false, code: null, isValid: false });
    setNav('home');
    try {
      window.history.pushState({}, '', '/');
    } catch {
      // Ignore history restrictions
    }
  };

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
    let cancelled = false;
    startServerWakeWatch();

    // Ping lightweight /api/health immediately on app open so a sleeping server wakes up right away.
    // If the server is cold/asleep (502/network), retry quietly until the first response arrives.
    const pingUntilAwake = async () => {
      for (let attempt = 0; attempt < 6 && !cancelled; attempt += 1) {
        try {
          await aurixApi.pingHealth();
          if (!cancelled) markServerAwake();
          return;
        } catch {
          if (attempt < 5 && !cancelled) {
            await new Promise((resolve) => setTimeout(resolve, 2500));
          }
        }
      }
    };
    void pingUntilAwake();

    void bootstrap().then(() => {
      const params = new URLSearchParams(window.location.search);

      // Handle /?tab=... deep links (e.g. from Web Push notifications)
      const tabParam = params.get('tab')?.trim().toLowerCase() as NavSection | undefined;
      const validTabs = new Set<NavSection>([
        'home',
        'search',
        'explore',
        'library',
        'playlists',
        'artists',
        'discover-ai',
        'friends',
        'jam',
        'profile',
        'settings',
        'notifications',
      ]);
      if (tabParam && validTabs.has(tabParam)) {
        setNav(tabParam);
      }

      // Handle /j/<roomCode> and /p/<code> social deep links
      const social = parseSocialDeepLinkPath(window.location.pathname);
      if (social.kind === 'jam' && social.code) {
        joinJamCodeIfAuthed(social.code);
      } else if (social.kind === 'playlist' && social.code) {
        if (!useAurixStore.getState().user) {
          savePendingPlaylistInviteCode(social.code);
        }
        setPlaylistInviteCode(social.code);
      }

      // Support legacy deep-linked Jam Room invitation URLs (?room=AURX-01)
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

      // Support shared song deep links (/?track=<id>) using only loaded catalog / server preview (0 YouTube Search)
      const sharedTrackId = params.get('track')?.trim();
      if (sharedTrackId && /^[a-zA-Z0-9_-]{2,80}$/.test(sharedTrackId)) {
        const loaded = useAurixStore
          .getState()
          .tracks.find((t) => t.id === sharedTrackId);
        if (loaded) {
          setDeepLinkTrack(loaded);
        } else {
          aurixApi
            .fetchTrackPreview(sharedTrackId)
            .then((res) => {
              if (res.track) {
                useAurixStore.getState().mergeCatalogTracks([res.track]);
                setDeepLinkTrack(res.track);
              }
            })
            .catch(() => {});
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Re-validate and extend rolling session quietly when returning to an existing tab or regaining connectivity
  useEffect(() => {
    let lastCheckedAt = Date.now();
    let hiddenAt: number | null = null;
    let inFlight = false;

    const refreshSessionIfNeeded = async (force: boolean) => {
      if (inFlight) return;
      const store = useAurixStore.getState();
      if (!store.user && !getAuthToken()) return;
      const now = Date.now();
      if (!force && now - lastCheckedAt < 120_000) return;

      inFlight = true;
      try {
        const me = await aurixApi.fetchMe();
        lastCheckedAt = Date.now();
        if (me.expiresAt) {
          syncEmbeddedTokenExpiry(me.expiresAt);
        }
        useAurixStore.setState({
          user: me.user,
          authStatus: 'authenticated',
          consolePanel: me.panel ?? null,
        });
      } catch (err) {
        if (err instanceof ApiError && shouldClearSessionOnStatus(err.status)) {
          useAurixStore.getState().clearExpiredSession();
        }
      } finally {
        inFlight = false;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        const wasHiddenLongEnough = hiddenAt !== null && Date.now() - hiddenAt >= 120_000;
        hiddenAt = null;
        if (wasHiddenLongEnough) {
          void refreshSessionIfNeeded(true);
        }
      }
    };

    const onOnline = () => {
      void refreshSessionIfNeeded(false);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const renderPage = () => {
    if (loading && activeNav !== 'home') {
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

    if (error && activeNav !== 'home') {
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

    const socialRoute = parseSocialDeepLinkPath(routePathname);
    const matchesPrivatePath = Boolean(
      consolePanel &&
        (routePathname === consolePanel.path || routePathname.startsWith(`${consolePanel.path}/`))
    );
    const isUnknownPath =
      routePathname !== '/' &&
      !shareRoute.isShareRoute &&
      socialRoute.kind === 'none' &&
      !matchesPrivatePath &&
      authStatus !== 'checking';

    if (isUnknownPath) {
      return (
        <NotFoundView
          onGoHome={() => {
            try {
              window.history.pushState({}, '', '/');
            } catch {
              // Ignore
            }
            setRoutePathname('/');
            setNav('home');
          }}
        />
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
      case 'friends':
        return <FriendsPage />;
      case 'jam':
        return <JamPage />;
      case 'profile':
        return <AccountPages mode="profile" />;
      case 'settings':
        return <AccountPages mode="settings" />;
      case 'notifications':
        return <AccountPages mode="notifications" />;
      default:
        return <HomePage />;
    }
  };

  const unreadCount = useAurixStore((s) => (s.notifications ?? []).filter((n) => !n.isRead).length);

  if (consoleOpen && consolePanel) {
    return (
      <MotionConfig reducedMotion={reduceEffects ? 'always' : 'user'}>
        <div className="min-h-screen overflow-x-clip aurix-ambient-canvas aurix-glass-everywhere text-[#F5F5F5]">
          <PrivatePanelHost panel={consolePanel} user={user} onExit={handleExitConsole} />
        </div>
      </MotionConfig>
    );
  }

  if (maintenance?.enabled && !consolePanel && authStatus !== 'checking') {
    return (
      <MotionConfig reducedMotion={reduceEffects ? 'always' : 'user'}>
        <MaintenanceScreen
          message={maintenance.message}
          signedIn={Boolean(user)}
          onSignIn={() => setAuthModalOpen(true)}
        />
        <AuthModal />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion={reduceEffects ? 'always' : 'user'}>
      <LayoutGroup>
        <div className="min-h-screen overflow-x-clip aurix-ambient-canvas aurix-glass-everywhere text-[#F5F5F5]">
          {shareRoute.isShareRoute ? (
            <SongLinkPage
              code={shareRoute.code}
              isValidFormat={shareRoute.isValid}
              onExitToHome={handleExitShareRoute}
            />
          ) : (
            <>
              <Sidebar />
              <DynamicIslandPlayer />

          {/* Desktop Top-Right Floating Liquid Glass Utility Pills */}
          {!isSearchInputFocused && (
            <div
              className={`hidden md:flex fixed top-4 right-5 z-20 items-center gap-2.5 transition-transform duration-200 ${
                headerCompact ? 'scale-[0.97]' : 'scale-100'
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
          )}

          <main
            className={`md:pl-[272px] lg:pl-[288px] pt-3 sm:pt-4 md:pt-[72px] ${
              isSearchInputFocused
                ? 'pb-4 md:pb-8'
                : 'pb-[calc(11.5rem+env(safe-area-inset-bottom))] md:pb-32'
            }`}
          >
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
                    onClick={() => setNav('friends')}
                    aria-label="Friends"
                    className="glass-tap w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center text-[#E5E5E5] shrink-0"
                  >
                    <Users className="w-3.5 h-3.5" />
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

              <AnnouncementBanner announcement={announcement} />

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

              {showWhatsNew && (
                <div
                  role="status"
                  data-testid="whats-new-toast"
                  className="mb-5 flex items-start justify-between gap-3 px-4 py-3 rounded-[22px] liquid-glass-elevated border border-white/20 text-xs text-[#F0F0F5]"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Sparkles className="w-4 h-4 text-[#FFB347] shrink-0 mt-0.5" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-white">What&apos;s new in AURIX</p>
                      <p className="text-[#C4C4CE] leading-relaxed">
                        Friend Blends, YouTube playlist imports, Queue Manager, playback speed,
                        streaks &amp; badges, and artist release alerts are now live.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={dismissWhatsNew}
                    aria-label="Dismiss What's new"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#A0A0AA] hover:text-white hover:bg-white/10 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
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

              {wakingServer && isOnline && (
                <div
                  role="status"
                  data-testid="waking-server-banner"
                  className="mb-5 flex items-center gap-2.5 px-4 py-2.5 rounded-full liquid-glass-elevated border border-white/15 text-xs text-[#F5F5F5]"
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-white/80 animate-pulse shrink-0"
                  />
                  <span>{SERVER_WAKE_MESSAGE}</span>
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
            </>
          )}

          {(!shareRoute.isShareRoute || hasTrack) && <PersistentPlayerBar />}
          {(!shareRoute.isShareRoute || hasTrack) && <MobileFloatingPlayer />}
          <QueueDrawer />
          {!shareRoute.isShareRoute && <MobileNavBar />}
          <NowPlayingOverlay />
          <SleepTimerSheet />
          <SongSheetsHost />
          <TrackDeepLinkModal
            track={deepLinkTrack}
            onClose={() => {
              setDeepLinkTrack(null);
              try {
                const nextUrl = new URL(window.location.href);
                if (nextUrl.searchParams.has('track')) {
                  nextUrl.searchParams.delete('track');
                  window.history.replaceState({}, '', nextUrl.toString());
                }
              } catch {
                // Ignore history error
              }
            }}
          />
          <PlaylistInviteModal
            code={playlistInviteCode}
            onClose={() => {
              setPlaylistInviteCode(null);
              clearPendingPlaylistInviteCode();
              try {
                if (window.location.pathname.startsWith('/p/')) {
                  window.history.replaceState({}, '', '/');
                }
              } catch {
                // Ignore
              }
            }}
          />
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
            className="fixed bottom-40 md:bottom-28 right-3 left-3 sm:left-auto sm:right-4 z-50 flex flex-col items-end gap-2 pointer-events-none"
          >
            <AnimatePresence>
              {toasts.map((t) => {
                const rawActions = [
                  ...(t.actions ?? []),
                  ...(t.action ? [t.action] : []),
                ].filter((act) => {
                  if (act.onClick) return true;
                  return Boolean(act.href && /^https:\/\//i.test(act.href));
                });
                const hasActions = rawActions.length > 0;
                return (
                  <motion.div
                    key={t.id}
                    role={t.kind === 'error' ? 'alert' : 'status'}
                    data-testid="aurix-toast"
                    initial={{ opacity: 0, y: 10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                    className={`pointer-events-auto liquid-glass-floating max-w-[calc(100vw-1.5rem)] sm:max-w-sm text-xs text-[#F5F5F5] text-left ${
                      hasActions
                        ? 'rounded-2xl px-4 py-3 flex flex-col gap-2.5'
                        : 'rounded-full px-4 py-2.5 flex items-center gap-2.5'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <span className="leading-snug">{t.text}</span>
                      <button
                        type="button"
                        onClick={() => dismissToast(t.id)}
                        aria-label="Dismiss notification"
                        className="shrink-0 -mr-1 -mt-0.5 p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {hasActions && (
                      <div className="flex flex-wrap items-center gap-2">
                        {rawActions.map((act, idx) => {
                          const isPrimary = act.variant !== 'secondary' && idx === 0;
                          const btnClass = isPrimary
                            ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-black text-[11px] font-semibold tracking-tight hover:bg-white/90 active:scale-[0.98] transition-all'
                            : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/14 border border-white/25 text-white text-[11px] font-semibold tracking-tight hover:bg-white/22 active:scale-[0.98] transition-all';

                          if (act.href && /^https:\/\//i.test(act.href)) {
                            return (
                              <a
                                key={`${act.label}-${idx}`}
                                href={act.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={act.testId || 'toast-open-youtube-btn'}
                                className={btnClass}
                              >
                                <span>{act.label}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            );
                          }

                          return (
                            <button
                              key={`${act.label}-${idx}`}
                              type="button"
                              data-testid={act.testId || 'toast-action-btn'}
                              onClick={() => {
                                dismissToast(t.id);
                                act.onClick?.();
                              }}
                              className={btnClass}
                            >
                              <span>{act.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                );
              })}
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
