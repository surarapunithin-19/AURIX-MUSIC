import type { JamFloatingReaction, JamRoom, Track } from '../types/aurix';
import { computeExpectedJamPosition, shouldCorrectJamDrift } from '../utils/audioSync';
import { resolveJamWebSocketUrl } from '../utils/endpoints';
import { audioPlayerService } from './audioPlayerService';
import { getAuthToken } from './api';

export type JamConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface JamSyncSnapshot {
  status: JamConnectionStatus;
  room: JamRoom | null;
  clockOffsetMs: number;
  lastError: string | null;
}

type JamListener = (snap: JamSyncSnapshot) => void;
type JamReactionListener = (reaction: JamFloatingReaction) => void;

/**
 * UI-independent WebSocket client for AURIX JAM synchronized rooms.
 * Maintains server clock offset, auto-reconnection, live floating reactions,
 * and threshold-based drift correction against the shared AudioPlayerService.
 */
class JamSyncService {
  private ws: WebSocket | null = null;
  private listeners = new Set<JamListener>();
  private reactionListeners = new Set<JamReactionListener>();
  private reconnectTimer: number | null = null;
  private driftTimer: number | null = null;
  private pingTimer: number | null = null;

  private activeJoinParams: {
    roomId: string;
    roomCode?: string;
    userId: string;
    displayName: string;
    username: string;
    avatarUrl: string;
  } | null = null;

  private trackLookup: (trackId: string) => Track | undefined = () => undefined;

  private state: JamSyncSnapshot = {
    status: 'disconnected',
    room: null,
    clockOffsetMs: 0,
    lastError: null,
  };

