import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  CollisionBehavior,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation, Route, X } from 'lucide-react';
import { useMapsRuntime } from '../context/MapsContext';
import { haversineDistanceKm, INDIAN_CITIES } from '../lib/indianCities';

export interface MapPoint {
  lat: number;
  lng: number;
  label: string;
}

export type OverviewPinRole = 'origin' | 'destination' | 'both' | 'hub';

export interface OverviewRoutePreview {
  rideId: string;
  label: string;
  priceInr: number;
  departureLabel?: string;
}

export interface OverviewCityPin {
  id: string;
  city: string;
  state?: string;
  lat: number;
  lng: number;
  role: OverviewPinRole;
  rideCount: number;
  originRideCount?: number;
  destinationRideCount?: number;
  minPricePaise?: number;
  popularHub?: string;
  connectedCities?: string[];
  routesPreview?: OverviewRoutePreview[];
  isSelected?: boolean;
  onSelectRide?: (rideId: string) => void;
  onFilterCity?: (city: string, role: OverviewPinRole) => void;
}

interface RouteOverlayProps {
  origin: MapPoint;
  destination: MapPoint;
  stops?: MapPoint[];
  onRouteCalculated?: (info: { distanceKm: number; durationMinutes: number; alternativeCount: number }) => void;
}

interface MapsPolylineLike {
  setMap: (map: unknown) => void;
  setOptions: (opts: Record<string, unknown>) => void;
}

interface ComputedRouteLike {
  createPolylines?: () => MapsPolylineLike[];
  viewport?: unknown;
  distanceMeters?: number;
  durationMillis?: number;
}

type MarkerAnchorInstance = NonNullable<ReturnType<typeof useAdvancedMarkerRef>[1]>;

const INDIA_DEFAULT_CENTER = { lat: 21.1458, lng: 79.0882 };

