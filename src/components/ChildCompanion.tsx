import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Shield,
  Home,
  Globe,
  MapPin,
  Smartphone,
  AlertOctagon,
  Lock,
  Volume2,
  VolumeX,
  Battery,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Search,
  Unlink,
  ArrowLeft,
  Camera,
  ChevronRight,
  Clock,
  Monitor,
} from 'lucide-react';
import {
  getTodayDateKey,
  haversineMeters,
  isWithinDowntime,
  type ChildRulesPayload,
  type StreamKind,
} from '../types';
import { useDeviceSocket } from '../hooks/useDeviceSocket';
import { PWAInstallButton } from './PWAInstallButton';
import {
  acquireScreenShareStream,
  evaluateUrlBlockLocal,
  type ScreenMirrorSnapshot,
} from '../utils/screenCapture';

interface ChildCompanionProps {
  initialPairCode?: string;
  onSwitchToParentMode: () => void;
}

interface PairedSession {
  childId: string;
  childName: string;
  deviceName: string;
  pairingCode?: string;
}

type ChildTab = 'home' | 'browser' | 'zones' | 'device';

const APP_LOGO_SRC = '/assets/aistudio/file_000000004c0482118fbf14372165f1bd_b04f9899.png';
const EASE_OUT = [0.16, 1, 0.3, 1] as const;
const STORAGE_SESSION_KEY = 'walinak_child_session_v1';
const STORAGE_USAGE_KEY = 'walinak_child_usage_v1';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const QUICK_SITES = [
  { name: 'Wikipedia Indonesia', url: 'https://id.wikipedia.org', category: 'Edukasi', color: 'bg-[#3390EC]' },
  { name: 'Khan Academy', url: 'https://www.khanacademy.org', category: 'Edukasi', color: 'bg-emerald-500' },
  { name: 'Scratch Coding', url: 'https://scratch.mit.edu', category: 'Edukasi', color: 'bg-amber-500' },
  { name: 'YouTube', url: 'https://www.youtube.com', category: 'Video & Streaming', color: 'bg-rose-500' },
  { name: 'TikTok', url: 'https://www.tiktok.com', category: 'Media Sosial', color: 'bg-slate-800' },
  { name: 'Roblox', url: 'https://www.roblox.com', category: 'Game Online', color: 'bg-indigo-500' },
];

