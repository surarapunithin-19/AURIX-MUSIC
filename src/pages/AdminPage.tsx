import React, { useEffect, useState } from 'react';
import { Check, Lock, Radio, Shield, X } from 'lucide-react';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { AdminAuditLog, JamRoom, ModerationReport, Track, UserProfile } from '../types/aurix';

export const AdminPage: React.FC = () => {
  const { user, adminClaimed, adminClaimEnabled, setUser, setAuthModalOpen, bootstrap, pushToast } =
    useAurixStore();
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
    supabaseConfigured?: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [userFilter, setUserFilter] = useState('');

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

  if (!user) {
    return (
      <div className="max-w-lg py-12 space-y-4">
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

          {/* YouTube Data API v3 & Supabase Integration Status */}
          <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F5F5] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#A0A0A0]" />
              <span>Catalog Integrations</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#171717] border border-white/10 space-y-1">
                <p className="font-medium text-[#F5F5F5]">YouTube Data API v3 (regionCode=IN)</p>
                <p className="text-[#A0A0A0]">
                  {overview.youtubeConfigured
                    ? overview.youtubeStatus?.ok === false
                      ? `API Error (${overview.youtubeStatus.status ?? 'err'} ${overview.youtubeStatus.reason ?? ''}): ${overview.youtubeStatus.message ?? 'Request failed'}`
                      : 'YOUTUBE_API_KEY configured in Secrets for live search & YouTube IFrame playback.'
                    : 'Set YOUTUBE_API_KEY in Settings > Secrets to enable live YouTube Music search.'}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#171717] border border-white/10 space-y-1">
                <p className="font-medium text-[#F5F5F5]">Supabase Tracks Table</p>
                <p className="text-[#A0A0A0]">
                  {overview.supabaseConfigured
                    ? 'Connected and merged live into Global Search.'
                    : 'Optional: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Secrets to merge Supabase tracks.'}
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
                {filteredUsers.map((u) => (
                  <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#F5F5F5] truncate">
                        {u.displayName} ({u.roles.join(', ')})
                      </p>
                      <p className="text-[#666666] truncate">
                        {u.email} · {u.isSuspended ? 'Suspended' : 'Active'}
                      </p>
                    </div>
                    {u.id !== user.id && (
                      <button
                        type="button"
                        onClick={async () => {
                          await aurixApi.adminSuspendUser(u.id, !u.isSuspended);
                          await loadOverview();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5] shrink-0"
                      >
                        {u.isSuspended ? 'Restore' : 'Suspend'}
                      </button>
                    )}
                  </div>
                ))}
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
