/* AURIX Web Push Service Worker Handler (imported by Workbox SW & standalone fallback) */

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {
    title: 'AURIX',
    body: 'New activity waiting in AURIX.',
    url: '/',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'aurix-notification',
  };
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      payload = {
        ...payload,
        title: typeof parsed.title === 'string' ? parsed.title : payload.title,
        body: typeof parsed.body === 'string' ? parsed.body : payload.body,
        url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
        tag: typeof parsed.tag === 'string' ? parsed.tag : payload.tag,
        icon: typeof parsed.icon === 'string' ? parsed.icon : payload.icon,
        badge: typeof parsed.badge === 'string' ? parsed.badge : payload.badge,
      };
    }
  } catch {
    const text = event.data.text();
    if (text) payload.body = text;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath =
    (event.notification &&
      event.notification.data &&
      typeof event.notification.data.url === 'string' &&
      event.notification.data.url.startsWith('/'))
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const targetUrl = new URL(targetPath, self.location.origin).href;
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'AURIX_CLEAR_USER_CACHE') return;
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((name) => !name.startsWith('workbox-precache'))
          .map((name) => caches.delete(name))
      )
    )
  );
});

