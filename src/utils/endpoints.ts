/**
 * Resolves REST API and Jam WebSocket URLs cleanly for both single-service
 * full-stack hosting (same-origin relative paths) and split frontend/backend
 * hosting via optional VITE_API_BASE_URL.
 */

export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function resolveApiUrl(apiPath: string, apiBaseUrl?: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = normalizeApiBaseUrl(apiBaseUrl);
  if (!base) {
    return normalizedPath;
  }
  return `${base}${normalizedPath}`;
}

export function resolveJamWebSocketUrl(
  locationLike: { protocol: string; host: string },
  apiBaseUrl?: string
): string {
  const base = normalizeApiBaseUrl(apiBaseUrl);
  if (base) {
    try {
      const parsed = new URL(base);
      const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProtocol}//${parsed.host}/ws/jam`;
    } catch {
      // Fall back to same-origin when VITE_API_BASE_URL is not an absolute URL
    }
  }
  const protocol = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${locationLike.host}/ws/jam`;
}
