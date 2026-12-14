import { WebSocket } from 'ws';
import type { ChildRulesPayload, DeviceRoom } from '../types.ts';

const rooms = new Map<string, DeviceRoom>();
const codeToChildId = new Map<string, string>();

const DEFAULT_RULES: ChildRulesPayload = {
  isLocked: false,
  lockMessage: 'Waktunya istirahat sejenak.',
  dailyLimitMinutes: 120,
  downtimeEnabled: false,
  downtimeStart: '21:00',
  downtimeEnd: '06:30',
  blockedDomains: [],
  blockedCategories: [],
  geofences: [],
};

export function sendJson(ws: WebSocket | null, data: unknown): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

export function broadcastToParents(
  room: DeviceRoom,
  data: unknown,
  queueIfOffline = false
): void {
  if (room.parentSockets.size === 0) {
    if (queueIfOffline && room.pendingForParent.length < 100) {
      room.pendingForParent.push({
        eventType: (data as { type?: string }).type || 'event',
        payload: data,
      });
    }
    return;
  }
  for (const sock of room.parentSockets) {
    sendJson(sock, data);
  }
}

export function broadcastPresence(room: DeviceRoom): void {
  const childOnline = Boolean(
    room.childSocket && room.childSocket.readyState === WebSocket.OPEN
  );
  const parentOnline = room.parentSockets.size > 0;
  const payload = {
    type: 'presence:update',
    childId: room.childId,
    childOnline,
    parentOnline,
    paired: room.paired,
    childLastSeen: room.childLastSeen,
  };
  broadcastToParents(room, payload, false);
  sendJson(room.childSocket, payload);
}

export function getRoom(childId: string): DeviceRoom | undefined {
  return rooms.get(childId);
}

export function getRoomByPairingCode(code: string): DeviceRoom | undefined {
  const childId = codeToChildId.get(code);
  return childId ? rooms.get(childId) : undefined;
}

export function getActiveRoomCount(): number {
  return rooms.size;
}

export function registerOrSyncRoom(input: {
  childId: string;
  parentId: string;
  childName?: string;
  pairingCode: string;
  paired?: boolean;
  rules?: ChildRulesPayload;
}): DeviceRoom {
  const existing = rooms.get(input.childId);
  if (existing && existing.pairingCode !== input.pairingCode) {
    codeToChildId.delete(existing.pairingCode);
  }

  const room: DeviceRoom = existing
    ? {
        ...existing,
        parentId: input.parentId,
        childName: input.childName || existing.childName,
        pairingCode: input.pairingCode,
        paired: typeof input.paired === 'boolean' ? input.paired : existing.paired,
        rules: input.rules || existing.rules,
        updatedAt: Date.now(),
      }
    : {
        childId: input.childId,
        parentId: input.parentId,
        childName: input.childName || 'Perangkat Anak',
        pairingCode: input.pairingCode,
        paired: Boolean(input.paired),
        rules: input.rules || { ...DEFAULT_RULES },
        latestTelemetry: null,
        parentSockets: new Set(),
        childSocket: null,
        childLastSeen: null,
        pendingForParent: [],
        updatedAt: Date.now(),
      };

  rooms.set(input.childId, room);
  codeToChildId.set(input.pairingCode, input.childId);

  sendJson(room.childSocket, {
    type: 'rules:sync',
    childId: room.childId,
    rules: room.rules,
  });

  return room;
}

export function deleteRoom(childId: string): boolean {
  const room = rooms.get(childId);
  if (!room) return false;

  if (room.pairingCode) {
    codeToChildId.delete(room.pairingCode);
  }

  if (room.childSocket && room.childSocket.readyState === WebSocket.OPEN) {
    sendJson(room.childSocket, {
      type: 'device:deleted',
      childId: room.childId,
    });
    room.childSocket.close(4002, 'Device deleted by parent');
  }

  for (const sock of room.parentSockets) {
    sendJson(sock, {
      type: 'device:deleted',
      childId: room.childId,
    });
  }

  rooms.delete(childId);
  return true;
}

