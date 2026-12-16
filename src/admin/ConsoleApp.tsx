import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Pin,
  Radio,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminAuditLog, Track, UserProfile } from '../types/aurix';
import {
  adminApi,
  AdminApiError,
  type AdminHealthPayload,
  type AdminOverviewPayload,
  type AdminStatusPayload,
  type AdminUserRow,
  type BlockedContentItem,
  type CatalogMatchItem,
  type FeedbackAdminItem,
  type KeyQuotaStatus,
  type MaskedJamRoomItem,
  type ServiceProbeResult,
  type ShareLinkAdminItem,
} from './adminApi';
import { ConfirmSheet } from './ConfirmSheet';

const SevenDayChart = lazy(() => import('./SevenDayChart'));

type AdminTab = 'overview' | 'users' | 'quota' | 'content' | 'feedback' | 'jams' | 'health';

const TABS: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'quota', label: 'Quota', icon: Gauge },
  { id: 'content', label: 'Content', icon: Ban },
  { id: 'feedback', label: 'Notices', icon: Megaphone },
  { id: 'jams', label: 'Jams', icon: Radio },
  { id: 'health', label: 'Health', icon: Activity },
];

function formatUptime(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${sec % 60}s`;
}

function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export const ConsoleApp: React.FC<{
  onExit: () => void;
  user: UserProfile | null;
  panelPath: string;
}> = ({ onExit, user }) => {
  const [status, setStatus] = useState<AdminStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);

  // Unlock form
  const [credential, setCredential] = useState('');
  const [showCredential, setShowCredential] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Navigation & feedback toast
  const [tab, setTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Users state
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'disabled' | 'admins'>('all');
  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);
  const [revealedEmail, setRevealedEmail] = useState<string | null>(null);
  const [tempPasswordOnce, setTempPasswordOnce] = useState<string | null>(null);
  const [copiedTempPw, setCopiedTempPw] = useState(false);
  const [signupAllow, setSignupAllow] = useState(true);
  const [signupRequireInvite, setSignupRequireInvite] = useState(false);
  const [signupInviteCode, setSignupInviteCode] = useState('');
  const [savingSignup, setSavingSignup] = useState(false);

  // Quota & Cache state
  const [quotaKeys, setQuotaKeys] = useState<KeyQuotaStatus[]>([]);
  const [quotaGuard, setQuotaGuard] = useState(80);
  const [cacheCounts, setCacheCounts] = useState({ matchedVideos: 0, searchEntries: 0, hitRate: 0 });
  const [clearTrackQuery, setClearTrackQuery] = useState('');
  const [quotaBusy, setQuotaBusy] = useState<string | null>(null);

  // Content Control state
  const [blockedItems, setBlockedItems] = useState<BlockedContentItem[]>([]);
  const [blockedPage, setBlockedPage] = useState(1);
  const [blockedTotalPages, setBlockedTotalPages] = useState(1);
  const [pinnedTracks, setPinnedTracks] = useState<Track[]>([]);
  const [shareLinks, setShareLinks] = useState<ShareLinkAdminItem[]>([]);
  const [linksPage, setLinksPage] = useState(1);
  const [linksTotalPages, setLinksTotalPages] = useState(1);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogMatches, setCatalogMatches] = useState<CatalogMatchItem[]>([]);
  const [blockKind, setBlockKind] = useState<'song' | 'artist'>('song');
  const [blockTitle, setBlockTitle] = useState('');
  const [blockArtist, setBlockArtist] = useState('');
  const [blockReason, setBlockReason] = useState('');

  // Feedback, Announcement, Maintenance state
  const [feedbackItems, setFeedbackItems] = useState<FeedbackAdminItem[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | 'new' | 'done'>('all');
  const [feedbackPage, setFeedbackPage] = useState(1);
  const [feedbackTotalPages, setFeedbackTotalPages] = useState(1);
  const [feedbackCounts, setFeedbackCounts] = useState({ all: 0, new: 0, done: 0 });
  const [annMessage, setAnnMessage] = useState('');
  const [annStartsAt, setAnnStartsAt] = useState('');
  const [annEndsAt, setAnnEndsAt] = useState('');
  const [maintEnabled, setMaintEnabled] = useState(false);
  const [maintMessage, setMaintMessage] = useState('AURIX is getting a quick tune-up. Back soon!');

  // Jams state
  const [jamRooms, setJamRooms] = useState<MaskedJamRoomItem[]>([]);
  const [jamsPage, setJamsPage] = useState(1);
  const [jamsTotalPages, setJamsTotalPages] = useState(1);
  const [expandedJamId, setExpandedJamId] = useState<string | null>(null);

  // Health & Logs state
  const [health, setHealth] = useState<AdminHealthPayload | null>(null);
  const [serviceProbes, setServiceProbes] = useState<ServiceProbeResult[]>([]);
  const [probing, setProbing] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [togglingIpRule, setTogglingIpRule] = useState(false);

  const showNotice = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setNotice({ text, kind });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const s = await adminApi.fetchStatus();
      setStatus(s);
      setUnauthorized(false);
    } catch (err) {
      if (err instanceof AdminApiError && (err.status === 404 || err.status === 401)) {
        setUnauthorized(true);
      }
      setStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const loadOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await adminApi.fetchOverview();
      setOverview(data);
      setQuotaKeys(data.overview.quota.keys);
      setQuotaGuard(data.overview.quota.quotaGuardPercent);
      setSignupAllow(data.signupSettings.allowSignups);
      setSignupRequireInvite(data.signupSettings.requireInviteCode);
      setSignupInviteCode(data.signupSettings.inviteCode);
      setMaintEnabled(data.maintenance.enabled);
      setMaintMessage(data.maintenance.message);
      setAnnMessage(data.announcement?.message || '');
      setAnnStartsAt(toDatetimeLocalValue(data.announcement?.startsAt));
      setAnnEndsAt(toDatetimeLocalValue(data.announcement?.endsAt));
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 403) {
        await loadStatus();
      } else {
        showNotice(err instanceof Error ? err.message : 'Unable to load overview', 'err');
      }
    } finally {
      setRefreshing(false);
    }
  }, [loadStatus, showNotice]);

  const loadUsers = useCallback(async () => {
    try {
      const res = await adminApi.fetchUsers({
        q: userSearch.trim() || undefined,
        filter: userFilter,
        page: usersPage,
        limit: 15,
      });
      setUsersList(res.items);
      setUsersTotal(res.total);
      setUsersTotalPages(res.totalPages);
      setSignupAllow(res.signupSettings.allowSignups);
      setSignupRequireInvite(res.signupSettings.requireInviteCode);
      setSignupInviteCode(res.signupSettings.inviteCode);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load users', 'err');
    }
  }, [userSearch, userFilter, usersPage, showNotice]);

  const loadQuota = useCallback(async () => {
    try {
      const res = await adminApi.fetchQuota();
      setQuotaKeys(res.keys);
      setQuotaGuard(res.quota.quotaGuardPercent);
      setCacheCounts(res.cache);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load quota details', 'err');
    }
  }, [showNotice]);

  const loadContent = useCallback(async () => {
    try {
      const res = await adminApi.fetchContent({
        blockedPage,
        linksPage,
        q: catalogSearch.trim() || undefined,
      });
      setBlockedItems(res.blocked.items);
      setBlockedTotalPages(res.blocked.totalPages);
      setPinnedTracks(res.pinned);
      setShareLinks(res.shareLinks.items);
      setLinksTotalPages(res.shareLinks.totalPages);
      setCatalogMatches(res.catalogMatches);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load content controls', 'err');
    }
  }, [blockedPage, linksPage, catalogSearch, showNotice]);

  const loadFeedback = useCallback(async () => {
    try {
      const res = await adminApi.fetchFeedback({ status: feedbackFilter, page: feedbackPage });
      setFeedbackItems(res.items);
      setFeedbackTotalPages(res.totalPages);
      setFeedbackCounts(res.counts);
      setMaintEnabled(res.maintenance.enabled);
      setMaintMessage(res.maintenance.message);
      setAnnMessage(res.announcement?.message || '');
      setAnnStartsAt(toDatetimeLocalValue(res.announcement?.startsAt));
      setAnnEndsAt(toDatetimeLocalValue(res.announcement?.endsAt));
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load feedback & notices', 'err');
    }
  }, [feedbackFilter, feedbackPage, showNotice]);

  const loadJams = useCallback(async () => {
    try {
      const res = await adminApi.fetchJams(jamsPage);
      setJamRooms(res.items);
      setJamsTotalPages(res.totalPages);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load Jam rooms', 'err');
    }
  }, [jamsPage, showNotice]);

  const loadHealthAndAudit = useCallback(async () => {
    try {
      const [h, logs] = await Promise.all([
        adminApi.fetchHealth(),
        adminApi.fetchAuditLogs(auditPage),
      ]);
      setHealth(h);
      if (h.services.length > 0) setServiceProbes(h.services);
      setAuditLogs(logs.items);
      setAuditTotalPages(logs.totalPages);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to load system health', 'err');
    }
  }, [auditPage, showNotice]);

  const isUnlocked = Boolean(status && (!status.passcodeRequired || status.unlocked));

  // Initial + tab data loader
  useEffect(() => {
    if (!isUnlocked) return;
    if (tab === 'overview') void loadOverview();
    if (tab === 'users') void loadUsers();
    if (tab === 'quota') {
      void loadOverview();
      void loadQuota();
    }
    if (tab === 'content') void loadContent();
    if (tab === 'feedback') void loadFeedback();
    if (tab === 'jams') void loadJams();
    if (tab === 'health') void loadHealthAndAudit();
  }, [
    isUnlocked,
    tab,
    loadOverview,
    loadUsers,
    loadQuota,
    loadContent,
    loadFeedback,
    loadJams,
    loadHealthAndAudit,
  ]);

  // 30-second auto-refresh on Overview
  useEffect(() => {
    if (!isUnlocked || tab !== 'overview') return;
    const id = window.setInterval(() => {
      void loadOverview();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isUnlocked, tab, loadOverview]);

  const handleManualRefresh = async () => {
    if (tab === 'overview') await loadOverview();
    else if (tab === 'users') await loadUsers();
    else if (tab === 'quota') await Promise.all([loadOverview(), loadQuota()]);
    else if (tab === 'content') await loadContent();
    else if (tab === 'feedback') await loadFeedback();
    else if (tab === 'jams') await loadJams();
    else if (tab === 'health') await loadHealthAndAudit();
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credential.trim() || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      await adminApi.unlock(credential.trim());
      setCredential('');
      setShowCredential(false);
      await loadStatus();
      showNotice('Unlocked for 30 minutes');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Unable to verify credentials');
    } finally {
      setUnlocking(false);
    }
  };

  const runConfirm = async () => {
    if (!confirmState || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Action failed', 'err');
    } finally {
      setConfirmBusy(false);
    }
  };

  const persistenceStatus = overview?.persistenceStatus ?? status?.persistenceStatus ?? null;

  if (loadingStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-3 text-sm text-white/75 px-4">
        <Loader2 className="w-5 h-5 animate-spin text-white" />
        <span>Loading console…</span>
      </div>
    );
  }

  if (unauthorized || !status) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-12">
        <div className="admin-glass-elevated rounded-[28px] p-8 max-w-md w-full text-center space-y-4">
          <p className="text-xs admin-tabular tracking-[0.25em] text-white/50">404</p>
          <h1 className="text-2xl font-semibold text-white">Page not found</h1>
          <p className="text-sm text-white/65">
            The page you requested does not exist or may have moved.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="min-h-[44px] px-6 py-2.5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90"
          >
            Back to AURIX
          </button>
        </div>
      </div>
    );
  }

  // Re-auth Lock Screen (valid 30m, 5 failures = 15m lockout)
  if (!isUnlocked) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-4">
          {persistenceStatus?.storageBlocked && (
            <div
              role="alert"
              data-testid="admin-storage-red-banner"
              className="rounded-2xl bg-red-500/20 border border-red-400/50 p-4 text-xs text-red-100 space-y-1"
            >
              <p className="font-semibold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Server storage is not connected (Supabase required)</span>
              </p>
              <p className="text-red-100/85 leading-relaxed">
                {persistenceStatus.warning ||
                  'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Render.'}
              </p>
            </div>
          )}

          <div className="admin-glass-elevated rounded-[30px] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center">
                  <Lock className="w-4 h-4 text-white" />
                </span>
                <div>
                  <h1 className="text-lg font-semibold text-white">Unlock Admin Console</h1>
                  <p className="text-xs text-white/60">Session stays unlocked for 30 minutes</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onExit}
                className="min-h-[40px] px-3 rounded-full admin-glass-pill text-xs text-white/80 hover:text-white"
              >
                Exit
              </button>
            </div>

            <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-unlock-input"
                  className="block text-xs font-medium text-white/80 mb-1.5"
                >
                  Admin passcode or your account password
                </label>
                <div className="relative">
                  <input
                    id="admin-unlock-input"
                    data-testid="admin-unlock-input"
                    type={showCredential ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={credential}
                    onChange={(e) => {
                      setCredential(e.target.value);
                      setUnlockError(null);
                    }}
                    placeholder="Enter passcode or password"
                    className="w-full min-h-[46px] rounded-2xl admin-input px-4 py-2.5 pr-12 text-base sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCredential((v) => !v)}
                    aria-label={showCredential ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center text-white/60 hover:text-white"
                  >
                    {showCredential ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {unlockError && (
                <p
                  role="alert"
                  data-testid="admin-unlock-error"
                  className="rounded-xl bg-red-500/15 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {unlockError}
                </p>
              )}

              <button
                type="submit"
                data-testid="admin-unlock-submit"
                disabled={unlocking || !credential.trim()}
                className="w-full min-h-[46px] rounded-full bg-white text-black text-sm font-semibold hover:bg-white/90 disabled:opacity-45 flex items-center justify-center gap-2"
              >
                {unlocking && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{unlocking ? 'Verifying…' : 'Unlock Dashboard'}</span>
              </button>

              <p className="text-[11px] text-white/50 text-center">
                Signed in as @{user?.username || 'owner'} · 5 failed attempts triggers a 15-minute
                lockout.
              </p>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const quota = overview?.overview.quota;
  const quotaPct = quota?.percentUsed ?? 0;
  const quotaBarColor =
    quota?.quotaLimited || quotaPct >= 95
      ? 'bg-red-400'
      : quotaPct >= (quota?.quotaGuardPercent ?? 80)
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  return (
    <div
      data-testid="admin-dashboard-shell"
      className="min-h-screen w-full text-[#F5F5F7] pb-16 overflow-x-hidden"
    >
      {/* Sticky Liquid Glass Header */}
      <header className="sticky top-0 z-30 px-3 sm:px-6 pt-3 pb-2 bg-gradient-to-b from-[#08080A]/92 via-[#08080A]/75 to-transparent backdrop-blur-md">
        <div className="max-w-5xl mx-auto admin-glass-elevated rounded-[24px] px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              data-testid="admin-back-to-app"
              onClick={onExit}
              className="min-h-[40px] min-w-[40px] px-3 rounded-full admin-glass-pill flex items-center gap-1.5 text-xs font-medium text-white/90 hover:text-white shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to app</span>
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">AURIX Admin</p>
              <p className="text-[11px] text-white/55 truncate">
                {tab === 'overview' ? 'Auto-refresh 30s' : `Owner · @${user?.username || 'admin'}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="admin-refresh-btn"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="min-h-[40px] px-3.5 rounded-full admin-glass-pill flex items-center gap-1.5 text-xs font-medium text-white/90 hover:text-white disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Scrollable Liquid Glass Tab Bar (mobile-first 360-440px, clean desktop rail) */}
        <nav
          aria-label="Admin sections"
          className="max-w-5xl mx-auto mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`admin-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-full flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-white text-black shadow-sm'
                    : 'admin-glass-pill text-white/80 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-6 pt-3 space-y-5">
        {/* Toast Notice */}
        {notice && (
          <div
            role={notice.kind === 'err' ? 'alert' : 'status'}
            className={`rounded-2xl px-4 py-3 text-xs flex items-center justify-between gap-2 border ${
              notice.kind === 'err'
                ? 'bg-red-500/20 border-red-400/45 text-red-100'
                : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="p-1 rounded-full hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Production Storage Red Banner */}
        {persistenceStatus?.storageBlocked && (
          <div
            role="alert"
            data-testid="admin-storage-red-banner"
            className="rounded-[24px] bg-red-500/20 border border-red-400/50 p-4 sm:p-5 text-xs text-red-100 space-y-1.5"
          >
            <p className="font-semibold flex items-center gap-2 text-sm">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Supabase storage is not connected</span>
            </p>
            <p className="text-red-100/85 leading-relaxed">
              {persistenceStatus.warning ||
                'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Render so accounts and data persist permanently.'}
            </p>
          </div>
        )}

        {/* ==================== OVERVIEW TAB ==================== */}
        {tab === 'overview' && (
          <div className="space-y-5">
            {/* Hero YouTube Quota Card */}
            <section className="admin-glass-elevated rounded-[26px] p-4 sm:p-6 space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-white/60">YouTube Quota Used Today</p>
                  <p className="text-2xl sm:text-3xl font-semibold text-white admin-tabular mt-0.5">
                    {(quota?.unitsUsed ?? 0).toLocaleString()}{' '}
                    <span className="text-sm font-normal text-white/55">
                      / {(quota?.dailyLimit ?? 10000).toLocaleString()} units ({quotaPct}%)
                    </span>
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium ${
                      quota?.quotaLimited
                        ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                    }`}
                  >
                    {quota?.quotaLimited ? 'Quota Limited' : 'Healthy'}
                  </span>
                  <p className="text-[11px] text-white/55 mt-1">
                    {quota?.resetLabel || 'Resets 1:30 PM IST'}
                  </p>
                </div>
              </div>

              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${quotaBarColor}`}
                  style={{ width: `${Math.min(100, Math.max(2, quotaPct))}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/60">
                <span>Quota guard: {quota?.quotaGuardPercent ?? 80}%</span>
                <span>
                  {quota?.keys?.length ?? 0} API key{(quota?.keys?.length ?? 0) === 1 ? '' : 's'}{' '}
                  configured
                </span>
              </div>
            </section>

            {/* Compact KPI Grid */}
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                {
                  label: 'Plays Today',
                  value: (overview?.overview.today.plays ?? 0).toLocaleString(),
                  sub: `${(overview?.overview.today.searches ?? 0).toLocaleString()} searches`,
                },
                {
                  label: 'Active Users',
                  value: String(overview?.overview.users.activeNow ?? 0),
                  sub: `${overview?.overview.users.activeLast24h ?? 0} in last 24h`,
                },
                {
                  label: 'Total Users',
                  value: String(overview?.overview.users.total ?? 0),
                  sub: `+${overview?.overview.users.newThisWeek ?? 0} this week`,
                },
                {
                  label: 'Active Jams',
                  value: String(overview?.overview.activeJamRooms ?? 0),
                  sub: `${overview?.overview.newFeedbackCount ?? 0} new feedback`,
                },
                {
                  label: 'Server Uptime',
                  value: formatUptime(overview?.overview.uptimeSeconds ?? 0),
                  sub: `v${overview?.overview.serverVersion ?? '2.6.0'}`,
                },
                {
                  label: 'Cache Hit Rate',
                  value: `${overview?.overview.cacheHitRate ?? 0}%`,
                  sub: `${overview?.overview.cacheCounts.matchedVideos ?? 0} matched tracks`,
                },
                {
                  label: 'Supabase',
                  value: overview?.supabaseConfigured ? 'Connected' : 'Local Dev',
                  sub: overview?.persistenceStatus.mode || 'local-dev',
                },
                {
                  label: 'Content',
                  value: `${overview?.overview.pinnedCount ?? 0} pinned`,
                  sub: `${overview?.overview.blockedCount ?? 0} blocked`,
                },
              ].map((card) => (
                <div key={card.label} className="admin-glass rounded-[22px] p-3.5 sm:p-4 space-y-1">
                  <p className="text-[11px] text-white/60 truncate">{card.label}</p>
                  <p className="text-lg sm:text-xl font-semibold text-white admin-tabular truncate">
                    {card.value}
                  </p>
                  <p className="text-[11px] text-white/50 truncate">{card.sub}</p>
                </div>
              ))}
            </section>

            {/* Lazy-Loaded 7-Day Activity Chart */}
            <Suspense
              fallback={
                <div className="admin-glass rounded-[24px] p-6 h-56 flex items-center justify-center text-xs text-white/60 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading 7-day trend…</span>
                </div>
              }
            >
              <SevenDayChart days={overview?.dailySeries ?? []} />
            </Suspense>
          </div>
        )}

        {/* ==================== USERS TAB ==================== */}
        {tab === 'users' && (
          <div className="space-y-5">
            {/* Sign-Up Controls Card */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <h2 className="text-sm font-semibold text-white">Sign-Up Access</h2>
              <div className="space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[42px]">
                  <div>
                    <span className="block text-sm text-white">Allow new sign-ups</span>
                    <span className="block text-xs text-white/55">
                      Turn off to pause new account registration while keeping existing logins open.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="admin-allow-signups-toggle"
                    checked={signupAllow}
                    onChange={(e) => setSignupAllow(e.target.checked)}
                    className="w-5 h-5 accent-white shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[42px] pt-2 border-t border-white/10">
                  <div>
                    <span className="block text-sm text-white">Require invite code</span>
                    <span className="block text-xs text-white/55">
                      New accounts must enter this code during sign-up.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="admin-require-invite-toggle"
                    checked={signupRequireInvite}
                    onChange={(e) => setSignupRequireInvite(e.target.checked)}
                    className="w-5 h-5 accent-white shrink-0"
                  />
                </label>

                {signupRequireInvite && (
                  <div className="pt-1">
                    <label htmlFor="admin-invite-code-input" className="block text-xs text-white/65 mb-1">
                      Invite code
                    </label>
                    <input
                      id="admin-invite-code-input"
                      data-testid="admin-invite-code-input"
                      type="text"
                      maxLength={64}
                      value={signupInviteCode}
                      onChange={(e) => setSignupInviteCode(e.target.value)}
                      placeholder="e.g. AURIX-VIP-2026"
                      className="w-full sm:max-w-xs min-h-[42px] rounded-xl admin-input px-3.5 py-2 text-sm"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={savingSignup}
                  onClick={async () => {
                    setSavingSignup(true);
                    try {
                      const res = await adminApi.updateSignupSettings({
                        allowSignups: signupAllow,
                        requireInviteCode: signupRequireInvite,
                        inviteCode: signupInviteCode,
                      });
                      setSignupAllow(res.signupSettings.allowSignups);
                      setSignupRequireInvite(res.signupSettings.requireInviteCode);
                      setSignupInviteCode(res.signupSettings.inviteCode);
                      showNotice('Sign-up policy saved');
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Save failed', 'err');
                    } finally {
                      setSavingSignup(false);
                    }
                  }}
                  className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 disabled:opacity-45"
                >
                  {savingSignup ? 'Saving…' : 'Save sign-up policy'}
                </button>
              </div>
            </section>

            {/* User Directory */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Users <span className="text-white/50 font-normal admin-tabular">({usersTotal})</span>
                </h2>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {(['all', 'active', 'disabled', 'admins'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setUserFilter(f);
                        setUsersPage(1);
                      }}
                      className={`min-h-[34px] px-3 rounded-full text-xs capitalize transition-colors ${
                        userFilter === f
                          ? 'bg-white text-black font-semibold'
                          : 'admin-glass-pill text-white/75 hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-white/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUsersPage(1);
                  }}
                  placeholder="Search by display name or @username…"
                  className="w-full min-h-[44px] rounded-full admin-input pl-10 pr-4 py-2 text-sm"
                />
              </div>

              <div className="divide-y divide-white/10">
                {usersList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-white/55">No users match this filter.</p>
                ) : (
                  usersList.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      data-testid={`admin-user-row-${u.username}`}
                      onClick={() => {
                        setSelectedUser(u);
                        setRevealedEmail(null);
                        setTempPasswordOnce(null);
                        setCopiedTempPw(false);
                      }}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.05] rounded-xl px-2 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-white/12 border border-white/20 flex items-center justify-center text-xs font-semibold text-white shrink-0 overflow-hidden">
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt={u.displayName} className="w-full h-full object-cover" />
                          ) : (
                            (u.displayName || u.username || 'U').slice(0, 1).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-medium text-white truncate">
                              {u.displayName}
                            </span>
                            {u.isAdmin && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-[10px] font-semibold text-amber-200">
                                Admin
                              </span>
                            )}
                            {u.isSuspended && (
                              <span className="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/40 text-[10px] font-semibold text-red-200">
                                Disabled
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-white/55 truncate">
                            @{u.username} · Joined {new Date(u.joinedAt).toLocaleDateString()} · Last{' '}
                            {formatRelativeDate(u.lastSeenAt)}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs admin-tabular text-white/65 shrink-0">
                        {u.playsCount} plays
                      </span>
                    </button>
                  ))
                )}
              </div>

              {usersTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={usersPage <= 1}
                    onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                    className="min-h-[38px] px-3.5 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-white/60 admin-tabular">
                    Page {usersPage} / {usersTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={usersPage >= usersTotalPages}
                    onClick={() => setUsersPage((p) => Math.min(usersTotalPages, p + 1))}
                    className="min-h-[38px] px-3.5 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== QUOTA & CACHE TAB ==================== */}
        {tab === 'quota' && (
          <div className="space-y-5">
            {/* Per-Key Breakdown (masked Key 1, Key 2...) */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-white">YouTube API Keys (Masked)</h2>
                <p className="text-xs text-white/55 mt-0.5">
                  Keys are never displayed. Automatic rotation switches when a key hits daily quota.
                </p>
              </div>
              {quotaKeys.length === 0 ? (
                <p className="text-xs text-white/55">No YouTube API keys configured.</p>
              ) : (
                <div className="space-y-2.5">
                  {quotaKeys.map((k) => (
                    <div
                      key={k.label}
                      className="rounded-2xl bg-white/[0.05] border border-white/12 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white">{k.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="admin-tabular text-white/75">
                            {k.unitsUsed.toLocaleString()} / {k.dailyLimit.toLocaleString()} ({k.percentUsed}%)
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              k.exhausted
                                ? 'bg-red-500/25 text-red-200'
                                : k.isActive
                                  ? 'bg-emerald-500/25 text-emerald-200'
                                  : 'bg-white/10 text-white/70'
                            }`}
                          >
                            {k.exhausted ? 'Exhausted' : k.isActive ? 'Active' : 'Standby'}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${k.exhausted ? 'bg-red-400' : 'bg-white'}`}
                          style={{ width: `${Math.min(100, Math.max(2, k.percentUsed))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Quota Guard */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Quota Guard</h2>
                  <p className="text-xs text-white/55">
                    Stop non-essential YouTube calls once daily usage reaches this percentage.
                  </p>
                </div>
                <span className="text-lg font-semibold text-white admin-tabular">{quotaGuard}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={95}
                step={5}
                value={quotaGuard}
                onChange={(e) => setQuotaGuard(Number(e.target.value))}
                className="w-full accent-white"
              />
              <button
                type="button"
                disabled={quotaBusy === 'guard'}
                onClick={async () => {
                  setQuotaBusy('guard');
                  try {
                    await adminApi.updateQuotaGuard(quotaGuard);
                    showNotice(`Quota guard updated to ${quotaGuard}%`);
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Update failed', 'err');
                  } finally {
                    setQuotaBusy(null);
                  }
                }}
                className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 disabled:opacity-45"
              >
                Save quota guard
              </button>
            </section>

            {/* Cache Controls & Force Refresh Trending */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Cache &amp; Regional Trending</h2>
                <span className="text-xs text-white/55 admin-tabular">
                  {cacheCounts.matchedVideos} matched · {cacheCounts.searchEntries} searches ·{' '}
                  {cacheCounts.hitRate}% hit rate
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={quotaBusy !== null}
                  onClick={async () => {
                    setQuotaBusy('clear-trending');
                    try {
                      await adminApi.clearTrendingCache();
                      showNotice('Trending cache cleared');
                      await loadQuota();
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Failed', 'err');
                    } finally {
                      setQuotaBusy(null);
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-full admin-glass-pill text-xs font-medium text-white hover:bg-white/15"
                >
                  Clear trending cache
                </button>
                <button
                  type="button"
                  disabled={quotaBusy !== null}
                  onClick={async () => {
                    setQuotaBusy('clear-search');
                    try {
                      await adminApi.clearSearchCache();
                      showNotice('Search cache cleared');
                      await loadQuota();
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Failed', 'err');
                    } finally {
                      setQuotaBusy(null);
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-full admin-glass-pill text-xs font-medium text-white hover:bg-white/15"
                >
                  Clear search cache
                </button>
              </div>

              {/* Clear single track's matched video */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <label htmlFor="clear-track-input" className="block text-xs text-white/70">
                  Clear one track&apos;s matched YouTube video
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="clear-track-input"
                    type="text"
                    value={clearTrackQuery}
                    onChange={(e) => setClearTrackQuery(e.target.value)}
                    placeholder="Track title, track ID, or YouTube video ID"
                    className="flex-1 min-h-[44px] rounded-xl admin-input px-3.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={!clearTrackQuery.trim() || quotaBusy !== null}
                    onClick={async () => {
                      setQuotaBusy('clear-track');
                      try {
                        const res = await adminApi.clearTrackVideoCache(clearTrackQuery.trim());
                        setClearTrackQuery('');
                        showNotice(`Removed ${res.removed} cached video match(es)`);
                        await loadQuota();
                      } catch (err) {
                        showNotice(err instanceof Error ? err.message : 'Failed', 'err');
                      } finally {
                        setQuotaBusy(null);
                      }
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-white text-black text-xs font-semibold disabled:opacity-45"
                  >
                    Clear match
                  </button>
                </div>
              </div>

              {/* Force refresh regional & Rebelwood trending */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-white/70">Force refresh trending lists</p>
                  <button
                    type="button"
                    disabled={quotaBusy !== null}
                    onClick={async () => {
                      setQuotaBusy('refresh-all-trending');
                      try {
                        const res = await adminApi.refreshTrending('all', { refreshAll: true });
                        showNotice(
                          `Refreshed all trending (${res.industries?.join(', ') || res.industry} · ${res.count} tracks)`
                        );
                      } catch (err) {
                        showNotice(err instanceof Error ? err.message : 'Refresh failed', 'err');
                      } finally {
                        setQuotaBusy(null);
                      }
                    }}
                    className="min-h-[38px] px-4 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 disabled:opacity-45"
                  >
                    {quotaBusy === 'refresh-all-trending' ? 'Refreshing all…' : 'Refresh all trending'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      'all',
                      'tollywood',
                      'bollywood',
                      'kollywood',
                      'sandalwood',
                      'rebelwood',
                      'bhaai',
                      'bob',
                    ] as const
                  ).map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      disabled={quotaBusy !== null}
                      onClick={async () => {
                        setQuotaBusy(`refresh-${ind}`);
                        try {
                          const res = await adminApi.refreshTrending(ind);
                          showNotice(`Refreshed ${res.industry} (${res.count} tracks)`);
                        } catch (err) {
                          showNotice(err instanceof Error ? err.message : 'Refresh failed', 'err');
                        } finally {
                          setQuotaBusy(null);
                        }
                      }}
                      className="min-h-[40px] px-3.5 rounded-full admin-glass-pill text-xs font-medium capitalize text-white hover:bg-white/15 disabled:opacity-45"
                    >
                      {quotaBusy === `refresh-${ind}` ? 'Refreshing…' : ind}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ==================== CONTENT CONTROL TAB ==================== */}
        {tab === 'content' && (
          <div className="space-y-5">
            {/* Block Song or Artist */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <h2 className="text-sm font-semibold text-white">Block Song or Artist Everywhere</h2>
              <div className="flex gap-2">
                {(['song', 'artist'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setBlockKind(k)}
                    className={`min-h-[38px] px-4 rounded-full text-xs font-medium capitalize ${
                      blockKind === k ? 'bg-white text-black' : 'admin-glass-pill text-white/75'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {blockKind === 'song' && (
                  <input
                    type="text"
                    value={blockTitle}
                    onChange={(e) => setBlockTitle(e.target.value)}
                    placeholder="Song title (or track ID)"
                    className="min-h-[44px] rounded-xl admin-input px-3.5 py-2 text-sm"
                  />
                )}
                <input
                  type="text"
                  value={blockArtist}
                  onChange={(e) => setBlockArtist(e.target.value)}
                  placeholder={blockKind === 'artist' ? 'Artist name to block' : 'Artist name (optional)'}
                  className="min-h-[44px] rounded-xl admin-input px-3.5 py-2 text-sm"
                />
                <input
                  type="text"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="Reason (optional)"
                  className="min-h-[44px] rounded-xl admin-input px-3.5 py-2 text-sm sm:col-span-2"
                />
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminApi.blockContent({
                      kind: blockKind,
                      title: blockKind === 'song' ? blockTitle.trim() : undefined,
                      artistName: blockArtist.trim() || undefined,
                      reason: blockReason.trim() || undefined,
                    });
                    setBlockTitle('');
                    setBlockArtist('');
                    setBlockReason('');
                    showNotice('Blocked across catalog, search, and trending');
                    await loadContent();
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Unable to block', 'err');
                  }
                }}
                className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90"
              >
                Block {blockKind}
              </button>

              {blockedItems.length > 0 && (
                <div className="pt-3 border-t border-white/10 divide-y divide-white/10">
                  {blockedItems.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">
                          <span className="uppercase text-[10px] text-amber-300 mr-1.5">
                            {b.kind}
                          </span>
                          {b.title || b.artistName || b.targetKey}
                        </p>
                        {b.reason && <p className="text-[11px] text-white/50 truncate">{b.reason}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminApi.unblockContent(b.id);
                          showNotice('Unblocked');
                          await loadContent();
                        }}
                        className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs text-white/85 hover:text-white shrink-0"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {blockedTotalPages > 1 && (
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    disabled={blockedPage <= 1}
                    onClick={() => setBlockedPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="text-xs text-white/55 admin-tabular">
                    {blockedPage} / {blockedTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={blockedPage >= blockedTotalPages}
                    onClick={() => setBlockedPage((p) => Math.min(blockedTotalPages, p + 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </section>

            {/* Featured Picks (up to 5) */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Pin className="w-4 h-4 text-amber-300" />
                  <span>Featured Picks on Home ({pinnedTracks.length}/5)</span>
                </h2>
              </div>

              {pinnedTracks.length > 0 && (
                <div className="divide-y divide-white/10">
                  {pinnedTracks.map((t) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{t.title}</p>
                        <p className="text-[11px] text-white/55 truncate">{t.artistName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminApi.unpinTrack(t.id);
                          showNotice('Unpinned track');
                          await loadContent();
                        }}
                        className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs text-white/80 hover:text-white shrink-0"
                      >
                        Unpin
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-white/10">
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search catalog songs to pin…"
                  className="w-full min-h-[42px] rounded-xl admin-input px-3.5 py-2 text-sm"
                />
                <div className="max-h-52 overflow-y-auto divide-y divide-white/[0.08]">
                  {catalogMatches.map((m) => {
                    const alreadyPinned = pinnedTracks.some((p) => p.id === m.id);
                    return (
                      <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-white truncate">{m.title}</p>
                          <p className="text-[11px] text-white/55 truncate">{m.artistName}</p>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyPinned || pinnedTracks.length >= 5}
                          onClick={async () => {
                            await adminApi.pinTrack(m.id);
                            showNotice(`Pinned "${m.title}"`);
                            await loadContent();
                          }}
                          className="min-h-[34px] px-3 rounded-full bg-white text-black text-[11px] font-semibold disabled:opacity-35 shrink-0"
                        >
                          {alreadyPinned ? 'Pinned' : 'Pin'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Shared Song Links */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-white/70" />
                <span>Shared Song Links</span>
              </h2>
              {shareLinks.length === 0 ? (
                <p className="text-xs text-white/55">No shared song links yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {shareLinks.map((l) => (
                    <div key={l.code} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">
                          {l.title} · <span className="text-white/60">{l.artistName}</span>
                        </p>
                        <p className="text-[11px] text-white/50 admin-tabular truncate">
                          /s/{l.code} · {l.createdBy} · {l.openCount} opens
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: 'Revoke shared link?',
                            description: `Link /s/${l.code} for "${l.title}" will stop opening immediately.`,
                            confirmLabel: 'Revoke link',
                            destructive: true,
                            onConfirm: async () => {
                              await adminApi.revokeShareLink(l.code);
                              showNotice('Share link revoked');
                              await loadContent();
                            },
                          })
                        }
                        className="min-h-[36px] px-3 rounded-full bg-red-500/20 border border-red-400/35 text-xs text-red-200 hover:bg-red-500/30 shrink-0"
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {linksTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={linksPage <= 1}
                    onClick={() => setLinksPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="text-xs text-white/55 admin-tabular">
                    {linksPage} / {linksTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={linksPage >= linksTotalPages}
                    onClick={() => setLinksPage((p) => Math.min(linksTotalPages, p + 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== FEEDBACK, ANNOUNCEMENTS & MAINTENANCE TAB ==================== */}
        {tab === 'feedback' && (
          <div className="space-y-5">
            {/* Maintenance Mode */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Maintenance Mode</h2>
                  <p className="text-xs text-white/55">
                    Shows a friendly &ldquo;Back soon&rdquo; screen to listeners. Admins bypass it.
                  </p>
                </div>
                <input
                  type="checkbox"
                  data-testid="admin-maintenance-toggle"
                  checked={maintEnabled}
                  onChange={(e) => setMaintEnabled(e.target.checked)}
                  className="w-5 h-5 accent-white shrink-0"
                />
              </div>
              <input
                type="text"
                maxLength={200}
                value={maintMessage}
                onChange={(e) => setMaintMessage(e.target.value)}
                placeholder="Maintenance message…"
                className="w-full min-h-[42px] rounded-xl admin-input px-3.5 py-2 text-sm"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminApi.updateMaintenance({
                      enabled: maintEnabled,
                      message: maintMessage.trim(),
                    });
                    showNotice(`Maintenance mode ${maintEnabled ? 'enabled' : 'disabled'}`);
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Save failed', 'err');
                  }
                }}
                className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90"
              >
                Save maintenance status
              </button>
            </section>

            {/* Announcement Banner */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Announcement Banner</h2>
                <span className="text-[11px] admin-tabular text-white/55">
                  {annMessage.length}/200
                </span>
              </div>
              <textarea
                rows={2}
                maxLength={200}
                data-testid="admin-announcement-input"
                value={annMessage}
                onChange={(e) => setAnnMessage(e.target.value)}
                placeholder="Write a short dismissible banner shown at the top of AURIX…"
                className="w-full rounded-xl admin-input px-3.5 py-2.5 text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ann-start" className="block text-[11px] text-white/60 mb-1">
                    Start time (optional)
                  </label>
                  <input
                    id="ann-start"
                    type="datetime-local"
                    value={annStartsAt}
                    onChange={(e) => setAnnStartsAt(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl admin-input px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ann-end" className="block text-[11px] text-white/60 mb-1">
                    End time (optional)
                  </label>
                  <input
                    id="ann-end"
                    type="datetime-local"
                    value={annEndsAt}
                    onChange={(e) => setAnnEndsAt(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl admin-input px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="admin-announcement-publish"
                  onClick={async () => {
                    try {
                      await adminApi.updateAnnouncement({
                        message: annMessage.trim(),
                        startsAt: annStartsAt ? new Date(annStartsAt).toISOString() : null,
                        endsAt: annEndsAt ? new Date(annEndsAt).toISOString() : null,
                      });
                      showNotice('Announcement updated');
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Save failed', 'err');
                    }
                  }}
                  className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90"
                >
                  Publish banner
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await adminApi.updateAnnouncement({ message: '', clear: true });
                    setAnnMessage('');
                    setAnnStartsAt('');
                    setAnnEndsAt('');
                    showNotice('Announcement cleared');
                  }}
                  className="min-h-[42px] px-4 rounded-full admin-glass-pill text-xs text-white/80 hover:text-white"
                >
                  Clear banner
                </button>
              </div>
            </section>

            {/* Feedback Inbox */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-amber-300" />
                  <span>Feedback Inbox</span>
                </h2>
                <div className="flex items-center gap-1">
                  {(['all', 'new', 'done'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setFeedbackFilter(st);
                        setFeedbackPage(1);
                      }}
                      className={`min-h-[34px] px-3 rounded-full text-xs capitalize ${
                        feedbackFilter === st
                          ? 'bg-white text-black font-semibold'
                          : 'admin-glass-pill text-white/75'
                      }`}
                    >
                      {st} ({feedbackCounts[st]})
                    </button>
                  ))}
                </div>
              </div>

              {feedbackItems.length === 0 ? (
                <p className="text-xs text-white/55 py-4 text-center">No feedback items here.</p>
              ) : (
                <div className="space-y-2.5">
                  {feedbackItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-white/[0.05] border border-white/12 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
                        <span>
                          @{item.username} · <span className="capitalize">{item.category}</span> ·{' '}
                          {formatRelativeDate(item.createdAt)}
                        </span>
                        {item.rating ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Star className="w-3 h-3 fill-current" /> {item.rating}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs sm:text-sm text-white leading-relaxed">{item.message}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = item.status === 'done' ? 'new' : 'done';
                            await adminApi.updateFeedbackStatus(item.id, nextStatus);
                            showNotice(`Marked as ${nextStatus}`);
                            await loadFeedback();
                          }}
                          className="min-h-[34px] px-3 rounded-full admin-glass-pill text-xs text-white/90 hover:bg-white/15"
                        >
                          {item.status === 'done' ? 'Reopen' : 'Mark done'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: 'Delete feedback?',
                              description: 'This permanently removes the feedback message.',
                              confirmLabel: 'Delete',
                              destructive: true,
                              onConfirm: async () => {
                                await adminApi.deleteFeedback(item.id);
                                showNotice('Feedback deleted');
                                await loadFeedback();
                              },
                            })
                          }
                          className="min-h-[34px] px-3 rounded-full bg-red-500/20 border border-red-400/35 text-xs text-red-200"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {feedbackTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={feedbackPage <= 1}
                    onClick={() => setFeedbackPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="text-xs text-white/55 admin-tabular">
                    {feedbackPage} / {feedbackTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={feedbackPage >= feedbackTotalPages}
                    onClick={() => setFeedbackPage((p) => Math.min(feedbackTotalPages, p + 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== JAMS MONITOR TAB ==================== */}
        {tab === 'jams' && (
          <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Active Jam Rooms</h2>
            {jamRooms.length === 0 ? (
              <p className="text-xs text-white/55 py-6 text-center">No active Jam rooms right now.</p>
            ) : (
              <div className="space-y-3">
                {jamRooms.map((room) => {
                  const expanded = expandedJamId === room.id;
                  return (
                    <div
                      key={room.id}
                      className="rounded-2xl bg-white/[0.05] border border-white/12 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{room.name}</p>
                          <p className="text-xs text-white/60 admin-tabular">
                            Code: {room.maskedCode} · Host: {room.hostName} · {room.memberCount}{' '}
                            members · {room.ageMinutes}m old
                          </p>
                          {room.currentSong && (
                            <p className="text-xs text-white/75 mt-1 truncate">
                              Playing: {room.currentSong.title} — {room.currentSong.artistName}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setExpandedJamId(expanded ? null : room.id)}
                            className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs text-white/85"
                          >
                            {expanded ? 'Hide members' : 'Members'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: `Close "${room.name}"?`,
                                description: 'All listeners in this Jam room will be disconnected.',
                                confirmLabel: 'Close room',
                                destructive: true,
                                onConfirm: async () => {
                                  await adminApi.closeJam(room.id);
                                  showNotice('Jam room closed');
                                  await loadJams();
                                },
                              })
                            }
                            className="min-h-[36px] px-3 rounded-full bg-red-500/20 border border-red-400/35 text-xs text-red-200"
                          >
                            Close room
                          </button>
                        </div>
                      </div>

                      {expanded && (
                        <div className="pt-2 border-t border-white/10 space-y-2">
                          {room.participants.map((p) => (
                            <div
                              key={p.userId}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="text-white/85 truncate">
                                {p.displayName} (@{p.username}){p.isHost ? ' · Host' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminApi.kickJamMember(room.id, p.userId);
                                  showNotice(`Removed @${p.username}`);
                                  await loadJams();
                                }}
                                className="min-h-[32px] px-2.5 rounded-full bg-red-500/20 text-red-200 text-[11px] shrink-0"
                              >
                                Remove member
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {jamsTotalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={jamsPage <= 1}
                  onClick={() => setJamsPage((p) => Math.max(1, p - 1))}
                  className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="text-xs text-white/55 admin-tabular">
                  {jamsPage} / {jamsTotalPages}
                </span>
                <button
                  type="button"
                  disabled={jamsPage >= jamsTotalPages}
                  onClick={() => setJamsPage((p) => Math.min(jamsTotalPages, p + 1))}
                  className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {/* ==================== HEALTH & LOGS TAB ==================== */}
        {tab === 'health' && (
          <div className="space-y-5">
            {/* Server Info + CSV Exports */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-white/[0.05] p-3">
                  <p className="text-[11px] text-white/55">Version</p>
                  <p className="text-sm font-semibold text-white admin-tabular">
                    v{health?.version || '2.6.0'}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.05] p-3">
                  <p className="text-[11px] text-white/55">Uptime</p>
                  <p className="text-sm font-semibold text-white admin-tabular">
                    {formatUptime(health?.uptimeSeconds ?? 0)}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.05] p-3">
                  <p className="text-[11px] text-white/55">Memory RSS</p>
                  <p className="text-sm font-semibold text-white admin-tabular">
                    {health?.memory.rssMb ?? 0} MB
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.05] p-3">
                  <p className="text-[11px] text-white/55">Heap Used</p>
                  <p className="text-sm font-semibold text-white admin-tabular">
                    {health?.memory.heapUsedMb ?? 0} / {health?.memory.heapTotalMb ?? 0} MB
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void adminApi.downloadCsv('users').catch(() => showNotice('Export failed', 'err'))}
                  className="min-h-[42px] px-4 rounded-full admin-glass-pill flex items-center gap-1.5 text-xs font-medium text-white hover:bg-white/15"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Users CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => void adminApi.downloadCsv('stats').catch(() => showNotice('Export failed', 'err'))}
                  className="min-h-[42px] px-4 rounded-full admin-glass-pill flex items-center gap-1.5 text-xs font-medium text-white hover:bg-white/15"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Daily Stats CSV</span>
                </button>
              </div>
            </section>

            {/* Live Service Probes */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">External Services</h2>
                  <p className="text-xs text-white/55">
                    YouTube, iTunes, LRCLIB, Gemini, and Supabase live reachability checks.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="admin-test-all-btn"
                  disabled={probing}
                  onClick={async () => {
                    setProbing(true);
                    try {
                      const res = await adminApi.testAllServices();
                      setServiceProbes(res.services);
                      showNotice('All service checks completed');
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Probe failed', 'err');
                    } finally {
                      setProbing(false);
                    }
                  }}
                  className="min-h-[40px] px-4 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 disabled:opacity-45 shrink-0"
                >
                  {probing ? 'Testing…' : 'Test all'}
                </button>
              </div>

              {serviceProbes.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {serviceProbes.map((svc) => (
                    <div
                      key={svc.service}
                      className="rounded-2xl bg-white/[0.05] border border-white/12 p-3.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                          {svc.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <span>{svc.service}</span>
                        </p>
                        <p className="text-[11px] text-white/60 mt-0.5 break-words">{svc.detail}</p>
                      </div>
                      <span className="text-[11px] admin-tabular text-white/50 shrink-0">
                        {svc.latencyMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-white/55">Tap &ldquo;Test all&rdquo; to probe all 5 services.</p>
              )}
            </section>

            {/* Optional IP Allowlist Toggle */}
            {health?.ipRule && health.ipRule.configuredCount > 0 && (
              <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-300" />
                  <h2 className="text-sm font-semibold text-white">IP Allowlist Rule</h2>
                </div>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block text-xs text-white">
                      Require matching ADMIN_IPS ({health.ipRule.configuredCount} configured)
                    </span>
                    <span className="block text-[11px] text-white/55">
                      Current IP: {health.ipRule.currentIp}. Mobile data IPs rotate often.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={togglingIpRule}
                    checked={health.ipRule.enforceIpRule}
                    onChange={async (e) => {
                      setTogglingIpRule(true);
                      try {
                        const res = await adminApi.updateIpRule(e.target.checked);
                        setHealth((prev) => (prev ? { ...prev, ipRule: res.ipRule } : prev));
                        showNotice(`IP allowlist ${res.enforceIpRule ? 'enabled' : 'disabled'}`);
                      } catch (err) {
                        showNotice(err instanceof Error ? err.message : 'Update failed', 'err');
                      } finally {
                        setTogglingIpRule(false);
                      }
                    }}
                    className="w-5 h-5 accent-white shrink-0"
                  />
                </label>
              </section>
            )}

            {/* Last 50 Sanitized Server Errors */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-300" />
                <span>Recent Sanitized Errors ({health?.errors.length ?? 0}/50)</span>
              </h2>
              {!health?.errors.length ? (
                <p className="text-xs text-white/55">No recent server errors recorded.</p>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-white/10">
                  {health.errors.map((e) => (
                    <div key={e.id} className="py-2 text-xs space-y-0.5">
                      <p className="text-white/50 text-[11px] admin-tabular">
                        {e.source} · {formatRelativeDate(e.timestamp)}
                        {e.statusCode ? ` · HTTP ${e.statusCode}` : ''}
                      </p>
                      <p className="text-white/85 break-words">{e.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Audit Log Viewer */}
            <section className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Database className="w-4 h-4 text-white/70" />
                <span>Admin Audit Log</span>
              </h2>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-white/55">No admin actions logged yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{log.action}</span>
                        <span className="text-[11px] text-white/50 admin-tabular">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-white/75 break-words">{log.details}</p>
                      <p className="text-[11px] text-white/45 admin-tabular">
                        By {log.adminName} · Target {log.targetType}:{log.targetId}
                        {log.ipAddress ? ` · IP ${log.ipAddress}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {auditTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="text-xs text-white/55 admin-tabular">
                    {auditPage} / {auditTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={auditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                    className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* ==================== USER DETAIL LIQUID GLASS SHEET ==================== */}
      {selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-detail-title"
          className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedUser(null);
          }}
        >
          <div className="admin-glass-sheet w-full sm:max-w-md max-h-[88dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6 space-y-4">
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="user-detail-title" className="text-base font-semibold text-white truncate">
                  {selectedUser.displayName}
                </h2>
                <p className="text-xs text-white/60 truncate">
                  @{selectedUser.username} · {selectedUser.playsCount} plays
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                aria-label="Close user details"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Masked / Audited Revealed Email */}
            <div className="rounded-2xl bg-white/[0.06] border border-white/12 p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-white/55">Email (hidden by default)</p>
                <p className="text-xs font-medium text-white truncate" data-testid="admin-user-email-value">
                  {revealedEmail || selectedUser.emailMasked}
                </p>
              </div>
              {!revealedEmail && (
                <button
                  type="button"
                  data-testid="admin-reveal-email-btn"
                  onClick={async () => {
                    try {
                      const res = await adminApi.revealUserEmail(selectedUser.id);
                      setRevealedEmail(res.email);
                      showNotice('Email revealed (logged to audit)');
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Unable to reveal email', 'err');
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-full admin-glass-pill text-xs text-white shrink-0"
                >
                  Reveal
                </button>
              )}
            </div>

            {/* One-Time Temp Password Display */}
            {tempPasswordOnce && (
              <div
                data-testid="admin-temp-password-box"
                className="rounded-2xl bg-amber-500/15 border border-amber-300/40 p-3.5 space-y-2"
              >
                <p className="text-[11px] font-semibold text-amber-200">
                  Temporary password (shown once — all sessions revoked)
                </p>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-sm font-mono text-white break-all">{tempPasswordOnce}</code>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(tempPasswordOnce);
                        setCopiedTempPw(true);
                      } catch {
                        // Ignore clipboard restriction
                      }
                    }}
                    className="min-h-[34px] px-3 rounded-full bg-white text-black text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    {copiedTempPw ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedTempPw ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* User Management Actions */}
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await adminApi.resetUserPassword(selectedUser.id);
                    setTempPasswordOnce(res.temporaryPassword);
                    setCopiedTempPw(false);
                    showNotice('Temporary password generated');
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Reset failed', 'err');
                  }
                }}
                className="min-h-[44px] px-4 rounded-2xl admin-glass-pill flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/15"
              >
                <KeyRound className="w-4 h-4 text-amber-300" />
                <span>Reset password (one-time temp password)</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminApi.signOutUser(selectedUser.id);
                    showNotice(`Signed out @${selectedUser.username} on all devices`);
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Action failed', 'err');
                  }
                }}
                className="min-h-[44px] px-4 rounded-2xl admin-glass-pill flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/15"
              >
                <LogOut className="w-4 h-4 text-white/75" />
                <span>Force sign-out all devices</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextSuspend = !selectedUser.isSuspended;
                  setConfirmState({
                    title: nextSuspend ? 'Disable account?' : 'Re-enable account?',
                    description: nextSuspend
                      ? `@${selectedUser.username} will be signed out immediately and unable to log in.`
                      : `@${selectedUser.username} will be able to sign in again.`,
                    confirmLabel: nextSuspend ? 'Disable account' : 'Enable account',
                    destructive: nextSuspend,
                    onConfirm: async () => {
                      await adminApi.suspendUser(selectedUser.id, nextSuspend);
                      setSelectedUser((prev) =>
                        prev ? { ...prev, isSuspended: nextSuspend } : null
                      );
                      showNotice(nextSuspend ? 'Account disabled' : 'Account enabled');
                      await loadUsers();
                    },
                  });
                }}
                className="min-h-[44px] px-4 rounded-2xl admin-glass-pill flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/15"
              >
                {selectedUser.isSuspended ? (
                  <UserCheck className="w-4 h-4 text-emerald-300" />
                ) : (
                  <UserMinus className="w-4 h-4 text-amber-300" />
                )}
                <span>{selectedUser.isSuspended ? 'Enable account' : 'Disable account'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextIsAdmin = !selectedUser.isAdmin;
                  setConfirmState({
                    title: nextIsAdmin ? 'Promote to admin?' : 'Demote from admin?',
                    description: nextIsAdmin
                      ? `@${selectedUser.username} will gain full Admin Console access.`
                      : `@${selectedUser.username} will lose Admin Console access.`,
                    confirmLabel: nextIsAdmin ? 'Promote' : 'Demote',
                    destructive: !nextIsAdmin,
                    onConfirm: async () => {
                      await adminApi.setUserAdminRole(selectedUser.id, nextIsAdmin);
                      setSelectedUser((prev) => (prev ? { ...prev, isAdmin: nextIsAdmin } : null));
                      showNotice(nextIsAdmin ? 'Promoted to admin' : 'Removed admin role');
                      await loadUsers();
                    },
                  });
                }}
                className="min-h-[44px] px-4 rounded-2xl admin-glass-pill flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/15"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>{selectedUser.isAdmin ? 'Remove admin role' : 'Promote to admin'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    title: `Delete @${selectedUser.username}?`,
                    description:
                      'Permanently deletes this account, playlists, friends, sessions, and history. Cannot be undone.',
                    confirmLabel: 'Delete permanently',
                    destructive: true,
                    onConfirm: async () => {
                      await adminApi.deleteUser(selectedUser.id);
                      setSelectedUser(null);
                      showNotice('Account deleted');
                      await loadUsers();
                    },
                  })
                }
                className="min-h-[44px] px-4 rounded-2xl bg-red-500/20 border border-red-400/35 flex items-center gap-2.5 text-xs font-medium text-red-200 hover:bg-red-500/30"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete account</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Sheet */}
      <ConfirmSheet
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        destructive={confirmState?.destructive}
        busy={confirmBusy}
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
      />
    </div>
  );
};
