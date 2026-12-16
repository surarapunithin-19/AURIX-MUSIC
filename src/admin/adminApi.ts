import type {
  AdminAuditLog,
  Track,
  UserFeedbackEntry,
  UserRole,
} from '../types/aurix';
import { loadEmbeddedSessionToken } from '../utils/embeddedSession';

export interface AdminPersistenceStatus {
  mode: 'supabase' | 'local-dev' | 'memory-ephemeral';
  supabaseConfigured: boolean;
  accountsPersist: boolean;
  storageBlocked?: boolean;
  isProduction: boolean;
  missingEnvVars?: string[];
  warning: string | null;
}

export interface AdminIpRuleInfo {
  configuredCount: number;
  enforceIpRule: boolean;
  currentIp: string;
}

export interface AdminStatusPayload {
  isAdmin: boolean;
  passcodeRequired: boolean;
  acceptsPassword?: boolean;
  unlocked: boolean;
  unlockedUntil: number | null;
  adminPath: string;
  ipRule: AdminIpRuleInfo;
  persistenceStatus: AdminPersistenceStatus;
  sessionSecretFromEnv: boolean;
  claimed?: boolean;
}

export interface DailyMetricPoint {
  date: string;
  dateKey?: string;
  plays: number;
  searches: number;
  quotaUnits: number;
}

export interface KeyQuotaStatus {
  label: string;
  keyIndex: number;
  unitsUsed: number;
  dailyLimit: number;
  percentUsed: number;
  exhausted: boolean;
  isActive: boolean;
}

