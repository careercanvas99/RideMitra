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
import { ExternalLink, MapPin, Navigation, Route } from 'lucide-react';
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

function MapCameraSync({ origin, destination }: { origin?: MapPoint; destination?: MapPoint }) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');

  useEffect(() => {
    if (!map || !origin) return;
    if (destination && coreLib && (coreLib as unknown as { LatLngBounds?: new () => { extend: (pt: { lat: number; lng: number }) => void } }).LatLngBounds) {
      const BoundsCtor = (coreLib as unknown as { LatLngBounds: new () => { extend: (pt: { lat: number; lng: number }) => void } }).LatLngBounds;
      const bounds = new BoundsCtor();
      bounds.extend({ lat: origin.lat, lng: origin.lng });
      bounds.extend({ lat: destination.lat, lng: destination.lng });
      (map as unknown as { fitBounds: (b: unknown, padding?: number) => void }).fitBounds(bounds, 48);
    } else if (!destination) {
      (map as unknown as { panTo: (pt: { lat: number; lng: number }) => void }).panTo({
        lat: origin.lat,
        lng: origin.lng,
      });
    }
  }, [map, coreLib, origin?.lat, origin?.lng, destination?.lat, destination?.lng]);

  return null;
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
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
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
  driverMarker,
  ridePins = [],
  heightClass = 'h-80',
  onRouteCalculated,
}: MapsViewProps) {
  const fallbackKm =
    origin && destination ? haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng) : 575;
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

  // Pan-India geographic projection bounds (covers Kashmir to Kanyakumari, Gujarat to Northeast)
  const minLat = 7;
  const maxLat = 36;
  const minLng = 68;
  const maxLng = 97.5;
  const project = (lat: number, lng: number) => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 100;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * 100;
    return {
      x: Math.max(8, Math.min(92, x)),
      y: Math.max(12, Math.min(88, y)),
    };
  };

  const pOrig = origin ? project(origin.lat, origin.lng) : project(17.385, 78.4867);
  const pDest = destination ? project(destination.lat, destination.lng) : project(12.9716, 77.5946);
  const hrs = Math.floor(fallbackMins / 60);
  const mins = fallbackMins % 60;
  const googleNavUrl = origin && destination ? buildGoogleMapsNavUrl(origin, destination, stops) : null;

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl border border-slate-200 bg-[#EEF3F8] overflow-hidden flex flex-col justify-between`}
    >
      <div className="flex items-center justify-between px-4 py-2.5 bg-white/95 border-b border-slate-200 z-10 text-xs gap-2">
        <div className="flex items-center gap-2 font-semibold text-[#14213D] min-w-0">
          <Route className="w-4 h-4 text-[#20A66A] shrink-0" />
          <span className="truncate">
            {origin && destination
              ? `Route Navigation: ${origin.label} → ${destination.label}`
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
  const { origin, destination, stops = [], driverMarker, ridePins = [], heightClass = 'h-80', onMapPick, onRouteCalculated } = props;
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
        defaultZoom={origin && destination ? 6 : 5}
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
        <MapCameraSync origin={origin} destination={destination} />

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
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  if (!apiKey || props.quotaExceeded) {
    return <FallbackCorridorMap {...props} />;
  }
  return <LiveGoogleMapView {...props} />;
}
