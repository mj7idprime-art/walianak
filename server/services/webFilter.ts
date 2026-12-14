import type { ChildRulesPayload } from '../types.ts';

export const CATEGORY_DOMAINS: Record<string, string[]> = {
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
  'Konten Dewasa / Berisiko': [
    'reddit.com',
    '4chan.org',
    'omegle.com',
    'onlyfans.com',
  ],
};

export interface UrlFilterVerdict {
  blocked: boolean;
  reason: string;
  domain: string;
}

export function extractHostname(urlOrDomain: string): string {
  const raw = urlOrDomain.trim().toLowerCase();
  if (!raw) return '';
  try {
    const normalized =
      raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    return new URL(normalized).hostname.replace(/^www\./, '');
  } catch {
    return raw.split('/')[0].replace(/^www\./, '');
  }
}

export function evaluateUrlBlock(
  urlOrDomain: string,
  rules: ChildRulesPayload
): UrlFilterVerdict {
  const raw = urlOrDomain.trim().toLowerCase();
  const host = extractHostname(raw);

  for (const blocked of rules.blockedDomains) {
    const cleanBlocked = blocked.trim().toLowerCase().replace(/^www\./, '');
    if (
      cleanBlocked &&
      (host === cleanBlocked ||
        host.endsWith(`.${cleanBlocked}`) ||
        raw.includes(cleanBlocked))
    ) {
      return {
        blocked: true,
        reason: `Situs "${cleanBlocked}" diblokir oleh orang tua.`,
        domain: host,
      };
    }
  }

  for (const category of rules.blockedCategories) {
    const catDomains = CATEGORY_DOMAINS[category] || [];
    for (const domain of catDomains) {
      if (host === domain || host.endsWith(`.${domain}`)) {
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
