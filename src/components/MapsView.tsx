import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiIsLoaded,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation, Route } from 'lucide-react';
import { haversineDistanceKm, INDIAN_CITIES } from '../lib/indianCities';

export interface MapPoint {
  lat: number;
  lng: number;
  label: string;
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

function GoogleRouteLayer({ origin, destination, stops = [], onRouteCalculated }: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<MapsPolylineLike[]>([]);
  const [routeSummary, setRouteSummary] = useState<{ km: number; mins: number; alts: number } | null>(null);

  useEffect(() => {
    if (!routesLib || !map || !origin || !destination) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const intermediates = stops.map((s) => ({
      location: { lat: s.lat, lng: s.lng },
    }));

    const request: Record<string, unknown> = {
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: destination.lat, lng: destination.lng },
      intermediates: intermediates.length > 0 ? intermediates : undefined,
      travelMode: 'DRIVING',
      provideRouteAlternatives: intermediates.length === 0,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    let cancelled = false;
    (routesLib as unknown as { Route: { computeRoutes: (req: Record<string, unknown>) => Promise<{ routes?: ComputedRouteLike[] }> } }).Route
      .computeRoutes(request)
      .then((res) => {
        if (cancelled || !res?.routes?.length) return;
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
        onRouteCalculated?.({
          distanceKm: km,
          durationMinutes: mins,
          alternativeCount: Math.max(0, routes.length - 1),
        });
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, origin.lat, origin.lng, destination.lat, destination.lng, stops.length]);

  if (!routeSummary) return null;
  const hrs = Math.floor(routeSummary.mins / 60);
  const remMins = routeSummary.mins % 60;

  return (
    <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl px-3.5 py-2 shadow-sm text-xs flex items-center gap-3">
      <span className="font-semibold text-[#14213D] tabular-nums">{routeSummary.km} km</span>
      <span className="text-slate-300" aria-hidden="true">·</span>
      <span className="font-semibold text-[#20A66A] tabular-nums">
        {hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins}m`}
      </span>
      {routeSummary.alts > 0 && (
        <>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-slate-500">+{routeSummary.alts} alt route</span>
        </>
      )}
    </div>
  );
}

interface MapsViewProps {
  origin?: MapPoint;
  destination?: MapPoint;
  stops?: MapPoint[];
  ridePins?: Array<{ id: string; lat: number; lng: number; title: string; subtitle: string; onSelect?: () => void }>;
  heightClass?: string;
  quotaExceeded?: boolean;
  onMapPick?: (coords: { lat: number; lng: number; nearestCity: string }) => void;
  onRouteCalculated?: (info: { distanceKm: number; durationMinutes: number; alternativeCount: number }) => void;
}

function FallbackCorridorMap({
  origin,
  destination,
  stops = [],
  ridePins = [],
  heightClass = 'h-80',
  onRouteCalculated,
}: MapsViewProps) {
  const fallbackKm =
    origin && destination ? haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng) : 575;
  const fallbackMins = Math.max(30, Math.round((fallbackKm / 65) * 60));

  useEffect(() => {
    if (origin && destination) {
      onRouteCalculated?.({
        distanceKm: fallbackKm,
        durationMinutes: fallbackMins,
        alternativeCount: 0,
      });
    }
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng, fallbackKm, fallbackMins]);

  // Clearly labeled offline/demo corridor map (never masquerades as live Google Maps)
  const minLat = 8;
  const maxLat = 24;
  const minLng = 71;
  const maxLng = 85;
  const project = (lat: number, lng: number) => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 100;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * 100;
    return {
      x: Math.max(8, Math.min(92, x)),
      y: Math.max(10, Math.min(90, y)),
    };
  };

  const pOrig = origin ? project(origin.lat, origin.lng) : project(17.385, 78.4867);
  const pDest = destination ? project(destination.lat, destination.lng) : project(12.9716, 77.5946);
  const hrs = Math.floor(fallbackMins / 60);
  const mins = fallbackMins % 60;

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl border border-slate-200 bg-[#EEF3F8] overflow-hidden flex flex-col justify-between`}
    >
      <div className="flex items-center justify-between px-4 py-2.5 bg-white/90 border-b border-slate-200 z-10 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[#14213D]">
          <Route className="w-4 h-4 text-[#20A66A]" />
          <span>Demo Route Preview Map (Fallback Corridor Estimate)</span>
        </div>
        {origin && destination && (
          <span className="text-slate-600 tabular-nums font-medium">
            ~{fallbackKm} km · {hrs}h {mins}m
          </span>
        )}
      </div>

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <pattern id="rm-grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#CBD5E1" strokeWidth="0.25" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#rm-grid)" />

        {origin && destination && (
          <>
            <path
              d={`M ${pOrig.x} ${pOrig.y} Q ${(pOrig.x + pDest.x) / 2 + 4} ${(pOrig.y + pDest.y) / 2 - 4} ${pDest.x} ${pDest.y}`}
              fill="none"
              stroke="#94A3B8"
              strokeWidth="0.9"
              strokeDasharray="1.8 1.4"
            />
            <path
              d={`M ${pOrig.x} ${pOrig.y} Q ${(pOrig.x + pDest.x) / 2 - 3} ${(pOrig.y + pDest.y) / 2 + 2} ${pDest.x} ${pDest.y}`}
              fill="none"
              stroke="#20A66A"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>

      <div className="relative flex-1 w-full">
        {origin && (
          <div
            style={{ left: `${pOrig.x}%`, top: `${pOrig.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
          >
            <span className="px-2 py-0.5 rounded bg-[#14213D] text-white text-[11px] font-semibold shadow whitespace-nowrap mb-1">
              {origin.label}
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
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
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
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
          >
            <span className="px-2 py-0.5 rounded bg-[#14213D] text-white text-[11px] font-semibold shadow whitespace-nowrap mb-1">
              {destination.label}
            </span>
            <span className="w-3.5 h-3.5 rounded-full bg-[#FFB703] border-2 border-white shadow" />
          </div>
        )}

        {ridePins.slice(0, 6).map((rp) => {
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

      <div className="px-4 py-2 bg-white/90 border-t border-slate-200 z-10 flex items-center justify-between text-[11px] text-slate-500">
        <span>Not live Google Maps telemetry — showing estimated highway corridor</span>
        {origin && destination && (
          <a
            href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${origin.lat}%2C${origin.lng}%3B${destination.lat}%2C${destination.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#14213D] font-semibold hover:underline"
          >
            Open in OpenStreetMap
          </a>
        )}
      </div>
    </div>
  );
}

function LiveGoogleMapView(props: MapsViewProps) {
  const { origin, destination, stops = [], ridePins = [], heightClass = 'h-80', onMapPick, onRouteCalculated } = props;
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return <FallbackCorridorMap {...props} />;
  }

  const defaultCenter = origin
    ? { lat: origin.lat, lng: origin.lng }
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
        defaultZoom={origin && destination ? 6 : 11}
        gestureHandling="greedy"
        disableDefaultUI={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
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
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  if (!apiKey || props.quotaExceeded) {
    return <FallbackCorridorMap {...props} />;
  }
  return <LiveGoogleMapView {...props} />;
}