  private emit(): void {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  private emitReaction(reaction: JamFloatingReaction): void {
    for (const fn of this.reactionListeners) {
      fn(reaction);
    }
  }

  private patch(next: Partial<JamSyncSnapshot>): void {
    this.state = { ...this.state, ...next };
    this.emit();
  }

  public setTrackLookup(fn: (trackId: string) => Track | undefined): void {
    this.trackLookup = fn;
  }

  public subscribe(fn: JamListener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public subscribeReactions(fn: JamReactionListener): () => void {
    this.reactionListeners.add(fn);
    return () => {
      this.reactionListeners.delete(fn);
    };
  }

  public getSnapshot(): JamSyncSnapshot {
    return this.state;
  }

  public connectToRoom(params: {
    roomId: string;
    roomCode?: string;
    userId: string;
    displayName: string;
    username: string;
    avatarUrl: string;
  }): void {
    this.activeJoinParams = params;
    this.openSocket();
  }

  private resolveRoomTrack(room: JamRoom, trackId: string | null): Track | undefined {
    if (!trackId) return undefined;
    const fromStore = this.trackLookup(trackId);
    if (fromStore) return fromStore;
    if (room.activeTrack && room.activeTrack.id === trackId) return room.activeTrack;
    const fromQueue = room.queue.find((q) => q.trackId === trackId)?.track;
    return fromQueue;
  }

  private openSocket(): void {
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
    }

    if (!this.activeJoinParams) return;

    const wsUrl = resolveJamWebSocketUrl(window.location, import.meta.env.VITE_API_BASE_URL);
    this.patch({
      status: this.state.room ? 'reconnecting' : 'connecting',
      lastError: null,
    });

    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      this.patch({ status: 'connected', lastError: null });
      const token = getAuthToken();
      if (token) {
        this.send({ type: 'jam:auth', token });
      }
      if (this.activeJoinParams) {
        this.send({
          type: 'jam:join',
          ...this.activeJoinParams,
          ...(token ? { token } : {}),
        });
      }
      this.send({ type: 'jam:ping', clientTimeMs: Date.now() });

      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'jam:ping', clientTimeMs: Date.now() });
      }, 15000);

      this.driftTimer = window.setInterval(() => {
        this.applyDriftCorrection();
      }, 2000);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        const type = String(msg.type || '');

        if (type === 'jam:pong') {
          const clientTimeMs = Number(msg.clientTimeMs || Date.now());
          const serverTimeMs = Number(msg.serverTimeMs || Date.now());
          const rtt = Math.max(0, Date.now() - clientTimeMs);
          const estimatedServerNow = serverTimeMs + rtt / 2;
          this.patch({ clockOffsetMs: estimatedServerNow - Date.now() });
          return;
        }

        if (type === 'jam:state' && msg.room) {
          const room = msg.room as JamRoom;
          const serverTimeMs = Number(msg.serverTimeMs || room.playback.serverTimeMs || Date.now());
          const offset = serverTimeMs - Date.now();
          this.patch({ room, clockOffsetMs: offset, lastError: null });
          this.syncAudioWithRoom(room, offset);
          return;
        }

        if (type === 'jam:reaction' && msg.reaction) {
          this.emitReaction(msg.reaction as JamFloatingReaction);
          return;
        }

        if (type === 'jam:ended') {
          audioPlayerService.pause();
          this.activeJoinParams = null;
          this.patch({
            room: null,
            status: 'disconnected',
            lastError:
              typeof msg.reason === 'string' && msg.reason.trim()
                ? msg.reason
                : 'The host ended this Jam Room.',
          });
          this.clearTimers();
          return;
        }

        if (type === 'jam:error') {
          const errText = String(msg.error || 'Jam Room error');
          if (/sign in|not authorized|removed from this jam|invite code/i.test(errText)) {
            this.activeJoinParams = null;
            this.clearTimers();
            this.patch({ room: null, status: 'disconnected', lastError: errText });
            return;
          }
          this.patch({ lastError: errText });
        }
      } catch {
        // Ignore malformed packets
      }
    };

    socket.onclose = () => {
      this.clearTimers();
      if (this.activeJoinParams) {
        this.patch({ status: 'reconnecting' });
        this.reconnectTimer = window.setTimeout(() => {
          this.openSocket();
        }, 2500);
      } else {
        this.patch({ status: 'disconnected' });
      }
    };

    socket.onerror = () => {
      this.patch({ lastError: 'Connection interrupted. Reconnecting…' });
    };
  }

  private syncAudioWithRoom(room: JamRoom, offsetMs: number): void {
    const trackId = room.playback.currentTrackId;
    if (!trackId) return;
    const track = this.resolveRoomTrack(room, trackId);
    if (!track) return;

    const expected = computeExpectedJamPosition(
      room.playback,
      Date.now(),
      offsetMs,
      track.durationSeconds
    );
    const snap = audioPlayerService.getSnapshot();
    const trackChanged = snap.currentTrack?.id !== track.id;

    if (room.playback.isPlaying) {
      if (trackChanged || !snap.isPlaying) {
        void audioPlayerService.loadAndPlay(track, expected);
      } else if (shouldCorrectJamDrift(snap.currentTime, expected, 0.85)) {
        audioPlayerService.seek(expected);
      }
    } else {
      if (trackChanged) {
        void audioPlayerService.loadPaused(track, expected);
      } else {
        if (snap.isPlaying) audioPlayerService.pause();
        if (shouldCorrectJamDrift(snap.currentTime, expected, 0.85)) {
          audioPlayerService.seek(expected);
        }
      }
    }
  }

  private applyDriftCorrection(): void {
    const room = this.state.room;
    if (!room || !room.playback.isPlaying || !room.playback.currentTrackId) return;
    const track = this.resolveRoomTrack(room, room.playback.currentTrackId);
    if (!track) return;
    const snap = audioPlayerService.getSnapshot();
    if (snap.currentTrack?.id !== track.id || !snap.isPlaying) return;

    const expected = computeExpectedJamPosition(
      room.playback,
      Date.now(),
      this.state.clockOffsetMs,
      track.durationSeconds
    );
    if (shouldCorrectJamDrift(snap.currentTime, expected, 0.85)) {
      audioPlayerService.seek(expected);
    }
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public leaveRoom(): void {
    this.send({ type: 'jam:leave' });
    this.activeJoinParams = null;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.patch({ room: null, status: 'disconnected', lastError: null });
  }

  public endRoom(): void {
    this.send({ type: 'jam:end' });
    this.activeJoinParams = null;
    this.clearTimers();
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.driftTimer !== null) {
      window.clearInterval(this.driftTimer);
      this.driftTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}

export const jamSyncService = new JamSyncService();
