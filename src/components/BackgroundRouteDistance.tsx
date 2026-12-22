import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { haversineDistanceKm } from '../lib/indianCities';

export interface RouteEndpoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMinutes: number;
  source: 'google_maps' | 'estimated';
}

export function buildGoogleMapsDirectionsUrl(params: {
  origin?: RouteEndpoint | null;
  destination?: RouteEndpoint | null;
  originText?: string;
  destinationText?: string;
  stops?: RouteEndpoint[];
}): string | null {
  const originStr = params.origin
    ? `${params.origin.lat},${params.origin.lng}`
    : (params.originText || '').trim();
  const destStr = params.destination
    ? `${params.destination.lat},${params.destination.lng}`
    : (params.destinationText || '').trim();
  if (!originStr || !destStr) return null;

  const qs = new URLSearchParams({
    api: '1',
    origin: originStr,
    destination: destStr,
    travelmode: 'driving',
  });
  if (params.stops && params.stops.length > 0) {
    qs.set(
      'waypoints',
      params.stops.map((s) => `${s.lat},${s.lng}`).join('|')
    );
  }
  return `https://www.google.com/maps/dir/?${qs.toString()}`;
}

export function formatDurationCompact(totalMinutes: number): string {
  const safeMins = Math.max(1, Math.round(totalMinutes));
  const hrs = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

type ComputeRoutesResult = {
  routes?: Array<{
    distanceMeters?: number;
    durationMillis?: number;
  }>;
};

const ROUTE_CACHE_STORAGE_KEY = 'ridemitra_gmp_route_cache_v1';
const ROUTE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h (well within 30-day Maps ToS caching limit)
const MAX_CACHE_ENTRIES = 120;

interface CachedRouteEntry extends RouteMetrics {
  ts: number;
}

const googleRouteCache = new Map<string, RouteMetrics>();
const globalInFlightRoutes = new Map<string, Promise<ComputeRoutesResult>>();
let cacheHydrated = false;

function hydrateRouteCache() {
  if (cacheHydrated || typeof window === 'undefined') return;
  cacheHydrated = true;
  try {
    const raw = window.localStorage.getItem(ROUTE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedRouteEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.distanceKm === 'number' && v.distanceKm > 0 && now - (v.ts || 0) < ROUTE_CACHE_TTL_MS) {
        googleRouteCache.set(k, {
          distanceKm: v.distanceKm,
          durationMinutes: v.durationMinutes,
          source: 'google_maps',
        });
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistRouteCache(key: string, metrics: RouteMetrics) {
  googleRouteCache.set(key, metrics);
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(ROUTE_CACHE_STORAGE_KEY);
    const parsed: Record<string, CachedRouteEntry> = raw ? JSON.parse(raw) : {};
    parsed[key] = { ...metrics, ts: Date.now() };
    const entries = Object.entries(parsed)
      .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
      .slice(0, MAX_CACHE_ENTRIES);
    window.localStorage.setItem(ROUTE_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage write errors (e.g. private browsing / storage full)
  }
}

function buildRouteKey(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopsKey: string
): string {
  return `${originLat.toFixed(4)},${originLng.toFixed(4)}->${stopsKey}->${destLat.toFixed(4)},${destLng.toFixed(4)}`;
}

function BackgroundGoogleRoutesBridge({
  originLat,
  originLng,
  destLat,
  destLng,
  stopsKey,
  stopsRef,
  onMetricsRef,
}: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  stopsKey: string;
  stopsRef: { current: RouteEndpoint[] };
  onMetricsRef: { current: (metrics: RouteMetrics) => void };
}) {
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route?: {
      computeRoutes: (req: Record<string, unknown>) => Promise<ComputeRoutesResult>;
    };
  } | null;

  const lastFetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    hydrateRouteCache();
    const requestKey = buildRouteKey(originLat, originLng, destLat, destLng, stopsKey);
    const cached = googleRouteCache.get(requestKey);
    if (cached) {
      lastFetchedKeyRef.current = requestKey;
      onMetricsRef.current(cached);
      return;
    }

    if (!routesLib?.Route) return;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let activePromise = globalInFlightRoutes.get(requestKey);

    if (!activePromise) {
      const intermediates = (stopsRef.current || []).map((s) => ({
        location: { lat: s.lat, lng: s.lng },
      }));
      const request: Record<string, unknown> = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode: 'DRIVING',
        fields: ['distanceMeters', 'durationMillis'],
      };
      activePromise = routesLib.Route.computeRoutes(request).finally(() => {
        globalInFlightRoutes.delete(requestKey);
      });
      globalInFlightRoutes.set(requestKey, activePromise);
    }

    activePromise
      .then((res) => {
        if (cancelled) return;
        const primary = res?.routes?.[0];
        if (!primary || !(primary.distanceMeters && primary.distanceMeters > 0)) return;
        lastFetchedKeyRef.current = requestKey;
        const distanceKm = Math.max(1, Math.round(primary.distanceMeters / 1000));
        const durationMinutes = Math.max(5, Math.round((primary.durationMillis || 0) / 60000));
        const resolved: RouteMetrics = {
          distanceKm,
          durationMinutes,
          source: 'google_maps',
        };
        persistRouteCache(requestKey, resolved);
        onMetricsRef.current(resolved);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          /\b429\b/.test(msg)
        ) {
          lastFetchedKeyRef.current = requestKey;
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, originLat, originLng, destLat, destLng, stopsKey, stopsRef, onMetricsRef]);

  return null;
}

export function BackgroundRouteDistance({
  origin,
  destination,
  stops = [],
  mapsEnabled,
  onMetricsChange,
}: {
  origin?: RouteEndpoint | null;
  destination?: RouteEndpoint | null;
  stops?: RouteEndpoint[];
  mapsEnabled: boolean;
  onMetricsChange: (metrics: RouteMetrics | null) => void;
}) {
  const onMetricsRef = useRef(onMetricsChange);
  const stopsRef = useRef(stops);

  useEffect(() => {
    onMetricsRef.current = onMetricsChange;
    stopsRef.current = stops;
  });

  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const destLat = destination?.lat;
  const destLng = destination?.lng;
  const stopsKey = stops.map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');

  useEffect(() => {
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      onMetricsRef.current(null);
      return;
    }
    const requestKey = buildRouteKey(originLat, originLng, destLat, destLng, stopsKey);
    const cached = googleRouteCache.get(requestKey);
    if (cached) {
      onMetricsRef.current(cached);
      return;
    }
    const estKm = haversineDistanceKm(originLat, originLng, destLat, destLng);
    const estMins = Math.max(15, Math.round((estKm / 60) * 60));
    onMetricsRef.current({
      distanceKm: estKm,
      durationMinutes: estMins,
      source: 'estimated',
    });
  }, [originLat, originLng, destLat, destLng, stopsKey]);

  if (
    !mapsEnabled ||
    typeof originLat !== 'number' ||
    typeof originLng !== 'number' ||
    typeof destLat !== 'number' ||
    typeof destLng !== 'number'
  ) {
    return null;
  }

  return (
    <BackgroundGoogleRoutesBridge
      originLat={originLat}
      originLng={originLng}
      destLat={destLat}
      destLng={destLng}
      stopsKey={stopsKey}
      stopsRef={stopsRef}
      onMetricsRef={onMetricsRef}
    />
  );
}

export function useBackgroundRouteMetrics(
  origin?: RouteEndpoint | null,
  destination?: RouteEndpoint | null,
  stops: RouteEndpoint[] = []
): RouteMetrics | null {
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const destLat = destination?.lat;
  const destLng = destination?.lng;
  const stopsKey = stops.map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');

  useEffect(() => {
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      setMetrics(null);
      return;
    }
    const estKm = haversineDistanceKm(originLat, originLng, destLat, destLng);
    setMetrics({
      distanceKm: estKm,
      durationMinutes: Math.max(15, Math.round((estKm / 60) * 60)),
      source: 'estimated',
    });
  }, [originLat, originLng, destLat, destLng, stopsKey]);

  return metrics;
}
