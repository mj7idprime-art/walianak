import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  Mic,
  Monitor,
  VideoOff,
  Download,
  Volume2,
  VolumeX,
  RefreshCw,
  ExternalLink,
  Maximize2,
  Minimize2,
  Expand,
} from 'lucide-react';
import type { StreamKind } from '../types';
import { acquireScreenShareStream, type ScreenMirrorSnapshot } from '../utils/screenCapture';

interface RemoteMonitorPanelProps {
  childId: string;
  childName: string;
  childDeviceName?: string;
  childOnline: boolean;
  batteryPct?: number;
  address?: string;
  screenTimeMinutes?: number;
  dailyLimitMinutes?: number;
  isLocked?: boolean;
  sendMessage: (data: Record<string, unknown>) => void;
  incomingSignal: Record<string, unknown> | null;
}

type MonitorSource = 'remote' | 'local';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

async function acquireLocalMedia(
  kind: StreamKind,
  getSnapshot: () => ScreenMirrorSnapshot
): Promise<{ stream: MediaStream; screenMode?: 'display' | 'mirror'; cleanup?: () => void }> {
  if (kind === 'screen') {
    const res = await acquireScreenShareStream(getSnapshot, false);
    return { stream: res.stream, screenMode: res.mode, cleanup: res.cleanup };
  }

  if (!navigator.mediaDevices) {
    throw new Error('Browser tidak mendukung akses kamera/mikrofon (pastikan HTTPS).');
  }

  if (kind === 'audio') {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    return { stream };
  }

  const facing = kind === 'camera_front' ? 'user' : 'environment';
  try {
    return {
      stream: await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      }),
    };
  } catch {
    try {
      return {
        stream: await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        }),
      };
    } catch {
      return {
        stream: await navigator.mediaDevices.getUserMedia({ video: true, audio: false }),
      };
    }
  }
}

