import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { ChevronDown, Crosshair, Loader2, MapPin, X } from 'lucide-react';
import {
  filterIndianCities,
  INDIAN_CITIES,
  IndianCity,
  matchCityCoordinates,
} from '../lib/indianCities';

export interface SelectedLocation {
  city: string;
  address: string;
  lat: number;
  lng: number;
}

interface LocationInputProps {
  label?: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSelectLocation?: (loc: SelectedLocation) => void;
  allowCurrentLocation?: boolean;
  mapsEnabled?: boolean;
  required?: boolean;
  compact?: boolean;
}

interface PlacePredictionLike {
  text: { text: string };
  mainText?: { text: string };
  secondaryText?: { text: string };
  toPlace: () => {
    fetchFields: (opts: { fields: string[] }) => Promise<void>;
    formattedAddress?: string;
    location?: { lat: () => number; lng: () => number };
  };
}

interface PlacesLibLike {
  AutocompleteSessionToken?: new () => unknown;
  AutocompleteSuggestion?: {
    fetchAutocompleteSuggestions: (req: {
      input: string;
      includedRegionCodes: string[];
      sessionToken: unknown;
    }) => Promise<{ suggestions?: Array<{ placePrediction?: PlacePredictionLike }> }>;
  };
}

interface SuggestionItem {
  label: string;
  subLabel: string;
  address?: string;
  lat?: number;
  lng?: number;
  prediction?: PlacePredictionLike;
  fallbackCity?: IndianCity;
  isCustomOption?: boolean;
}

