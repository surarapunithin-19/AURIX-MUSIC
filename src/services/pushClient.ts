import { aurixApi } from './api';

export type PushSupportState =
  | 'supported'
  | 'unsupported-browser'
  | 'insecure-context'
  | 'denied';

export function getPushSupportState(): PushSupportState {
  if (typeof window === 'undefined') return 'unsupported-browser';
  if (!window.isSecureContext && window.location.hostname !== 'localhost') {
    return 'insecure-context';
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported-browser';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  return 'supported';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getOrRegisterPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) {
    await navigator.serviceWorker.ready;
    return existing;
  }
  const registered = await navigator.serviceWorker.register('/sw-push.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return registered;
}

export async function getActivePushEndpoint(): Promise<string | null> {
  if (getPushSupportState() === 'unsupported-browser') return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    return sub?.endpoint ?? null;
  } catch {
    return null;
  }
}

/**
 * Enables Web Push notifications. Must ONLY be invoked inside a user gesture (click/tap).
 */
export async function enablePushNotifications(): Promise<{
  ok: boolean;
  message: string;
  endpoint?: string;
}> {
  const support = getPushSupportState();
  if (support === 'unsupported-browser') {
    return {
      ok: false,
      message: 'Push notifications are not supported in this browser.',
    };
  }
  if (support === 'insecure-context') {
    return {
      ok: false,
      message: 'Push notifications require HTTPS (or installed PWA).',
    };
  }
  if (support === 'denied') {
    return {
      ok: false,
      message: 'Notifications are blocked in your browser settings. Allow notifications for AURIX and try again.',
    };
  }

  let vapid: { configured: boolean; publicKey: string | null };
  try {
    vapid = await aurixApi.fetchVapidPublicKey();
  } catch {
    return { ok: false, message: 'Could not reach the notification server.' };
  }

  if (!vapid.configured || !vapid.publicKey) {
    return {
      ok: false,
      message: 'Push notifications are not configured on this server yet.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message:
        permission === 'denied'
          ? 'Notification permission was denied.'
          : 'Notification permission was dismissed.',
    };
  }

  try {
    const reg = await getOrRegisterPushServiceWorker();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(vapid.publicKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, message: 'Browser returned an incomplete push subscription.' };
    }
    const deviceLabel = /iPhone|iPad|Android/i.test(navigator.userAgent)
      ? 'Mobile Device'
      : 'Desktop Browser';

    await aurixApi.subscribePush({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
      deviceLabel,
    });

    return {
      ok: true,
      message: 'Notifications enabled for this device.',
      endpoint: json.endpoint,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Could not register push notifications on this device.',
    };
  }
}

export async function disablePushNotifications(): Promise<{ ok: boolean; message: string }> {
  let endpoint: string | undefined;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        endpoint = sub.endpoint;
        await sub.unsubscribe();
      }
    }
  } catch {
    // Still clean up server-side
  }
  try {
    await aurixApi.unsubscribePush(endpoint);
  } catch {
    // Ignore network failures on unsubscribe
  }
  return { ok: true, message: 'Notifications turned off.' };
}
