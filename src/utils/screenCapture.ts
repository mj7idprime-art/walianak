import type { ChildRulesPayload } from '../types';

export interface ScreenMirrorSnapshot {
  title: string;
  subtitle: string;
  activeApp: string;
  activeUrl?: string;
  batteryPct?: number;
  charging?: boolean;
  screenTimeMinutes: number;
  dailyLimitMinutes: number;
  isLocked: boolean;
  address?: string;
  lat?: number;
  lng?: number;
  online: boolean;
  downtimeText?: string;
}

export interface ScreenCaptureResult {
  stream: MediaStream;
  mode: 'display' | 'mirror';
  cleanup: () => void;
}

export function createLiveScreenMirrorStream(
  getSnapshot: () => ScreenMirrorSnapshot
): ScreenCaptureResult {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');

  const drawFrame = () => {
    if (!ctx) return;
    const snap = getSnapshot();
    const w = canvas.width;
    const h = canvas.height;

    // Background
    ctx.fillStyle = '#F1F3F6';
    ctx.fillRect(0, 0, w, h);

    // Top Telegram Status Header
    ctx.fillStyle = '#3390EC';
    ctx.fillRect(0, 0, w, 78);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(`WaliAnak · ${snap.title}`, 36, 48);

    const nowStr = new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    ctx.font = '600 20px ui-monospace, monospace';
    const rightMeta = `${nowStr}${
      typeof snap.batteryPct === 'number'
        ? `  |  Baterai ${snap.batteryPct}%${snap.charging ? ' (Isi)' : ''}`
        : ''
    }`;
    const metaWidth = ctx.measureText(rightMeta).width;
    ctx.fillText(rightMeta, w - metaWidth - 36, 46);

    // Live indicator pill
    ctx.fillStyle = snap.online ? '#10B981' : '#F59E0B';
    ctx.beginPath();
    ctx.roundRect(36, 102, 270, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      snap.online ? '● SIARAN LAYAR AKTIF' : '● PRATINJAU LAYAR LOKAL',
      54,
      127
    );

    ctx.fillStyle = '#64748B';
    ctx.font = '500 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(snap.subtitle, 326, 127);

    // Card 1: Active Screen / Browser Activity
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(36, 162, 740, 260, 24);
    ctx.fill();

    ctx.fillStyle = '#2481CC';
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('AKTIVITAS LAYAR SAAT INI', 66, 202);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(snap.activeApp.slice(0, 34), 66, 252);

    ctx.fillStyle = '#475569';
    ctx.font = '500 20px ui-monospace, monospace';
    ctx.fillText((snap.activeUrl || 'Tampilan Beranda WaliAnak').slice(0, 54), 66, 294);

    // Lock badge inside Card 1
    ctx.fillStyle = snap.isLocked ? '#FEE2E2' : '#DCFCE7';
    ctx.beginPath();
    ctx.roundRect(66, 336, 290, 48, 24);
    ctx.fill();
    ctx.fillStyle = snap.isLocked ? '#B91C1C' : '#15803D';
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      snap.isLocked ? 'Status: Layar Terkunci' : 'Status: Perangkat Aktif',
      88,
      366
    );

    // Card 2: Screen Time Quota
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(800, 162, 444, 260, 24);
    ctx.fill();

    ctx.fillStyle = '#2481CC';
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('KUOTA SCREEN TIME', 830, 202);

    const limit = Math.max(1, snap.dailyLimitMinutes || 120);
    const pct = Math.min(100, Math.round((snap.screenTimeMinutes / limit) * 100));
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 42px ui-monospace, monospace';
    ctx.fillText(`${snap.screenTimeMinutes} / ${limit} mnt`, 830, 262);

    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(830, 304, 384, 22, 11);
    ctx.fill();

    ctx.fillStyle = pct >= 90 ? '#EF4444' : '#3390EC';
    ctx.beginPath();
    ctx.roundRect(830, 304, Math.max(22, Math.round((384 * pct) / 100)), 22, 11);
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Terpakai ${pct}% dari batas harian`, 830, 366);

    // Card 3: Location & Downtime Bar
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(36, 446, w - 72, 232, 24);
    ctx.fill();

    ctx.fillStyle = '#2481CC';
    ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('LOKASI & ATURAN AKTIF', 66, 488);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
    const locLine =
      snap.address ||
      (typeof snap.lat === 'number' && typeof snap.lng === 'number'
        ? `Koordinat GPS: ${snap.lat.toFixed(5)}, ${snap.lng.toFixed(5)}`
        : 'GPS belum diaktifkan oleh perangkat anak');
    ctx.fillText(locLine.slice(0, 74), 66, 536);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `Jadwal Downtime: ${snap.downtimeText || 'Nonaktif'}`,
      66,
      588
    );

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      'Catatan: Tampilan cermin aplikasi langsung (buka di tab browser penuh untuk tangkap layar sistem penuh).',
      66,
      642
    );
  };

  drawFrame();
  const timer = setInterval(drawFrame, 200);
  const captureFn = (
    canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
  ).captureStream;

  const stream = typeof captureFn === 'function' ? captureFn.call(canvas, 12) : new MediaStream();
  const cleanup = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
  };

  stream.getTracks().forEach((t) => {
    t.addEventListener('ended', () => clearInterval(timer), { once: true });
  });

  return { stream, mode: 'mirror', cleanup };
}

export async function acquireScreenShareStream(
  getSnapshot: () => ScreenMirrorSnapshot,
  forceMirror = false
): Promise<ScreenCaptureResult> {
  if (!forceMirror && navigator.mediaDevices?.getDisplayMedia) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      return {
        stream,
        mode: 'display',
        cleanup: () => stream.getTracks().forEach((t) => t.stop()),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const name = err instanceof Error ? err.name : '';
      if (msg.includes('gesture') || msg.includes('user activation')) {
        throw new Error('NEEDS_USER_GESTURE');
      }
      // If user explicitly cancelled top-level system picker (and not iframe policy), still fall back
      // only if inside an iframe or policy-blocked; otherwise rethrow cancellation cleanly?
      // Actually if inside iframe or policy-disallowed or unsupported, fall back to live mirror!
      const isPolicyOrUnsupported =
        window.self !== window.top ||
        name === 'SecurityError' ||
        name === 'NotSupportedError' ||
        name === 'TypeError' ||
        msg.includes('policy') ||
        msg.includes('disallowed') ||
        msg.includes('permission') ||
        msg.includes('support');

      if (!isPolicyOrUnsupported && (name === 'AbortError' || msg.includes('cancel'))) {
        throw new Error('Berbagi layar dibatalkan oleh pengguna.');
      }
    }
  }

  return createLiveScreenMirrorStream(getSnapshot);
}

const CLIENT_CATEGORY_DOMAINS: Record<string, string[]> = {
  'Media Sosial': [
    'tiktok.com',
    'instagram.com',
    'facebook.com',
    'x.com',
    'twitter.com',
    'threads.net',
    'snapchat.com',
  ],
  'Game Online': [
    'roblox.com',
    'poki.com',
    'crazygames.com',
    'miniclip.com',
    'steampowered.com',
    'epicgames.com',
    'twitch.tv',
  ],
  'Video & Streaming': [
    'youtube.com',
    'youtu.be',
    'netflix.com',
    'viu.com',
    'vidio.com',
    'bilibili.tv',
  ],
  'Konten Dewasa / Berisiko': ['reddit.com', '4chan.org', 'omegle.com', 'onlyfans.com'],
};

export function evaluateUrlBlockLocal(
  urlOrDomain: string,
  rules: ChildRulesPayload
): { blocked: boolean; reason: string; domain: string } {
  const raw = urlOrDomain.trim().toLowerCase();
  let host = raw.split('/')[0].replace(/^www\./, '');
  try {
    const normalized =
      raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    host = new URL(normalized).hostname.replace(/^www\./, '');
  } catch {
    // Keep split host
  }

  for (const blocked of rules.blockedDomains) {
    const cleanBlocked = blocked.trim().toLowerCase().replace(/^www\./, '');
    if (
      cleanBlocked &&
      (host === cleanBlocked || host.endsWith(`.${cleanBlocked}`) || raw.includes(cleanBlocked))
    ) {
      return {
        blocked: true,
        reason: `Situs "${cleanBlocked}" diblokir oleh orang tua.`,
        domain: host,
      };
    }
  }

  for (const category of rules.blockedCategories) {
    const list = CLIENT_CATEGORY_DOMAINS[category] || [];
    for (const dom of list) {
      if (host === dom || host.endsWith(`.${dom}`)) {
        return {
          blocked: true,
          reason: `Kategori "${category}" sedang dibatasi oleh orang tua.`,
          domain: host,
        };
      }
    }
  }

  return { blocked: false, reason: '', domain: host };
}
