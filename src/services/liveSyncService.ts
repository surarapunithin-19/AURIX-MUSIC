import type { FriendActivityItem, Playlist, Track } from '../types/aurix';
import { resolveJamWebSocketUrl } from '../utils/endpoints';
import { aurixApi, getAuthToken } from './api';

type ActivityListener = (items: FriendActivityItem[]) => void;
type PlaylistSyncListener = (playlist: Playlist) => void;

/**
 * Lightweight live sync service over the existing AURIX `/ws/jam` WebSocket
 * for Friends Activity presence updates and Collaborative Playlist sync,
 * with automatic 30-second HTTP polling fallback for Friends Activity.
 */
class LiveSyncService {
  private ws: WebSocket | null = null;
  private userId: string | null = null;
  private subscribedPlaylistIds = new Set<string>();
  private activityListeners = new Set<ActivityListener>();
  private playlistListeners = new Set<PlaylistSyncListener>();
  private reconnectTimer: number | null = null;
  private pollTimer: number | null = null;
  private lastPresencePayload: {
    trackId: string | null;
    isPlaying: boolean;
    track: Track | null;
  } | null = null;

  public connect(userId: string): void {
    if (!userId) return;
    if (this.userId === userId && this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    this.userId = userId;
    this.openSocket();
    this.startPollingFallback();
  }

  public disconnect(): void {
    this.userId = null;
    this.subscribedPlaylistIds.clear();
    this.lastPresencePayload = null;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  public onFriendsActivity(fn: ActivityListener): () => void {
    this.activityListeners.add(fn);
    return () => {
      this.activityListeners.delete(fn);
    };
  }

  public onPlaylistSync(fn: PlaylistSyncListener): () => void {
    this.playlistListeners.add(fn);
    return () => {
      this.playlistListeners.delete(fn);
    };
  }

  public subscribePlaylist(playlistId: string): void {
    if (!playlistId) return;
    this.subscribedPlaylistIds.add(playlistId);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const token = getAuthToken();
      this.ws.send(
        JSON.stringify({
          type: 'playlist:subscribe',
          playlistId,
          userId: this.userId ?? undefined,
          ...(token ? { token } : {}),
        })
      );
    }
  }

  public unsubscribePlaylist(playlistId: string): void {
    this.subscribedPlaylistIds.delete(playlistId);
  }

  public publishPresence(params: {
    trackId: string | null;
    isPlaying: boolean;
    track?: Track | null;
  }): void {
    if (!this.userId) return;
    this.lastPresencePayload = {
      trackId: params.trackId,
      isPlaying: params.isPlaying,
      track: params.track ?? null,
    };

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const token = getAuthToken();
      this.ws.send(
        JSON.stringify({
          type: 'presence:update',
          userId: this.userId,
          trackId: params.trackId,
          isPlaying: params.isPlaying,
          track: params.track ?? undefined,
          ...(token ? { token } : {}),
        })
      );
      return;
    }

    // Fallback to HTTP endpoint if WebSocket isn't ready yet
    void aurixApi
      .updatePresence({
        trackId: params.trackId,
        isPlaying: params.isPlaying,
        trackSnapshot: params.track
          ? {
              id: params.track.id,
              title: params.track.title,
              artistName: params.track.artistName,
              albumTitle: params.track.albumTitle,
              coverUrl: params.track.coverUrl,
              durationSeconds: params.track.durationSeconds,
              youtubeVideoId: params.track.youtubeVideoId,
              audioUrl: params.track.audioUrl,
            }
          : null,
      })
      .catch(() => {});
  }

  public async pollFriendsActivityNow(): Promise<FriendActivityItem[] | null> {
    if (!this.userId) return null;
    try {
      const res = await aurixApi.fetchFriendsActivity();
      this.emitActivity(res.items);
      return res.items;
    } catch {
      return null;
    }
  }

  private emitActivity(items: FriendActivityItem[]): void {
    for (const fn of this.activityListeners) {
      fn(items);
    }
  }

  private emitPlaylistSync(playlist: Playlist): void {
    for (const fn of this.playlistListeners) {
      fn(playlist);
    }
  }

  private openSocket(): void {
    if (typeof window === 'undefined' || !this.userId) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }

    const wsUrl = resolveJamWebSocketUrl(window.location, import.meta.env.VITE_API_BASE_URL);
    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      if (!this.userId) return;
      const token = getAuthToken();
      if (token) {
        socket.send(JSON.stringify({ type: 'jam:auth', token }));
      }
      socket.send(
        JSON.stringify({
          type: 'presence:subscribe',
          userId: this.userId,
          ...(token ? { token } : {}),
        })
      );
      for (const plId of this.subscribedPlaylistIds) {
        socket.send(
          JSON.stringify({
            type: 'playlist:subscribe',
            playlistId: plId,
            userId: this.userId,
            ...(token ? { token } : {}),
          })
        );
      }
      if (this.lastPresencePayload) {
        socket.send(
          JSON.stringify({
            type: 'presence:update',
            userId: this.userId,
            trackId: this.lastPresencePayload.trackId,
            isPlaying: this.lastPresencePayload.isPlaying,
            track: this.lastPresencePayload.track ?? undefined,
            ...(token ? { token } : {}),
          })
        );
      }
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        const type = String(msg.type || '');
        if (type === 'friends:activity' && Array.isArray(msg.items)) {
          this.emitActivity(msg.items as FriendActivityItem[]);
          return;
        }
        if (type === 'playlist:sync' && msg.playlist && typeof msg.playlist === 'object') {
          this.emitPlaylistSync(msg.playlist as Playlist);
        }
      } catch {
        // Ignore malformed packets
      }
    };

    socket.onclose = () => {
      if (this.userId) {
        this.reconnectTimer = window.setTimeout(() => {
          this.openSocket();
        }, 5000);
      }
    };

    socket.onerror = () => {
      // Polling fallback covers any temporary WebSocket interruption
    };
  }

  private startPollingFallback(): void {
    if (typeof window === 'undefined') return;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
    }
    void this.pollFriendsActivityNow();
    this.pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void this.pollFriendsActivityNow();
    }, 30_000);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

export const liveSyncService = new LiveSyncService();
