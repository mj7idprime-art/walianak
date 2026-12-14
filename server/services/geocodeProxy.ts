interface CachedGeocode {
  formattedAddress: string;
  expiresAt: number;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const geocodeCache = new Map<string, CachedGeocode>();

export interface ReverseGeocodeResult {
  formattedAddress: string;
  cached?: boolean;
  quotaExceeded?: boolean;
  statusCode: number;
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      formattedAddress: cached.formattedAddress,
      cached: true,
      statusCode: 200,
    };
  }

  // Prune expired cache entries if map grows large
  if (geocodeCache.size > 500) {
    const now = Date.now();
    for (const [k, v] of geocodeCache.entries()) {
      if (v.expiresAt <= now) geocodeCache.delete(k);
    }
  }

  const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const apiKey =
    process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';

  if (!apiKey) {
    return { formattedAddress: fallback, statusCode: 200 };
  }

  try {
    const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
    url.searchParams.append('location.latitude', String(lat));
    url.searchParams.append('location.longitude', String(lng));
    url.searchParams.append('languageCode', 'id');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
    });

    if (response.status === 429) {
      return {
        formattedAddress: fallback,
        quotaExceeded: true,
        statusCode: 429,
      };
    }

    if (!response.ok) {
      return { formattedAddress: fallback, statusCode: 200 };
    }

    const data = (await response.json()) as {
      results?: Array<{ formattedAddress?: string }>;
      error?: { status?: string };
    };

    if (data.error?.status === 'RESOURCE_EXHAUSTED') {
      return {
        formattedAddress: fallback,
        quotaExceeded: true,
        statusCode: 429,
      };
    }

    const formattedAddress = data.results?.[0]?.formattedAddress || fallback;

    geocodeCache.set(cacheKey, {
      formattedAddress,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return { formattedAddress, statusCode: 200 };
  } catch {
    return { formattedAddress: fallback, statusCode: 200 };
  }
}