function buildGoogleMapsNavUrl(origin: MapPoint, destination: MapPoint, stops: MapPoint[] = []): string {
  const params = new URLSearchParams({
    api: '1',
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    travelmode: 'driving',
  });
  if (stops.length > 0) {
    params.set(
      'waypoints',
      stops.map((s) => `${s.lat},${s.lng}`).join('|')
    );
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function getPinPalette(role: OverviewPinRole, isActive: boolean) {
  if (role === 'origin') {
    return {
      background: isActive ? '#15803D' : '#20A66A',
      borderColor: '#0F5132',
      glyphColor: '#FFFFFF',
      glyphText: 'O',
      roleLabel: 'Origin City',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (role === 'destination') {
    return {
      background: isActive ? '#0F172A' : '#14213D',
      borderColor: '#091122',
      glyphColor: '#FFFFFF',
      glyphText: 'D',
      roleLabel: 'Destination City',
      badgeClass: 'bg-slate-100 text-[#14213D] border-slate-300',
    };
  }
  if (role === 'both') {
    return {
      background: isActive ? '#D97706' : '#FFB703',
      borderColor: '#14213D',
      glyphColor: '#14213D',
      glyphText: '⇄',
      roleLabel: 'Origin & Destination',
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  return {
    background: isActive ? '#0D9488' : '#0F766E',
    borderColor: '#14213D',
    glyphColor: '#FFFFFF',
    glyphText: 'H',
    roleLabel: 'Pan-India Hub',
    badgeClass: 'bg-teal-50 text-teal-900 border-teal-200',
  };
}

function MapCameraSync({
  origin,
  destination,
  overviewPins = [],
  focusedPinId,
}: {
  origin?: MapPoint;
  destination?: MapPoint;
  overviewPins?: OverviewCityPin[];
  focusedPinId?: string | null;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');

  const pinsBoundsKey = overviewPins
    .map((p) => `${p.id}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)
    .join('|');

  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const destLat = destination?.lat;
  const destLng = destination?.lng;

  useEffect(() => {
    if (!map) return;

    const BoundsCtor = (
      coreLib as unknown as {
        LatLngBounds?: new () => { extend: (pt: { lat: number; lng: number }) => void };
      } | null
    )?.LatLngBounds;

    if (typeof originLat === 'number' && typeof originLng === 'number') {
      if (typeof destLat === 'number' && typeof destLng === 'number' && BoundsCtor) {
        const bounds = new BoundsCtor();
        bounds.extend({ lat: originLat, lng: originLng });
        bounds.extend({ lat: destLat, lng: destLng });
        (map as unknown as { fitBounds: (b: unknown, padding?: number) => void }).fitBounds(bounds, 48);
        return;
      }
      if (overviewPins.length > 1 && BoundsCtor) {
        const bounds = new BoundsCtor();
        overviewPins.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
        bounds.extend({ lat: originLat, lng: originLng });
        (map as unknown as { fitBounds: (b: unknown, padding?: number) => void }).fitBounds(bounds, 52);
        return;
      }
      if (typeof destLat !== 'number') {
        map.panTo({ lat: originLat, lng: originLng });
      }
      return;
    }

    if (overviewPins.length === 1) {
      map.panTo({ lat: overviewPins[0].lat, lng: overviewPins[0].lng });
      map.setZoom(7);
      return;
    }

    if (overviewPins.length > 1 && BoundsCtor) {
      const bounds = new BoundsCtor();
      overviewPins.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
      (map as unknown as { fitBounds: (b: unknown, padding?: number) => void }).fitBounds(bounds, 52);
    }
  }, [map, coreLib, originLat, originLng, destLat, destLng, pinsBoundsKey]);

  useEffect(() => {
    if (!map || !focusedPinId) return;
    const focused = overviewPins.find((p) => p.id === focusedPinId);
    if (focused) {
      map.panTo({ lat: focused.lat, lng: focused.lng });
    }
  }, [map, focusedPinId, pinsBoundsKey]);

  return null;
}

function OverviewPinMarker({
  pin,
  zIndex,
  isActive,
  onSelectPin,
  onRegisterMarker,
}: {
  pin: OverviewCityPin;
  zIndex: number;
  isActive: boolean;
  onSelectPin: (pin: OverviewCityPin, marker: MarkerAnchorInstance) => void;
  onRegisterMarker: (id: string, marker: MarkerAnchorInstance | null) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const palette = getPinPalette(pin.role, isActive);

  useEffect(() => {
    onRegisterMarker(pin.id, marker);
    return () => onRegisterMarker(pin.id, null);
  }, [pin.id, marker, onRegisterMarker]);

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: pin.lat, lng: pin.lng }}
      zIndex={zIndex}
      collisionBehavior={CollisionBehavior.OPTIONAL_AND_HIDES_LOWER_PRIORITY}
      title={`${pin.city} — ${palette.roleLabel}${pin.rideCount > 0 ? ` (${pin.rideCount} rides)` : ''}`}
      onClick={() => {
        if (marker) {
          onSelectPin(pin, marker);
        }
      }}
    >
      <Pin
        background={palette.background}
        borderColor={palette.borderColor}
        glyphColor={palette.glyphColor}
        glyphText={palette.glyphText}
        scale={isActive ? 1.2 : 1.0}
      />
    </AdvancedMarker>
  );
}

function GoogleRouteLayer({ origin, destination, stops = [], onRouteCalculated }: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<MapsPolylineLike[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<{ routes?: ComputedRouteLike[] }>;
  } | null>(null);
  const stopsRef = useRef(stops);
  const onRouteCalculatedRef = useRef(onRouteCalculated);
  const [routeSummary, setRouteSummary] = useState<{ km: number; mins: number; alts: number } | null>(null);

  useEffect(() => {
    stopsRef.current = stops;
    onRouteCalculatedRef.current = onRouteCalculated;
  });

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destLat = destination.lat;
  const destLng = destination.lng;
  const stopsKey = stops.map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${stopsKey}->${destLat.toFixed(5)},${destLng.toFixed(5)}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => p.setMap(map));
      return;
    }

    let cancelled = false;
    let activePromise: Promise<{ routes?: ComputedRouteLike[] }>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const intermediates = stopsRef.current.map((s) => ({
        location: { lat: s.lat, lng: s.lng },
      }));

      const request: Record<string, unknown> = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        intermediates: intermediates.length > 0 ? intermediates : undefined,
        travelMode: 'DRIVING',
        provideRouteAlternatives: intermediates.length === 0,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = (
        routesLib as unknown as {
          Route: {
            computeRoutes: (req: Record<string, unknown>) => Promise<{ routes?: ComputedRouteLike[] }>;
          };
        }
      ).Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then((res) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!res?.routes?.length) return;
        const routes = res.routes;
        const created: MapsPolylineLike[] = [];

        // Render alternative routes first in muted slate
        for (let i = routes.length - 1; i >= 0; i--) {
          const r = routes[i];
          const isPrimary = i === 0;
          const lines = r.createPolylines?.() || [];
          lines.forEach((pl: MapsPolylineLike) => {
            pl.setOptions({
              strokeColor: isPrimary ? '#20A66A' : '#94A3B8',
              strokeOpacity: isPrimary ? 0.95 : 0.6,
              strokeWeight: isPrimary ? 6 : 4,
              zIndex: isPrimary ? 10 : 2,
            });
            pl.setMap(map);
            created.push(pl);
          });
        }

        polylinesRef.current = created;
        const primary = routes[0];
        if (primary.viewport) {
          (map as unknown as { fitBounds: (b: unknown) => void }).fitBounds(primary.viewport);
        }

        const km = Math.max(1, Math.round((primary.distanceMeters || 0) / 1000));
        const mins = Math.max(10, Math.round((primary.durationMillis || 0) / 60000));
        setRouteSummary({ km, mins, alts: Math.max(0, routes.length - 1) });
        onRouteCalculatedRef.current?.({
          distanceKm: km,
          durationMinutes: mins,
          alternativeCount: Math.max(0, routes.length - 1),
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || /\b429\b/.test(msg)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, stopsKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  const fallbackKm = haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const fallbackMins = Math.max(20, Math.round((fallbackKm / 62) * 60));
  const km = routeSummary?.km ?? fallbackKm;
  const mins = routeSummary?.mins ?? fallbackMins;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  const navUrl = buildGoogleMapsNavUrl(origin, destination, stops);

  return (
    <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
      <div className="pointer-events-auto bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl px-3.5 py-2 shadow-sm text-xs flex items-center gap-2.5">
        <Navigation className="w-3.5 h-3.5 text-[#20A66A]" />
        <span className="font-semibold text-[#14213D] tabular-nums">{km} km</span>
        <span className="text-slate-300" aria-hidden="true">·</span>
        <span className="font-semibold text-[#20A66A] tabular-nums">
          {hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins}m`}
        </span>
        {routeSummary && routeSummary.alts > 0 && (
          <>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500">+{routeSummary.alts} alt</span>
          </>
        )}
      </div>

      <a
        href={navUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="pointer-events-auto bg-[#14213D] hover:bg-[#1e2f54] text-white rounded-xl px-3 py-2 shadow-sm text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
      >
        <Navigation className="w-3.5 h-3.5 text-[#20A66A]" />
        <span>Open Turn-by-Turn Navigation</span>
        <ExternalLink className="w-3 h-3 opacity-80" />
      </a>
    </div>
  );
}

interface MapsViewProps {
  origin?: MapPoint;
  destination?: MapPoint;
  stops?: MapPoint[];
  driverMarker?: MapPoint;
  overviewPins?: OverviewCityPin[];
  focusedOverviewPinId?: string | null;
  onSelectOverviewPin?: (pinId: string | null) => void;
  ridePins?: Array<{ id: string; lat: number; lng: number; title: string; subtitle: string; onSelect?: () => void }>;
  heightClass?: string;
  quotaExceeded?: boolean;
  onMapPick?: (coords: { lat: number; lng: number; nearestCity: string }) => void;
  onRouteCalculated?: (info: { distanceKm: number; durationMinutes: number; alternativeCount: number }) => void;
}

function OverviewInfoWindowCard({
  pin,
  onClose,
}: {
  pin: OverviewCityPin;
  onClose?: () => void;
}) {
  const palette = getPinPalette(pin.role, true);
  return (
    <div className="min-w-[210px] max-w-[255px] text-xs text-[#172033] space-y-2 p-0.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-sm text-[#14213D] leading-tight">
            {pin.city}
          </div>
          {pin.state && <div className="text-[11px] text-slate-500">{pin.state}</div>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${palette.badgeClass}`}
          >
            {palette.roleLabel}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close city info"
              className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {pin.popularHub && (
        <div className="text-[11px] text-slate-600">
          <span className="font-semibold text-[#14213D]">Hub:</span> {pin.popularHub}
        </div>
      )}

      {pin.rideCount > 0 ? (
        <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
          {typeof pin.originRideCount === 'number' && pin.originRideCount > 0 && (
            <span className="text-emerald-700 font-semibold">
              {pin.originRideCount} outgoing
            </span>
          )}
          {typeof pin.destinationRideCount === 'number' && pin.destinationRideCount > 0 && (
            <span className="text-[#14213D] font-semibold">
              {pin.destinationRideCount} incoming
            </span>
          )}
          {typeof pin.minPricePaise === 'number' && pin.minPricePaise > 0 && (
            <span className="font-mono font-bold text-[#20A66A]">
              From ₹{Math.round(pin.minPricePaise / 100)}
            </span>
          )}
        </div>
      ) : (
        <div className="text-[11px] text-slate-500">
          Active Pan-India RideMitra corridor city
        </div>
      )}

      {pin.connectedCities && pin.connectedCities.length > 0 && (
        <div className="text-[11px] text-slate-600">
          <span className="font-semibold text-[#14213D]">Corridors:</span>{' '}
          {pin.connectedCities.slice(0, 4).join(', ')}
          {pin.connectedCities.length > 4 ? ` +${pin.connectedCities.length - 4}` : ''}
        </div>
      )}

      {pin.routesPreview && pin.routesPreview.length > 0 && pin.onSelectRide && (
        <div className="space-y-1 pt-1 border-t border-slate-100">
          {pin.routesPreview.slice(0, 3).map((rp) => (
            <button
              key={rp.rideId}
              type="button"
              onClick={() => pin.onSelectRide?.(rp.rideId)}
              className="w-full text-left px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-[#20A66A] flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="truncate font-semibold text-[#14213D] text-[11px]">
                {rp.label}
              </span>
              <span className="font-mono font-bold text-[#20A66A] text-[11px] shrink-0">
                ₹{rp.priceInr}
              </span>
            </button>
          ))}
        </div>
      )}

      {pin.onFilterCity && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => pin.onFilterCity?.(pin.city, 'origin')}
            className="flex-1 py-1 px-2 rounded-lg bg-[#20A66A] hover:bg-[#1a8d59] text-white text-[11px] font-semibold cursor-pointer"
          >
            From {pin.city}
          </button>
          <button
            type="button"
            onClick={() => pin.onFilterCity?.(pin.city, 'destination')}
            className="flex-1 py-1 px-2 rounded-lg bg-[#14213D] hover:bg-[#1e2f54] text-white text-[11px] font-semibold cursor-pointer"
          >
            To {pin.city}
          </button>
        </div>
      )}
    </div>
  );
}

const INDIA_OUTLINE_COORDS: Array<[number, number]> = [
  [35.4, 74.6],
  [34.6, 77.6],
  [32.5, 79.0],
  [30.5, 79.9],
  [28.9, 81.1],
  [27.8, 84.8],
  [26.9, 88.2],
  [27.8, 91.8],
  [28.2, 95.8],
  [26.5, 96.2],
  [24.2, 94.3],
  [22.3, 92.9],
  [24.0, 91.2],
  [22.0, 89.0],
  [21.6, 87.3],
  [19.5, 85.2],
  [17.6, 83.3],
  [15.8, 80.5],
  [13.0, 80.3],
  [10.3, 79.9],
  [8.1, 77.5],
  [9.8, 76.2],
  [12.9, 74.8],
  [15.5, 73.8],
  [19.0, 72.8],
  [21.2, 72.6],
  [20.8, 70.4],
  [22.8, 68.7],
  [24.2, 70.8],
  [27.0, 69.8],
  [30.0, 73.8],
  [32.8, 74.0],
];

const FALLBACK_REFERENCE_HUBS: Array<{ name: string; lat: number; lng: number }> = [
  { name: 'Delhi', lat: 28.6139, lng: 77.209 },
  { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
  { name: 'Hyderabad', lat: 17.385, lng: 78.4867 },
];

function FallbackCorridorMap({
  origin,
  destination,
  stops = [],
  driverMarker,
  overviewPins = [],
  focusedOverviewPinId,
  onSelectOverviewPin,
  ridePins = [],
  heightClass = 'h-80',
  onRouteCalculated,
}: MapsViewProps) {
  const [localActivePinId, setLocalActivePinId] = useState<string | null>(null);
  const activePinId = focusedOverviewPinId !== undefined ? focusedOverviewPinId : localActivePinId;
  const activeOverviewPin = overviewPins.find((p) => p.id === activePinId) || null;

  const fallbackKm =
    origin && destination ? haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng) : 0;
  const fallbackMins = Math.max(30, Math.round((fallbackKm / 62) * 60));

  useEffect(() => {
    if (origin && destination) {
      onRouteCalculated?.({
        distanceKm: fallbackKm,
        durationMinutes: fallbackMins,
        alternativeCount: 0,
      });
    }
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng, fallbackKm, fallbackMins]);

  const isRouteZoomMode = Boolean(origin && destination && overviewPins.length === 0);

  let minLat = 6.5;
  let maxLat = 36.5;
  let minLng = 67.5;
  let maxLng = 97.5;

  if (isRouteZoomMode && origin && destination) {
    const pts = [origin, destination, ...stops];
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const rawMinLat = Math.min(...lats);
    const rawMaxLat = Math.max(...lats);
    const rawMinLng = Math.min(...lngs);
    const rawMaxLng = Math.max(...lngs);
    const latSpan = Math.max(1.8, (rawMaxLat - rawMinLat) * 1.9);
    const lngSpan = Math.max(2.4, (rawMaxLng - rawMinLng) * 1.9);
    const midLat = (rawMinLat + rawMaxLat) / 2;
    const midLng = (rawMinLng + rawMaxLng) / 2;
    minLat = midLat - latSpan / 2;
    maxLat = midLat + latSpan / 2;
    minLng = midLng - lngSpan / 2;
    maxLng = midLng + lngSpan / 2;
  }

  const project = (lat: number, lng: number) => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 100;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * 100;
    return {
      x: Math.max(10, Math.min(90, x)),
      y: Math.max(14, Math.min(86, y)),
    };
  };

  const indiaSvgPoints = INDIA_OUTLINE_COORDS.map(([lat, lng]) => {
    const x = ((lng - 67.5) / (97.5 - 67.5)) * 100;
    const y = (1 - (lat - 6.5) / (36.5 - 6.5)) * 100;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const pOrig = origin ? project(origin.lat, origin.lng) : project(17.385, 78.4867);
  const pDest = destination ? project(destination.lat, destination.lng) : project(12.9716, 77.5946);
  const hrs = Math.floor(fallbackMins / 60);
  const mins = fallbackMins % 60;
  const googleNavUrl = origin && destination ? buildGoogleMapsNavUrl(origin, destination, stops) : null;
  const showRefHubs = !isRouteZoomMode && overviewPins.length === 0;

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl border border-slate-200 bg-[#E6EEF6] overflow-hidden flex flex-col justify-between`}
    >
      <div className="flex items-center justify-between px-4 py-2.5 bg-white/95 border-b border-slate-200 z-10 text-xs gap-2">
        <div className="flex items-center gap-2 font-semibold text-[#14213D] min-w-0">
          <Route className="w-4 h-4 text-[#20A66A] shrink-0" />
          <span className="truncate">
            {origin && destination
              ? `Route Navigation: ${origin.label} → ${destination.label}`
              : overviewPins.length > 0
              ? `Pan-India Cities Overview (${overviewPins.length} cities)`
              : 'Pan-India Route Preview Map'}
          </span>
        </div>
        {origin && destination && (
          <span className="text-slate-700 tabular-nums font-semibold shrink-0">
            ~{fallbackKm} km · {hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`}
          </span>
        )}
      </div>

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <pattern id="rm-grid" width="12.5" height="12.5" patternUnits="userSpaceOnUse">
            <path d="M 12.5 0 L 0 0 0 12.5" fill="none" stroke="#CBD5E1" strokeOpacity="0.45" strokeWidth="0.22" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#rm-grid)" />

        {!isRouteZoomMode && (
          <polygon
            points={indiaSvgPoints}
            fill="#F8FAFC"
            fillOpacity="0.92"
            stroke="#94A3B8"
            strokeOpacity="0.65"
            strokeWidth="0.45"
            strokeLinejoin="round"
          />
        )}

        {origin && destination && (
          <>
            <path
              d={`M ${pOrig.x} ${pOrig.y} Q ${(pOrig.x + pDest.x) / 2 + 5} ${(pOrig.y + pDest.y) / 2 - 5} ${pDest.x} ${pDest.y}`}
              fill="none"
              stroke="#94A3B8"
              strokeWidth="0.9"
              strokeDasharray="1.8 1.4"
            />
            <path
              d={`M ${pOrig.x} ${pOrig.y} Q ${(pOrig.x + pDest.x) / 2 - 4} ${(pOrig.y + pDest.y) / 2 + 3} ${pDest.x} ${pDest.y}`}
              fill="none"
              stroke="#20A66A"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>

      <div className="relative flex-1 w-full">
        {showRefHubs &&
          FALLBACK_REFERENCE_HUBS.map((hub) => {
            if (origin && hub.name.toLowerCase() === origin.label.toLowerCase()) return null;
            const p = project(hub.lat, hub.lng);
            return (
              <div
                key={hub.name}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center opacity-75 pointer-events-none"
              >
                <span className="w-2 h-2 rounded-full bg-slate-500 border border-white shadow-sm" />
                <span className="text-[9px] font-medium text-slate-600 mt-0.5 whitespace-nowrap">
                  {hub.name}
                </span>
              </div>
            );
          })}

        {overviewPins.map((pin) => {
          const p = project(pin.lat, pin.lng);
          const isActive = activePinId === pin.id;
          const palette = getPinPalette(pin.role, isActive);
          return (
            <button
              key={pin.id}
              type="button"
              onClick={() => {
                const next = isActive ? null : pin.id;
                setLocalActivePinId(next);
                onSelectOverviewPin?.(next);
              }}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer ${
                isActive ? 'z-30' : 'z-10'
              }`}
              title={`${pin.city} (${palette.roleLabel})`}
            >
              <span
                style={{ backgroundColor: palette.background }}
                className="px-1.5 py-0.5 rounded text-white text-[10px] font-semibold shadow whitespace-nowrap mb-0.5 border border-white/60"
              >
                {pin.city}
              </span>
              <span
                style={{ backgroundColor: palette.background }}
                className="w-3 h-3 rounded-full border-2 border-white shadow"
              />
            </button>
          );
        })}

        {activeOverviewPin && (
          <div className="absolute bottom-2 left-2 right-2 sm:right-auto sm:w-64 z-40 bg-white rounded-xl border border-slate-200 shadow-lg p-2.5">
            <OverviewInfoWindowCard
              pin={activeOverviewPin}
              onClose={() => {
                setLocalActivePinId(null);
                onSelectOverviewPin?.(null);
              }}
            />
          </div>
        )}

        {origin && (
          <div
            style={{ left: `${pOrig.x}%`, top: `${pOrig.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
          >
            <span className="px-2 py-0.5 rounded bg-[#20A66A] text-white text-[11px] font-semibold shadow whitespace-nowrap mb-1">
              From: {origin.label}
            </span>
            <span className="w-3.5 h-3.5 rounded-full bg-[#20A66A] border-2 border-white shadow" />
          </div>
        )}

        {stops.map((st, idx) => {
          const p = project(st.lat, st.lng);
          return (
            <div
              key={`${st.label}-${idx}`}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-15"
            >
              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[#172033] text-[10px] font-medium shadow-sm whitespace-nowrap mb-0.5">
                {st.label}
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#FFB703] border border-white shadow" />
            </div>
          );
        })}

        {destination && (
          <div
            style={{ left: `${pDest.x}%`, top: `${pDest.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
          >
            <span className="px-2 py-0.5 rounded bg-[#14213D] text-white text-[11px] font-semibold shadow whitespace-nowrap mb-1">
              To: {destination.label}
            </span>
            <span className="w-3.5 h-3.5 rounded-full bg-[#FFB703] border-2 border-white shadow" />
          </div>
        )}

        {driverMarker && (() => {
          const pDrv = project(driverMarker.lat, driverMarker.lng);
          return (
            <div
              style={{ left: `${pDrv.x}%`, top: `${pDrv.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
            >
              <span className="px-2 py-0.5 rounded bg-[#20A66A] text-white text-[10px] font-bold shadow whitespace-nowrap mb-1">
                {driverMarker.label || 'Live Driver'}
              </span>
              <span className="relative flex h-4 w-4">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#20A66A] opacity-75" />
                <span className="relative inline-flex rounded-full h-4 w-4 bg-[#20A66A] border-2 border-white shadow" />
              </span>
            </div>
          );
        })()}

        {ridePins.slice(0, 8).map((rp) => {
          const p = project(rp.lat, rp.lng);
          return (
            <button
              key={rp.id}
              type="button"
              onClick={rp.onSelect}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 bg-white border border-slate-300 hover:border-[#20A66A] rounded-lg px-2 py-1 text-[11px] font-semibold text-[#14213D] shadow-sm cursor-pointer"
            >
              {rp.title}
            </button>
          );
        })}
      </div>

      <div className="px-4 py-2.5 bg-white/95 border-t border-slate-200 z-10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span>Estimated Pan-India highway corridor</span>
        {googleNavUrl && origin && destination && (
          <a
            href={googleNavUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-lg bg-[#14213D] hover:bg-[#1e2f54] text-white font-semibold inline-flex items-center gap-1 transition-colors"
          >
            <Navigation className="w-3 h-3 text-[#20A66A]" />
            <span>Navigate in Google Maps</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        )}
      </div>
    </div>
  );
}

function LiveGoogleMapView(props: MapsViewProps) {
  const {
    origin,
    destination,
    stops = [],
    driverMarker,
    overviewPins = [],
    focusedOverviewPinId,
    onSelectOverviewPin,
    ridePins = [],
    heightClass = 'h-80',
    onMapPick,
    onRouteCalculated,
  } = props;
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedMarker, setSelectedMarker] = useState<MarkerAnchorInstance | null>(null);
  const markersRegistryRef = useRef<Record<string, MarkerAnchorInstance | null>>({});

  const registerOverviewMarker = useCallback(
    (id: string, marker: MarkerAnchorInstance | null) => {
      if (marker) {
        markersRegistryRef.current[id] = marker;
      } else {
        delete markersRegistryRef.current[id];
      }
    },
    []
  );

  const pinsSignature = overviewPins.map((p) => p.id).join('|');
  useEffect(() => {
    if (selectedPinId && !overviewPins.some((p) => p.id === selectedPinId)) {
      setSelectedPinId(null);
      setSelectedMarker(null);
    }
  }, [pinsSignature, selectedPinId, overviewPins]);

  useEffect(() => {
    if (focusedOverviewPinId === undefined) return;
    if (!focusedOverviewPinId) {
      setSelectedPinId(null);
      setSelectedMarker(null);
      return;
    }
    setSelectedPinId(focusedOverviewPinId);
    const registered = markersRegistryRef.current[focusedOverviewPinId] || null;
    if (registered) {
      setSelectedMarker(registered);
    }
  }, [focusedOverviewPinId]);

  const sortedOverviewPins = useMemo(() => {
    return [...overviewPins]
      .sort((a, b) => b.lat - a.lat)
      .map((item, idx) => ({ item, baseZIndex: idx + 1 }));
  }, [overviewPins]);

  const effectiveActivePinId = focusedOverviewPinId ?? selectedPinId;
  const activePinData = useMemo(
    () => overviewPins.find((p) => p.id === selectedPinId) || null,
    [overviewPins, selectedPinId]
  );

  const handleSelectPin = useCallback(
    (pin: OverviewCityPin, marker: MarkerAnchorInstance) => {
      setSelectedPinId(pin.id);
      setSelectedMarker(marker);
      onSelectOverviewPin?.(pin.id);
    },
    [onSelectOverviewPin]
  );

  const handleCloseInfoWindow = useCallback(() => {
    setSelectedPinId(null);
    setSelectedMarker(null);
    onSelectOverviewPin?.(null);
  }, [onSelectOverviewPin]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return <FallbackCorridorMap {...props} />;
  }

  const defaultCenter = origin
    ? { lat: origin.lat, lng: origin.lng }
    : overviewPins.length > 0
    ? INDIA_DEFAULT_CENTER
    : { lat: 17.385, lng: 78.4867 };

  return (
    <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 bg-slate-100`}>
      {!isLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-sm text-slate-500 z-10">
          <Navigation className="w-4 h-4 mr-2 animate-pulse text-[#20A66A]" />
          Loading Google Maps...
        </div>
      )}
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={defaultCenter}
        defaultZoom={origin && destination ? 6 : 5}
        gestureHandling="greedy"
        disableDefaultUI={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
          if (selectedPinId) {
            handleCloseInfoWindow();
          }
          if (!onMapPick || !ev.detail.latLng) return;
          const { lat, lng } = ev.detail.latLng;
          let nearest = INDIAN_CITIES[0];
          let minD = Infinity;
          for (const c of INDIAN_CITIES) {
            const d = Math.hypot(c.lat - lat, c.lng - lng);
            if (d < minD) {
              minD = d;
              nearest = c;
            }
          }
          onMapPick({ lat, lng, nearestCity: nearest.name });
        }}
      >
        <MapCameraSync
          origin={origin}
          destination={destination}
          overviewPins={overviewPins}
          focusedPinId={focusedOverviewPinId}
        />

        {sortedOverviewPins.map(({ item, baseZIndex }) => {
          const isActive = effectiveActivePinId === item.id || Boolean(item.isSelected);
          return (
            <OverviewPinMarker
              key={item.id}
              pin={item}
              zIndex={isActive ? 1000 : baseZIndex}
              isActive={isActive}
              onSelectPin={handleSelectPin}
              onRegisterMarker={registerOverviewMarker}
            />
          );
        })}

        {activePinData && selectedMarker && (
          <InfoWindow
            anchor={selectedMarker}
            pixelOffset={[0, -4]}
            maxWidth={280}
            onCloseClick={handleCloseInfoWindow}
          >
            <OverviewInfoWindowCard pin={activePinData} />
          </InfoWindow>
        )}

        {origin && (
          <AdvancedMarker position={{ lat: origin.lat, lng: origin.lng }} title={origin.label}>
            <Pin background="#20A66A" borderColor="#14213D" glyphColor="#FFFFFF" />
          </AdvancedMarker>
        )}

        {stops.map((st, idx) => (
          <AdvancedMarker key={`stop-${idx}`} position={{ lat: st.lat, lng: st.lng }} title={st.label}>
            <Pin background="#FFB703" borderColor="#14213D" glyphColor="#14213D" />
          </AdvancedMarker>
        ))}

        {destination && (
          <AdvancedMarker position={{ lat: destination.lat, lng: destination.lng }} title={destination.label}>
            <Pin background="#14213D" borderColor="#14213D" glyphColor="#FFFFFF" />
          </AdvancedMarker>
        )}

        {driverMarker && (
          <AdvancedMarker
            position={{ lat: driverMarker.lat, lng: driverMarker.lng }}
            title={driverMarker.label || 'Live Driver Location'}
          >
            <div className="bg-[#20A66A] text-white text-xs font-bold px-2.5 py-1 rounded-lg shadow-lg border-2 border-white flex items-center gap-1">
              <Navigation className="w-3 h-3" />
              <span>{driverMarker.label || 'Live Driver'}</span>
            </div>
          </AdvancedMarker>
        )}

        {ridePins.map((rp) => (
          <AdvancedMarker
            key={rp.id}
            position={{ lat: rp.lat, lng: rp.lng }}
            title={rp.title}
            onClick={rp.onSelect}
          >
            <div className="bg-[#14213D] text-white text-xs font-semibold px-2.5 py-1 rounded-lg shadow-md border border-white/20 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[#20A66A]" />
              <span>{rp.title}</span>
            </div>
          </AdvancedMarker>
        ))}

        {origin && destination && (
          <GoogleRouteLayer
            origin={origin}
            destination={destination}
            stops={stops}
            onRouteCalculated={onRouteCalculated}
          />
        )}
      </GoogleMap>
    </div>
  );
}

export function MapsView(props: MapsViewProps) {
  const { apiKey, quotaExceeded: runtimeQuotaExceeded } = useMapsRuntime();
  if (!apiKey || props.quotaExceeded || runtimeQuotaExceeded) {
    return <FallbackCorridorMap {...props} />;
  }
  return <LiveGoogleMapView {...props} />;
}
