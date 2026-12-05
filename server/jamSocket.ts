import crypto from 'crypto';
import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import type { JamRoom } from '../src/types/aurix.ts';
import { computeExpectedJamPosition, reorderList } from '../src/utils/audioSync.ts';
import { aurixDb } from './store.ts';

interface ClientMeta {
  ws: WebSocket;
  roomId: string | null;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  lastMessageAt: number;
  lastMessageText: string;
  chatTimestamps: number[];
  actionTimestamps: number[];
}

const clients = new Set<ClientMeta>();

function withServerTime(room: JamRoom): JamRoom {
  return {
    ...room,
    playback: {
      ...room.playback,
      serverTimeMs: Date.now(),
    },
  };
}

export function broadcastRoomState(roomId: string): void {
  const room = aurixDb.state.jamRooms.find((r) => r.id === roomId);
  const payload = room
    ? JSON.stringify({ type: 'jam:state', room: withServerTime(room), serverTimeMs: Date.now() })
    : JSON.stringify({ type: 'jam:ended', roomId, serverTimeMs: Date.now() });

  for (const client of clients) {
    if (client.roomId === roomId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function canControlPlayback(room: JamRoom, userId: string): boolean {
  return room.hostId === userId || room.allowParticipantControls;
}

export function attachJamWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const rawUrl = req.url || '/';
      const queryIdx = rawUrl.indexOf('?');
      const pathname = queryIdx >= 0 ? rawUrl.slice(0, queryIdx) : rawUrl;
      if (pathname !== '/ws/jam') return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const meta: ClientMeta = {
      ws,
      roomId: null,
      userId: `guest-${crypto.randomUUID().slice(0, 6)}`,
      displayName: 'Listener',
      username: 'listener',
      avatarUrl: '/src/assets/images/album_nocturne_glass_1796450253769.jpg',
      lastMessageAt: 0,
      lastMessageText: '',
      chatTimestamps: [],
      actionTimestamps: [],
    };
    clients.add(meta);

    ws.send(JSON.stringify({ type: 'jam:connected', serverTimeMs: Date.now() }));

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(String(rawData)) as Record<string, unknown>;
        const type = String(msg.type || '');
        const packetNowMs = Date.now();
        if (type !== 'jam:ping') {
          meta.actionTimestamps = meta.actionTimestamps.filter((ts) => packetNowMs - ts < 10_000);
          if (meta.actionTimestamps.length >= 30) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Too many Jam actions in a short time. Please pause briefly.',
              })
            );
            return;
          }
          meta.actionTimestamps.push(packetNowMs);
        }

        if (type === 'jam:ping') {
          ws.send(
            JSON.stringify({
              type: 'jam:pong',
              clientTimeMs: Number(msg.clientTimeMs || Date.now()),
              serverTimeMs: Date.now(),
            })
          );
          return;
        }

        if (type === 'jam:join') {
          const roomId = String(msg.roomId || '');
          const room = aurixDb.state.jamRooms.find((r) => r.id === roomId && r.isActive);
          if (!room) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Jam Room not found or ended.' }));
            return;
          }

          meta.roomId = room.id;
          if (typeof msg.userId === 'string' && msg.userId.trim()) meta.userId = msg.userId.trim();
          if (typeof msg.displayName === 'string' && msg.displayName.trim())
            meta.displayName = msg.displayName.trim().slice(0, 48);
          if (typeof msg.username === 'string' && msg.username.trim())
            meta.username = msg.username.trim().slice(0, 32);
          if (typeof msg.avatarUrl === 'string' && msg.avatarUrl.startsWith('/'))
            meta.avatarUrl = msg.avatarUrl;

          const exists = room.participants.some((p) => p.userId === meta.userId);
          if (!exists) {
            room.participants.push({
              userId: meta.userId,
              displayName: meta.displayName,
              username: meta.username,
              avatarUrl: meta.avatarUrl,
              isHost: room.hostId === meta.userId,
              joinedAt: new Date().toISOString(),
            });
            aurixDb.save();
          }

          broadcastRoomState(room.id);
          return;
        }

        if (!meta.roomId) return;
        const room = aurixDb.state.jamRooms.find((r) => r.id === meta.roomId && r.isActive);
        if (!room) {
          ws.send(JSON.stringify({ type: 'jam:ended', roomId: meta.roomId }));
          return;
        }

        const nowMs = Date.now();
        const currentTrack = aurixDb.state.tracks.find((t) => t.id === room.playback.currentTrackId);

        if (type === 'jam:play') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Only the host can control playback in this room.',
              })
            );
            return;
          }
          const trackId =
            typeof msg.trackId === 'string' && msg.trackId
              ? msg.trackId
              : room.playback.currentTrackId;
          const verifiedTrack = aurixDb.state.tracks.find(
            (t) => t.id === trackId && t.approvalStatus === 'approved'
          );
          if (!verifiedTrack) return;

          const pos =
            typeof msg.positionSeconds === 'number' && Number.isFinite(msg.positionSeconds)
              ? Math.max(0, Math.min(msg.positionSeconds, verifiedTrack.durationSeconds))
              : trackId === room.playback.currentTrackId
                ? computeExpectedJamPosition(room.playback, nowMs, 0, verifiedTrack.durationSeconds)
                : 0;

          room.playback = {
            currentTrackId: verifiedTrack.id,
            isPlaying: true,
            positionSeconds: pos,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:pause') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          const currentPos = computeExpectedJamPosition(
            room.playback,
            nowMs,
            0,
            currentTrack?.durationSeconds
          );
          room.playback = {
            ...room.playback,
            isPlaying: false,
            positionSeconds: currentPos,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:seek') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          const targetSec = Number(msg.positionSeconds ?? 0);
          if (!Number.isFinite(targetSec)) return;
          const clamped = Math.max(
            0,
            currentTrack ? Math.min(targetSec, currentTrack.durationSeconds) : targetSec
          );
          room.playback = {
            ...room.playback,
            positionSeconds: clamped,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:next') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          if (room.queue.length > 0) {
            // Sort by votes descending so highest-voted upcoming track plays next
            room.queue.sort((a, b) => b.voterIds.length - a.voterIds.length);
            const nextItem = room.queue.shift()!;
            room.playback = {
              currentTrackId: nextItem.trackId,
              isPlaying: true,
              positionSeconds: 0,
              startedAtMs: nowMs,
              serverTimeMs: nowMs,
            };
            aurixDb.save();
            broadcastRoomState(room.id);
          }
          return;
        }

        if (type === 'jam:queue-add') {
          const trackId = String(msg.trackId || '');
          const track = aurixDb.state.tracks.find(
            (t) => t.id === trackId && t.approvalStatus === 'approved' && Boolean(t.audioUrl)
          );
          if (!track) return;
          room.queue.push({
            id: `jq-${crypto.randomUUID().slice(0, 8)}`,
            trackId: track.id,
            addedByUserId: meta.userId,
            addedByName: meta.displayName,
            voterIds: [meta.userId],
            addedAt: new Date().toISOString(),
          });
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-remove') {
          const itemId = String(msg.itemId || '');
          const item = room.queue.find((q) => q.id === itemId);
          if (!item) return;
          if (room.hostId !== meta.userId && item.addedByUserId !== meta.userId) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Insufficient permission to remove item.' }));
            return;
          }
          room.queue = room.queue.filter((q) => q.id !== itemId);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-reorder') {
          if (!canControlPlayback(room, meta.userId)) return;
          const fromIdx = Number(msg.fromIndex);
          const toIdx = Number(msg.toIndex);
          room.queue = reorderList(room.queue, fromIdx, toIdx);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-vote') {
          const itemId = String(msg.itemId || '');
          const item = room.queue.find((q) => q.id === itemId);
          if (!item) return;
          if (item.voterIds.includes(meta.userId)) {
            item.voterIds = item.voterIds.filter((id) => id !== meta.userId);
          } else {
            item.voterIds.push(meta.userId);
          }
          room.queue.sort((a, b) => b.voterIds.length - a.voterIds.length);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:toggle-controls') {
          if (room.hostId !== meta.userId) return;
          room.allowParticipantControls = Boolean(msg.allow);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:remove-participant') {
          if (room.hostId !== meta.userId) return;
          const targetUserId = String(msg.targetUserId || '');
          if (targetUserId === room.hostId) return;
          room.participants = room.participants.filter((p) => p.userId !== targetUserId);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:chat') {
          const content = String(msg.content || '').trim().slice(0, 320);
          const reaction = typeof msg.reaction === 'string' ? msg.reaction.slice(0, 8) : undefined;
          const sharedTrackId =
            typeof msg.sharedTrackId === 'string' &&
            aurixDb.state.tracks.some((t) => t.id === msg.sharedTrackId)
              ? msg.sharedTrackId
              : undefined;

          if (!content && !reaction && !sharedTrackId) return;

          // Basic spam & burst guard
          if (nowMs - meta.lastMessageAt < 600) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Slow down a moment before sending another message.' }));
            return;
          }
          meta.chatTimestamps = meta.chatTimestamps.filter((ts) => nowMs - ts < 15_000);
          if (meta.chatTimestamps.length >= 8) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'You are sending messages too quickly. Wait a few seconds and try again.',
              })
            );
            return;
          }
          if (content && content === meta.lastMessageText && nowMs - meta.lastMessageAt < 4000) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Duplicate message ignored.' }));
            return;
          }
          meta.lastMessageAt = nowMs;
          meta.lastMessageText = content;
          meta.chatTimestamps.push(nowMs);

          room.messages.push({
            id: `jm-${crypto.randomUUID().slice(0, 8)}`,
            roomId: room.id,
            userId: meta.userId,
            userName: meta.displayName,
            content: content || (reaction ? `Reacted ${reaction}` : 'Shared a track'),
            reaction,
            sharedTrackId,
            createdAt: new Date().toISOString(),
          });
          if (room.messages.length > 120) {
            room.messages = room.messages.slice(-120);
          }
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:leave') {
          room.participants = room.participants.filter((p) => p.userId !== meta.userId);
          const oldRoom = meta.roomId;
          meta.roomId = null;
          aurixDb.save();
          broadcastRoomState(oldRoom);
          return;
        }

        if (type === 'jam:end') {
          if (room.hostId !== meta.userId) return;
          room.isActive = false;
          aurixDb.save();
          for (const client of clients) {
            if (client.roomId === room.id && client.ws.readyState === WebSocket.OPEN) {
              client.ws.send(JSON.stringify({ type: 'jam:ended', roomId: room.id }));
              client.roomId = null;
            }
          }
          return;
        }
      } catch (err) {
        console.error('Jam WebSocket message error:', err);
      }
    });

    ws.on('close', () => {
      const oldRoom = meta.roomId;
      clients.delete(meta);
      if (oldRoom) {
        const room = aurixDb.state.jamRooms.find((r) => r.id === oldRoom);
        if (room && meta.userId.startsWith('guest-')) {
          room.participants = room.participants.filter((p) => p.userId !== meta.userId);
          aurixDb.save();
          broadcastRoomState(oldRoom);
        }
      }
    });
  });

  return wss;
}
