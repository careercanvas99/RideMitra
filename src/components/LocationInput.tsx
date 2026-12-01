import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, MapPin } from 'lucide-react';
import { INDIAN_CITIES, matchCityCoordinates } from '../lib/indianCities';

export interface SelectedLocation {
  city: string;
  address: string;
  lat: number;
  lng: number;
}

interface LocationInputProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSelectLocation?: (loc: SelectedLocation) => void;
  allowCurrentLocation?: boolean;
  mapsEnabled?: boolean;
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
  prediction?: PlacePredictionLike;
  fallbackCity?: (typeof INDIAN_CITIES)[0];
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
    if (!trimmed || !placesLib?.AutocompleteSuggestion || !placesLib?.AutocompleteSessionToken) {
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
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    }, 220);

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
}: LocationInputProps) {
  const [open, setOpen] = useState(false);
  const [liveSuggestions, setLiveSuggestions] = useState<SuggestionItem[]>([]);
  const [locating, setLocating] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const resolvePlaceRef = useRef<((item: SuggestionItem) => Promise<SelectedLocation | null>) | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const query = value.trim();
    if (!query) {
      setLiveSuggestions(
        INDIAN_CITIES.slice(0, 8).map((c) => ({
          label: c.name,
          subLabel: `${c.popularHub}, ${c.state}`,
          fallbackCity: c,
        }))
      );
      return;
    }

    const lower = query.toLowerCase();
    setLiveSuggestions(
      INDIAN_CITIES.filter(
        (c) =>
          c.name.toLowerCase().includes(lower) ||
          c.state.toLowerCase().includes(lower) ||
          c.popularHub.toLowerCase().includes(lower)
      )
        .slice(0, 8)
        .map((c) => ({
          label: c.name,
          subLabel: `${c.popularHub}, ${c.state}`,
          fallbackCity: c,
        }))
    );
  }, [value]);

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
    } else {
      onChange(item.label);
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

  return (
    <div ref={containerRef} className="relative w-full">
      {mapsEnabled && (
        <PlacesSuggestionBridge
          query={value}
          onSuggestions={setLiveSuggestions}
          onResolveRef={resolvePlaceRef}
        />
      )}
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      <div className="relative flex items-center">
        <MapPin className="w-4 h-4 text-[#20A66A] absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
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
          className="w-full h-11 pl-9 pr-10 rounded-xl border border-slate-200 bg-white text-sm text-[#172033] placeholder:text-slate-400 focus:outline-none focus:border-[#20A66A] focus:ring-2 focus:ring-[#20A66A]/20"
        />
        {allowCurrentLocation && (
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            title="Use current GPS location"
            className="absolute right-2 p-1.5 rounded-lg text-slate-500 hover:text-[#20A66A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Crosshair className={`w-4 h-4 ${locating ? 'animate-spin text-[#20A66A]' : ''}`} />
          </button>
        )}
      </div>

      {open && liveSuggestions.length > 0 && (
        <ul className="absolute z-50 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
          {liveSuggestions.map((item, idx) => (
            <li key={`${item.label}-${idx}`}>
              <button
                type="button"
                onClick={() => handleSelectItem(item)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="text-sm font-semibold text-[#172033]">{item.label}</div>
                <div className="text-xs text-slate-500 truncate">{item.subLabel}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
