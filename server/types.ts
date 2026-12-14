import type { WebSocket } from 'ws';

export interface GeofenceRule {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  enabled: boolean;
  notifyEnter: boolean;
  notifyExit: boolean;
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
  geofences: GeofenceRule[];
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

export interface QueuedEvent {
  eventType: string;
  payload: unknown;
}

export interface DeviceRoom {
  childId: string;
  parentId: string;
  childName: string;
  pairingCode: string;
  paired: boolean;
  rules: ChildRulesPayload;
  latestTelemetry: ChildTelemetry | null;
  parentSockets: Set<WebSocket>;
  childSocket: WebSocket | null;
  childLastSeen: number | null;
  pendingForParent: QueuedEvent[];
  updatedAt: number;
}
