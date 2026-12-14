import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  limit,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Shield,
  LayoutDashboard,
  MapPin,
  Camera,
  Sliders,
  Bell,
  Plus,
  Lock,
  Unlock,
  Volume2,
  Navigation,
  QrCode,
  Battery,
  BatteryCharging,
  LogOut,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Clock,
  Globe,
  Menu,
  X,
  Search,
  CheckCheck,
  ChevronRight,
  Moon,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, signOutUser } from '../firebase';
import {
  BLOCKABLE_CATEGORIES,
  getTodayDateKey,
  type AlertEvent,
  type AlertType,
  type ChildDevice,
  type ChildRulesPayload,
  type ChildTelemetry,
  type GeofenceZone,
  type LocationPoint,
  type PresenceState,
  type UsageLog,
} from '../types';
import { useDeviceSocket } from '../hooks/useDeviceSocket';
import { LiveMapPanel } from './LiveMapPanel';
import { RemoteMonitorPanel } from './RemoteMonitorPanel';
import { PairingModal } from './PairingModal';
import { PWAInstallButton } from './PWAInstallButton';

interface ParentDashboardProps {
  user: User;
  onSwitchToChildMode: () => void;
}

type ParentTab = 'overview' | 'location' | 'monitor' | 'rules' | 'alerts';
type AlertFilter = 'all' | 'unread' | 'safety' | 'web';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const PRESET_BLOCK_DOMAINS = [
  'tiktok.com',
  'youtube.com',
  'instagram.com',
  'roblox.com',
  'x.com',
];

function generatePairingCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function toMs(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export const ParentDashboard: React.FC<ParentDashboardProps> = ({
  user,
  onSwitchToChildMode,
}) => {
  const [activeTab, setActiveTab] = useState<ParentTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [childSearch, setChildSearch] = useState('');

  const [childrenList, setChildrenList] = useState<ChildDevice[]>([]);
  const [loadingChildren, setLoadingChildren] = useState(true);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);

  const [geofences, setGeofences] = useState<GeofenceZone[]>([]);
  const [locations, setLocations] = useState<LocationPoint[]>([]);
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);

  const [presence, setPresence] = useState<PresenceState>({
    childOnline: false,
    parentOnline: true,
    paired: false,
    childLastSeen: null,
  });
  const [liveTelemetry, setLiveTelemetry] = useState<ChildTelemetry | null>(null);
  const [incomingSignal, setIncomingSignal] = useState<Record<string, unknown> | null>(null);
  const [commandFeedback, setCommandFeedback] = useState('');

  const [alertFilter, setAlertFilter] = useState<AlertFilter>('all');
  const [alertQuery, setAlertQuery] = useState('');

  const [showAddChild, setShowAddChild] = useState(false);
  const [newChildName, setNewChildName] = useState('');
  const [newDeviceName, setNewDeviceName] = useState('HP Android Anak');
  const [creatingChild, setCreatingChild] = useState(false);

  const [confirmDeleteChild, setConfirmDeleteChild] = useState<ChildDevice | null>(null);
  const [deletingChild, setDeletingChild] = useState(false);

  const [showPairingModal, setShowPairingModal] = useState(false);

  const [draftLimit, setDraftLimit] = useState(120);
  const [draftLockMsg, setDraftLockMsg] = useState('Waktunya istirahat sejenak.');
  const [draftDowntimeEnabled, setDraftDowntimeEnabled] = useState(false);
  const [draftDowntimeStart, setDraftDowntimeStart] = useState('21:00');
  const [draftDowntimeEnd, setDraftDowntimeEnd] = useState('06:30');
  const [draftCategories, setDraftCategories] = useState<string[]>([]);
  const [draftDomains, setDraftDomains] = useState<string[]>([]);
  const [newDomainInput, setNewDomainInput] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [rulesSavedNotice, setRulesSavedNotice] = useState('');

  const [isPickingZone, setIsPickingZone] = useState(false);
  const [draftZoneName, setDraftZoneName] = useState('');
  const [draftZoneCenter, setDraftZoneCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [draftZoneRadius, setDraftZoneRadius] = useState(250);
  const [savingZone, setSavingZone] = useState(false);

  const lastTelemetryPersistRef = useRef<number>(0);
  const lastLocationPointRef = useRef<{ lat: number; lng: number; time: number } | null>(null);

  const notifyCommand = useCallback((msg: string) => {
    setCommandFeedback(msg);
    setTimeout(() => setCommandFeedback(''), 3200);
  }, []);

  useEffect(() => {
    const path = 'children';
    const q = query(collection(db, path), where('parentId', '==', user.uid), limit(20));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ChildDevice[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChildDevice, 'id'>),
        }));
        list.sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
        setChildrenList(list);
        setLoadingChildren(false);
        setSelectedChildId((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [user.uid]);

  const filteredChildren = useMemo(() => {
    if (!childSearch.trim()) return childrenList;
    const q = childSearch.toLowerCase();
    return childrenList.filter(
      (c) => c.name.toLowerCase().includes(q) || c.deviceName.toLowerCase().includes(q)
    );
  }, [childrenList, childSearch]);

  const selectedChild = useMemo(
    () => childrenList.find((c) => c.id === selectedChildId) || null,
    [childrenList, selectedChildId]
  );

  useEffect(() => {
    if (!selectedChild) return;
    setDraftLimit(selectedChild.dailyLimitMinutes);
    setDraftLockMsg(selectedChild.lockMessage);
    setDraftDowntimeEnabled(selectedChild.downtimeEnabled);
    setDraftDowntimeStart(selectedChild.downtimeStart);
    setDraftDowntimeEnd(selectedChild.downtimeEnd);
    setDraftCategories(selectedChild.blockedCategories || []);
    setDraftDomains(selectedChild.blockedDomains || []);
  }, [
    selectedChild?.id,
    selectedChild?.dailyLimitMinutes,
    selectedChild?.lockMessage,
    selectedChild?.downtimeEnabled,
    selectedChild?.downtimeStart,
    selectedChild?.downtimeEnd,
  ]);

  useEffect(() => {
    if (!selectedChildId) {
      setGeofences([]);
      setLocations([]);
      setAlerts([]);
      setUsageLogs([]);
      setLiveTelemetry(null);
      return;
    }

    const uid = user.uid;
    const geoPath = `children/${selectedChildId}/geofences`;
    const locPath = `children/${selectedChildId}/locations`;
    const alertPath = `children/${selectedChildId}/alerts`;
    const usagePath = `children/${selectedChildId}/usageLogs`;

    const unsubGeo = onSnapshot(
      query(collection(db, geoPath), where('parentId', '==', uid), limit(25)),
      (snap) => {
        const items: GeofenceZone[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<GeofenceZone, 'id'>),
        }));
        setGeofences(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, geoPath)
    );

    const unsubLoc = onSnapshot(
      query(collection(db, locPath), where('parentId', '==', uid), limit(50)),
      (snap) => {
        const items: LocationPoint[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            parentId: String(data.parentId),
            lat: Number(data.lat),
            lng: Number(data.lng),
            accuracy: Number(data.accuracy || 0),
            address: String(data.address || ''),
            recordedAtMs: toMs(data.recordedAt),
          };
        });
        items.sort((a, b) => b.recordedAtMs - a.recordedAtMs);
        setLocations(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, locPath)
    );

    const unsubAlerts = onSnapshot(
      query(collection(db, alertPath), where('parentId', '==', uid), limit(50)),
      (snap) => {
        const items: AlertEvent[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            parentId: String(data.parentId),
            type: data.type as AlertType,
            title: String(data.title || ''),
            detail: String(data.detail || ''),
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lng: typeof data.lng === 'number' ? data.lng : undefined,
            acknowledged: Boolean(data.acknowledged),
            createdAtMs: toMs(data.createdAt),
          };
        });
        items.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setAlerts(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, alertPath)
    );

    const unsubUsage = onSnapshot(
      query(collection(db, usagePath), where('parentId', '==', uid), limit(50)),
      (snap) => {
        const items: UsageLog[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            parentId: String(data.parentId),
            appName: String(data.appName || ''),
            domain: String(data.domain || ''),
            category: String(data.category || ''),
            minutes: Number(data.minutes || 0),
            blocked: Boolean(data.blocked),
            dateKey: String(data.dateKey || getTodayDateKey()),
            updatedAtMs: toMs(data.updatedAt),
          };
        });
        items.sort((a, b) => b.minutes - a.minutes);
        setUsageLogs(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, usagePath)
    );

    return () => {
      unsubGeo();
      unsubLoc();
      unsubAlerts();
      unsubUsage();
    };
  }, [selectedChildId, user.uid]);

  const buildRulesPayload = useCallback(
    (child: ChildDevice, zones: GeofenceZone[]): ChildRulesPayload => ({
      isLocked: child.isLocked,
      lockMessage: child.lockMessage,
      dailyLimitMinutes: child.dailyLimitMinutes,
      downtimeEnabled: child.downtimeEnabled,
      downtimeStart: child.downtimeStart,
      downtimeEnd: child.downtimeEnd,
      blockedDomains: child.blockedDomains || [],
      blockedCategories: child.blockedCategories || [],
      geofences: zones.map((g) => ({
        id: g.id,
        name: g.name,
        lat: g.lat,
        lng: g.lng,
        radiusMeters: g.radiusMeters,
        enabled: g.enabled,
        notifyEnter: g.notifyEnter,
        notifyExit: g.notifyExit,
      })),
    }),
    []
  );

  useEffect(() => {
    if (childrenList.length === 0) return;

    const syncAllRooms = () => {
      childrenList.forEach((child) => {
        const isSelected = child.id === selectedChildId;
        const rules = buildRulesPayload(child, isSelected ? geofences : []);
        void fetch('/api/pairing/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            childId: child.id,
            parentId: user.uid,
            childName: child.name,
            pairingCode: child.pairingCode,
            paired: child.paired,
            rules,
          }),
        })
          .then((r) => r.json())
          .then((data: { childOnline?: boolean; latestTelemetry?: ChildTelemetry | null }) => {
            if (isSelected) {
              if (typeof data.childOnline === 'boolean') {
                setPresence((prev) => ({ ...prev, childOnline: data.childOnline ?? false }));
              }
              if (data.latestTelemetry) {
                setLiveTelemetry(data.latestTelemetry);
              }
            }
          })
          .catch(() => {});
      });
    };

    syncAllRooms();
    const timer = setInterval(syncAllRooms, 30000);
    return () => clearInterval(timer);
  }, [childrenList, selectedChildId, geofences, user.uid, buildRulesPayload]);

  const persistTelemetryToFirestore = useCallback(
    async (childId: string, telemetry: ChildTelemetry) => {
      const now = Date.now();
      if (now - lastTelemetryPersistRef.current < 15000) return;
      lastTelemetryPersistRef.current = now;

      const patch: Record<string, unknown> = {
        paired: true,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (telemetry.deviceName && telemetry.deviceName.trim().length > 0) {
        patch.deviceName = telemetry.deviceName.trim().slice(0, 80);
      }
      if (typeof telemetry.lat === 'number' && telemetry.lat >= -90 && telemetry.lat <= 90) {
        patch.lastLat = telemetry.lat;
      }
      if (typeof telemetry.lng === 'number' && telemetry.lng >= -180 && telemetry.lng <= 180) {
        patch.lastLng = telemetry.lng;
      }
      if (typeof telemetry.address === 'string') {
        patch.lastAddress = telemetry.address.slice(0, 300);
      }
      if (typeof telemetry.battery === 'number' && telemetry.battery >= 0 && telemetry.battery <= 100) {
        patch.lastBattery = Math.round(telemetry.battery);
      }
      if (typeof telemetry.charging === 'boolean') {
        patch.lastCharging = telemetry.charging;
      }
      if (
        typeof telemetry.screenTimeTodayMinutes === 'number' &&
        telemetry.screenTimeTodayMinutes >= 0 &&
        telemetry.screenTimeTodayMinutes <= 1440
      ) {
        patch.screenTimeTodayMinutes = Math.round(telemetry.screenTimeTodayMinutes);
      }

      const path = `children/${childId}`;
      try {
        await updateDoc(doc(db, 'children', childId), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      if (typeof telemetry.lat === 'number' && typeof telemetry.lng === 'number') {
        const lastPt = lastLocationPointRef.current;
        const movedEnough =
          !lastPt ||
          Math.abs(lastPt.lat - telemetry.lat) > 0.00035 ||
          Math.abs(lastPt.lng - telemetry.lng) > 0.00035 ||
          now - lastPt.time > 60000;

        if (movedEnough) {
          lastLocationPointRef.current = { lat: telemetry.lat, lng: telemetry.lng, time: now };
          const locId = makeDocId('loc');
          const locPath = `children/${childId}/locations/${locId}`;
          try {
            await setDoc(doc(db, 'children', childId, 'locations', locId), {
              parentId: user.uid,
              lat: telemetry.lat,
              lng: telemetry.lng,
              accuracy: Math.max(0, Math.min(100000, Number(telemetry.accuracy || 15))),
              address: String(
                telemetry.address || `${telemetry.lat.toFixed(5)}, ${telemetry.lng.toFixed(5)}`
              ).slice(0, 300),
              recordedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, locPath);
          }
        }
      }
    },
    [user.uid]
  );

  const persistAlertToFirestore = useCallback(
    async (
      childId: string,
      alert: { type: AlertType; title: string; detail: string; lat?: number; lng?: number }
    ) => {
      const alertId = makeDocId('al');
      const path = `children/${childId}/alerts/${alertId}`;
      try {
        await setDoc(doc(db, 'children', childId, 'alerts', alertId), {
          parentId: user.uid,
          type: alert.type,
          title: alert.title.slice(0, 120) || 'Peringatan',
          detail: alert.detail.slice(0, 300),
          ...(typeof alert.lat === 'number' && typeof alert.lng === 'number'
            ? { lat: alert.lat, lng: alert.lng }
            : {}),
          acknowledged: false,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user.uid]
  );

  const persistUsageToFirestore = useCallback(
    async (
      childId: string,
      usage: {
        appName: string;
        domain: string;
        category: string;
        minutes: number;
        blocked: boolean;
        dateKey: string;
      }
    ) => {
      const safeKey = (usage.domain || usage.appName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 48);
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(usage.dateKey)
        ? usage.dateKey
        : getTodayDateKey();
      const logId = `${dateKey}_${safeKey || 'aktivitas'}`;
      const path = `children/${childId}/usageLogs/${logId}`;
      const ref = doc(db, 'children', childId, 'usageLogs', logId);
      const category = usage.category.slice(0, 40) || 'Umum';
      const minutes = Math.max(0, Math.min(1440, Number(usage.minutes || 0)));
      const blocked = Boolean(usage.blocked);

      try {
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            parentId: user.uid,
            appName: usage.appName.slice(0, 80) || 'Browser Aman',
            domain: usage.domain.slice(0, 200),
            category,
            minutes,
            blocked,
            dateKey,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(ref, {
            category,
            minutes,
            blocked,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [user.uid]
  );

  const handleSocketMessage = useCallback(
    (msg: Record<string, unknown>) => {
      const type = String(msg.type || '');
      const msgChildId = String(msg.childId || '');

      if (type === 'presence:update') {
        setPresence({
          childOnline: Boolean(msg.childOnline),
          parentOnline: Boolean(msg.parentOnline),
          paired: Boolean(msg.paired),
          childLastSeen: typeof msg.childLastSeen === 'number' ? msg.childLastSeen : null,
        });
      } else if (type === 'child:paired' && msgChildId) {
        void persistAlertToFirestore(msgChildId, {
          type: 'paired',
          title: `Perangkat terhubung: ${String(msg.deviceName || 'HP Anak')}`,
          detail: 'Perangkat anak berhasil dipasangkan dan siap dipantau.',
        });
        void updateDoc(doc(db, 'children', msgChildId), {
          paired: true,
          deviceName: String(msg.deviceName || 'HP Anak').slice(0, 80),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `children/${msgChildId}`));
      } else if (type === 'telemetry:update' && msg.telemetry && msgChildId) {
        const t = msg.telemetry as ChildTelemetry;
        setLiveTelemetry(t);
        void persistTelemetryToFirestore(msgChildId, t);
      } else if (type === 'alert:event' && msg.alert && msgChildId) {
        const a = msg.alert as {
          type: AlertType;
          title: string;
          detail: string;
          lat?: number;
          lng?: number;
        };
        void persistAlertToFirestore(msgChildId, a);
      } else if (type === 'usage:update' && msg.usage && msgChildId) {
        const u = msg.usage as {
          appName: string;
          domain: string;
          category: string;
          minutes: number;
          blocked: boolean;
          dateKey: string;
        };
        void persistUsageToFirestore(msgChildId, u);
      } else if (type === 'webrtc:signal' || type === 'webrtc:status') {
        setIncomingSignal({ ...msg, _seq: Date.now() + Math.random() });
      }
    },
    [persistTelemetryToFirestore, persistAlertToFirestore, persistUsageToFirestore]
  );

  const { sendMessage } = useDeviceSocket({
    role: 'parent',
    childId: selectedChildId,
    enabled: Boolean(selectedChildId),
    joinMetadata: selectedChild
      ? {
          parentId: user.uid,
          childName: selectedChild.name,
          pairingCode: selectedChild.pairingCode,
          paired: selectedChild.paired,
          rules: buildRulesPayload(selectedChild, geofences),
        }
      : undefined,
    onMessage: handleSocketMessage,
  });

  const handleCreateChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChildName.trim()) return;
    setCreatingChild(true);
    const id = makeDocId('child');
    const code = generatePairingCode();
    const childNameClean = newChildName.trim().slice(0, 60);
    const path = `children/${id}`;
    try {
      await setDoc(doc(db, 'children', id), {
        parentId: user.uid,
        name: childNameClean,
        deviceName: (newDeviceName.trim() || 'HP Android Anak').slice(0, 80),
        pairingCode: code,
        paired: false,
        isLocked: false,
        lockMessage: 'Waktunya istirahat sejenak.',
        dailyLimitMinutes: 120,
        downtimeEnabled: false,
        downtimeStart: '21:00',
        downtimeEnd: '06:30',
        blockedDomains: ['tiktok.com', 'roblox.com'],
        blockedCategories: ['Konten Dewasa / Berisiko'],
        screenTimeTodayMinutes: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await fetch('/api/pairing/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          childId: id,
          parentId: user.uid,
          childName: childNameClean,
          pairingCode: code,
          paired: false,
        }),
      }).catch(() => {});
      setSelectedChildId(id);
      setNewChildName('');
      setShowAddChild(false);
      setShowPairingModal(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setCreatingChild(false);
    }
  };

  const handleToggleLock = async () => {
    if (!selectedChild) return;
    const nextLocked = !selectedChild.isLocked;
    const path = `children/${selectedChild.id}`;
    try {
      await updateDoc(doc(db, 'children', selectedChild.id), {
        isLocked: nextLocked,
        updatedAt: serverTimestamp(),
      });
      sendMessage({
        type: nextLocked ? 'command:lock' : 'command:unlock',
        lockMessage: selectedChild.lockMessage,
      });
      notifyCommand(
        nextLocked
          ? `Perintah kunci layar dikirim ke ${selectedChild.name}.`
          : `Layar ${selectedChild.name} dibuka kembali.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleRingAlarm = () => {
    if (!selectedChild) return;
    sendMessage({ type: 'command:ring', active: true });
    notifyCommand(`Alarm pencari dibunyikan di ${selectedChild.deviceName}.`);
  };

  const handleRefreshGps = () => {
    if (!selectedChild) return;
    sendMessage({ type: 'command:locate' });
    notifyCommand(`Meminta pembaruan titik GPS dari ${selectedChild.deviceName}...`);
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChild) return;
    setSavingRules(true);
    const path = `children/${selectedChild.id}`;
    try {
      const cleanLimit = Math.max(0, Math.min(1440, Number(draftLimit) || 0));
      const cleanLockMsg = draftLockMsg.trim().slice(0, 200) || 'Waktunya istirahat.';
      const cleanCats = draftCategories.slice(0, 20);
      const sanitizedDomains = draftDomains
        .map((d) => d.trim().toLowerCase())
        .filter((d) => d.length >= 1 && d.length <= 120)
        .slice(0, 50);

      await updateDoc(doc(db, 'children', selectedChild.id), {
        dailyLimitMinutes: cleanLimit,
        lockMessage: cleanLockMsg,
        downtimeEnabled: draftDowntimeEnabled,
        downtimeStart: draftDowntimeStart,
        downtimeEnd: draftDowntimeEnd,
        blockedCategories: cleanCats,
        blockedDomains: sanitizedDomains,
        updatedAt: serverTimestamp(),
      });

      sendMessage({
        type: 'rules:sync',
        rules: {
          isLocked: selectedChild.isLocked,
          lockMessage: cleanLockMsg,
          dailyLimitMinutes: cleanLimit,
          downtimeEnabled: draftDowntimeEnabled,
          downtimeStart: draftDowntimeStart,
          downtimeEnd: draftDowntimeEnd,
          blockedDomains: sanitizedDomains,
          blockedCategories: cleanCats,
          geofences: geofences.map((g) => ({
            id: g.id,
            name: g.name,
            lat: g.lat,
            lng: g.lng,
            radiusMeters: g.radiusMeters,
            enabled: g.enabled,
            notifyEnter: g.notifyEnter,
            notifyExit: g.notifyExit,
          })),
        },
      });

      setRulesSavedNotice('Aturan tersimpan dan langsung dikirim ke perangkat anak.');
      setTimeout(() => setRulesSavedNotice(''), 3200);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingRules(false);
    }
  };

  const handleDeleteChild = async (child: ChildDevice) => {
    setDeletingChild(true);
    const subcollections = ['geofences', 'locations', 'alerts', 'usageLogs'] as const;
    try {
      for (const sub of subcollections) {
        const subPath = `children/${child.id}/${sub}`;
        const snap = await getDocs(
          query(collection(db, subPath), where('parentId', '==', user.uid), limit(50))
        );
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
      await deleteDoc(doc(db, 'children', child.id));
      await fetch(`/api/device/${encodeURIComponent(child.id)}`, {
        method: 'DELETE',
      }).catch(() => {});
      setConfirmDeleteChild(null);
      if (selectedChildId === child.id) {
        setSelectedChildId(null);
      }
      notifyCommand(`Perangkat "${child.name}" berhasil dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `children/${child.id}`);
    } finally {
      setDeletingChild(false);
    }
  };

  const addDomainToDraft = (raw: string) => {
    const clean = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
    if (!clean || draftDomains.includes(clean) || draftDomains.length >= 50) return;
    setDraftDomains((prev) => [...prev, clean]);
  };

  const handleAddDomain = () => {
    addDomainToDraft(newDomainInput);
    setNewDomainInput('');
  };

  const handleCreateGeofence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChild || !draftZoneCenter || !draftZoneName.trim()) return;
    setSavingZone(true);
    const gid = makeDocId('geo');
    const path = `children/${selectedChild.id}/geofences/${gid}`;
    try {
      await setDoc(doc(db, 'children', selectedChild.id, 'geofences', gid), {
        parentId: user.uid,
        name: draftZoneName.trim().slice(0, 60),
        lat: draftZoneCenter.lat,
        lng: draftZoneCenter.lng,
        radiusMeters: Math.max(50, Math.min(10000, Number(draftZoneRadius) || 250)),
        enabled: true,
        notifyEnter: true,
        notifyExit: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDraftZoneName('');
      setDraftZoneCenter(null);
      setIsPickingZone(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingZone(false);
    }
  };

  const handleDeleteGeofence = async (gid: string) => {
    if (!selectedChild) return;
    const path = `children/${selectedChild.id}/geofences/${gid}`;
    try {
      await deleteDoc(doc(db, 'children', selectedChild.id, 'geofences', gid));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    if (!selectedChild) return;
    const path = `children/${selectedChild.id}/alerts/${alertId}`;
    try {
      await updateDoc(doc(db, 'children', selectedChild.id, 'alerts', alertId), {
        acknowledged: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleAcknowledgeAllAlerts = async () => {
    if (!selectedChild) return;
    const unread = alerts.filter((a) => !a.acknowledged);
    if (unread.length === 0) return;
    await Promise.all(
      unread.map((al) =>
        updateDoc(doc(db, 'children', selectedChild.id, 'alerts', al.id), {
          acknowledged: true,
        }).catch((err) =>
          handleFirestoreError(err, OperationType.UPDATE, `children/${selectedChild.id}/alerts/${al.id}`)
        )
      )
    );
  };

  const handleRegeneratePairingCode = async () => {
    if (!selectedChild) return;
    const newCode = generatePairingCode();
    const path = `children/${selectedChild.id}`;
    try {
      await updateDoc(doc(db, 'children', selectedChild.id), {
        pairingCode: newCode,
        updatedAt: serverTimestamp(),
      });
      await fetch('/api/pairing/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          childId: selectedChild.id,
          parentId: user.uid,
          childName: selectedChild.name,
          pairingCode: newCode,
          paired: selectedChild.paired,
          rules: buildRulesPayload(selectedChild, geofences),
        }),
      }).catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const currentLat = liveTelemetry?.lat ?? selectedChild?.lastLat;
  const currentLng = liveTelemetry?.lng ?? selectedChild?.lastLng;
  const currentAddress = liveTelemetry?.address ?? selectedChild?.lastAddress;
  const currentBattery = liveTelemetry?.battery ?? selectedChild?.lastBattery;
  const currentCharging = liveTelemetry?.charging ?? selectedChild?.lastCharging;
  const currentScreenMinutes =
    liveTelemetry?.screenTimeTodayMinutes ?? selectedChild?.screenTimeTodayMinutes ?? 0;

  const unreadAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  const filteredAlerts = useMemo(() => {
    return alerts.filter((al) => {
      if (alertFilter === 'unread' && al.acknowledged) return false;
      if (
        alertFilter === 'safety' &&
        al.type !== 'sos' &&
        al.type !== 'geofence_enter' &&
        al.type !== 'geofence_exit'
      ) {
        return false;
      }
      if (alertFilter === 'web' && al.type !== 'blocked_site' && al.type !== 'limit_reached') {
        return false;
      }
      if (alertQuery.trim()) {
        const q = alertQuery.toLowerCase();
        return al.title.toLowerCase().includes(q) || al.detail.toLowerCase().includes(q);
      }
      return true;
    });
  }, [alerts, alertFilter, alertQuery]);

  const navItems: Array<{
    id: ParentTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badgeBg: string;
    badge?: number;
  }> = [
    {
      id: 'overview',
      label: 'Ringkasan',
      shortLabel: 'Beranda',
      icon: <LayoutDashboard className="w-4 h-4" />,
      badgeBg: 'bg-[#3390EC]',
    },
    {
      id: 'location',
      label: 'Lokasi & Zona',
      shortLabel: 'Lokasi',
      icon: <MapPin className="w-4 h-4" />,
      badgeBg: 'bg-emerald-500',
    },
    {
      id: 'monitor',
      label: 'Kamera & Layar',
      shortLabel: 'Kamera',
      icon: <Camera className="w-4 h-4" />,
      badgeBg: 'bg-indigo-500',
    },
    {
      id: 'rules',
      label: 'Batas & Filter',
      shortLabel: 'Aturan',
      icon: <Sliders className="w-4 h-4" />,
      badgeBg: 'bg-amber-500',
    },
    {
      id: 'alerts',
      label: 'Peringatan',
      shortLabel: 'Alert',
      icon: <Bell className="w-4 h-4" />,
      badgeBg: 'bg-rose-500',
      badge: unreadAlertsCount > 0 ? unreadAlertsCount : undefined,
    },
  ];

  const todayLogs = usageLogs.filter((u) => u.dateKey === getTodayDateKey());
  const maxLogMin = Math.max(15, ...todayLogs.map((l) => l.minutes));
  const quotaPct =
    selectedChild && selectedChild.dailyLimitMinutes > 0
      ? Math.min(100, Math.round((currentScreenMinutes / selectedChild.dailyLimitMinutes) * 100))
      : 0;
  const ringCircumference = 201.06;

  return (
    <div className="min-h-screen bg-[#f1f3f6] flex flex-col lg:flex-row">
      {/* Desktop Telegram-Style Sidebar */}
      <aside className="hidden lg:flex lg:w-[296px] lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/70 z-30">
        <div className="px-4 pt-4 pb-3 space-y-3 border-b border-slate-100">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-white border border-black/[0.06] p-1.5 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                <img
                  src="/assets/aistudio/file_000000004c0482118fbf14372165f1bd_b04f9899.png"
                  alt="Logo WaliAnak"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-base font-bold tracking-tight text-slate-900">WaliAnak</span>
            </div>
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => setShowAddChild(true)}
              aria-label="Tambah anak"
              title="Tambah anak"
              className="w-9 h-9 rounded-full bg-[#f1f3f6] hover:bg-slate-200 text-[#2481CC] flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </motion.button>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#f1f3f6]">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={childSearch}
              onChange={(e) => setChildSearch(e.target.value)}
              placeholder="Cari perangkat anak"
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Telegram Chat-List Style Child Selector */}
        <div className="p-2.5 border-b border-slate-100 space-y-1 max-h-56 overflow-y-auto">
          <div className="px-2.5 pt-1 pb-1 text-xs font-semibold text-[#2481CC]">
            Perangkat Anak
          </div>
          {loadingChildren ? (
            <div className="h-14 rounded-2xl bg-[#f1f3f6] animate-pulse mx-1" />
          ) : filteredChildren.length === 0 ? (
            <button
              type="button"
              onClick={() => setShowAddChild(true)}
              className="w-full py-3 px-3 rounded-2xl bg-[#f1f3f6] text-xs font-semibold text-[#2481CC] hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              + Daftarkan Anak Pertama
            </button>
          ) : (
            filteredChildren.map((child) => {
              const isSel = child.id === selectedChildId;
              return (
                <div
                  key={child.id}
                  className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-2xl transition-colors ${
                    isSel ? 'bg-[#3390EC] text-white' : 'hover:bg-[#f1f3f6] text-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedChildId(child.id)}
                    className="flex-1 min-w-0 flex items-center gap-3 px-1 py-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                        isSel
                          ? 'bg-white/20 text-white'
                          : 'bg-gradient-to-br from-[#3390EC] to-[#2481CC] text-white'
                      }`}
                    >
                      {child.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate">{child.name}</span>
                        {isSel && (
                          <span className="text-[11px] font-medium opacity-90 shrink-0">
                            {presence.childOnline ? 'Online' : 'Offline'}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-xs truncate ${
                          isSel ? 'text-white/80' : 'text-slate-500'
                        }`}
                      >
                        {child.deviceName}
                      </div>
                    </div>
                    {isSel && unreadAlertsCount > 0 && (
                      <span className="w-5 h-5 rounded-full bg-white text-[#2481CC] text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                        {unreadAlertsCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChild(child)}
                    aria-label={`Hapus perangkat ${child.name}`}
                    title={`Hapus perangkat ${child.name}`}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isSel
                        ? 'text-white/80 hover:text-white hover:bg-white/20'
                        : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Telegram Settings-Style Navigation List */}
        <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto">
          <div className="px-2.5 pt-1 pb-1.5 text-xs font-semibold text-[#2481CC]">
            Menu Kendali
          </div>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative w-full flex items-center justify-between px-2.5 py-2 rounded-2xl text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#2481CC]' : 'text-slate-700 hover:bg-[#f1f3f6]'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="parentNavActive"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 bg-[#3390EC]/10 rounded-2xl"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 whitespace-nowrap">
                  <span
                    className={`w-8 h-8 rounded-full ${item.badgeBg} text-white flex items-center justify-center shrink-0`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="relative z-10 w-6 h-6 rounded-full bg-[#3390EC] text-white text-[11px] font-mono tabular-nums font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-100 space-y-2.5">
          <PWAInstallButton variant="full" />
          <button
            type="button"
            onClick={onSwitchToChildMode}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-full bg-[#f1f3f6] text-xs font-semibold text-slate-700 hover:bg-slate-200/80 transition-colors cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-[#2481CC]" />
            Buka Mode Perangkat Anak
          </button>
          <div className="flex items-center justify-between pt-1 px-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {user.displayName || 'Orang Tua'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void signOutUser()}
              title="Keluar"
              aria-label="Keluar akun"
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-[#f1f3f6] hover:text-rose-600 cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[296px] flex flex-col min-w-0 pb-36 lg:pb-24">
        {/* Compact Telegram-style Floating Top Header */}
        <header className="h-12 lg:h-14 sticky top-0 z-20 px-4 lg:px-8 flex items-center justify-between gap-3 bg-[#f1f3f6]/85 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden w-9 h-9 rounded-full tg-floating-btn flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-bold text-slate-900 truncate">
              {selectedChild ? selectedChild.name : 'WaliAnak'}
            </div>
            {selectedChild && (
              <span className="hidden sm:inline text-xs font-medium text-[#2481CC] whitespace-nowrap">
                {presence.childOnline ? 'online' : 'offline'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedChild && (
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => setShowPairingModal(true)}
                aria-label="Kode Pairing QR"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full tg-floating-btn text-slate-800 text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-[#2481CC]" />
                <span className="hidden sm:inline">Kode QR</span>
              </motion.button>
            )}
          </div>
        </header>

        {/* Animated Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-50 lg:hidden flex"
            >
              <div
                className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
                onClick={() => setMobileMenuOpen(false)}
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.24, ease: EASE_OUT }}
                className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col z-10 shadow-2xl"
              >
                <div className="h-14 px-5 flex items-center justify-between border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-full bg-white border border-black/[0.06] p-1 flex items-center justify-center overflow-hidden shadow-xs">
                      <img
                        src="/assets/aistudio/file_000000004c0482118fbf14372165f1bd_b04f9899.png"
                        alt="Logo WaliAnak"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </span>
                    <span className="text-base font-bold text-slate-900">WaliAnak</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Tutup menu"
                    className="w-9 h-9 rounded-full bg-[#f1f3f6] flex items-center justify-center text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 border-b border-slate-100 space-y-1.5">
                  <div className="px-2 text-xs font-semibold text-[#2481CC]">Perangkat Anak</div>
                  {childrenList.map((child) => {
                    const isSel = child.id === selectedChildId;
                    return (
                      <div
                        key={child.id}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded-2xl ${
                          isSel ? 'bg-[#3390EC] text-white' : 'bg-[#f1f3f6] text-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChildId(child.id);
                            setMobileMenuOpen(false);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2.5 text-left px-1 py-1.5 text-sm font-semibold cursor-pointer"
                        >
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              isSel ? 'bg-white/20 text-white' : 'bg-[#3390EC] text-white'
                            }`}
                          >
                            {child.name.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="truncate">{child.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            setConfirmDeleteChild(child);
                          }}
                          aria-label={`Hapus ${child.name}`}
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                            isSel
                              ? 'text-white/80 hover:bg-white/20'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                  {navItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-sm font-medium ${
                        activeTab === item.id ? 'bg-[#3390EC]/12 text-[#2481CC]' : 'text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <span
                          className={`w-8 h-8 rounded-full ${item.badgeBg} text-white flex items-center justify-center`}
                        >
                          {item.icon}
                        </span>
                        {item.label}
                      </span>
                      {item.badge !== undefined && (
                        <span className="w-6 h-6 rounded-full bg-[#3390EC] text-white text-xs font-bold flex items-center justify-center">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </nav>

                <div className="p-4 border-t border-slate-100 space-y-2">
                  <PWAInstallButton variant="full" />
                  <button
                    type="button"
                    onClick={onSwitchToChildMode}
                    className="w-full py-2.5 rounded-full bg-[#f1f3f6] text-xs font-semibold text-slate-700"
                  >
                    Buka Mode Perangkat Anak
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="w-full py-2.5 rounded-full text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Keluar Akun
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Viewport */}
        <main className="flex-1 px-4 pt-2 lg:px-8 lg:pt-4 max-w-6xl w-full mx-auto">
          {!selectedChild && !loadingChildren ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="tg-card rounded-[28px] p-8 md:p-12 text-center max-w-xl mx-auto mt-8"
            >
              <div className="w-16 h-16 rounded-full bg-[#3390EC]/12 text-[#2481CC] flex items-center justify-center mx-auto mb-4">
                <Smartphone className="w-8 h-8" />
              </div>
              <h1 className="text-xl font-bold text-slate-900">Belum Ada Perangkat Anak Terdaftar</h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Tambahkan profil perangkat anak untuk mendapatkan kode pairing 6 digit, melacak lokasi GPS langsung, membatasi waktu layar, dan menyaring situs web secara real-time.
              </p>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => setShowAddChild(true)}
                className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#3390EC] text-white text-sm font-semibold hover:bg-[#2481CC] transition-colors cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Daftarkan Perangkat Anak
              </motion.button>
            </motion.div>
          ) : selectedChild ? (
            <AnimatePresence mode="wait">
              {/* OVERVIEW TAB — TELEGRAM PROFILE + GROUPED SETTINGS CARDS */}
              {activeTab === 'overview' && (
                <motion.div
                  key="tab-overview"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="space-y-5"
                >
                  {/* Centered Telegram Profile Header + 4 Quick Action Tiles */}
                  <div className="flex flex-col items-center text-center pt-1">
                    <div className="relative">
                      <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#3390EC] to-[#2481CC] text-white flex items-center justify-center text-2xl font-extrabold shadow-sm">
                        {selectedChild.name.slice(0, 1).toUpperCase()}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPairingModal(true)}
                        aria-label="Lihat Kode QR"
                        className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-[#3390EC] border-2 border-[#f1f3f6] text-white flex items-center justify-center cursor-pointer shadow-xs"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <h1 className="mt-3 text-xl font-bold text-slate-900">{selectedChild.name}</h1>
                    <div className="text-xs font-medium text-[#2481CC] mt-0.5">
                      {presence.childOnline ? 'online' : 'offline'}
                      <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                      <span className="text-slate-500">{selectedChild.deviceName}</span>
                    </div>

                    {/* 4 Telegram-Style Equal Rounded White Action Tiles */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full mt-5">
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => void handleToggleLock()}
                        className={`rounded-[20px] py-3.5 px-3 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs ${
                          selectedChild.isLocked
                            ? 'bg-emerald-500 text-white'
                            : 'bg-white hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        {selectedChild.isLocked ? (
                          <Unlock className="w-5 h-5" />
                        ) : (
                          <Lock className="w-5 h-5 text-slate-800" />
                        )}
                        <span className="text-xs font-semibold whitespace-nowrap">
                          {selectedChild.isLocked ? 'Buka Kunci' : 'Kunci Layar'}
                        </span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={!presence.childOnline}
                        onClick={handleRingAlarm}
                        className="rounded-[20px] bg-white hover:bg-slate-50 text-slate-800 py-3.5 px-3 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
                      >
                        <Volume2 className="w-5 h-5 text-amber-500" />
                        <span className="text-xs font-semibold whitespace-nowrap">Bunyikan Alarm</span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={!presence.childOnline}
                        onClick={handleRefreshGps}
                        className="rounded-[20px] bg-white hover:bg-slate-50 text-slate-800 py-3.5 px-3 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
                      >
                        <Navigation className="w-5 h-5 text-[#2481CC]" />
                        <span className="text-xs font-semibold whitespace-nowrap">Segarkan GPS</span>
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => setActiveTab('monitor')}
                        className="rounded-[20px] bg-white hover:bg-slate-50 text-slate-800 py-3.5 px-3 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                      >
                        <Camera className="w-5 h-5 text-indigo-500" />
                        <span className="text-xs font-semibold whitespace-nowrap">
                          Kamera & Layar
                        </span>
                      </motion.button>
                    </div>

                    <AnimatePresence>
                      {commandFeedback && (
                        <motion.div
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="mt-3 w-full text-xs font-medium text-[#2481CC] bg-white rounded-2xl px-4 py-2.5 shadow-xs"
                        >
                          {commandFeedback}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Two-Column Telegram Grouped Info & Live Map */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <div className="lg:col-span-5 flex flex-col gap-5">
                      {/* Grouped Device & Quota Card (Matches Telegram Profile Info Card) */}
                      <div className="tg-card rounded-[24px] overflow-hidden">
                        <div className="p-5 flex items-center justify-between gap-4 border-b border-slate-100">
                          <div>
                            <div className="text-xs font-semibold text-[#2481CC]">
                              Screen Time Hari Ini
                            </div>
                            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                              {Math.floor(currentScreenMinutes / 60)}j {currentScreenMinutes % 60}m
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              Kuota harian {selectedChild.dailyLimitMinutes} menit
                            </div>
                          </div>

                          <div className="w-18 h-18 relative flex items-center justify-center shrink-0">
                            <svg className="w-18 h-18 -rotate-90" viewBox="0 0 80 80">
                              <circle cx="40" cy="40" r="32" stroke="#E5E9F0" strokeWidth="7" fill="none" />
                              <motion.circle
                                cx="40"
                                cy="40"
                                r="32"
                                stroke={quotaPct >= 90 ? '#EF4444' : '#3390EC'}
                                strokeWidth="7"
                                fill="none"
                                strokeDasharray={ringCircumference}
                                initial={{ strokeDashoffset: ringCircumference }}
                                animate={{
                                  strokeDashoffset: ringCircumference * (1 - quotaPct / 100),
                                }}
                                transition={{ duration: 0.45, ease: EASE_OUT }}
                                strokeLinecap="round"
                              />
                            </svg>
                            <span className="absolute text-xs font-mono font-bold tabular-nums text-slate-900">
                              {quotaPct}%
                            </span>
                          </div>
                        </div>

                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-slate-900 tabular-nums">
                              {typeof currentBattery === 'number'
                                ? `${Math.round(currentBattery)}% ${
                                    currentCharging ? '(Mengisi daya)' : ''
                                  }`
                                : 'Menunggu pembacaan baterai'}
                            </div>
                            <div className="text-xs text-slate-500">Baterai Perangkat</div>
                          </div>
                          {currentCharging ? (
                            <BatteryCharging className="w-5 h-5 text-emerald-500 shrink-0" />
                          ) : (
                            <Battery className="w-5 h-5 text-slate-400 shrink-0" />
                          )}
                        </div>
                        <div className="ml-5 border-b border-slate-100" />

                        <button
                          type="button"
                          onClick={() => setActiveTab('rules')}
                          className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-[#f1f3f6]/60 transition-colors cursor-pointer"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-900 tabular-nums">
                              {selectedChild.downtimeEnabled
                                ? `${selectedChild.downtimeStart} – ${selectedChild.downtimeEnd}`
                                : 'Nonaktif'}
                            </div>
                            <div className="text-xs text-slate-500">Jadwal Downtime</div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        </button>
                        <div className="ml-5 border-b border-slate-100" />

                        <button
                          type="button"
                          onClick={() => setActiveTab('alerts')}
                          className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-[#f1f3f6]/60 transition-colors cursor-pointer"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-900 tabular-nums">
                              {unreadAlertsCount > 0
                                ? `${unreadAlertsCount} peringatan belum dibaca`
                                : 'Semua aman terbaca'}
                            </div>
                            <div className="text-xs text-slate-500">Notifikasi & SOS</div>
                          </div>
                          {unreadAlertsCount > 0 ? (
                            <span className="w-6 h-6 rounded-full bg-[#3390EC] text-white text-xs font-bold flex items-center justify-center tabular-nums">
                              {unreadAlertsCount}
                            </span>
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                        <div className="ml-5 border-b border-slate-100" />

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteChild(selectedChild)}
                          className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-rose-50/70 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <span className="w-8 h-8 rounded-full bg-rose-500/12 text-rose-600 flex items-center justify-center shrink-0">
                              <Trash2 className="w-4 h-4" />
                            </span>
                            <div>
                              <div className="text-sm font-semibold text-rose-600">
                                Hapus Perangkat Ini
                              </div>
                              <div className="text-xs text-slate-500">
                                Putuskan tautan dan hapus semua riwayat anak
                              </div>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-rose-400" />
                        </button>
                      </div>

                      {/* Grouped Usage List Card */}
                      <div className="tg-card rounded-[24px] overflow-hidden flex-1 flex flex-col">
                        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#2481CC]">
                            Aktivitas Browser & Aplikasi
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('rules')}
                            className="text-xs font-semibold text-[#2481CC] hover:underline cursor-pointer"
                          >
                            Filter Web
                          </button>
                        </div>

                        {todayLogs.length === 0 ? (
                          <div className="flex-1 flex flex-col items-center justify-center py-8 px-5 text-center">
                            <Clock className="w-8 h-8 text-slate-300 mb-2" />
                            <p className="text-sm font-medium text-slate-700">Belum ada aktivitas tercatat</p>
                            <p className="text-xs text-slate-500 mt-1 max-w-xs">
                              Saat anak membuka situs di Browser Aman, durasi dan status blokirnya tampil di sini.
                            </p>
                          </div>
                        ) : (
                          <div className="pb-2">
                            {todayLogs.slice(0, 5).map((log, idx) => (
                              <div key={log.id}>
                                <div className="px-5 py-3 flex items-center gap-3.5">
                                  <span
                                    className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 ${
                                      log.blocked ? 'bg-rose-500' : 'bg-[#3390EC]'
                                    }`}
                                  >
                                    <Globe className="w-4 h-4" />
                                  </span>
                                  <div className="flex-1 min-w-0 space-y-1">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-semibold text-slate-900 truncate">
                                        {log.appName}
                                      </span>
                                      <span
                                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                                          log.blocked ? 'text-rose-600' : 'text-[#2481CC]'
                                        }`}
                                      >
                                        {log.blocked ? 'Diblokir' : `${log.minutes} mnt`}
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full rounded-full bg-[#f1f3f6] overflow-hidden">
                                      <motion.div
                                        initial={{ scaleX: 0 }}
                                        animate={{ scaleX: 1 }}
                                        transition={{ duration: 0.35, ease: EASE_OUT }}
                                        style={{
                                          width: `${Math.min(100, Math.max(8, (log.minutes / maxLogMin) * 100))}%`,
                                          transformOrigin: 'left',
                                        }}
                                        className={`h-full rounded-full ${
                                          log.blocked ? 'bg-rose-500' : 'bg-[#3390EC]'
                                        }`}
                                      />
                                    </div>
                                  </div>
                                </div>
                                {idx < Math.min(4, todayLogs.length - 1) && (
                                  <div className="ml-[70px] border-b border-slate-100" />
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Live Location Card */}
                    <div className="lg:col-span-7 tg-card rounded-[24px] p-5 flex flex-col">
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100 gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#2481CC]">Lokasi Google Maps</div>
                          <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                            {currentAddress || 'Menunggu lokasi GPS perangkat anak'}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('location')}
                          className="px-3.5 py-1.5 rounded-full bg-[#f1f3f6] text-xs font-semibold text-[#2481CC] hover:bg-slate-200/80 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Zona Aman
                        </button>
                      </div>
                      <div className="flex-1 min-h-[360px]">
                        <LiveMapPanel
                          childName={selectedChild.name}
                          childOnline={presence.childOnline}
                          lat={currentLat}
                          lng={currentLng}
                          address={currentAddress}
                          lastUpdatedMs={liveTelemetry?.timestamp}
                          geofences={geofences}
                          locationHistory={locations}
                          heightClass="h-[360px]"
                        />
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* LOCATION & GEOFENCE TAB */}
              {activeTab === 'location' && (
                <motion.div
                  key="tab-location"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-5"
                >
                  <div className="lg:col-span-8 tg-card rounded-[24px] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                      <div>
                        <div className="text-xs font-semibold text-[#2481CC]">Peta & Geofence</div>
                        <h2 className="text-lg font-bold text-slate-900">Pelacakan GPS & Zona Aman</h2>
                        <p className="text-xs text-slate-500">
                          {currentAddress || 'Lokasi diperbarui otomatis saat perangkat anak aktif'}
                        </p>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={() => {
                          setIsPickingZone((p) => !p);
                          if (currentLat && currentLng && !draftZoneCenter) {
                            setDraftZoneCenter({ lat: currentLat, lng: currentLng });
                          }
                        }}
                        className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isPickingZone
                            ? 'bg-[#3390EC] text-white'
                            : 'bg-[#f1f3f6] text-[#2481CC] hover:bg-slate-200/70'
                        }`}
                      >
                        {isPickingZone ? 'Batal Pilih Titik' : '+ Tambah Zona Aman'}
                      </motion.button>
                    </div>

                    <LiveMapPanel
                      childName={selectedChild.name}
                      childOnline={presence.childOnline}
                      lat={currentLat}
                      lng={currentLng}
                      address={currentAddress}
                      lastUpdatedMs={liveTelemetry?.timestamp}
                      geofences={geofences}
                      locationHistory={locations}
                      isPickingZone={isPickingZone}
                      draftZoneCenter={draftZoneCenter}
                      draftZoneRadius={draftZoneRadius}
                      onMapClickForZone={(coords) => setDraftZoneCenter(coords)}
                      heightClass="h-[460px]"
                    />
                  </div>

                  <div className="lg:col-span-4 space-y-4">
                    <AnimatePresence>
                      {isPickingZone && (
                        <motion.form
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          onSubmit={(e) => void handleCreateGeofence(e)}
                          className="tg-card rounded-[24px] p-5 space-y-4 ring-2 ring-[#3390EC]/30"
                        >
                          <div className="text-xs font-semibold text-[#2481CC]">Zona Baru</div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Nama Zona (mis. Rumah / Sekolah)
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={60}
                              value={draftZoneName}
                              onChange={(e) => setDraftZoneName(e.target.value)}
                              placeholder="Sekolah"
                              className="w-full px-3.5 py-2.5 rounded-2xl bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Radius Zona:{' '}
                              <span className="font-mono tabular-nums text-[#2481CC]">
                                {draftZoneRadius} m
                              </span>
                            </label>
                            <input
                              type="range"
                              min={100}
                              max={2000}
                              step={50}
                              value={draftZoneRadius}
                              onChange={(e) => setDraftZoneRadius(Number(e.target.value))}
                              className="w-full accent-[#3390EC]"
                            />
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-500">
                            {draftZoneCenter
                              ? `Titik: ${draftZoneCenter.lat.toFixed(5)}, ${draftZoneCenter.lng.toFixed(5)}`
                              : 'Klik peta di sebelah kiri untuk memilih titik pusat'}
                          </div>
                          <button
                            type="submit"
                            disabled={!draftZoneCenter || savingZone}
                            className="w-full py-2.5 rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] disabled:opacity-50 cursor-pointer"
                          >
                            {savingZone ? 'Menyimpan...' : 'Simpan Zona Aman'}
                          </button>
                        </motion.form>
                      )}
                    </AnimatePresence>

                    <div className="tg-card rounded-[24px] overflow-hidden">
                      <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                        Daftar Zona Aman ({geofences.length})
                      </div>
                      {geofences.length === 0 ? (
                        <p className="px-5 pb-5 pt-2 text-xs text-slate-500 leading-relaxed">
                          Belum ada Zona Aman. Tambahkan zona untuk menerima peringatan otomatis saat anak masuk atau keluar area.
                        </p>
                      ) : (
                        <div>
                          {geofences.map((g, idx) => (
                            <div key={g.id}>
                              <div className="px-5 py-3 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                                    <MapPin className="w-4 h-4" />
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold text-slate-900 truncate">
                                      {g.name}
                                    </div>
                                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                                      Radius {g.radiusMeters} m
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteGeofence(g.id)}
                                  aria-label={`Hapus ${g.name}`}
                                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                              {idx < geofences.length - 1 && (
                                <div className="ml-[64px] border-b border-slate-100" />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="tg-card rounded-[24px] p-5">
                      <div className="text-xs font-semibold text-[#2481CC] mb-3">
                        Riwayat Titik Lokasi
                      </div>
                      {locations.length === 0 ? (
                        <p className="text-xs text-slate-500">Belum ada riwayat koordinat tersimpan.</p>
                      ) : (
                        <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                          {locations.slice(0, 15).map((loc) => (
                            <div key={loc.id} className="text-xs border-b border-slate-100 pb-2 last:border-0">
                              <div className="font-semibold text-slate-800">{loc.address || 'Lokasi GPS'}</div>
                              <div className="text-slate-500 font-mono tabular-nums mt-0.5">
                                {new Date(loc.recordedAtMs).toLocaleString('id-ID')} · Akurasi{' '}
                                {Math.round(loc.accuracy)}m
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {/* REMOTE MONITOR TAB */}
              {activeTab === 'monitor' && (
                <motion.div
                  key="tab-monitor"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                >
                  <RemoteMonitorPanel
                    childId={selectedChild.id}
                    childName={selectedChild.name}
                    childDeviceName={selectedChild.deviceName}
                    childOnline={presence.childOnline}
                    batteryPct={currentBattery}
                    address={currentAddress}
                    screenTimeMinutes={currentScreenMinutes}
                    dailyLimitMinutes={selectedChild.dailyLimitMinutes}
                    isLocked={selectedChild.isLocked}
                    sendMessage={sendMessage}
                    incomingSignal={incomingSignal}
                  />
                </motion.div>
              )}

              {/* RULES & WEB FILTER TAB (TELEGRAM GROUPED SETTINGS STYLE) */}
              {activeTab === 'rules' && (
                <motion.form
                  key="tab-rules"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  onSubmit={(e) => void handleSaveRules(e)}
                  className="space-y-4"
                >
                  <div className="tg-card rounded-[24px] p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-[#2481CC]">Pengaturan Perangkat</div>
                      <h2 className="text-lg font-bold text-slate-900">
                        Batas Screen Time & Filter Web
                      </h2>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="submit"
                      disabled={savingRules}
                      className="px-5 py-2.5 rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
                    >
                      {savingRules ? 'Menyimpan...' : 'Simpan & Terapkan'}
                    </motion.button>
                  </div>

                  {rulesSavedNotice && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {rulesSavedNotice}
                    </div>
                  )}

                  {/* Grouped Section 1: Screen Time & Downtime */}
                  <div className="tg-card rounded-[24px] overflow-hidden">
                    <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                      Kuota Layar & Jadwal Tidur
                    </div>

                    <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <span className="w-9 h-9 rounded-full bg-[#3390EC] text-white flex items-center justify-center shrink-0">
                          <Clock className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Batas Harian:{' '}
                            <span className="font-mono tabular-nums text-[#2481CC]">
                              {draftLimit} menit
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            Layar terkunci otomatis saat kuota harian habis
                          </div>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={480}
                        step={15}
                        value={draftLimit}
                        onChange={(e) => setDraftLimit(Number(e.target.value))}
                        className="w-full md:w-64 accent-[#3390EC]"
                      />
                    </div>
                    <div className="ml-[70px] border-b border-slate-100" />

                    <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <span className="w-9 h-9 rounded-full bg-indigo-500 text-white flex items-center justify-center shrink-0">
                          <Lock className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">Pesan Layar Terkunci</div>
                          <div className="text-xs text-slate-500">Tampil di perangkat anak saat dikunci</div>
                        </div>
                      </div>
                      <input
                        type="text"
                        maxLength={200}
                        value={draftLockMsg}
                        onChange={(e) => setDraftLockMsg(e.target.value)}
                        className="w-full md:w-72 px-4 py-2.5 rounded-2xl bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
                      />
                    </div>
                    <div className="ml-[70px] border-b border-slate-100" />

                    <div className="px-5 py-4 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                          <span className="w-9 h-9 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                            <Moon className="w-4 h-4" />
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              Jadwal Downtime
                            </div>
                            <div className="text-xs text-slate-500">
                              Kunci perangkat otomatis saat jam istirahat
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDraftDowntimeEnabled((v) => !v)}
                          className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer flex items-center shrink-0 ${
                            draftDowntimeEnabled ? 'bg-[#3390EC] justify-end' : 'bg-slate-200 justify-start'
                          }`}
                        >
                          <motion.span
                            layout
                            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                            className="w-6 h-6 rounded-full bg-white shadow-sm block"
                          />
                        </button>
                      </div>

                      {draftDowntimeEnabled && (
                        <div className="grid grid-cols-2 max-w-sm gap-3 sm:gap-4 pl-0 sm:pl-[50px]">
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">Mulai</label>
                            <input
                              type="time"
                              value={draftDowntimeStart}
                              onChange={(e) => setDraftDowntimeStart(e.target.value)}
                              className="w-full px-3 py-2 rounded-2xl bg-[#f1f3f6] text-sm font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 mb-1">Selesai</label>
                            <input
                              type="time"
                              value={draftDowntimeEnd}
                              onChange={(e) => setDraftDowntimeEnd(e.target.value)}
                              className="w-full px-3 py-2 rounded-2xl bg-[#f1f3f6] text-sm font-mono"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Grouped Section 2: Categories & Custom Domains */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="tg-card rounded-[24px] overflow-hidden">
                      <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                        Kategori Konten Dibatasi
                      </div>
                      {BLOCKABLE_CATEGORIES.map((cat, idx) => {
                        const checked = draftCategories.includes(cat);
                        return (
                          <div key={cat}>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftCategories((prev) =>
                                  prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
                                )
                              }
                              className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#f1f3f6]/50 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3.5 min-w-0">
                                <span
                                  className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 ${
                                    checked ? 'bg-rose-500' : 'bg-emerald-500'
                                  }`}
                                >
                                  <Shield className="w-4 h-4" />
                                </span>
                                <span className="text-sm font-medium text-slate-900 truncate">{cat}</span>
                              </div>
                              <span
                                className={`text-xs font-semibold shrink-0 ${
                                  checked ? 'text-rose-600' : 'text-emerald-600'
                                }`}
                              >
                                {checked ? 'Diblokir' : 'Diizinkan'}
                              </span>
                            </button>
                            {idx < BLOCKABLE_CATEGORIES.length - 1 && (
                              <div className="ml-[70px] border-b border-slate-100" />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="tg-card rounded-[24px] p-5 space-y-4">
                      <div className="text-xs font-semibold text-[#2481CC]">
                        Daftar Domain Khusus yang Diblokir
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={newDomainInput}
                          onChange={(e) => setNewDomainInput(e.target.value)}
                          placeholder="contoh: tiktok.com"
                          className="flex-1 min-w-[180px] px-4 py-2.5 rounded-full bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
                        />
                        <button
                          type="button"
                          onClick={handleAddDomain}
                          className="px-4 py-2.5 rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] cursor-pointer whitespace-nowrap"
                        >
                          Blokir
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-slate-500 mr-1">Tambah cepat:</span>
                        {PRESET_BLOCK_DOMAINS.filter((d) => !draftDomains.includes(d)).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => addDomainToDraft(preset)}
                            className="px-3 py-1 rounded-full bg-[#f1f3f6] text-slate-700 hover:bg-slate-200/80 font-mono text-[11px] cursor-pointer"
                          >
                            + {preset}
                          </button>
                        ))}
                      </div>

                      <div className="divide-y divide-slate-100 border-t border-slate-100">
                        {draftDomains.length === 0 ? (
                          <div className="py-4 text-xs text-slate-500">
                            Belum ada domain khusus yang diblokir.
                          </div>
                        ) : (
                          draftDomains.map((dom) => (
                            <div key={dom} className="py-2.5 flex items-center justify-between text-sm">
                              <span className="font-mono text-xs text-slate-800">{dom}</span>
                              <button
                                type="button"
                                onClick={() => setDraftDomains((prev) => prev.filter((d) => d !== dom))}
                                className="text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                              >
                                Hapus
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </motion.form>
              )}

              {/* ALERTS TAB (TELEGRAM CHAT LIST STYLE) */}
              {activeTab === 'alerts' && (
                <motion.div
                  key="tab-alerts"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="tg-card rounded-[24px] overflow-hidden"
                >
                  <div className="p-5 border-b border-slate-100 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-[#2481CC]">Notifikasi & Kejadian</div>
                        <h2 className="text-lg font-bold text-slate-900">Log Peringatan & SOS</h2>
                      </div>
                      {unreadAlertsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleAcknowledgeAllAlerts()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f1f3f6] text-xs font-semibold text-[#2481CC] hover:bg-slate-200/70 cursor-pointer whitespace-nowrap"
                        >
                          <CheckCheck className="w-4 h-4" />
                          Tandai Semua Dibaca
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#f1f3f6] rounded-[18px] sm:rounded-full w-full sm:w-auto">
                        {(
                          [
                            { id: 'all', label: 'Semua' },
                            { id: 'unread', label: 'Belum Dibaca' },
                            { id: 'safety', label: 'SOS & Zona' },
                            { id: 'web', label: 'Web & Kuota' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setAlertFilter(tab.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer text-center ${
                              alertFilter === tab.id
                                ? 'bg-white text-[#2481CC] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#f1f3f6] w-full sm:w-64">
                        <Search className="w-4 h-4 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          value={alertQuery}
                          onChange={(e) => setAlertQuery(e.target.value)}
                          placeholder="Cari kejadian..."
                          className="w-full bg-transparent text-xs focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {filteredAlerts.length === 0 ? (
                    <div className="py-12 text-center">
                      <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                      <p className="text-sm font-medium text-slate-700">
                        Tidak ada peringatan yang cocok
                      </p>
                    </div>
                  ) : (
                    <div>
                      {filteredAlerts.map((al, idx) => (
                        <div key={al.id}>
                          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#f1f3f6]/40 transition-colors">
                            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                              <div
                                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-white shrink-0 ${
                                  al.type === 'sos'
                                    ? 'bg-rose-500'
                                    : al.type === 'blocked_site' || al.type === 'geofence_exit'
                                      ? 'bg-amber-500'
                                      : 'bg-[#3390EC]'
                                }`}
                              >
                                <AlertTriangle className="w-5 h-5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-slate-900 leading-snug">
                                  {al.title}
                                </div>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                                  {al.detail}
                                </p>
                                <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                                  {new Date(al.createdAtMs).toLocaleString('id-ID')}
                                  {typeof al.lat === 'number' && typeof al.lng === 'number'
                                    ? ` · ${al.lat.toFixed(5)}, ${al.lng.toFixed(5)}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex justify-end sm:shrink-0 pl-[54px] sm:pl-0">
                              {!al.acknowledged ? (
                                <button
                                  type="button"
                                  onClick={() => void handleAcknowledgeAlert(al.id)}
                                  className="px-3.5 py-1.5 rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] cursor-pointer whitespace-nowrap"
                                >
                                  Tandai Dibaca
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">Dibaca</span>
                              )}
                            </div>
                          </div>
                          {idx < filteredAlerts.length - 1 && (
                            <div className="ml-[70px] sm:ml-[78px] border-b border-slate-100" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          ) : null}
        </main>
      </div>

      {/* TELEGRAM-STYLE CIRCULAR FLOATING ADD BUTTON (BOTTOM RIGHT ABOVE PILL) */}
      <motion.button
        whileHover={{ scale: 1.04 }}
        whileTap={{ scale: 0.92 }}
        type="button"
        onClick={() => setShowAddChild(true)}
        aria-label="Tambah Perangkat Anak"
        title="Tambah Perangkat Anak"
        className="fixed bottom-[82px] right-4 lg:bottom-7 lg:right-7 z-30 w-14 h-14 rounded-full bg-[#3390EC] hover:bg-[#2481CC] text-white flex items-center justify-center shadow-[0_8px_24px_rgba(51,144,236,0.38)] cursor-pointer transition-colors"
      >
        <Plus className="w-6 h-6 stroke-[2.5]" />
      </motion.button>

      {/* MOBILE FLOATING FROSTED PILL NAV BAR (TELEGRAM STYLE) */}
      <nav className="lg:hidden fixed bottom-2.5 left-3 right-3 max-w-md mx-auto z-30 tg-pill-glass rounded-full p-1">
        <div className="grid grid-cols-5 h-[52px]">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full cursor-pointer ${
                  active ? 'text-[#2481CC]' : 'text-slate-600'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="parentMobilePill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0.5 rounded-full bg-[#3390EC]/12"
                  />
                )}
                <span className="relative z-10">
                  {item.icon}
                  {item.badge !== undefined && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#3390EC] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="relative z-10 text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Add Child Modal */}
      <AnimatePresence>
        {showAddChild && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              onSubmit={(e) => void handleCreateChild(e)}
              className="w-full max-w-md bg-[#f1f3f6] rounded-[28px] shadow-2xl overflow-hidden border border-white/70"
            >
              <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Daftarkan Perangkat Anak</h3>
                <button
                  type="button"
                  onClick={() => setShowAddChild(false)}
                  aria-label="Tutup modal"
                  className="w-9 h-9 rounded-full bg-[#f1f3f6] flex items-center justify-center text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="tg-card rounded-[22px] p-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#2481CC] mb-1">
                      Nama Anak
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={newChildName}
                      onChange={(e) => setNewChildName(e.target.value)}
                      placeholder="Misal: Rafi"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2481CC] mb-1">
                      Label Perangkat
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={newDeviceName}
                      onChange={(e) => setNewDeviceName(e.target.value)}
                      placeholder="Misal: HP Android Rafi"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
                    />
                  </div>
                </div>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={creatingChild}
                  className="w-full py-3.5 rounded-full bg-[#3390EC] text-white text-sm font-semibold hover:bg-[#2481CC] transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {creatingChild ? 'Membuat Profil...' : 'Buat Kode Pairing'}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Child Confirmation Modal */}
      <AnimatePresence>
        {confirmDeleteChild && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="w-full max-w-sm bg-[#f1f3f6] rounded-[28px] shadow-2xl overflow-hidden border border-white/70"
            >
              <div className="p-6 text-center space-y-3 bg-white">
                <div className="w-14 h-14 rounded-full bg-rose-500/12 text-rose-600 flex items-center justify-center mx-auto">
                  <Trash2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Hapus Perangkat {confirmDeleteChild.name}?
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Perangkat <strong className="text-slate-700">{confirmDeleteChild.deviceName}</strong> akan langsung diputus dan seluruh riwayat lokasi, zona aman, serta peringatan akan dihapus permanen.
                </p>
              </div>
              <div className="p-4 flex gap-2.5">
                <button
                  type="button"
                  disabled={deletingChild}
                  onClick={() => setConfirmDeleteChild(null)}
                  className="flex-1 py-3 rounded-full bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  disabled={deletingChild}
                  onClick={() => void handleDeleteChild(confirmDeleteChild)}
                  className="flex-1 py-3 rounded-full bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {deletingChild ? 'Menghapus...' : 'Ya, Hapus'}
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pairing Modal */}
      {selectedChild && (
        <PairingModal
          open={showPairingModal}
          childName={selectedChild.name}
          pairingCode={selectedChild.pairingCode}
          paired={selectedChild.paired}
          onClose={() => setShowPairingModal(false)}
          onRegenerateCode={handleRegeneratePairingCode}
        />
      )}
    </div>
  );
};
