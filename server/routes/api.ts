import { Router } from 'express';
import { WebSocket } from 'ws';
import {
  broadcastToParents,
  deleteRoom,
  getActiveRoomCount,
  getRoom,
  getRoomByPairingCode,
  registerOrSyncRoom,
} from '../services/roomManager.ts';
import { evaluateUrlBlock } from '../services/webFilter.ts';
import { reverseGeocodeCoordinates } from '../services/geocodeProxy.ts';
import type { ChildRulesPayload } from '../types.ts';

export function createApiRouter(): Router {
  const router = Router();

  // 1. Health check
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      activeRooms: getActiveRoomCount(),
      timestamp: Date.now(),
    });
  });

  // 2. Parent registers or syncs child device room & 6-digit pairing code
  router.post('/pairing/register', (req, res) => {
    const body = (req.body || {}) as {
      childId?: string;
      parentId?: string;
      childName?: string;
      pairingCode?: string;
      paired?: boolean;
      rules?: ChildRulesPayload;
    };

    const childId = typeof body.childId === 'string' ? body.childId.trim() : '';
    const parentId = typeof body.parentId === 'string' ? body.parentId.trim() : '';
    const pairingCode = typeof body.pairingCode === 'string' ? body.pairingCode.trim() : '';

    if (!childId || !parentId || !/^\d{6}$/.test(pairingCode)) {
      res.status(400).json({ error: 'Payload registrasi pairing tidak valid.' });
      return;
    }

    const room = registerOrSyncRoom({
      childId,
      parentId,
      childName: typeof body.childName === 'string' ? body.childName.slice(0, 60) : undefined,
      pairingCode,
      paired: body.paired,
      rules: body.rules,
    });

    res.json({
      ok: true,
      childId: room.childId,
      childOnline: Boolean(room.childSocket && room.childSocket.readyState === WebSocket.OPEN),
      latestTelemetry: room.latestTelemetry,
    });
  });

  // 3. Child verifies 6-digit pairing code
  router.post('/pairing/verify', (req, res) => {
    const body = (req.body || {}) as { pairingCode?: string; deviceName?: string };
    const code = String(body.pairingCode || '').trim();

    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Kode pairing harus 6 digit angka.' });
      return;
    }

    const room = getRoomByPairingCode(code);
    if (!room) {
      res.status(404).json({
        error: 'Kode pairing tidak ditemukan. Pastikan orang tua sedang membuka dasbor WaliAnak.',
      });
      return;
    }

    const deviceName =
      typeof body.deviceName === 'string' && body.deviceName.trim()
        ? body.deviceName.trim().slice(0, 80)
        : 'Perangkat Anak';

    room.paired = true;
    room.childLastSeen = Date.now();
    room.updatedAt = Date.now();
    room.latestTelemetry = {
      ...(room.latestTelemetry || { timestamp: Date.now() }),
      deviceName,
      timestamp: Date.now(),
    };

    broadcastToParents(
      room,
      {
        type: 'child:paired',
        childId: room.childId,
        deviceName,
        timestamp: Date.now(),
      },
      true
    );

    res.json({
      ok: true,
      childId: room.childId,
      childName: room.childName,
      rules: room.rules,
    });
  });

  // 4. Child Safe Browser URL check (real filter enforcement + parent alert on block)
  router.post('/safe-browse/check', (req, res) => {
    const body = (req.body || {}) as { childId?: string; url?: string };
    const childId = typeof body.childId === 'string' ? body.childId.trim() : '';
    const url = typeof body.url === 'string' ? body.url.trim() : '';

    const room = childId ? getRoom(childId) : undefined;
    if (!room || !url || url.length > 500) {
      res.status(400).json({ error: 'Parameter pengecekan situs tidak valid.' });
      return;
    }

    const verdict = evaluateUrlBlock(url, room.rules);
    if (verdict.blocked) {
      broadcastToParents(
        room,
        {
          type: 'alert:event',
          childId: room.childId,
          alert: {
            type: 'blocked_site',
            title: `Akses situs diblokir: ${verdict.domain}`,
            detail: verdict.reason,
            timestamp: Date.now(),
          },
        },
        true
      );
    }

    res.json(verdict);
  });

  // 5. Device live status snapshot
  router.get('/device/:childId/status', (req, res) => {
    const room = getRoom(req.params.childId);
    if (!room) {
      res.status(404).json({ error: 'Perangkat tidak ditemukan.' });
      return;
    }
    res.json({
      childId: room.childId,
      childOnline: Boolean(room.childSocket && room.childSocket.readyState === WebSocket.OPEN),
      parentOnline: room.parentSockets.size > 0,
      paired: room.paired,
      childLastSeen: room.childLastSeen,
      latestTelemetry: room.latestTelemetry,
    });
  });

  // 5b. Delete device room & disconnect active child session
  router.delete('/device/:childId', (req, res) => {
    const childId = String(req.params.childId || '').trim();
    if (!childId) {
      res.status(400).json({ error: 'ID perangkat tidak valid.' });
      return;
    }
    const removed = deleteRoom(childId);
    res.json({ ok: true, removed });
  });

  // 6. Google Maps Reverse Geocoding Proxy
  router.get('/geocode/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Koordinat tidak valid.' });
      return;
    }

    const result = await reverseGeocodeCoordinates(lat, lng);
    res.status(result.statusCode).json({
      formattedAddress: result.formattedAddress,
      ...(result.cached ? { cached: true } : {}),
      ...(result.quotaExceeded ? { quotaExceeded: true } : {}),
    });
  });

  return router;
}
