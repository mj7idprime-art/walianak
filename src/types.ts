export interface GeofenceZone {
  id: string;
  parentId: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  enabled: boolean;
  notifyEnter: boolean;
  notifyExit: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChildDevice {
  id: string;
  parentId: string;
  name: string;
  deviceName: string;
  pairingCode: string;
  paired: boolean;
  isLocked: boolean;
  lockMessage: string;
  dailyLimitMinutes: number;
  downtimeEnabled: boolean;
  downtimeStart: string;
  downtimeEnd: string;
  blockedDomains: string[];
  blockedCategories: string[];
  lastLat?: number;
  lastLng?: number;
  lastAddress?: string;
  lastBattery?: number;
  lastCharging?: boolean;
  screenTimeTodayMinutes: number;
  lastSeenAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LocationPoint {
  id: string;
  parentId: string;
  lat: number;
  lng: number;
  accuracy: number;
  address: string;
  recordedAtMs: number;
}

export type AlertType =
  | 'sos'
  | 'geofence_enter'
  | 'geofence_exit'
  | 'blocked_site'
  | 'limit_reached'
  | 'paired';

export interface AlertEvent {
  id: string;
  parentId: string;
  type: AlertType;
  title: string;
  detail: string;
  lat?: number;
  lng?: number;
  acknowledged: boolean;
  createdAtMs: number;
}

export interface UsageLog {
  id: string;
  parentId: string;
  appName: string;
  domain: string;
  category: string;
  minutes: number;
  blocked: boolean;
  dateKey: string;
  updatedAtMs: number;
}

export interface ChildTelemetry {
  lat?: number;
  lng?: number;
  accuracy?: number;
  speed?: number | null;
  address?: string;
  battery?: number;
  charging?: boolean;
  activeApp?: string;
  screenTimeTodayMinutes?: number;
  deviceName?: string;
  timestamp: number;
}

export interface ChildRulesPayload {
  isLocked: boolean;
  lockMessage: string;
  dailyLimitMinutes: number;
  downtimeEnabled: boolean;
  downtimeStart: string;
  downtimeEnd: string;
  blockedDomains: string[];
  blockedCategories: string[];
  geofences: Array<{
    id: string;
    name: string;
    lat: number;
    lng: number;
    radiusMeters: number;
    enabled: boolean;
    notifyEnter: boolean;
    notifyExit: boolean;
  }>;
}

export interface PresenceState {
  childOnline: boolean;
  parentOnline: boolean;
  paired: boolean;
  childLastSeen: number | null;
}

export type StreamKind = 'camera_front' | 'camera_back' | 'audio' | 'screen';

export const BLOCKABLE_CATEGORIES = [
  'Media Sosial',
  'Game Online',
  'Video & Streaming',
  'Konten Dewasa / Berisiko',
] as const;

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function isWithinDowntime(enabled: boolean, start: string, end: string): boolean {
  if (!enabled) return false;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) {
    return false;
  }
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = sh * 60 + sm;
  const e = eh * 60 + em;
  if (s === e) return false;
  if (s < e) {
    return cur >= s && cur < e;
  }
  return cur >= s || cur < e;
}