export interface AdminAnnouncementRecord {
  id: string;
  message: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface AdminOverviewPayload {
  overview: {
    quota: {
      unitsUsed: number;
      dailyLimit: number;
      percentUsed: number;
      quotaLimited: boolean;
      quotaGuardPercent: number;
      resetLabel: string;
      resetsInMinutes: number;
      keys: KeyQuotaStatus[];
    };
    today: {
      plays: number;
      searches: number;
      quotaUnits: number;
    };
    users: {
      total: number;
      activeNow: number;
      activeLast24h: number;
      newThisWeek: number;
    };
    activeJamRooms: number;
    uptimeSeconds: number;
    serverVersion: string;
    cacheHitRate: number;
    cacheCounts: {
      matchedVideos: number;
      searchEntries: number;
    };
    newFeedbackCount: number;
    blockedCount: number;
    pinnedCount: number;
  };
  dailySeries: DailyMetricPoint[];
  signupSettings: {
    allowSignups: boolean;
    requireInviteCode: boolean;
    hasInviteCode: boolean;
    inviteCode: string;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
  announcement: AdminAnnouncementRecord | null;
  activeAnnouncement: AdminAnnouncementRecord | null;
  supabaseConfigured: boolean;
  persistenceStatus: AdminPersistenceStatus;
  ipRule: AdminIpRuleInfo;
  adminPath: string;
  sessionSecretFromEnv: boolean;
}

export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string;
  emailMasked: string;
  roles: UserRole[];
  isAdmin: boolean;
  isSuspended: boolean;
  isOnline: boolean;
  avatarId: string | null;
  avatarUrl: string;
  joinedAt: string;
  lastSeenAt: string;
  playsCount: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface BlockedContentItem {
  id: string;
  kind: 'song' | 'artist';
  targetKey: string;
  trackId?: string | null;
  youtubeVideoId?: string | null;
  title?: string | null;
  artistName?: string | null;
  reason?: string;
  createdAt: string;
}

export interface ShareLinkAdminItem {
  code: string;
  title: string;
  artistName: string;
  coverUrl?: string | null;
  openCount: number;
  createdBy: string;
  createdAt: string;
}

export interface CatalogMatchItem {
  id: string;
  title: string;
  artistName: string;
  albumTitle?: string;
  coverUrl?: string;
  youtubeVideoId?: string;
  durationSeconds?: number;
  genre?: string;
  industry?: string;
}

export interface FeedbackAdminItem extends UserFeedbackEntry {
  status: 'new' | 'done';
  username: string;
}

export interface MaskedJamRoomItem {
  id: string;
  maskedCode: string;
  name: string;
  hostId: string;
  hostName: string;
  memberCount: number;
  participants: Array<{
    userId: string;
    displayName: string;
    username: string;
    isHost: boolean;
  }>;
  currentSong: {
    title: string;
    artistName: string;
    coverUrl?: string;
  } | null;
  ageMinutes: number;
  createdAt: string;
}

export interface ServiceProbeResult {
  service: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
  checkedAt: string;
}

export interface SanitizedErrorEntry {
  id: string;
  timestamp: string;
  source: string;
  message: string;
  statusCode?: number;
}

export interface AdminHealthPayload {
  version: string;
  uptimeSeconds: number;
  startedAt: string;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  persistenceStatus: AdminPersistenceStatus;
  ipRule: AdminIpRuleInfo;
  sessionSecretFromEnv: boolean;
  services: ServiceProbeResult[];
  errors: SanitizedErrorEntry[];
}

export class AdminApiError extends Error {
  public readonly status: number;
  public readonly retryAfterMinutes?: number;

  constructor(message: string, status: number, retryAfterMinutes?: number) {
    super(message);
    this.status = status;
    this.retryAfterMinutes = retryAfterMinutes;
  }
}

async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'AURIX-App');
  const saved = loadEmbeddedSessionToken();
  if (saved?.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${saved.token}`);
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const msg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : res.status === 404
          ? 'Not found.'
          : 'Request failed. Please try again.';
    const retry =
      typeof data.retryAfterMinutes === 'number' ? data.retryAfterMinutes : undefined;
    throw new AdminApiError(msg, res.status, retry);
  }

  return data as unknown as T;
}

export const adminApi = {
  fetchStatus() {
    return adminRequest<AdminStatusPayload>('/api/admin/status');
  },

  unlock(credential: string) {
    return adminRequest<{ ok: boolean; unlocked: boolean; unlockedUntil: number | null }>(
      '/api/admin/unlock',
      {
        method: 'POST',
        body: JSON.stringify({ credential }),
      }
    );
  },

  updateIpRule(enforceIpRule: boolean) {
    return adminRequest<{ ok: boolean; enforceIpRule: boolean; ipRule: AdminIpRuleInfo }>(
      '/api/admin/settings/ip-rule',
      {
        method: 'PATCH',
        body: JSON.stringify({ enforceIpRule }),
      }
    );
  },

  fetchOverview() {
    return adminRequest<AdminOverviewPayload>('/api/admin/overview');
  },

  fetchUsers(params: { q?: string; filter?: string; page?: number; limit?: number }) {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.filter && params.filter !== 'all') qs.set('filter', params.filter);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return adminRequest<
      PaginatedResponse<AdminUserRow> & {
        signupSettings: {
          allowSignups: boolean;
          requireInviteCode: boolean;
          inviteCode: string;
        };
      }
    >(`/api/admin/users?${qs.toString()}`);
  },

  revealUserEmail(userId: string) {
    return adminRequest<{ ok: boolean; userId: string; email: string }>(
      `/api/admin/users/${encodeURIComponent(userId)}/reveal-email`,
      { method: 'POST' }
    );
  },

  resetUserPassword(userId: string) {
    return adminRequest<{ ok: boolean; userId: string; temporaryPassword: string; message: string }>(
      `/api/admin/users/${encodeURIComponent(userId)}/reset-password`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  suspendUser(userId: string, suspend: boolean) {
    return adminRequest<{ user: { id: string; isSuspended: boolean } }>(
      `/api/admin/users/${encodeURIComponent(userId)}/suspend`,
      { method: 'POST', body: JSON.stringify({ suspend }) }
    );
  },

  signOutUser(userId: string) {
    return adminRequest<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}/sign-out`,
      { method: 'POST' }
    );
  },

  setUserAdminRole(userId: string, isAdmin: boolean) {
    return adminRequest<{ ok: boolean; user: { id: string; isAdmin?: boolean } }>(
      `/api/admin/users/${encodeURIComponent(userId)}/role`,
      { method: 'POST', body: JSON.stringify({ isAdmin }) }
    );
  },

  deleteUser(userId: string) {
    return adminRequest<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
  },

  updateSignupSettings(payload: {
    allowSignups?: boolean;
    requireInviteCode?: boolean;
    inviteCode?: string;
  }) {
    return adminRequest<{
      ok: boolean;
      signupSettings: {
        allowSignups: boolean;
        requireInviteCode: boolean;
        inviteCode: string;
      };
    }>('/api/admin/signup-settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  fetchQuota() {
    return adminRequest<{
      quota: {
        unitsUsed: number;
        dailyLimit: number;
        percentUsed: number;
        quotaLimited: boolean;
        quotaGuardPercent: number;
        resetLabel: string;
        resetsInMinutes: number;
      };
      keys: KeyQuotaStatus[];
      cache: {
        matchedVideos: number;
        searchEntries: number;
        hitRate: number;
      };
    }>('/api/admin/quota');
  },

  updateQuotaGuard(quotaGuardPercent: number) {
    return adminRequest<{ ok: boolean; quotaGuardPercent: number }>('/api/admin/quota-guard', {
      method: 'PATCH',
      body: JSON.stringify({ quotaGuardPercent }),
    });
  },

  clearTrendingCache() {
    return adminRequest<{ ok: boolean }>('/api/admin/cache/clear-trending', {
      method: 'POST',
    });
  },

  clearSearchCache() {
    return adminRequest<{ ok: boolean }>('/api/admin/cache/clear-search', {
      method: 'POST',
    });
  },

  clearTrackVideoCache(query: string) {
    return adminRequest<{ ok: boolean; removed: number }>('/api/admin/cache/clear-track-video', {
      method: 'POST',
      body: JSON.stringify({ query }),
    });
  },

  refreshTrending(
    industry: 'all' | 'tollywood' | 'bollywood' | 'kollywood' | 'sandalwood' | 'rebelwood' | 'bhaai' | 'bob',
    options?: { refreshAll?: boolean }
  ) {
    return adminRequest<{ ok: boolean; industry: string; count: number; industries?: string[] }>(
      '/api/admin/trending/refresh',
      {
        method: 'POST',
        body: JSON.stringify({ industry, refreshAll: Boolean(options?.refreshAll) }),
      }
    );
  },

  fetchContent(params: { blockedPage?: number; linksPage?: number; q?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.blockedPage) qs.set('blockedPage', String(params.blockedPage));
    if (params.linksPage) qs.set('linksPage', String(params.linksPage));
    if (params.q) qs.set('q', params.q);
    return adminRequest<{
      blocked: PaginatedResponse<BlockedContentItem>;
      pinned: Track[];
      shareLinks: PaginatedResponse<ShareLinkAdminItem>;
      catalogMatches: CatalogMatchItem[];
    }>(`/api/admin/content?${qs.toString()}`);
  },

  blockContent(payload: {
    kind: 'song' | 'artist';
    title?: string;
    artistName?: string;
    trackId?: string;
    reason?: string;
  }) {
    return adminRequest<{ ok: boolean; item: BlockedContentItem }>('/api/admin/content/block', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  unblockContent(id: string) {
    return adminRequest<{ ok: boolean }>(`/api/admin/content/block/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  pinTrack(trackId: string) {
    return adminRequest<{ ok: boolean; pinned: Track[] }>('/api/admin/content/pins', {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    });
  },

  unpinTrack(trackId: string) {
    return adminRequest<{ ok: boolean; pinned: Track[] }>(
      `/api/admin/content/pins/${encodeURIComponent(trackId)}`,
      { method: 'DELETE' }
    );
  },

  revokeShareLink(code: string) {
    return adminRequest<{ ok: boolean }>(`/api/admin/share-links/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    });
  },

  fetchFeedback(params: { status?: string; page?: number }) {
    const qs = new URLSearchParams();
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    return adminRequest<
      PaginatedResponse<FeedbackAdminItem> & {
        counts: { all: number; new: number; done: number };
        announcement: AdminAnnouncementRecord | null;
        activeAnnouncement: AdminAnnouncementRecord | null;
        maintenance: { enabled: boolean; message: string };
      }
    >(`/api/admin/feedback?${qs.toString()}`);
  },

  updateFeedbackStatus(id: string, status: 'new' | 'done') {
    return adminRequest<{ ok: boolean; item: FeedbackAdminItem }>(
      `/api/admin/feedback/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    );
  },

  deleteFeedback(id: string) {
    return adminRequest<{ ok: boolean }>(`/api/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  updateAnnouncement(payload: {
    message: string;
    startsAt?: string | null;
    endsAt?: string | null;
    clear?: boolean;
  }) {
    return adminRequest<{
      ok: boolean;
      announcement: AdminAnnouncementRecord | null;
      activeAnnouncement: AdminAnnouncementRecord | null;
    }>('/api/admin/announcement', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateMaintenance(payload: { enabled: boolean; message?: string }) {
    return adminRequest<{ ok: boolean; maintenance: { enabled: boolean; message: string } }>(
      '/api/admin/maintenance',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  fetchJams(page = 1) {
    return adminRequest<PaginatedResponse<MaskedJamRoomItem>>(`/api/admin/jams?page=${page}`);
  },

  closeJam(roomId: string) {
    return adminRequest<{ ok: boolean }>(`/api/admin/jam/${encodeURIComponent(roomId)}/close`, {
      method: 'POST',
    });
  },

  kickJamMember(roomId: string, userId: string) {
    return adminRequest<{ ok: boolean }>(`/api/admin/jam/${encodeURIComponent(roomId)}/kick`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  fetchHealth() {
    return adminRequest<AdminHealthPayload>('/api/admin/health');
  },

  testAllServices() {
    return adminRequest<{ ok: boolean; services: ServiceProbeResult[] }>(
      '/api/admin/health/test-all',
      { method: 'POST' }
    );
  },

  fetchAuditLogs(page = 1) {
    return adminRequest<PaginatedResponse<AdminAuditLog>>(`/api/admin/audit-logs?page=${page}`);
  },

  async downloadCsv(kind: 'users' | 'stats'): Promise<void> {
    const endpoint =
      kind === 'users' ? '/api/admin/export/users.csv' : '/api/admin/export/stats.csv';
    const headers = new Headers({ 'X-Requested-With': 'AURIX-App' });
    const saved = loadEmbeddedSessionToken();
    if (saved?.token) {
      headers.set('Authorization', `Bearer ${saved.token}`);
    }
    const res = await fetch(endpoint, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
    });
    if (!res.ok) {
      throw new AdminApiError('Unable to export CSV right now.', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = kind === 'users' ? 'aurix-users.csv' : 'aurix-daily-stats.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