export const RemoteMonitorPanel: React.FC<RemoteMonitorPanelProps> = ({
  childId,
  childName,
  childDeviceName,
  childOnline,
  batteryPct,
  address,
  screenTimeMinutes = 0,
  dailyLimitMinutes = 120,
  isLocked = false,
  sendMessage,
  incomingSignal,
}) => {
  const [sourceMode, setSourceMode] = useState<MonitorSource>(childOnline ? 'remote' : 'local');
  const [activeStream, setActiveStream] = useState<StreamKind | null>(null);
  const [streamStatus, setStreamStatus] = useState<string>('Siap dihubungkan');
  const [hasMedia, setHasMedia] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [snapshotNotice, setSnapshotNotice] = useState('');
  const [isIframe, setIsIframe] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('cover');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenCleanupRef = useRef<(() => void) | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const processedSignalSeqRef = useRef<number>(0);
  const activeStreamRef = useRef<StreamKind | null>(null);
  const audioMonitorRef = useRef<{ ctx: AudioContext; raf: number } | null>(null);
  const snapshotGetterRef = useRef<() => ScreenMirrorSnapshot>(() => ({
    title: childName,
    subtitle: childDeviceName || 'Perangkat',
    activeApp: 'Dasbor WaliAnak',
    screenTimeMinutes,
    dailyLimitMinutes,
    isLocked,
    online: childOnline,
  }));

  useEffect(() => {
    setIsIframe(window.self !== window.top);
  }, []);

  useEffect(() => {
    snapshotGetterRef.current = () => ({
      title: childName,
      subtitle: childDeviceName || 'Pratinjau Perangkat Ini',
      activeApp: 'Pemantauan Langsung WaliAnak',
      activeUrl: window.location.origin,
      batteryPct,
      screenTimeMinutes,
      dailyLimitMinutes,
      isLocked,
      address,
      online: childOnline,
    });
  }, [
    childName,
    childDeviceName,
    batteryPct,
    screenTimeMinutes,
    dailyLimitMinutes,
    isLocked,
    address,
    childOnline,
  ]);

  useEffect(() => {
    activeStreamRef.current = activeStream;
    if (activeStream === 'screen') {
      setFitMode('contain');
    } else if (activeStream === 'camera_front' || activeStream === 'camera_back') {
      setFitMode('cover');
    }
  }, [activeStream]);

  useEffect(() => {
    if (childOnline && !activeStream) {
      setSourceMode('remote');
    }
  }, [childOnline, activeStream]);

  const stopAudioMeter = useCallback(() => {
    if (audioMonitorRef.current) {
      cancelAnimationFrame(audioMonitorRef.current.raf);
      void audioMonitorRef.current.ctx.close().catch(() => {});
      audioMonitorRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startAudioMeter = useCallback(
    (stream: MediaStream) => {
      stopAudioMeter();
      if (stream.getAudioTracks().length === 0) return;
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = Math.min(100, Math.round((sum / data.length / 180) * 100));
          setMicLevel(avg);
          audioMonitorRef.current = {
            ctx,
            raf: requestAnimationFrame(tick),
          };
        };
        audioMonitorRef.current = { ctx, raf: requestAnimationFrame(tick) };
      } catch {
        // Ignore AudioContext meter failure
      }
    },
    [stopAudioMeter]
  );

  const attachMediaStream = useCallback(
    async (stream: MediaStream, kind: StreamKind, forceMute: boolean) => {
      setHasMedia(true);
      setStreamStatus('Siaran langsung aktif');
      startAudioMeter(stream);

      const hasVideo = stream.getVideoTracks().length > 0;
      if (hasVideo && videoRef.current) {
        if (videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
        videoRef.current.muted = forceMute;
        setIsMuted(forceMute);
        try {
          await videoRef.current.play();
        } catch {
          videoRef.current.muted = true;
          setIsMuted(true);
          await videoRef.current.play().catch(() => {});
        }
      } else if (audioRef.current) {
        if (audioRef.current.srcObject !== stream) {
          audioRef.current.srcObject = stream;
        }
        audioRef.current.muted = forceMute;
        setIsMuted(forceMute);
        try {
          await audioRef.current.play();
        } catch {
          audioRef.current.muted = true;
          setIsMuted(true);
        }
      }
      if (kind === 'audio') {
        setStreamStatus('Audio mikrofon aktif');
      }
    },
    [startAudioMeter]
  );

  const cleanupStreams = useCallback(
    (notifyChild: boolean) => {
      stopAudioMeter();
      if (notifyChild) {
        sendMessage({ type: 'webrtc:request', active: false });
      }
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
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      if (audioRef.current) {
        audioRef.current.srcObject = null;
      }
      pendingCandidatesRef.current = [];
      setHasMedia(false);
    },
    [sendMessage, stopAudioMeter]
  );

  useEffect(() => {
    return () => {
      cleanupStreams(false);
    };
  }, [childId, cleanupStreams]);

  useEffect(() => {
    if (!incomingSignal || sourceMode !== 'remote') return;

    const seq = Number(incomingSignal._seq || 0);
    if (seq && seq === processedSignalSeqRef.current) return;
    if (seq && Date.now() - Math.floor(seq) > 15000) return;
    if (seq) processedSignalSeqRef.current = seq;

    const msgType = String(incomingSignal.type || '');
    if (msgType === 'webrtc:status') {
      const infoMsg = incomingSignal.info ? String(incomingSignal.info) : '';
      const errorMsg = incomingSignal.error ? String(incomingSignal.error) : '';
      if (infoMsg) {
        setStreamStatus(infoMsg);
        return;
      }
      if (errorMsg) {
        setStreamStatus(errorMsg);
        setActiveStream(null);
        setIsFullscreen(false);
        cleanupStreams(false);
      }
      return;
    }

    if (msgType !== 'webrtc:signal') return;

    const signalType = String(incomingSignal.signalType || '');

    const handleOffer = async () => {
      try {
        const offeredKind =
          (incomingSignal.streamType as StreamKind | undefined) ||
          activeStreamRef.current ||
          'camera_back';
        setActiveStream(offeredKind);

        if (pcRef.current) {
          pcRef.current.close();
        }
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sendMessage({
              type: 'webrtc:signal',
              signalType: 'candidate',
              candidate: ev.candidate.toJSON(),
            });
          }
        };

        pc.ontrack = (ev) => {
          const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
          void attachMediaStream(remoteStream, offeredKind, false);
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setStreamStatus(
              offeredKind === 'screen'
                ? 'Berbagi layar langsung terhubung'
                : offeredKind === 'audio'
                  ? 'Audio mikrofon perangkat anak aktif'
                  : 'Kamera jarak jauh aktif'
            );
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setStreamStatus('Koneksi WebRTC terputus');
          }
        };

        const sdp = incomingSignal.sdp as RTCSessionDescriptionInit;
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));

        for (const cand of pendingCandidatesRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        pendingCandidatesRef.current = [];

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        sendMessage({
          type: 'webrtc:signal',
          signalType: 'answer',
          sdp: answer,
        });
      } catch (err) {
        setStreamStatus(err instanceof Error ? err.message : 'Gagal membuka koneksi WebRTC');
      }
    };

    if (signalType === 'offer') {
      void handleOffer();
    } else if (signalType === 'candidate' && incomingSignal.candidate) {
      const cand = incomingSignal.candidate as RTCIceCandidateInit;
      if (pcRef.current && pcRef.current.remoteDescription) {
        void pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
      } else {
        pendingCandidatesRef.current.push(cand);
      }
    }
  }, [incomingSignal, sourceMode, attachMediaStream, cleanupStreams, sendMessage]);

  const startStream = async (kind: StreamKind, overrideSource?: MonitorSource) => {
    const mode = overrideSource || sourceMode;
    cleanupStreams(mode === 'remote');
    setActiveStream(kind);

    if (mode === 'local') {
      setStreamStatus(
        kind === 'screen'
          ? 'Memulai berbagi layar...'
          : 'Mengaktifkan sensor perangkat ini...'
      );
      try {
        const result = await acquireLocalMedia(kind, () => snapshotGetterRef.current());
        localStreamRef.current = result.stream;
        if (result.cleanup) {
          screenCleanupRef.current = result.cleanup;
        }
        result.stream.getTracks().forEach((track) => {
          track.onended = () => {
            setActiveStream(null);
            setStreamStatus('Siaran dihentikan');
            cleanupStreams(false);
          };
        });
        await attachMediaStream(result.stream, kind, kind !== 'audio');
        if (kind === 'screen' && result.screenMode === 'mirror') {
          setStreamStatus(
            'Berbagi tampilan aplikasi langsung (buka di tab penuh jika ingin tangkap layar sistem penuh)'
          );
        } else if (kind === 'screen') {
          setStreamStatus('Berbagi layar sistem aktif');
        }
      } catch (err) {
        setActiveStream(null);
        setStreamStatus(
          err instanceof Error
            ? `Gagal mengakses kamera/mikrofon/layar: ${err.message}`
            : 'Izin kamera, mikrofon, atau layar ditolak oleh browser.'
        );
      }
      return;
    }

    if (!childOnline) {
      setActiveStream(null);
      setStreamStatus('Perangkat anak offline. Gunakan tab "Kamera Perangkat Ini" untuk uji langsung.');
      return;
    }

    setStreamStatus(
      kind === 'screen'
        ? 'Meminta perangkat anak membagikan layar...'
        : 'Meminta izin kamera/mikrofon dari perangkat anak...'
    );
    sendMessage({
      type: 'webrtc:request',
      streamType: kind,
      active: true,
    });
  };

  const stopStream = () => {
    setActiveStream(null);
    setStreamStatus('Siaran dihentikan');
    cleanupStreams(sourceMode === 'remote');
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
    if (audioRef.current) audioRef.current.muted = next;
  };

  const takeSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const link = document.createElement('a');
    link.download = `walinak-${childName.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setSnapshotNotice('Foto PNG tersimpan');
    setTimeout(() => setSnapshotNotice(''), 2500);
  };

  const modes = [
    {
      id: 'camera_back' as StreamKind,
      title: 'Kamera Belakang',
      subtitle: 'Lihat sekitar',
      icon: Camera,
      color: 'bg-[#3390EC]',
    },
    {
      id: 'camera_front' as StreamKind,
      title: 'Kamera Depan',
      subtitle: 'Pantau wajah',
      icon: RefreshCw,
      color: 'bg-indigo-500',
    },
    {
      id: 'audio' as StreamKind,
      title: 'Dengar Sekitar',
      subtitle: 'Mikrofon langsung',
      icon: Mic,
      color: 'bg-emerald-500',
    },
    {
      id: 'screen' as StreamKind,
      title: 'Layar Perangkat',
      subtitle: 'Berbagi layar',
      icon: Monitor,
      color: 'bg-amber-500',
    },
  ];

  const canActivate = sourceMode === 'local' || childOnline;

  return (
    <div className="space-y-4">
      <div className="tg-card rounded-[24px] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="text-xs font-semibold text-[#2481CC]">
              {sourceMode === 'remote' ? 'Siaran Jarak Jauh WebRTC' : 'Kamera & Sensor Perangkat Ini'}
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">
              Kamera, Audio & Layar {sourceMode === 'remote' ? childName : '(Pratinjau Lokal)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{streamStatus}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#f1f3f6] rounded-full">
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  setSourceMode('remote');
                  setStreamStatus(
                    childOnline ? 'Siap terhubung ke perangkat anak' : 'Perangkat anak sedang offline'
                  );
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sourceMode === 'remote'
                    ? 'bg-white text-[#2481CC] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Perangkat Anak
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  setSourceMode('local');
                  setStreamStatus('Siap mengaktifkan kamera & mikrofon perangkat ini');
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sourceMode === 'local'
                    ? 'bg-white text-[#2481CC] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kamera Perangkat Ini
              </button>
            </div>

            {activeStream === 'screen' && isIframe && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#3390EC]/12 text-[#2481CC] text-xs font-semibold hover:bg-[#3390EC]/20 transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka Tab Penuh
              </a>
            )}

            {activeStream && (
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={stopStream}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <VideoOff className="w-4 h-4" />
                Hentikan
              </motion.button>
            )}
          </div>
        </div>

        {/* 4 Camera/Audio/Screen Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {modes.map((m) => {
            const Icon = m.icon;
            const active = activeStream === m.id;
            return (
              <motion.button
                whileTap={{ scale: 0.96 }}
                key={m.id}
                type="button"
                onClick={() => void startStream(m.id)}
                className={`p-2.5 sm:p-3.5 rounded-[20px] text-left transition-colors cursor-pointer flex items-center gap-2.5 sm:gap-3 ${
                  active
                    ? 'bg-[#3390EC]/12 ring-2 ring-[#3390EC] text-slate-900'
                    : !canActivate
                      ? 'bg-[#f1f3f6]/60 text-slate-500 hover:bg-[#f1f3f6]'
                      : 'bg-[#f1f3f6] hover:bg-slate-200/70 text-slate-800'
                }`}
              >
                <span
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full ${m.color} text-white flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight">{m.title}</div>
                  <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                    {m.subtitle}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>

        <div
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 bg-slate-950 flex items-center justify-center p-2 sm:p-4'
              : 'relative rounded-[22px] overflow-hidden bg-slate-950 h-[56vh] min-h-[380px] sm:min-h-[460px] lg:min-h-[540px] max-h-[680px] w-full flex items-center justify-center'
          }
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className={`w-full h-full transition-opacity duration-200 ${
              fitMode === 'cover' ? 'object-cover' : 'object-contain'
            } ${
              activeStream && activeStream !== 'audio' && hasMedia
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none absolute inset-0'
            }`}
          />
          <audio ref={audioRef} autoPlay className="hidden" />

          {activeStream === 'audio' && hasMedia && (
            <div className="flex flex-col items-center text-white p-6 text-center z-10">
              <div className="w-16 h-16 rounded-full bg-[#3390EC]/25 border border-[#3390EC] flex items-center justify-center mb-3">
                <Volume2 className="w-8 h-8 text-[#3390EC]" />
              </div>
              <p className="text-base font-semibold">Mikrofon Sekitar Aktif</p>
              <p className="text-xs text-slate-400 mt-1">
                {sourceMode === 'remote'
                  ? `Suara mikrofon dari ${childName} sedang diputar langsung.`
                  : 'Mikrofon perangkat ini aktif mendeteksi level suara.'}
              </p>
              <div className="mt-4 w-48 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#3390EC] transition-all duration-75 rounded-full"
                  style={{ width: `${Math.max(6, micLevel)}%` }}
                />
              </div>
            </div>
          )}

          {(!activeStream || !hasMedia) && (
            <div className="text-center p-6 max-w-sm z-10">
              <Camera className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-200">
                {sourceMode === 'local'
                  ? activeStream
                    ? streamStatus
                    : 'Ketuk Kamera Belakang, Kamera Depan, Audio, atau Layar di atas'
                  : childOnline
                    ? activeStream
                      ? streamStatus
                      : 'Pilih salah satu mode pemantauan perangkat anak di atas'
                    : 'Perangkat anak belum terhubung secara online'}
              </p>
              {sourceMode === 'remote' && !childOnline && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('local');
                    void startStream('camera_front', 'local');
                  }}
                  className="mt-4 px-4 py-2 rounded-full bg-[#3390EC] hover:bg-[#2481CC] text-white text-xs font-semibold cursor-pointer"
                >
                  Aktifkan Kamera Perangkat Ini
                </button>
              )}
            </div>
          )}

          {hasMedia && (
            <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 z-20">
              {activeStream !== 'audio' && (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => setFitMode((prev) => (prev === 'cover' ? 'contain' : 'cover'))}
                  aria-label="Ubah skala tampilan"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/90 backdrop-blur-md hover:bg-white text-slate-900 text-xs font-semibold shadow-lg cursor-pointer"
                >
                  <Expand className="w-3.5 h-3.5 text-[#2481CC]" />
                  <span>{fitMode === 'cover' ? 'Asli' : 'Isi Layar'}</span>
                </motion.button>
              )}

              {activeStream !== 'audio' && (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => setIsFullscreen((prev) => !prev)}
                  aria-label={isFullscreen ? 'Keluar layar penuh' : 'Perbesar layar penuh'}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/90 backdrop-blur-md hover:bg-white text-slate-900 text-xs font-semibold shadow-lg cursor-pointer"
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-[#2481CC]" />
                      <span>Kecilkan</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-[#2481CC]" />
                      <span>Perbesar</span>
                    </>
                  )}
                </motion.button>
              )}

              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={toggleMute}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/90 backdrop-blur-md hover:bg-white text-slate-900 text-xs font-semibold shadow-lg cursor-pointer"
              >
                {isMuted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                    <span>Bisu</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#2481CC]" />
                    <span>Suara</span>
                  </>
                )}
              </motion.button>

              {activeStream !== 'audio' && (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={takeSnapshot}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#3390EC] hover:bg-[#2481CC] text-white text-xs font-semibold shadow-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{snapshotNotice || 'Simpan Foto'}</span>
                </motion.button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
