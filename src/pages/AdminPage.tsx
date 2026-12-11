import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Radio,
  Shield,
  X,
} from 'lucide-react';
import { aurixApi, type PersistenceStatusInfo } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type {
  AdminAuditLog,
  JamRoom,
  ModerationReport,
  Track,
  UserProfile,
  YouTubeQuotaStatusSummary,
} from '../types/aurix';
import { validatePassword } from '../utils/authValidation';

export const AdminPage: React.FC = () => {
  const {
    authStatus,
    user,
    adminClaimed,
    adminClaimEnabled,
    persistenceStatus: storePersistenceStatus,
    setUser,
    setAuthModalOpen,
    bootstrap,
    pushToast,
  } = useAurixStore();
  const [passcode, setPasscode] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const [overview, setOverview] = useState<{
    stats: {
      totalUsers: number;
      activeUsers: number;
      totalTracks: number;
      pendingTracks: number;
      totalArtists: number;
      totalAlbums: number;
      totalPlaylists: number;
      activeJamRooms: number;
      openReports: number;
      totalPlays: number;
    };
    users: UserProfile[];
    tracks: Track[];
    reports: ModerationReport[];
    jamRooms: JamRoom[];
    auditLogs: AdminAuditLog[];
    youtubeConfigured?: boolean;
    youtubeStatus?: {
      configured: boolean;
      ok: boolean | null;
      status?: number;
      reason?: string;
      message?: string;
    };
    youtubeQuota?: YouTubeQuotaStatusSummary;
    supabaseConfigured?: boolean;
    persistenceStatus?: PersistenceStatusInfo;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [userFilter, setUserFilter] = useState('');
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  const isAdmin = Boolean(user?.roles.includes('admin'));

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await aurixApi.fetchAdminOverview();
      setOverview(data);
    } catch {
      setOverview(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadOverview();
    }
  }, [isAdmin]);

  const activePersistenceStatus = overview?.persistenceStatus ?? storePersistenceStatus;

  const persistenceWarningBanner = activePersistenceStatus?.warning ? (
    <div
      role="alert"
      data-testid="admin-persistence-warning"
      className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-100"
    >
      <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <p className="font-semibold text-amber-200">
          Warning: Accounts and sessions will not persist in production
        </p>
        <p className="text-amber-100/90 leading-relaxed">
          {activePersistenceStatus.warning} Configure <code className="text-white">SUPABASE_URL</code>,{' '}
          <code className="text-white">SUPABASE_SERVICE_ROLE_KEY</code>, and{' '}
          <code className="text-white">SESSION_SECRET</code> in your server environment, then run{' '}
          <code className="text-white">supabase/migrations/0006_persistent_users_and_sessions.sql</code>.
        </p>
      </div>
    </div>
  ) : null;

  if (!user && authStatus === 'checking') {
    return (
      <div className="max-w-lg py-12 flex items-center gap-3 text-sm text-[#A0A0A0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
        <span>Restoring your session…</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg py-12 space-y-4">
        {persistenceWarningBanner}
        <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
          <Lock className="w-4 h-4" />
          <span>Restricted Administration</span>
        </div>
        <h1 className="text-2xl font-semibold text-[#F5F5F5]">Administrator Sign-In Required</h1>
        <p className="text-sm text-[#A0A0A0]">
          Admin permissions are verified exclusively on the server. Sign in to your account to authenticate administrator credentials.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    if (!adminClaimEnabled) {
      return (
        <div className="max-w-lg py-8 space-y-4">
          {persistenceWarningBanner}
          <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
            <Lock className="w-4 h-4 text-[#F5F5F5]" />
            <span>Production Protection</span>
          </div>
          <h1 className="text-2xl font-semibold text-[#F5F5F5]">Admin Claim Disabled</h1>
          <p className="text-sm text-[#A0A0A0] leading-relaxed">
            Administrator access is disabled in production until <code className="text-[#F5F5F5]">ADMIN_PASSCODE</code> is configured in your server environment variables.
          </p>
        </div>
      );
    }

    return (
      <div className="max-w-lg py-8 space-y-5">
        {persistenceWarningBanner}
        <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
          <Shield className="w-4 h-4 text-[#F5F5F5]" />
          <span>Server-Enforced RBAC</span>
        </div>
        <h1 className="text-2xl font-semibold text-[#F5F5F5]">
          {adminClaimed ? 'Verify Administrator Passcode' : 'First-Run Admin Setup'}
        </h1>
        <p className="text-sm text-[#A0A0A0] leading-relaxed">
          {adminClaimed
            ? 'Enter the server administrator passcode to unlock moderation, user management, and audit logs.'
            : 'No administrator passcode is configured yet. Choose a strong passcode (6+ characters) to claim initial administrator ownership for this workspace.'}
        </p>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setClaimError(null);
            setClaiming(true);
            try {
              const res = await aurixApi.claimAdmin(passcode);
              setUser(res.user);
              setPasscode('');
              await bootstrap();
              pushToast('Administrator privileges verified');
            } catch (err) {
              setClaimError(err instanceof Error ? err.message : 'Verification failed');
            } finally {
              setClaiming(false);
            }
          }}
          className="liquid-glass rounded-2xl p-5 space-y-4"
        >
          <div>
            <label htmlFor="admin-passcode" className="block text-xs text-[#A0A0A0] mb-1.5">
              Administrator passcode
            </label>
            <input
              id="admin-passcode"
              type="password"
              required
              minLength={6}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5]"
            />
          </div>
          {claimError && (
            <p role="alert" className="text-xs text-[#F5F5F5]">
              {claimError}
            </p>
          )}
          <button
            type="submit"
            disabled={claiming}
            className="px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
          >
            {claiming ? 'Verifying…' : adminClaimed ? 'Unlock Admin Console' : 'Claim Admin Access'}
          </button>
        </form>
      </div>
    );
  }

  const filteredUsers =
    overview?.users.filter(
      (u) =>
        !userFilter.trim() ||
        u.displayName.toLowerCase().includes(userFilter.toLowerCase()) ||
        u.email.toLowerCase().includes(userFilter.toLowerCase())
    ) ?? [];

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#A0A0A0]">Server-Verified Administration</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5] mt-0.5">
            Admin Console
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5]"
        >
          Refresh Metrics
        </button>
      </div>

      {persistenceWarningBanner}

      {loading && !overview ? (
        <p className="text-sm text-[#A0A0A0]">Loading platform overview…</p>
      ) : overview ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              ['Total Users', overview.stats.totalUsers],
              ['Active Users', overview.stats.activeUsers],
              ['Tracks', overview.stats.totalTracks],
              ['Pending Uploads', overview.stats.pendingTracks],
              ['Active Jam Rooms', overview.stats.activeJamRooms],
              ['Artists', overview.stats.totalArtists],
              ['Albums', overview.stats.totalAlbums],
              ['Playlists', overview.stats.totalPlaylists],
              ['Open Reports', overview.stats.openReports],
              ['Total Streams', overview.stats.totalPlays.toLocaleString()],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-4 rounded-2xl bg-[#111111] border border-white/10"
              >
                <p className="text-xs text-[#666666]">{label}</p>
                <p className="mt-1 text-xl font-semibold font-mono-tabular text-[#F5F5F5]">{val}</p>
              </div>
            ))}
          </div>

          {/* YouTube Daily Quota & Supabase Integration Status */}
          <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F5F5] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#A0A0A0]" />
              <span>Catalog Integrations &amp; Quota Guard</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#171717] border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-[#F5F5F5]">YouTube Daily Quota ({overview.youtubeQuota?.dateKey || 'Today'})</p>
                  {overview.youtubeQuota?.quotaLimited && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-medium">
                      Saved-Results Mode
                    </span>
                  )}
                </div>
                {overview.youtubeQuota ? (
                  <>
                    <p className="font-mono-tabular text-[#F5F5F5]">
                      {overview.youtubeQuota.unitsUsed.toLocaleString()} / {overview.youtubeQuota.softLimit.toLocaleString()} search cap{' '}
                      <span className="text-[#8E8E8E]">
                        ({overview.youtubeQuota.dailyLimit.toLocaleString()} daily limit)
                      </span>
                    </p>
                    <p className="text-[#A0A0A0]">
                      Calls today: {overview.youtubeQuota.searchCalls} search.list (100u) · {overview.youtubeQuota.videosCalls} videos.list (1u) · {overview.youtubeQuota.playlistCalls} playlistItems.list (1u)
                    </p>
                    {overview.youtubeQuota.quotaLimited && (
                      <p className="text-amber-200/90">
                        {overview.youtubeQuota.message}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-[#A0A0A0]">
                    {overview.youtubeConfigured
                      ? 'Playback resolver active with iTunes-first search and permanent video ID caching.'
                      : 'Serving iTunes catalog & saved results (configure YOUTUBE_API_KEY for on-demand playback resolution).'}
                  </p>
                )}
              </div>
              <div className="p-3.5 rounded-xl bg-[#171717] border border-white/10 space-y-1">
                <p className="font-medium text-[#F5F5F5]">Account &amp; Session Storage (Supabase)</p>
                <p className="text-[#A0A0A0]">
                  {overview.supabaseConfigured
                    ? 'Connected to Supabase (users, sessions, permanent video cache & 24h search cache).'
                    : activePersistenceStatus?.warning
                      ? 'Warning: Supabase is not configured in production. Accounts and sessions will not persist across restarts.'
                      : 'Development local store (.aurix-data). Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in production so accounts, sessions, and caches persist.'}
                </p>
              </div>
            </div>
          </section>

          {/* Music Moderation */}
          <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Music Rights & Track Moderation</h2>
            <div className="divide-y divide-white/[0.06]">
              {overview.tracks.map((track) => (
                <div
                  key={track.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-[#F5F5F5]">
                      {track.title} — {track.artistName}
                    </p>
                    <p className="text-[#666666] mt-0.5">
                      {track.rights.licenseType} · Status: {track.approvalStatus}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await aurixApi.adminSetTrackStatus(track.id, 'approved');
                        await loadOverview();
                        await bootstrap();
                        pushToast(`Approved "${track.title}"`);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#F5F5F5] hover:bg-white/15"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await aurixApi.adminSetTrackStatus(track.id, 'rejected');
                        await loadOverview();
                        await bootstrap();
                        pushToast(`Rejected "${track.title}"`);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5]"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Users & Reports */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#F5F5F5]">User Management</h2>
                <input
                  type="search"
                  aria-label="Filter users"
                  value={userFilter}
                  onChange={(e) => setUserFilter(e.target.value)}
                  placeholder="Search users…"
                  className="rounded-xl bg-[#171717] border border-white/10 px-3 py-1.5 text-xs text-[#F5F5F5]"
                />
              </div>
              <div className="divide-y divide-white/[0.06]">
                {filteredUsers.map((u) => {
                  const isResetOpen = resetUserId === u.id;
                  return (
                    <div key={u.id} className="py-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-[#F5F5F5] truncate">
                            {u.displayName} (@{u.username} · {u.roles.join(', ')})
                          </p>
                          <p className="text-[#666666] truncate">
                            {u.email} · {u.isSuspended ? 'Suspended' : 'Active'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isResetOpen) {
                                setResetUserId(null);
                                setResetPasswordVal('');
                                setResetError(null);
                              } else {
                                setResetUserId(u.id);
                                setResetPasswordVal('');
                                setResetError(null);
                              }
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#F5F5F5] hover:bg-white/10"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Password</span>
                          </button>
                          {u.id !== user.id && (
                            <button
                              type="button"
                              onClick={async () => {
                                await aurixApi.adminSuspendUser(u.id, !u.isSuspended);
                                await loadOverview();
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5]"
                            >
                              {u.isSuspended ? 'Restore' : 'Suspend'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isResetOpen && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (resettingPassword) return;
                            const check = validatePassword(resetPasswordVal);
                            if (!check.ok) {
                              setResetError(check.error);
                              return;
                            }
                            setResettingPassword(true);
                            setResetError(null);
                            try {
                              await aurixApi.adminResetUserPassword(u.id, resetPasswordVal);
                              setResetUserId(null);
                              setResetPasswordVal('');
                              await loadOverview();
                              pushToast(`Password reset for @${u.username}`);
                            } catch (err) {
                              setResetError(
                                err instanceof Error ? err.message : 'Unable to reset password'
                              );
                            } finally {
                              setResettingPassword(false);
                            }
                          }}
                          noValidate
                          className="p-3 rounded-xl bg-[#171717] border border-white/10 space-y-2"
                        >
                          <label
                            htmlFor={`admin-reset-${u.id}`}
                            className="block text-[11px] text-[#A0A0A0]"
                          >
                            New temporary password for @{u.username} (8+ chars, letter & number)
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <div className="relative flex-1 min-w-[180px]">
                              <input
                                id={`admin-reset-${u.id}`}
                                type={showResetPassword ? 'text' : 'password'}
                                value={resetPasswordVal}
                                onChange={(e) => {
                                  setResetPasswordVal(e.target.value);
                                  setResetError(null);
                                }}
                                maxLength={72}
                                placeholder="Temporary password"
                                className="w-full min-h-[40px] rounded-lg bg-[#111111] border border-white/15 px-3 py-1.5 pr-10 text-xs text-[#F5F5F5]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowResetPassword((v) => !v)}
                                aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                                className="absolute right-0 top-0 bottom-0 w-10 flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                              >
                                {showResetPassword ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                            <button
                              type="submit"
                              disabled={resettingPassword}
                              className="min-h-[40px] px-3 rounded-lg bg-[#F5F5F5] text-[#080808] font-semibold hover:bg-white disabled:opacity-50"
                            >
                              {resettingPassword ? 'Saving…' : 'Set Password'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserId(null);
                                setResetPasswordVal('');
                                setResetError(null);
                              }}
                              className="min-h-[40px] px-3 rounded-lg bg-[#111111] border border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5]"
                            >
                              Cancel
                            </button>
                          </div>
                          {resetError && (
                            <p role="alert" className="text-[11px] text-red-300">
                              {resetError}
                            </p>
                          )}
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Abuse Reports & Jam Moderation</h2>
              {overview.reports.length === 0 ? (
                <p className="text-xs text-[#666666]">No abuse reports filed.</p>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {overview.reports.map((rep) => (
                    <div key={rep.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-[#F5F5F5] truncate">
                          {rep.targetType} · {rep.reason}
                        </p>
                        <p className="text-[#666666]">
                          By {rep.reporterName} · Status: {rep.status}
                        </p>
                      </div>
                      {rep.status === 'open' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await aurixApi.adminResolveReport(rep.id, 'resolved');
                            await loadOverview();
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#F5F5F5] shrink-0"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {overview.jamRooms.length > 0 && (
                <div className="pt-4 border-t border-white/10 space-y-2">
                  <p className="text-xs text-[#A0A0A0]">Active Jam Rooms</p>
                  {overview.jamRooms.map((r) => (
                    <div key={r.id} className="flex items-center justify-between text-xs">
                      <span className="text-[#F5F5F5]">
                        {r.name} ({r.roomCode})
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await aurixApi.adminCloseJamRoom(r.id);
                          await loadOverview();
                          await bootstrap();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#171717] border border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5]"
                      >
                        Close Room
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Audit Logs */}
          <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Admin Audit Logs</h2>
            {overview.auditLogs.length === 0 ? (
              <p className="text-xs text-[#666666]">No admin actions recorded yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.06] text-xs font-mono-tabular">
                {overview.auditLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span className="text-[#F5F5F5]">
                      {log.action} · {log.details}
                    </span>
                    <span className="text-[#666666]">
                      {log.adminName} · {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
};
