import React, { useEffect, useState, useCallback } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  Circle,
  Polyline,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation, ShieldCheck, AlertCircle } from 'lucide-react';
import type { GeofenceZone, LocationPoint } from '../types';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const DEFAULT_CENTER = { lat: -6.2088, lng: 106.8456 }; // Jakarta default until real child GPS arrives

interface LiveMapPanelProps {
  childName: string;
  childOnline: boolean;
  lat?: number;
  lng?: number;
  address?: string;
  lastUpdatedMs?: number;
  geofences: GeofenceZone[];
  locationHistory: LocationPoint[];
  isPickingZone?: boolean;
  draftZoneCenter?: { lat: number; lng: number } | null;
  draftZoneRadius?: number;
  onMapClickForZone?: (coords: { lat: number; lng: number }) => void;
  heightClass?: string;
}

const MapCameraSync: React.FC<{ center: { lat: number; lng: number }; hasRealCoords: boolean }> = ({
  center,
  hasRealCoords,
}) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !hasRealCoords) return;
    map.panTo(center);
  }, [map, center.lat, center.lng, hasRealCoords]);

  return null;
};

const MapLoadingGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [status]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-slate-100 text-slate-700 p-6 text-center">
        <AlertCircle className="w-8 h-8 text-amber-600 mb-2" />
        <p className="text-sm font-semibold">Peta Google Maps tidak dapat dimuat saat ini.</p>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">
          Koordinat GPS anak tetap tercatat secara real-time di daftar lokasi.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};

export const LiveMapPanel: React.FC<LiveMapPanelProps> = ({
  childName,
  childOnline,
  lat,
  lng,
  address,
  lastUpdatedMs,
  geofences,
  locationHistory,
  isPickingZone = false,
  draftZoneCenter = null,
  draftZoneRadius = 250,
  onMapClickForZone,
  heightClass = 'h-[420px]',
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(true);

  const hasRealCoords = typeof lat === 'number' && typeof lng === 'number';
  const activeCenter = hasRealCoords ? { lat, lng } : DEFAULT_CENTER;

  const handleCloseInfo = useCallback(() => setInfoOpen(false), []);

  if (!MAPS_API_KEY) {
    return (
      <div
        className={`${heightClass} w-full rounded-xl border border-slate-200 bg-slate-100 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-8 h-8 text-slate-400 mb-2" />
        <p className="text-sm font-semibold text-slate-800">Kunci Google Maps Belum Tersedia</p>
        {hasRealCoords && (
          <p className="mt-2 text-xs font-mono tabular-nums text-slate-600">
            Koordinat Terkini: {lat.toFixed(6)}, {lng.toFixed(6)}
          </p>
        )}
      </div>
    );
  }

  const trailPath = locationHistory
    .slice(0, 30)
    .reverse()
    .map((p) => ({ lat: p.lat, lng: p.lng }));

  return (
    <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 bg-slate-100`}>
      <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="id" region="ID">
        <MapLoadingGuard>
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={activeCenter}
            defaultZoom={hasRealCoords ? 16 : 12}
            gestureHandling="greedy"
            disableDefaultUI={false}
            streetViewControl={false}
            mapTypeControl={false}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
            onClick={(ev) => {
              if (isPickingZone && ev.detail.latLng && onMapClickForZone) {
                onMapClickForZone({
                  lat: ev.detail.latLng.lat,
                  lng: ev.detail.latLng.lng,
                });
              }
            }}
          >
            <MapCameraSync center={activeCenter} hasRealCoords={hasRealCoords} />

            {hasRealCoords && (
              <>
                <AdvancedMarker
                  ref={markerRef}
                  position={activeCenter}
                  onClick={() => setInfoOpen((prev) => !prev)}
                  title={childName}
                >
                  <div className="flex flex-col items-center">
                    <div
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold shadow-md border flex items-center gap-1.5 whitespace-nowrap ${
                        childOnline
                          ? 'bg-blue-600 text-white border-blue-700'
                          : 'bg-slate-800 text-white border-slate-900'
                      }`}
                    >
                      <Navigation className="w-3 h-3" />
                      <span>{childName}</span>
                    </div>
                    <div className="w-3 h-3 rotate-45 -mt-1.5 bg-blue-600 border-r border-b border-blue-700" />
                  </div>
                </AdvancedMarker>

                {infoOpen && marker && (
                  <InfoWindow anchor={marker} onCloseClick={handleCloseInfo}>
                    <div className="p-1 max-w-[240px]">
                      <p className="text-xs font-bold text-slate-900">{childName}</p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {address || `${activeCenter.lat.toFixed(5)}, ${activeCenter.lng.toFixed(5)}`}
                      </p>
                      {lastUpdatedMs && (
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                          Diperbarui {new Date(lastUpdatedMs).toLocaleTimeString('id-ID')}
                        </p>
                      )}
                    </div>
                  </InfoWindow>
                )}
              </>
            )}

            {trailPath.length > 1 && (
              <Polyline
                path={trailPath}
                strokeColor="#2563EB"
                strokeOpacity={0.65}
                strokeWeight={3}
              />
            )}

            {geofences
              .filter((g) => g.enabled)
              .map((zone) => (
                <React.Fragment key={zone.id}>
                  <Circle
                    center={{ lat: zone.lat, lng: zone.lng }}
                    radius={zone.radiusMeters}
                    strokeColor="#16A34A"
                    strokeOpacity={0.85}
                    strokeWeight={2}
                    fillColor="#22C55E"
                    fillOpacity={0.14}
                  />
                  <AdvancedMarker position={{ lat: zone.lat, lng: zone.lng }} title={zone.name}>
                    <div className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[11px] font-medium shadow flex items-center gap-1 whitespace-nowrap">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{zone.name}</span>
                    </div>
                  </AdvancedMarker>
                </React.Fragment>
              ))}

            {draftZoneCenter && (
              <Circle
                center={draftZoneCenter}
                radius={draftZoneRadius}
                strokeColor="#2563EB"
                strokeOpacity={0.9}
                strokeWeight={2}
                fillColor="#3B82F6"
                fillOpacity={0.2}
              />
            )}
          </GoogleMap>
        </MapLoadingGuard>
      </APIProvider>

      {isPickingZone && (
        <div className="absolute top-3 left-3 z-10 bg-slate-900/90 text-white px-3 py-1.5 rounded-lg text-xs font-medium shadow">
          Klik titik mana saja di peta untuk menetapkan pusat Zona Aman
        </div>
      )}

      {!hasRealCoords && (
        <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur border border-slate-200 px-3 py-2 rounded-xl text-xs text-slate-700 shadow-sm">
          Menunggu sinyal GPS pertama dari perangkat anak.
        </div>
      )}
    </div>
  );
};
