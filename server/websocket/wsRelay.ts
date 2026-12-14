import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  broadcastPresence,
  broadcastToParents,
  getRoom,
  registerOrSyncRoom,
  sendJson,
} from '../services/roomManager.ts';
import type { ChildRulesPayload, ChildTelemetry, DeviceRoom } from '../types.ts';

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

const PARENT_COMMAND_TYPES = new Set([
  'command:ring',
  'command:lock',
  'command:unlock',
  'command:locate',
  'webrtc:request',
  'webrtc:signal',
]);

export function attachWebSocketRelay(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Keepalive heartbeat so stale mobile connections are detected cleanly
  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AliveWebSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (rawWs) => {
    const ws = rawWs as AliveWebSocket;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    let boundRoom: DeviceRoom | null = null;
    let boundRole: 'parent' | 'child' | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'join') {
        const role = msg.role === 'child' ? 'child' : 'parent';
        const childId = String(msg.childId || '').trim();
        if (!childId) {
          sendJson(ws, { type: 'error', message: 'ID perangkat tidak valid.' });
          return;
        }
        let room = getRoom(childId);
        const rawCode = String(msg.pairingCode || '').trim();
        const validCode = /^\d{6}$/.test(rawCode) ? rawCode : null;
        const incomingRules =
          msg.rules && typeof msg.rules === 'object'
            ? (msg.rules as ChildRulesPayload)
            : undefined;

        if (!room && role === 'child') {
          room = registerOrSyncRoom({
            childId,
            parentId: String(msg.parentId || 'pending'),
            childName: String(msg.childName || 'Perangkat Anak').slice(0, 60),
            pairingCode: validCode || '000000',
            paired: true,
          });
        } else if (role === 'parent' && msg.parentId && validCode) {
          room = registerOrSyncRoom({
            childId,
            parentId: String(msg.parentId),
            childName: msg.childName ? String(msg.childName).slice(0, 60) : undefined,
            pairingCode: validCode,
            paired: typeof msg.paired === 'boolean' ? msg.paired : undefined,
            rules: incomingRules,
          });
        }

        if (!room) {
          sendJson(ws, { type: 'error', message: 'Sesi perangkat belum terdaftar.' });
          return;
        }

        boundRoom = room;
        boundRole = role;

        if (role === 'parent') {
          room.parentSockets.add(ws);
          if (room.latestTelemetry) {
            sendJson(ws, {
              type: 'telemetry:update',
              childId: room.childId,
              telemetry: room.latestTelemetry,
            });
          }
          while (room.pendingForParent.length > 0) {
            const evt = room.pendingForParent.shift();
            if (evt) sendJson(ws, evt.payload);
          }
        } else {
          if (
            room.childSocket &&
            room.childSocket !== ws &&
            room.childSocket.readyState === WebSocket.OPEN
          ) {
            room.childSocket.close(4001, 'Replaced by newer child session');
          }
          room.childSocket = ws;
          room.paired = true;
          room.childLastSeen = Date.now();
          sendJson(ws, {
            type: 'rules:sync',
            childId: room.childId,
            rules: room.rules,
          });
        }

        broadcastPresence(room);
        return;
      }

      if (!boundRoom || !boundRole) return;

      if (boundRole === 'parent') {
        if (type === 'rules:sync' && msg.rules) {
          boundRoom.rules = msg.rules as ChildRulesPayload;
          boundRoom.updatedAt = Date.now();
          sendJson(boundRoom.childSocket, {
            type: 'rules:sync',
            childId: boundRoom.childId,
            rules: boundRoom.rules,
          });
        } else if (PARENT_COMMAND_TYPES.has(type)) {
          sendJson(boundRoom.childSocket, { ...msg, childId: boundRoom.childId });
        }
      } else if (boundRole === 'child') {
        boundRoom.childLastSeen = Date.now();
        boundRoom.updatedAt = Date.now();

        if (type === 'telemetry:update' && msg.telemetry) {
          boundRoom.latestTelemetry = msg.telemetry as ChildTelemetry;
          broadcastToParents(
            boundRoom,
            {
              type: 'telemetry:update',
              childId: boundRoom.childId,
              telemetry: boundRoom.latestTelemetry,
            },
            false
          );
        } else if (type === 'usage:update' || type === 'alert:event') {
          broadcastToParents(
            boundRoom,
            { ...msg, childId: boundRoom.childId },
            true
          );
        } else if (type === 'webrtc:signal' || type === 'webrtc:status') {
          broadcastToParents(
            boundRoom,
            { ...msg, childId: boundRoom.childId },
            false
          );
        }
      }
    });

    ws.on('close', () => {
      if (!boundRoom || !boundRole) return;
      if (boundRole === 'parent') {
        boundRoom.parentSockets.delete(ws);
      } else if (boundRoom.childSocket === ws) {
        boundRoom.childSocket = null;
        boundRoom.childLastSeen = Date.now();
      }
      broadcastPresence(boundRoom);
    });
  });

  return wss;
}