export const ChildCompanion: React.FC<ChildCompanionProps> = ({
  initialPairCode = '',
  onSwitchToParentMode,
}) => {
  const [session, setSession] = useState<PairedSession | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SESSION_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved) as PairedSession;
      if (/^\d{6}$/.test(initialPairCode) && parsed?.pairingCode !== initialPairCode) {
        localStorage.removeItem(STORAGE_SESSION_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  });

  const [pairCodeInput, setPairCodeInput] = useState(initialPairCode);
  const [otpFocused, setOtpFocused] = useState(false);
  const [deviceNameInput, setDeviceNameInput] = useState(() => {
    const ua = navigator.userAgent;
    if (/android/i.test(ua)) return 'HP Android Anak';
    if (/iphone|ipad/i.test(ua)) return 'iPhone / iPad Anak';
    return 'Perangkat Anak';
  });
  const [pairingError, setPairingError] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<ChildTab>('home');
  const [rules, setRules] = useState<ChildRulesPayload>({
    isLocked: false,
    lockMessage: 'Waktunya istirahat sejenak.',
    dailyLimitMinutes: 120,
    downtimeEnabled: false,
    downtimeStart: '21:00',
    downtimeEnd: '06:30',
    blockedDomains: [],
    blockedCategories: [],
    geofences: [],
  });

  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [address, setAddress] = useState('');
  const [battery, setBattery] = useState<{ level: number; charging: boolean } | null>(null);

  const [alarmActive, setAlarmActive] = useState(false);
  const [sosNotice, setSosNotice] = useState('');
  const [streamActiveLabel, setStreamActiveLabel] = useState('');
  const [isScreenStreaming, setIsScreenStreaming] = useState(false);
  const [pendingScreenRequest, setPendingScreenRequest] = useState(false);
  const [mediaPermState, setMediaPermState] = useState<'idle' | 'ready' | 'error'>('idle');
  const [mediaPermMsg, setMediaPermMsg] = useState('');
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const [screenTimeMinutes, setScreenTimeMinutes] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_USAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { dateKey: string; totalMinutes: number };
        if (parsed.dateKey === getTodayDateKey()) {
          return parsed.totalMinutes || 0;
        }
      }
    } catch {
      // Ignore storage error
    }
    return 0;
  });

  const [urlInput, setUrlInput] = useState('');
  const [currentBrowseSite, setCurrentBrowseSite] = useState<{
    url: string;
    domain: string;
    name: string;
    category: string;
  } | null>(null);
  const [blockedNotice, setBlockedNotice] = useState<{ domain: string; reason: string } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenCleanupRef = useRef<(() => void) | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const alarmIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastGeocodeRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const geofenceInsideRef = useRef<Record<string, boolean>>({});
  const limitAlertSentRef = useRef(false);
  const snapshotGetterRef = useRef<() => ScreenMirrorSnapshot>(() => ({
    title: 'Perangkat Anak',
    subtitle: 'WaliAnak Companion',
    activeApp: 'Beranda WaliAnak',
    screenTimeMinutes: 0,
    dailyLimitMinutes: 120,
    isLocked: false,
    online: false,
  }));

  const stopWebRTC = useCallback(() => {
    if (screenCleanupRef.current) {
      screenCleanupRef.current();
      screenCleanupRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setStreamActiveLabel('');
    setIsScreenStreaming(false);
    setPendingScreenRequest(false);
  }, []);

  const stopAlarm = useCallback(() => {
    setAlarmActive(false);
    if (alarmIntervalRef.current) {
      clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const startAlarm = useCallback(() => {
    stopAlarm();
    setAlarmActive(true);
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate([350, 150, 350, 150, 350]);
      }
    } catch {
      // Ignore vibration API restrictions
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      void ctx.resume().catch(() => {});
      let high = true;
      const beep = () => {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = high ? 880 : 660;
        gain.gain.value = 0.25;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
        high = !high;
      };
      beep();
      alarmIntervalRef.current = setInterval(beep, 500);
    } catch {
      // Audio playback may require prior user gesture on some mobile browsers
    }
  }, [stopAlarm]);

  useEffect(() => {
    return () => {
      stopWebRTC();
      stopAlarm();
    };
  }, [stopWebRTC, stopAlarm]);

  const sendMessageRef = useRef<(data: Record<string, unknown>) => void>(() => {});

  const grantMediaPermissions = useCallback(async () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        await ctx.resume().catch(() => {});
        void ctx.close().catch(() => {});
      }
    } catch {
      // Ignore AudioContext unlock error
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaPermState('error');
      setMediaPermMsg('Browser tidak mendukung izin kamera/mikrofon.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMediaPermState('ready');
      setMediaPermMsg('Kamera, mikrofon, dan alarm siap digunakan orang tua.');
    } catch {
      try {
        const videoOnly = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        videoOnly.getTracks().forEach((t) => t.stop());
        setMediaPermState('ready');
        setMediaPermMsg('Kamera aktif dan siap dipantau (mikrofon tidak tersedia).');
      } catch (err) {
        setMediaPermState('error');
        setMediaPermMsg(
          err instanceof Error ? `Izin ditolak: ${err.message}` : 'Izin kamera ditolak oleh browser.'
        );
      }
    }
  }, []);

  const handleStartWebRTC = useCallback(
    async (kind: StreamKind, options?: { forceMirror?: boolean }) => {
      stopWebRTC();
      try {
        let stream: MediaStream;
        if (kind === 'camera_front' || kind === 'camera_back') {
          const facing = kind === 'camera_front' ? 'user' : 'environment';
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: true,
            });
          } catch {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facing } },
                audio: false,
              });
            } catch {
              stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
          }
          setStreamActiveLabel(
            kind === 'camera_front'
              ? 'Kamera depan aktif dipantau orang tua'
              : 'Kamera belakang aktif dipantau orang tua'
          );
          setIsScreenStreaming(false);
        } else if (kind === 'audio') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          setStreamActiveLabel('Mikrofon aktif dipantau orang tua');
          setIsScreenStreaming(false);
        } else {
          const res = await acquireScreenShareStream(
            () => snapshotGetterRef.current(),
            Boolean(options?.forceMirror)
          );
          stream = res.stream;
          screenCleanupRef.current = res.cleanup;
          setIsScreenStreaming(true);
          setStreamActiveLabel(
            res.mode === 'display'
              ? 'Berbagi layar aktif ke orang tua'
              : 'Berbagi tampilan aplikasi aktif ke orang tua'
          );
        }

        setMediaPermState('ready');
        setPendingScreenRequest(false);
        localStreamRef.current = stream;
        if (previewVideoRef.current && stream.getVideoTracks().length > 0) {
          previewVideoRef.current.srcObject = stream;
          void previewVideoRef.current.play().catch(() => {});
        }
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
          track.onended = () => {
            stopWebRTC();
          };
        });

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sendMessageRef.current({
              type: 'webrtc:signal',
              signalType: 'candidate',
              candidate: ev.candidate.toJSON(),
            });
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        sendMessageRef.current({
          type: 'webrtc:signal',
          signalType: 'offer',
          sdp: offer,
          streamType: kind,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'NEEDS_USER_GESTURE' && kind === 'screen') {
          setPendingScreenRequest(true);
          sendMessageRef.current({
            type: 'webrtc:status',
            info: 'Menunggu perangkat anak mengetuk Bagikan Layar...',
          });
          return;
        }
        const msg =
          err instanceof Error
            ? `Izin sensor ditolak atau tidak tersedia: ${err.message}`
            : 'Perangkat anak gagal mengakses kamera/mikrofon/layar.';
        sendMessageRef.current({
          type: 'webrtc:status',
          error: msg,
        });
        stopWebRTC();
      }
    },
    [stopWebRTC]
  );

  const handleSocketMessage = useCallback(
    (msg: Record<string, unknown>) => {
      const type = String(msg.type || '');

      if (type === 'rules:sync' && msg.rules) {
        setRules(msg.rules as ChildRulesPayload);
      } else if (type === 'command:lock') {
        setRules((prev) => ({
          ...prev,
          isLocked: true,
          lockMessage: msg.lockMessage ? String(msg.lockMessage) : prev.lockMessage,
        }));
      } else if (type === 'command:unlock') {
        setRules((prev) => ({ ...prev, isLocked: false }));
      } else if (type === 'command:ring') {
        if (msg.active === false) {
          stopAlarm();
        } else {
          startAlarm();
        }
      } else if (type === 'command:locate') {
        setGpsEnabled(true);
        if ('geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const lat = pos.coords.latitude;
              const lng = pos.coords.longitude;
              const accuracy = pos.coords.accuracy;
              setCoords({ lat, lng, accuracy });
              const snap = snapshotGetterRef.current();
              sendMessageRef.current({
                type: 'telemetry:update',
                telemetry: {
                  lat,
                  lng,
                  accuracy,
                  address: snap.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                  battery: snap.batteryPct,
                  charging: snap.charging,
                  activeApp: snap.activeApp,
                  screenTimeTodayMinutes: snap.screenTimeMinutes,
                  deviceName: snap.subtitle,
                  timestamp: Date.now(),
                },
              });
            },
            () => {}
          );
        }
      } else if (type === 'device:deleted') {
        stopWebRTC();
        stopAlarm();
        localStorage.removeItem(STORAGE_SESSION_KEY);
        setSession(null);
        setPairingError('Perangkat ini telah dihapus oleh orang tua.');
      } else if (type === 'webrtc:request') {
        if (msg.active && msg.streamType) {
          void handleStartWebRTC(msg.streamType as StreamKind);
        } else {
          stopWebRTC();
        }
      } else if (type === 'webrtc:signal') {
        const signalType = String(msg.signalType || '');
        if (signalType === 'answer' && msg.sdp && pcRef.current) {
          void pcRef.current.setRemoteDescription(
            new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
          );
        } else if (signalType === 'candidate' && msg.candidate && pcRef.current) {
          void pcRef.current.addIceCandidate(
            new RTCIceCandidate(msg.candidate as RTCIceCandidateInit)
          );
        }
      }
    },
    [handleStartWebRTC, startAlarm, stopAlarm, stopWebRTC]
  );

  const { connected, sendMessage } = useDeviceSocket({
    role: 'child',
    childId: session?.childId || null,
    enabled: Boolean(session?.childId),
    joinMetadata: session
      ? { childName: session.childName, pairingCode: session.pairingCode || '000000' }
      : undefined,
    onMessage: handleSocketMessage,
  });

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const autoPairedRef = useRef(false);

  const verifyPairingCode = useCallback(
    async (rawCode: string, attempt = 0) => {
      const cleanCode = rawCode.trim();
      if (!/^\d{6}$/.test(cleanCode)) {
        setPairingError('Masukkan 6 digit kode pairing dari perangkat orang tua.');
        return;
      }
      setPairingLoading(true);
      setPairingError('');
      try {
        const res = await fetch('/api/pairing/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairingCode: cleanCode,
            deviceName: deviceNameInput.trim() || 'Perangkat Anak',
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          childId?: string;
          childName?: string;
          rules?: ChildRulesPayload;
        };
        if (!res.ok || !data.ok || !data.childId) {
          if (res.status === 404 && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1200));
            await verifyPairingCode(cleanCode, attempt + 1);
            return;
          }
          setPairingError(data.error || 'Kode pairing tidak valid.');
          setPairingLoading(false);
          return;
        }
        const nextSession: PairedSession = {
          childId: data.childId,
          childName: data.childName || 'Anak',
          deviceName: deviceNameInput.trim() || 'Perangkat Anak',
          pairingCode: cleanCode,
        };
        localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(nextSession));
        setSession(nextSession);
        if (data.rules) setRules(data.rules);
        setGpsEnabled(true);
        if (window.location.search.includes('pair=')) {
          window.history.replaceState(null, '', '/?mode=child');
        }
        setPairingLoading(false);
      } catch {
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          await verifyPairingCode(cleanCode, attempt + 1);
          return;
        }
        setPairingError('Gagal menghubungi server. Periksa koneksi internet.');
        setPairingLoading(false);
      }
    },
    [deviceNameInput]
  );

  useEffect(() => {
    if (!session && /^\d{6}$/.test(initialPairCode) && !autoPairedRef.current) {
      autoPairedRef.current = true;
      void verifyPairingCode(initialPairCode, 0);
    }
  }, [session, initialPairCode, verifyPairingCode]);

  const handlePairSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await verifyPairingCode(pairCodeInput, 0);
  };

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, fn: () => void) => void;
        removeEventListener: (ev: string, fn: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;
    let mounted = true;
    let batRef: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const syncBat = () => {
      if (!mounted || !batRef) return;
      setBattery({ level: Math.round(batRef.level * 100), charging: batRef.charging });
    };
    void nav.getBattery().then((b) => {
      if (!mounted) return;
      batRef = b;
      syncBat();
      b.addEventListener('levelchange', syncBat);
      b.addEventListener('chargingchange', syncBat);
    });
    return () => {
      mounted = false;
      if (batRef) {
        batRef.removeEventListener('levelchange', syncBat);
        batRef.removeEventListener('chargingchange', syncBat);
      }
    };
  }, []);

  useEffect(() => {
    if (!session || !gpsEnabled) return;
    if (!('geolocation' in navigator)) {
      setGpsError('Browser ini tidak mendukung GPS Geolocation.');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        setGpsError('');
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = pos.coords.accuracy;
        setCoords({ lat, lng, accuracy });

        const now = Date.now();
        const prevGeo = lastGeocodeRef.current;
        let resolvedAddress = address;
        const shouldGeocode =
          !prevGeo ||
          now - prevGeo.time > 60000 ||
          haversineMeters(prevGeo.lat, prevGeo.lng, lat, lng) > 50;

        if (shouldGeocode) {
          lastGeocodeRef.current = { lat, lng, time: now };
          try {
            const res = await fetch(`/api/geocode/reverse?lat=${lat}&lng=${lng}`);
            if (res.status === 429) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
            const data = (await res.json()) as {
              formattedAddress?: string;
              quotaExceeded?: boolean;
            };
            if (data.quotaExceeded) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
            if (data.formattedAddress) {
              resolvedAddress = data.formattedAddress;
              setAddress(data.formattedAddress);
            }
          } catch {
            // Keep coordinates fallback
          }
        }

        for (const zone of rules.geofences) {
          if (!zone.enabled) continue;
          const dist = haversineMeters(lat, lng, zone.lat, zone.lng);
          const inside = dist <= zone.radiusMeters;
          const wasInside = geofenceInsideRef.current[zone.id];
          if (wasInside !== undefined && wasInside !== inside) {
            if (inside && zone.notifyEnter) {
              sendMessage({
                type: 'alert:event',
                alert: {
                  type: 'geofence_enter',
                  title: `${session.childName} masuk Zona Aman "${zone.name}"`,
                  detail: resolvedAddress || `Koordinat ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                  lat,
                  lng,
                },
              });
            } else if (!inside && zone.notifyExit) {
              sendMessage({
                type: 'alert:event',
                alert: {
                  type: 'geofence_exit',
                  title: `${session.childName} keluar dari Zona Aman "${zone.name}"`,
                  detail: resolvedAddress || `Koordinat ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                  lat,
                  lng,
                },
              });
            }
          }
          geofenceInsideRef.current[zone.id] = inside;
        }
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.'
            : 'Tidak dapat memperoleh sinyal GPS saat ini.'
        );
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [session, gpsEnabled, rules.geofences, address, sendMessage]);

  useEffect(() => {
    if (!session || !connected) return;
    const pushTelemetry = () => {
      sendMessage({
        type: 'telemetry:update',
        telemetry: {
          lat: coords?.lat,
          lng: coords?.lng,
          accuracy: coords?.accuracy,
          address:
            address || (coords ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : undefined),
          battery: battery?.level,
          charging: battery?.charging,
          activeApp: currentBrowseSite ? currentBrowseSite.name : 'WaliAnak',
          screenTimeTodayMinutes: screenTimeMinutes,
          deviceName: session.deviceName,
          timestamp: Date.now(),
        },
      });
    };
    pushTelemetry();
    const timer = setInterval(pushTelemetry, 12000);
    return () => clearInterval(timer);
  }, [
    session,
    connected,
    coords,
    address,
    battery,
    currentBrowseSite,
    screenTimeMinutes,
    sendMessage,
  ]);

  const downtimeActive = isWithinDowntime(
    rules.downtimeEnabled,
    rules.downtimeStart,
    rules.downtimeEnd
  );
  const limitReached = rules.dailyLimitMinutes > 0 && screenTimeMinutes >= rules.dailyLimitMinutes;
  const effectiveLocked = rules.isLocked || downtimeActive || limitReached;

  useEffect(() => {
    if (limitReached && !limitAlertSentRef.current && session && connected) {
      limitAlertSentRef.current = true;
      sendMessage({
        type: 'alert:event',
        alert: {
          type: 'limit_reached',
          title: `Batas screen time harian tercapai (${rules.dailyLimitMinutes} mnt)`,
          detail: 'Perangkat anak telah dikunci otomatis sesuai jadwal batas harian.',
        },
      });
    } else if (!limitReached) {
      limitAlertSentRef.current = false;
    }
  }, [limitReached, rules.dailyLimitMinutes, session, connected, sendMessage]);

  useEffect(() => {
    if (!session || effectiveLocked) return;
    const timer = setInterval(() => {
      setScreenTimeMinutes((prev) => {
        const next = prev + 1;
        localStorage.setItem(
          STORAGE_USAGE_KEY,
          JSON.stringify({ dateKey: getTodayDateKey(), totalMinutes: next })
        );
        if (currentBrowseSite) {
          sendMessage({
            type: 'usage:update',
            usage: {
              appName: currentBrowseSite.name,
              domain: currentBrowseSite.domain,
              category: currentBrowseSite.category,
              minutes: next,
              blocked: false,
              dateKey: getTodayDateKey(),
            },
          });
        }
        return next;
      });
    }, 60000);
    return () => clearInterval(timer);
  }, [session, effectiveLocked, currentBrowseSite, sendMessage]);

  useEffect(() => {
    snapshotGetterRef.current = () => ({
      title: session?.childName || 'Perangkat Anak',
      subtitle: session?.deviceName || 'WaliAnak Companion',
      activeApp: currentBrowseSite ? currentBrowseSite.name : 'Beranda WaliAnak',
      activeUrl: currentBrowseSite ? currentBrowseSite.url : undefined,
      batteryPct: battery?.level,
      charging: battery?.charging,
      screenTimeMinutes,
      dailyLimitMinutes: rules.dailyLimitMinutes,
      isLocked: effectiveLocked,
      address,
      lat: coords?.lat,
      lng: coords?.lng,
      online: connected,
      downtimeText: rules.downtimeEnabled
        ? `${rules.downtimeStart} – ${rules.downtimeEnd}`
        : 'Nonaktif',
    });
  }, [
    session,
    currentBrowseSite,
    battery,
    screenTimeMinutes,
    rules.dailyLimitMinutes,
    rules.downtimeEnabled,
    rules.downtimeStart,
    rules.downtimeEnd,
    effectiveLocked,
    address,
    coords,
    connected,
  ]);

  const handleBrowseUrl = async (rawUrl: string, presetName?: string, presetCategory?: string) => {
    if (!session || !rawUrl.trim()) return;
    setBlockedNotice(null);

    let verdict: { blocked: boolean; reason: string; domain: string } | null = null;
    try {
      const res = await fetch('/api/safe-browse/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ childId: session.childId, url: rawUrl }),
      });
      if (res.ok) {
        const data = (await res.json()) as { blocked?: boolean; reason?: string; domain?: string };
        if (typeof data.blocked === 'boolean' && data.domain) {
          verdict = {
            blocked: data.blocked,
            reason: data.reason || '',
            domain: data.domain,
          };
        }
      }
    } catch {
      // Fallback to local evaluation below
    }

    if (!verdict) {
      verdict = evaluateUrlBlockLocal(rawUrl, rules);
      if (verdict.blocked) {
        sendMessage({
          type: 'alert:event',
          alert: {
            type: 'blocked_site',
            title: `Akses situs diblokir: ${verdict.domain}`,
            detail: verdict.reason,
            timestamp: Date.now(),
          },
        });
      }
    }

    if (verdict.blocked) {
      setCurrentBrowseSite(null);
      setBlockedNotice({ domain: verdict.domain, reason: verdict.reason });
      sendMessage({
        type: 'usage:update',
        usage: {
          appName: presetName || verdict.domain,
          domain: verdict.domain,
          category: presetCategory || 'Diblokir',
          minutes: 1,
          blocked: true,
          dateKey: getTodayDateKey(),
        },
      });
      return;
    }

    const fullUrl =
      rawUrl.startsWith('http://') || rawUrl.startsWith('https://') ? rawUrl : `https://${rawUrl}`;
    const siteInfo = {
      url: fullUrl,
      domain: verdict.domain,
      name: presetName || verdict.domain,
      category: presetCategory || 'Web Umum',
    };
    setCurrentBrowseSite(siteInfo);
    sendMessage({
      type: 'usage:update',
      usage: {
        appName: siteInfo.name,
        domain: siteInfo.domain,
        category: siteInfo.category,
        minutes: Math.max(1, screenTimeMinutes),
        blocked: false,
        dateKey: getTodayDateKey(),
      },
    });
  };

  const handleSendSOS = () => {
    if (!session) return;
    sendMessage({
      type: 'alert:event',
      alert: {
        type: 'sos',
        title: `DARURAT SOS dari ${session.childName}!`,
        detail: address || 'Anak menekan tombol SOS. Segera periksa lokasi atau hubungi anak.',
        lat: coords?.lat,
        lng: coords?.lng,
      },
    });
    setSosNotice('Sinyal SOS & lokasi langsung dikirim ke orang tua.');
    setTimeout(() => setSosNotice(''), 5000);
  };

  const handleUnpair = () => {
    stopWebRTC();
    stopAlarm();
    localStorage.removeItem(STORAGE_SESSION_KEY);
    setSession(null);
  };

  const remainingMinutes = Math.max(0, rules.dailyLimitMinutes - screenTimeMinutes);
  const progressPct =
    rules.dailyLimitMinutes > 0
      ? Math.min(100, Math.round((screenTimeMinutes / rules.dailyLimitMinutes) * 100))
      : 0;
  const ringCircumference = 163.36;

  // PAIRING VIEW
  if (!session) {
    return (
      <div className="min-h-screen bg-[#f1f3f6] flex flex-col justify-between p-4 md:p-8">
        <div className="flex items-center justify-between max-w-2xl w-full mx-auto">
          <button
            type="button"
            onClick={onSwitchToParentMode}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full tg-floating-btn text-xs font-semibold text-slate-700 hover:text-slate-900 min-h-[40px] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#2481CC]" />
            Kembali ke Orang Tua
          </button>
          <PWAInstallButton />
        </div>

        <motion.form
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_OUT }}
          onSubmit={(e) => void handlePairSubmit(e)}
          className="max-w-md w-full mx-auto tg-card rounded-[28px] p-6 md:p-8 space-y-5 my-auto"
        >
          <div className="flex flex-col items-center text-center">
            <div className="w-18 h-18 rounded-full bg-white border border-black/[0.06] p-2.5 flex items-center justify-center shadow-sm mb-3 overflow-hidden">
              <img
                src={APP_LOGO_SRC}
                alt="Logo WaliAnak"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Hubungkan Perangkat Anak</h1>
            <p className="text-sm text-slate-500 mt-1 leading-relaxed">
              Masukkan 6 digit kode pairing dari dasbor WaliAnak di perangkat orang tua.
            </p>
          </div>

          {pairingError && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
              {pairingError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#2481CC] mb-2">
              Kode Pairing 6 Digit
            </label>
            <div className="relative">
              <div className="grid grid-cols-6 gap-2 pointer-events-none">
                {Array.from({ length: 6 }).map((_, idx) => {
                  const char = pairCodeInput[idx] || '';
                  const isCurrent = otpFocused && idx === Math.min(pairCodeInput.length, 5);
                  return (
                    <div
                      key={idx}
                      className={`h-14 rounded-2xl flex items-center justify-center text-2xl font-mono font-bold tabular-nums transition-all ${
                        isCurrent
                          ? 'bg-[#3390EC]/10 ring-2 ring-[#3390EC] text-[#2481CC]'
                          : char
                            ? 'bg-[#f1f3f6] text-slate-900'
                            : 'bg-[#f1f3f6] text-slate-400'
                      }`}
                    >
                      {char || '·'}
                    </div>
                  );
                })}
              </div>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                aria-label="Kode Pairing 6 Digit"
                value={pairCodeInput}
                onFocus={() => setOtpFocused(true)}
                onBlur={() => setOtpFocused(false)}
                onChange={(e) => setPairCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-text"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2481CC] mb-1.5">
              Nama Perangkat Ini
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={deviceNameInput}
              onChange={(e) => setDeviceNameInput(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-[#f1f3f6] text-sm focus:outline-none focus:ring-2 focus:ring-[#3390EC]"
            />
          </div>

          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            disabled={pairingLoading || pairCodeInput.length !== 6}
            className="w-full min-h-[48px] rounded-full bg-[#3390EC] text-white text-sm font-semibold hover:bg-[#2481CC] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {pairingLoading ? 'Menghubungkan...' : 'Hubungkan Sekarang'}
          </motion.button>
        </motion.form>

        <div className="text-center text-xs text-slate-500">
          WaliAnak Companion · Perlindungan Perangkat Anak
        </div>
      </div>
    );
  }

  // PAIRED ACTIVE CHILD COMPANION (TELEGRAM STYLE)
  return (
    <div className="min-h-screen bg-[#f1f3f6] pb-24 flex flex-col">
      {/* Compact Top Header (< 15% cap combined with bottom pill) */}
      <header className="sticky top-0 z-30 h-12 bg-[#f1f3f6]/88 backdrop-blur-md px-4 lg:px-8 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#3390EC] text-white flex items-center justify-center text-xs font-bold shrink-0">
            {session.childName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-sm font-bold text-slate-900 truncate">{session.childName}</span>
            <span className="text-xs font-medium text-[#2481CC] whitespace-nowrap">
              {connected ? 'terhubung' : 'menghubungkan...'}
            </span>
          </div>
        </div>
        <PWAInstallButton />
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 pt-2 md:px-6 space-y-4">
        <AnimatePresence>
          {pendingScreenRequest && !streamActiveLabel && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-4 rounded-[24px] bg-white border border-[#3390EC]/30 shadow-sm space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <Monitor className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Orang Tua Meminta Berbagi Layar
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Ketuk tombol di bawah untuk mengizinkan berbagi layar langsung.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingScreenRequest(false)}
                  className="text-xs font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => void handleStartWebRTC('screen')}
                  className="px-4 py-2 rounded-full bg-[#3390EC] hover:bg-[#2481CC] text-white text-xs font-semibold cursor-pointer"
                >
                  Bagikan Layar Sekarang
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => void handleStartWebRTC('screen', { forceMirror: true })}
                  className="px-4 py-2 rounded-full bg-[#f1f3f6] hover:bg-slate-200/80 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Bagikan Tampilan Aplikasi
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {streamActiveLabel && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-3.5 rounded-[22px] bg-[#3390EC] text-white text-xs font-semibold flex items-center justify-between gap-3 shadow-xs"
            >
              <div className="flex items-center gap-3 min-w-0">
                <video
                  ref={previewVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-12 h-9 rounded-lg object-cover bg-slate-950 shrink-0"
                />
                <div className="flex items-center gap-2 min-w-0">
                  <Camera className="w-4 h-4 shrink-0" />
                  <span className="truncate">{streamActiveLabel}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopWebRTC();
                  sendMessageRef.current({
                    type: 'webrtc:status',
                    error: 'Siaran dihentikan dari perangkat anak',
                  });
                }}
                className="px-3 py-1.5 rounded-full bg-white text-[#2481CC] text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Hentikan
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {alarmActive && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="p-4 rounded-[24px] bg-amber-500 text-white flex items-center justify-between gap-4 shadow-lg"
            >
              <div className="flex items-center gap-3">
                <Volume2 className="w-6 h-6 shrink-0" />
                <div>
                  <div className="text-sm font-bold">Alarm Pencari Berbunyi</div>
                  <div className="text-xs opacity-90">Orang tua membunyikan alarm dari jarak jauh.</div>
                </div>
              </div>
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={stopAlarm}
                className="px-4 py-2 rounded-full bg-white text-amber-900 text-xs font-bold whitespace-nowrap cursor-pointer min-h-[40px]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <VolumeX className="w-4 h-4" />
                  Matikan
                </span>
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {/* TAB 1: HOME */}
          {activeTab === 'home' && (
            <motion.div
              key="child-home"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-4"
            >
              {/* Centered Telegram Profile Hero + 4 Quick Action Tiles */}
              <div className="flex flex-col items-center text-center pt-1">
                <div className="w-18 h-18 rounded-full bg-gradient-to-br from-[#3390EC] to-[#2481CC] text-white flex items-center justify-center text-2xl font-extrabold shadow-sm">
                  {session.childName.slice(0, 1).toUpperCase()}
                </div>
                <h1 className="mt-2.5 text-lg font-bold text-slate-900">{session.childName}</h1>
                <div className="text-xs text-[#2481CC] font-medium">
                  {session.deviceName}
                  {battery ? ` · Baterai ${battery.level}%` : ''}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full mt-4">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setGpsEnabled((prev) => !prev)}
                    className={`rounded-[20px] py-3 px-2 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors ${
                      gpsEnabled ? 'bg-[#3390EC] text-white' : 'bg-white text-slate-800'
                    }`}
                  >
                    <MapPin className="w-5 h-5" />
                    <span className="text-[11px] font-semibold whitespace-nowrap">
                      {gpsEnabled ? 'GPS Aktif' : 'Bagikan GPS'}
                    </span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      if (isScreenStreaming) {
                        stopWebRTC();
                        sendMessageRef.current({
                          type: 'webrtc:status',
                          error: 'Berbagi layar dihentikan oleh perangkat anak',
                        });
                      } else {
                        void handleStartWebRTC('screen');
                      }
                    }}
                    className={`rounded-[20px] py-3 px-2 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors ${
                      isScreenStreaming
                        ? 'bg-amber-500 text-white'
                        : 'bg-white hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <Monitor className={`w-5 h-5 ${isScreenStreaming ? 'text-white' : 'text-amber-500'}`} />
                    <span className="text-[11px] font-semibold whitespace-nowrap">
                      {isScreenStreaming ? 'Layar Aktif' : 'Bagikan Layar'}
                    </span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setActiveTab('browser')}
                    className="rounded-[20px] bg-white hover:bg-slate-50 text-slate-800 py-3 px-2 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                  >
                    <Globe className="w-5 h-5 text-[#2481CC]" />
                    <span className="text-[11px] font-semibold whitespace-nowrap">Browser Aman</span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={handleSendSOS}
                    className="rounded-[20px] bg-rose-500 hover:bg-rose-600 text-white py-3 px-2 flex flex-col items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                  >
                    <AlertOctagon className="w-5 h-5" />
                    <span className="text-[11px] font-semibold whitespace-nowrap">Darurat SOS</span>
                  </motion.button>
                </div>

                {sosNotice && (
                  <p className="mt-3 text-xs font-semibold text-emerald-700 bg-emerald-50 px-4 py-2 rounded-full">
                    {sosNotice}
                  </p>
                )}
              </div>

              {/* Quota Card + Grouped Rules List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                <div className="tg-card rounded-[24px] p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-[#2481CC]">Sisa Kuota Hari Ini</div>
                    <div className="mt-1 text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                      {remainingMinutes} mnt
                    </div>
                    <div className="text-xs text-slate-500 mt-1 tabular-nums">
                      Terpakai {screenTimeMinutes} / {rules.dailyLimitMinutes} menit
                    </div>
                  </div>
                  <div className="w-16 h-16 shrink-0 relative flex items-center justify-center">
                    <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                      <circle cx="32" cy="32" r="26" stroke="#E5E9F0" strokeWidth="6" fill="none" />
                      <motion.circle
                        cx="32"
                        cy="32"
                        r="26"
                        stroke={progressPct >= 90 ? '#EF4444' : '#3390EC'}
                        strokeWidth="6"
                        fill="none"
                        strokeDasharray={ringCircumference}
                        initial={{ strokeDashoffset: ringCircumference }}
                        animate={{
                          strokeDashoffset: ringCircumference * (1 - progressPct / 100),
                        }}
                        transition={{ duration: 0.45, ease: EASE_OUT }}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute text-xs font-mono font-bold tabular-nums text-slate-800">
                      {progressPct}%
                    </span>
                  </div>
                </div>

                <div className="tg-card rounded-[24px] p-5 flex flex-col justify-between space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#2481CC]">Lokasi Perangkat</span>
                    {battery && (
                      <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold text-slate-600">
                        <Battery className="w-4 h-4" />
                        {battery.level}%
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-medium text-slate-800 leading-snug">
                    {coords
                      ? address || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                      : gpsError || 'Ketuk tombol Bagikan GPS di atas untuk mengaktifkan.'}
                  </div>
                </div>
              </div>

              {/* Telegram-Style Grouped Active Rules Card */}
              <div className="tg-card rounded-[24px] overflow-hidden">
                <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                  Aturan Aktif dari Orang Tua
                </div>

                <div className="px-5 py-3 flex items-center gap-3.5">
                  <span className="w-9 h-9 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">Jadwal Downtime</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {rules.downtimeEnabled
                        ? `${rules.downtimeStart} – ${rules.downtimeEnd}`
                        : 'Nonaktif'}
                    </div>
                  </div>
                </div>
                <div className="ml-[70px] border-b border-slate-100" />

                <div className="px-5 py-3 flex items-center gap-3.5">
                  <span className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                    <Shield className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">Kategori Dibatasi</div>
                    <div className="text-xs text-slate-500 truncate">
                      {rules.blockedCategories.length > 0
                        ? rules.blockedCategories.join(', ')
                        : 'Tidak ada kategori dibatasi'}
                    </div>
                  </div>
                </div>
                <div className="ml-[70px] border-b border-slate-100" />

                <div className="px-5 py-3 flex items-center gap-3.5">
                  <span className="w-9 h-9 rounded-full bg-rose-500 text-white flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">Domain Diblokir</div>
                    <div className="text-xs text-slate-500 font-mono truncate">
                      {rules.blockedDomains.length > 0 ? rules.blockedDomains.join(', ') : 'Tidak ada'}
                    </div>
                  </div>
                </div>
                <div className="ml-[70px] border-b border-slate-100" />

                <button
                  type="button"
                  onClick={() => void grantMediaPermissions()}
                  className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f1f3f6]/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 ${
                        mediaPermState === 'ready' ? 'bg-emerald-500' : 'bg-[#3390EC]'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {mediaPermState === 'ready'
                          ? 'Izin Kamera & Mikrofon Aktif'
                          : 'Aktifkan Izin Kamera & Mikrofon'}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {mediaPermMsg || 'Ketuk agar kamera & alarm siap dipakai orang tua'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              </div>
            </motion.div>
          )}

          {/* TAB 2: SAFE BROWSER */}
          {activeTab === 'browser' && (
            <motion.div
              key="child-browser"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-4"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleBrowseUrl(urlInput);
                }}
                className="flex gap-2"
              >
                <div className="flex-1 flex items-center gap-2.5 px-4 bg-white rounded-full shadow-xs">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Ketik alamat situs (mis. wikipedia.org)"
                    className="w-full py-3 bg-transparent text-sm focus:outline-none"
                  />
                </div>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="submit"
                  className="px-5 min-h-[44px] rounded-full bg-[#3390EC] text-white text-xs font-semibold hover:bg-[#2481CC] cursor-pointer whitespace-nowrap shadow-xs"
                >
                  Buka
                </motion.button>
              </form>

              <AnimatePresence>
                {blockedNotice && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    className="bg-rose-50 border border-rose-200 rounded-[24px] p-6 text-center space-y-2"
                  >
                    <XCircle className="w-10 h-10 text-rose-600 mx-auto" />
                    <h3 className="text-base font-bold text-rose-900">Akses Situs Diblokir</h3>
                    <p className="text-xs text-rose-700 max-w-sm mx-auto">
                      {blockedNotice.reason} Pemberitahuan telah dikirim ke perangkat orang tua.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>

              {currentBrowseSite && (
                <div className="tg-card rounded-[24px] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {currentBrowseSite.name}
                      </div>
                      <div className="text-xs font-mono text-[#2481CC] truncate">
                        {currentBrowseSite.domain}
                      </div>
                    </div>
                    <a
                      href={currentBrowseSite.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#3390EC] text-white text-xs font-semibold whitespace-nowrap min-h-[40px]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka Halaman
                    </a>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Situs ini diizinkan oleh filter orang tua. Durasi penggunaan tercatat otomatis ke kuota screen time harian.
                  </p>
                </div>
              )}

              <div className="tg-card rounded-[24px] overflow-hidden">
                <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                  Pintasan Situs Populer (Uji Filter Langsung)
                </div>
                {QUICK_SITES.map((site, idx) => (
                  <div key={site.url}>
                    <button
                      type="button"
                      onClick={() => void handleBrowseUrl(site.url, site.name, site.category)}
                      className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f1f3f6]/60 transition-colors cursor-pointer min-h-[56px]"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-full ${site.color} text-white flex items-center justify-center shrink-0`}
                        >
                          <Globe className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {site.name}
                          </div>
                          <div className="text-xs text-slate-500">{site.category}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                    {idx < QUICK_SITES.length - 1 && (
                      <div className="ml-[70px] border-b border-slate-100" />
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* TAB 3: GEOFENCE ZONES */}
          {activeTab === 'zones' && (
            <motion.div
              key="child-zones"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="tg-card rounded-[24px] overflow-hidden"
            >
              <div className="px-5 pt-4 pb-2 text-xs font-semibold text-[#2481CC]">
                Zona Aman Terdaftar
              </div>
              {rules.geofences.length === 0 ? (
                <p className="px-5 pb-6 pt-2 text-sm text-slate-500">
                  Orang tua belum menetapkan zona aman di peta.
                </p>
              ) : (
                <div>
                  {rules.geofences.map((z, idx) => {
                    const dist = coords
                      ? Math.round(haversineMeters(coords.lat, coords.lng, z.lat, z.lng))
                      : null;
                    const inside = dist !== null && dist <= z.radiusMeters;
                    return (
                      <div key={z.id}>
                        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                              <MapPin className="w-4 h-4" />
                            </span>
                            <div>
                              <div className="text-sm font-semibold text-slate-900">{z.name}</div>
                              <div className="text-xs font-mono tabular-nums text-slate-500">
                                Radius {z.radiusMeters} m {dist !== null ? `· Jarak ${dist} m` : ''}
                              </div>
                            </div>
                          </div>
                          {dist !== null && (
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                                inside ? 'text-emerald-600' : 'text-amber-600'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              {inside ? 'Di Dalam' : 'Di Luar'}
                            </span>
                          )}
                        </div>
                        {idx < rules.geofences.length - 1 && (
                          <div className="ml-[70px] border-b border-slate-100" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 4: DEVICE */}
          {activeTab === 'device' && (
            <motion.div
              key="child-device"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-4"
            >
              <div className="tg-card rounded-[24px] overflow-hidden">
                <div className="px-5 pt-4 pb-1.5 text-xs font-semibold text-[#2481CC]">
                  Informasi Perangkat
                </div>
                <div className="px-5 py-3">
                  <div className="text-sm font-semibold text-slate-900">{session.childName}</div>
                  <div className="text-xs text-slate-500">Nama Profil Anak</div>
                </div>
                <div className="ml-5 border-b border-slate-100" />
                <div className="px-5 py-3">
                  <div className="text-sm font-semibold text-slate-900">{session.deviceName}</div>
                  <div className="text-xs text-slate-500">Label Perangkat</div>
                </div>
                <div className="ml-5 border-b border-slate-100" />
                <div className="px-5 py-3">
                  <div
                    className={`text-sm font-semibold ${
                      connected ? 'text-[#2481CC]' : 'text-amber-600'
                    }`}
                  >
                    {connected ? 'Terhubung secara real-time' : 'Menghubungkan ulang...'}
                  </div>
                  <div className="text-xs text-slate-500">Status Koneksi</div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={onSwitchToParentMode}
                  className="flex-1 min-h-[44px] rounded-full bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 shadow-xs cursor-pointer"
                >
                  Beralih ke Dasbor Orang Tua
                </button>
                <button
                  type="button"
                  onClick={handleUnpair}
                  className="flex-1 min-h-[44px] rounded-full bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <Unlink className="w-4 h-4" />
                  Putuskan Tautan Perangkat
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* FLOATING FROSTED PILL BOTTOM TAB BAR (TELEGRAM STYLE) */}
      <nav className="fixed bottom-2.5 left-3 right-3 max-w-md mx-auto z-30 tg-pill-glass rounded-full p-1">
        <div className="grid grid-cols-4 h-[52px]">
          {[
            { id: 'home' as ChildTab, label: 'Beranda', icon: Home },
            { id: 'browser' as ChildTab, label: 'Browser', icon: Globe },
            { id: 'zones' as ChildTab, label: 'Zona', icon: MapPin },
            { id: 'device' as ChildTab, label: 'Profil', icon: Smartphone },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full cursor-pointer ${
                  active ? 'text-[#2481CC]' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="childBottomTab"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0.5 rounded-full bg-[#3390EC]/12"
                  />
                )}
                <Icon className="w-4 h-4 relative z-10" />
                <span className="text-[10px] font-semibold tracking-tight relative z-10 whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* FULL-SCREEN PARENTAL LOCK OVERLAY */}
      <AnimatePresence>
        {effectiveLocked && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="flex flex-col items-center"
            >
              <div className="w-16 h-16 rounded-full bg-[#3390EC]/25 border border-[#3390EC] flex items-center justify-center mb-5">
                <Lock className="w-8 h-8 text-[#3390EC]" />
              </div>
              <h2 className="text-2xl font-bold max-w-sm">Perangkat Sedang Dikunci</h2>
              <p className="mt-3 text-sm text-slate-300 max-w-sm leading-relaxed">
                {limitReached
                  ? `Batas screen time harian (${rules.dailyLimitMinutes} menit) telah tercapai.`
                  : downtimeActive
                    ? `Jadwal istirahat aktif (${rules.downtimeStart} – ${rules.downtimeEnd}).`
                    : rules.lockMessage}
              </p>

              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={handleSendSOS}
                className="mt-8 px-6 min-h-[48px] rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-lg"
              >
                <AlertOctagon className="w-4 h-4" />
                Panggilan Darurat SOS
              </motion.button>
              {sosNotice && <p className="mt-3 text-xs text-emerald-400">{sosNotice}</p>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