function PlacesSuggestionBridge({
  query,
  onSuggestions,
  onResolveRef,
}: {
  query: string;
  onSuggestions: (items: SuggestionItem[]) => void;
  onResolveRef: MutableRefObject<((item: SuggestionItem) => Promise<SelectedLocation | null>) | null>;
}) {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibLike | null;
  const sessionTokenRef = useRef<unknown>(null);

  useEffect(() => {
    onResolveRef.current = async (item: SuggestionItem) => {
      if (!item.prediction || !placesLib) return null;
      try {
        const place = item.prediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        sessionTokenRef.current = null;
        const lat = place.location?.lat() ?? 20.5937;
        const lng = place.location?.lng() ?? 78.9629;
        return {
          city: item.label,
          address: place.formattedAddress || item.subLabel,
          lat,
          lng,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        return null;
      }
    };
  }, [placesLib, onResolveRef]);

  useEffect(() => {
    const trimmed = query.trim();
    if (
      trimmed.length < 2 ||
      !placesLib?.AutocompleteSuggestion ||
      !placesLib?.AutocompleteSessionToken
    ) {
      return;
    }

    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await placesLib.AutocompleteSuggestion!.fetchAutocompleteSuggestions({
          input: trimmed,
          includedRegionCodes: ['in'],
          sessionToken: sessionTokenRef.current,
        });
        if (cancelled) return;
        const mapped = (res.suggestions || [])
          .filter((s): s is { placePrediction: PlacePredictionLike } => Boolean(s.placePrediction))
          .slice(0, 6)
          .map((s) => ({
            label: s.placePrediction.mainText?.text || s.placePrediction.text.text,
            subLabel: s.placePrediction.secondaryText?.text || 'India',
            prediction: s.placePrediction,
          }));
        if (mapped.length > 0) {
          onSuggestions(mapped);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, placesLib, onSuggestions]);

  return null;
}

export function LocationInput({
  label,
  placeholder,
  value,
  onChange,
  onSelectLocation,
  allowCurrentLocation = false,
  mapsEnabled = false,
  required = false,
  compact = false,
}: LocationInputProps) {
  const [open, setOpen] = useState(false);
  const [localSuggestions, setLocalSuggestions] = useState<SuggestionItem[]>([]);
  const [remoteSuggestions, setRemoteSuggestions] = useState<SuggestionItem[]>([]);
  const [googleSuggestions, setGoogleSuggestions] = useState<SuggestionItem[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [locating, setLocating] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resolvePlaceRef = useRef<
    ((item: SuggestionItem) => Promise<SelectedLocation | null>) | null
  >(null);

  useEffect(() => {
    const onDocPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocPointerDown);
    return () => document.removeEventListener('mousedown', onDocPointerDown);
  }, []);

  // Instant client-side curated Pan-India matches (includes suburbs, district HQs, and city aliases)
  useEffect(() => {
    const query = value.trim();
    const matched = filterIndianCities(query, 10).map((c) => ({
      label: c.name,
      subLabel: `${c.popularHub}, ${c.state}`,
      address: `${c.popularHub}, ${c.name}, ${c.state}`,
      lat: c.lat,
      lng: c.lng,
      fallbackCity: c,
    }));
    setLocalSuggestions(matched);
    if (!query) {
      setRemoteSuggestions([]);
      setGoogleSuggestions([]);
    }
  }, [value]);

  // Live backend Pan-India search (OpenStreetMap Nominatim India + curated hubs) when dropdown is open
  useEffect(() => {
    const trimmed = value.trim();
    if (!open || trimmed.length < 2) {
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/locations/search?q=${encodeURIComponent(trimmed)}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          locations?: Array<{
            label: string;
            subLabel: string;
            address: string;
            lat: number;
            lng: number;
          }>;
        };
        if (cancelled) return;
        const items: SuggestionItem[] = (Array.isArray(data.locations) ? data.locations : []).map(
          (loc) => ({
            label: loc.label,
            subLabel: loc.subLabel || 'India',
            address: loc.address,
            lat: loc.lat,
            lng: loc.lng,
          })
        );
        setRemoteSuggestions(items);
      } catch {
        // Keep local suggestions silently on network hiccup
      } finally {
        if (!cancelled) setSearchingRemote(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, value]);

  // Merge Google Places + Backend Pan-India + Local Curated Cities without duplicates
  const mergedSuggestions: SuggestionItem[] = (() => {
    const seen = new Set<string>();
    const out: SuggestionItem[] = [];
    const pushUnique = (item: SuggestionItem) => {
      const key = `${item.label.toLowerCase()}|${item.subLabel.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };

    localSuggestions.forEach(pushUnique);
    googleSuggestions.forEach(pushUnique);
    remoteSuggestions.forEach(pushUnique);

    const trimmed = value.trim();
    if (trimmed.length >= 2 && !out.some((i) => i.label.toLowerCase() === trimmed.toLowerCase())) {
      const fallback = matchCityCoordinates(trimmed);
      out.push({
        label: trimmed,
        subLabel: fallback
          ? `Use "${trimmed}" (near ${fallback.name}, ${fallback.state})`
          : `Use "${trimmed}" (Pan-India location)`,
        address: trimmed,
        lat: fallback?.lat ?? 17.385,
        lng: fallback?.lng ?? 78.4867,
        isCustomOption: true,
      });
    }
    return out.slice(0, 10);
  })();

  const handleSelectItem = async (item: SuggestionItem) => {
    setOpen(false);
    if (item.prediction && resolvePlaceRef.current) {
      const resolved = await resolvePlaceRef.current(item);
      if (resolved) {
        onChange(resolved.city);
        onSelectLocation?.(resolved);
        return;
      }
    }
    if (item.fallbackCity) {
      onChange(item.fallbackCity.name);
      onSelectLocation?.({
        city: item.fallbackCity.name,
        address: `${item.fallbackCity.popularHub}, ${item.fallbackCity.name}, ${item.fallbackCity.state}`,
        lat: item.fallbackCity.lat,
        lng: item.fallbackCity.lng,
      });
      return;
    }
    onChange(item.label);
    if (typeof item.lat === 'number' && typeof item.lng === 'number') {
      onSelectLocation?.({
        city: item.label,
        address: item.address || item.subLabel || item.label,
        lat: item.lat,
        lng: item.lng,
      });
    } else {
      const fallback = matchCityCoordinates(item.label);
      onSelectLocation?.({
        city: item.label,
        address: item.subLabel || item.label,
        lat: fallback?.lat ?? 17.385,
        lng: fallback?.lng ?? 78.4867,
      });
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        let nearest = INDIAN_CITIES[0];
        let bestDist = Infinity;
        for (const c of INDIAN_CITIES) {
          const d = Math.hypot(c.lat - latitude, c.lng - longitude);
          if (d < bestDist) {
            bestDist = d;
            nearest = c;
          }
        }
        onChange(nearest.name);
        onSelectLocation?.({
          city: nearest.name,
          address: `Current Location near ${nearest.name} (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
          lat: latitude,
          lng: longitude,
        });
        setOpen(false);
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const heightClass = compact ? 'h-10' : 'h-11';
  const paddingRightClass = allowCurrentLocation ? 'pr-20' : 'pr-14';

  return (
    <div ref={containerRef} className="relative w-full">
      {mapsEnabled && (
        <PlacesSuggestionBridge
          query={value}
          onSuggestions={setGoogleSuggestions}
          onResolveRef={resolvePlaceRef}
        />
      )}
      {label && (
        <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      )}
      <div className="relative flex items-center">
        <MapPin className="w-4 h-4 text-[#20A66A] absolute left-3 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          required={required}
          value={value}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
            } else if (e.key === 'ArrowDown' && !open) {
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            setOpen(true);
            const matched = matchCityCoordinates(nextVal);
            if (matched && nextVal.trim().length >= 3) {
              onSelectLocation?.({
                city: matched.name,
                address: `${matched.popularHub}, ${matched.name}, ${matched.state}`,
                lat: matched.lat,
                lng: matched.lng,
              });
            }
          }}
          placeholder={placeholder}
          className={`w-full ${heightClass} pl-9 ${paddingRightClass} rounded-xl border border-slate-200 bg-white text-sm text-[#172033] placeholder:text-slate-400 focus:outline-none focus:border-[#20A66A] focus:ring-2 focus:ring-[#20A66A]/20`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange('');
                setOpen(true);
                inputRef.current?.focus();
              }}
              title="Clear location"
              aria-label="Clear location"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {allowCurrentLocation && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleUseCurrentLocation();
              }}
              title="Use current GPS location"
              aria-label="Use current GPS location"
              className="p-1 rounded-lg text-slate-500 hover:text-[#20A66A] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Crosshair className={`w-4 h-4 ${locating ? 'animate-spin text-[#20A66A]' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            title="Toggle location suggestions"
            aria-label="Toggle location suggestions"
            className="p-1 rounded-lg text-slate-500 hover:text-[#14213D] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${open ? 'rotate-180 text-[#20A66A]' : ''}`}
            />
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute z-[70] left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 overflow-y-auto">
          {searchingRemote && (
            <div className="px-3.5 py-2 text-[11px] text-slate-500 flex items-center gap-1.5 border-b border-slate-100 bg-slate-50">
              <Loader2 className="w-3 h-3 animate-spin text-[#20A66A]" />
              <span>Searching all Indian cities, towns &amp; hubs...</span>
            </div>
          )}
          {mergedSuggestions.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {mergedSuggestions.map((item, idx) => (
                <li key={`${item.label}-${idx}`}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void handleSelectItem(item);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 transition-colors cursor-pointer flex items-start gap-2.5"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#20A66A] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#172033] truncate">
                        {item.label}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{item.subLabel}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3.5 py-3 text-xs text-slate-500">
              Type any Indian city, suburb, or town to select a location.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
