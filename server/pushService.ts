import crypto from 'crypto';
import * as webpushNamespace from 'web-push';
import { z } from 'zod';

const webpush = (
  (webpushNamespace as unknown as { default?: typeof webpushNamespace }).default ??
  webpushNamespace
) as typeof webpushNamespace;
import type {
  PushDeliveryLogEntry,
  StoredPushSubscription,
  UserPreferences,
} from '../src/types/aurix.ts';

export const MAX_PUSH_PER_HOUR_PER_USER = 5;

export type PushCategory =
  | 'jam_started'
  | 'jam_invite'
  | 'playlist_invite'
  | 'friend_request'
  | 'artist_release';

export const pushSubscriptionInputSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url()
    .max(1200)
    .refine((val) => {
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        if (
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host.startsWith('10.') ||
          host.startsWith('192.168.') ||
          host.startsWith('169.254.') ||
          host.endsWith('.local')
        ) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    }, 'Push subscription endpoint must be a valid public HTTPS URL.'),
  keys: z.object({
    p256dh: z.string().trim().min(16).max(256),
    auth: z.string().trim().min(8).max(128),
  }),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
});

export interface VapidConfigStatus {
  configured: boolean;
  publicKey: string | null;
  subject: string;
}

let vapidInitializedKey: string | null = null;

export function getVapidConfig(): VapidConfigStatus {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@aurix.app';

  if (!publicKey || !privateKey) {
    return { configured: false, publicKey: null, subject };
  }

  const cacheKey = `${subject}:${publicKey}`;
  if (vapidInitializedKey !== cacheKey) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      vapidInitializedKey = cacheKey;
    } catch {
      return { configured: false, publicKey: null, subject };
    }
  }

  return { configured: true, publicKey, subject };
}

function parseMinutesOfDay(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Checks whether `now` falls inside the user's configured quiet hours window.
 * Properly handles overnight ranges like 23:00 -> 07:00 as well as daytime ranges.
 */
export function isWithinQuietHours(prefs: UserPreferences, now = new Date()): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const start = parseMinutesOfDay(prefs.quietHoursStart ?? '23:00');
  const end = parseMinutesOfDay(prefs.quietHoursEnd ?? '07:00');
  if (start === null || end === null || start === end) return false;

  const current = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight wrap (e.g. 23:00 -> 07:00)
  return current >= start || current < end;
}

export function isPushCategoryEnabled(prefs: UserPreferences, category: PushCategory): boolean {
  if (prefs.pushEnabled === false) return false;
  switch (category) {
    case 'friend_request':
      return prefs.notifyFriendRequests !== false;
    case 'jam_invite':
      return prefs.notifyJamInvites !== false;
    case 'jam_started':
      return prefs.notifyJamStarted !== false;
    case 'playlist_invite':
      return prefs.notifyPlaylistInvite !== false;
    case 'artist_release':
      return prefs.notifyArtistReleases !== false;
    default:
      return false;
  }
}

export function countRecentUserPushDeliveries(
  logs: PushDeliveryLogEntry[],
  userId: string,
  nowMs = Date.now(),
  windowMs = 60 * 60 * 1000
): number {
  const cutoff = nowMs - windowMs;
  let count = 0;
  for (const entry of logs) {
    if (entry.userId !== userId) continue;
    const ts = Date.parse(entry.sentAt);
    if (Number.isFinite(ts) && ts >= cutoff) {
      count += 1;
    }
  }
  return count;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  category: PushCategory;
  tag?: string;
}

export interface PushDispatchDeps {
  subscriptions: StoredPushSubscription[];
  deliveryLog: PushDeliveryLogEntry[];
  removeSubscriptionByEndpoint: (endpoint: string) => void;
  recordDelivery: (entry: PushDeliveryLogEntry) => void;
  sender?: (
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    payloadJson: string
  ) => Promise<void>;
  now?: Date;
}

export interface PushDispatchResult {
  sent: number;
  skippedReason?:
    | 'not_configured'
    | 'category_disabled'
    | 'quiet_hours'
    | 'rate_limited'
    | 'no_subscriptions';
  expiredRemoved: string[];
}

export async function dispatchPushToUser(
  params: {
    userId: string;
    preferences: UserPreferences;
    payload: PushNotificationPayload;
  },
  deps: PushDispatchDeps
): Promise<PushDispatchResult> {
  const now = deps.now ?? new Date();
  const nowMs = now.getTime();

  if (!deps.sender && !getVapidConfig().configured) {
    return { sent: 0, skippedReason: 'not_configured', expiredRemoved: [] };
  }

  if (!isPushCategoryEnabled(params.preferences, params.payload.category)) {
    return { sent: 0, skippedReason: 'category_disabled', expiredRemoved: [] };
  }

  if (isWithinQuietHours(params.preferences, now)) {
    return { sent: 0, skippedReason: 'quiet_hours', expiredRemoved: [] };
  }

  const recentCount = countRecentUserPushDeliveries(deps.deliveryLog, params.userId, nowMs);
  if (recentCount >= MAX_PUSH_PER_HOUR_PER_USER) {
    return { sent: 0, skippedReason: 'rate_limited', expiredRemoved: [] };
  }

  const userSubs = deps.subscriptions.filter((s) => s.userId === params.userId);
  if (userSubs.length === 0) {
    return { sent: 0, skippedReason: 'no_subscriptions', expiredRemoved: [] };
  }

  const safeUrl =
    params.payload.url.startsWith('/') && !params.payload.url.startsWith('//')
      ? params.payload.url
      : '/';

  const bodyJson = JSON.stringify({
    title: params.payload.title.slice(0, 100),
    body: params.payload.body.slice(0, 220),
    url: safeUrl,
    category: params.payload.category,
    tag: params.payload.tag || `aurix-${params.payload.category}`,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  });

  const sendFn =
    deps.sender ??
    (async (sub, json) => {
      await webpush.sendNotification(sub, json, { TTL: 60 * 60 });
    });

  let sent = 0;
  const expiredRemoved: string[] = [];

  for (const sub of userSubs) {
    try {
      await sendFn(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        bodyJson
      );
      sent += 1;
    } catch (err) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        deps.removeSubscriptionByEndpoint(sub.endpoint);
        expiredRemoved.push(sub.endpoint);
      }
    }
  }

  if (sent > 0) {
    deps.recordDelivery({
      id: `pdl-${crypto.randomUUID().slice(0, 8)}`,
      userId: params.userId,
      category: params.payload.category,
      sentAt: now.toISOString(),
    });
  }

  return { sent, expiredRemoved };
}
