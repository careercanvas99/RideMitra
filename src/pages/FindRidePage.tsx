import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Car, Clock, ExternalLink, Filter, Globe2, Map as MapIcon, Navigation, Repeat, ShieldCheck, Star, Zap } from 'lucide-react';
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
  formatDurationCompact,
  RouteMetrics,
} from '../components/BackgroundRouteDistance';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { LocationInput } from '../components/LocationInput';
import { MapsView, OverviewCityPin, OverviewPinRole } from '../components/MapsView';
import { BookingModal } from '../components/BookingModal';
import { RideDetailsModal } from '../components/RideDetailsModal';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { formatINR } from '../lib/commission';
import { findCityCoordinates, INDIAN_CITIES, matchCityCoordinates } from '../lib/indianCities';
import { RideListing, AppPage } from '../types/ridemitra';

interface FindRidePageProps {
  initialParams: { from: string; to: string; date: string; seats: number };
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  onNavigate?: (page: AppPage) => void;
}

const PAN_INDIA_OVERVIEW_HUBS = [
  'Hyderabad',
  'Bengaluru',
  'Mumbai',
  'Pune',
  'Chennai',
  'Delhi',
  'Kolkata',
  'Ahmedabad',
  'Jaipur',
  'Kochi',
  'Visakhapatnam',
  'Nagpur',
];

export function FindRidePage({ initialParams, mapsEnabled, quotaExceeded, onNavigate }: FindRidePageProps) {
  const [from, setFrom] = useState(initialParams.from);
  const [to, setTo] = useState(initialParams.to);
  const [fromLoc, setFromLoc] = useState<{ lat: number; lng: number; label: string } | null>(() => {
    const m = matchCityCoordinates(initialParams.from);
    return m ? { lat: m.lat, lng: m.lng, label: m.name } : null;
  });
  const [toLoc, setToLoc] = useState<{ lat: number; lng: number; label: string } | null>(() => {
    const m = matchCityCoordinates(initialParams.to);
    return m ? { lat: m.lat, lng: m.lng, label: m.name } : null;
  });
  const [mapFocus, setMapFocus] = useState<'overview' | 'search' | 'ride'>(
    initialParams.from && initialParams.to ? 'search' : 'overview'
  );
  const [overviewRoleFilter, setOverviewRoleFilter] = useState<'all' | 'origin' | 'destination'>('all');
  const [focusedOverviewPinId, setFocusedOverviewPinId] = useState<string | null>(null);
  const [date, setDate] = useState(initialParams.date);
  const [seats, setSeats] = useState(initialParams.seats || 1);
  const [departureWindow, setDepartureWindow] = useState('all');
  const [vehicleType, setVehicleType] = useState('all');
  const [maxPriceInr, setMaxPriceInr] = useState(2500);
  const [minRating, setMinRating] = useState(0);
  const [sortBy, setSortBy] = useState<'departure_asc' | 'price_asc' | 'rating_desc'>('departure_asc');
  const [rides, setRides] = useState<RideListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRide, setSelectedRide] = useState<RideListing | null>(null);
  const [detailRide, setDetailRide] = useState<RideListing | null>(null);
  const [bookingRide, setBookingRide] = useState<RideListing | null>(null);
  const [showMapOnMobile, setShowMapOnMobile] = useState(true);
  const [searchRouteMetrics, setSearchRouteMetrics] = useState<RouteMetrics | null>(null);
  const [rideMetricsMap, setRideMetricsMap] = useState<Record<string, RouteMetrics>>({});

  const handleFromInput = (val: string) => {
    setFrom(val);
    const m = matchCityCoordinates(val);
    if (m) {
      setFromLoc({ lat: m.lat, lng: m.lng, label: m.name });
      if (toLoc) setMapFocus('search');
    } else if (!val.trim()) {
      setFromLoc(null);
    }
  };

  const handleToInput = (val: string) => {
    setTo(val);
    const m = matchCityCoordinates(val);
    if (m) {
      setToLoc({ lat: m.lat, lng: m.lng, label: m.name });
      if (fromLoc) setMapFocus('search');
    } else if (!val.trim()) {
      setToLoc(null);
    }
  };

  const fetchRides = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from.trim()) qs.set('from', from.trim());
      if (to.trim()) qs.set('to', to.trim());
      if (date) qs.set('date', date);
      if (seats > 1) qs.set('seats', String(seats));
      if (vehicleType !== 'all') qs.set('vehicleType', vehicleType);
      if (departureWindow !== 'all') qs.set('departureWindow', departureWindow);
      if (maxPriceInr < 2500) qs.set('maxPriceInr', String(maxPriceInr));
      if (minRating > 0) qs.set('minRating', String(minRating));
      if (sortBy !== 'departure_asc') qs.set('sortBy', sortBy);

      const res = await fetch(`/api/rides?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        const list: RideListing[] = (data.rides || []).filter(
          (r: RideListing) => !r.isDemo && !r.driver?.isDemo
        );
        setRides(list);
        if (list.length > 0) setSelectedRide(list[0]);
        else setSelectedRide(null);
      }
    } catch (err) {
      console.error('Failed to search rides:', err);
    } finally {
      setLoading(false);
    }
  }, [from, to, date, seats, vehicleType, departureWindow, maxPriceInr, minRating, sortBy]);

  useEffect(() => {
    fetchRides();
  }, [fetchRides]);

  const handleSearchForm = (e: React.FormEvent) => {
    e.preventDefault();
    fetchRides();
  };

  const handleSelectRideFromMap = useCallback(
    (rideId: string) => {
      const found = rides.find((r) => r.id === rideId);
      if (found) {
        setSelectedRide(found);
        setMapFocus('ride');
      }
    },
    [rides]
  );

  const handleFilterCityFromMap = useCallback((city: string, role: OverviewPinRole) => {
    const cityInfo = findCityCoordinates(city);
    if (role === 'destination') {
      setTo(city);
      setToLoc({ lat: cityInfo.lat, lng: cityInfo.lng, label: city });
    } else {
      setFrom(city);
      setFromLoc({ lat: cityInfo.lat, lng: cityInfo.lng, label: city });
    }
    setFocusedOverviewPinId(null);
  }, []);

  const allOverviewPins = useMemo<OverviewCityPin[]>(() => {
    if (rides.length === 0) {
      return PAN_INDIA_OVERVIEW_HUBS.map((cityName) => {
        const hub = INDIAN_CITIES.find((c) => c.name === cityName) || findCityCoordinates(cityName);
        return {
          id: `hub:${hub.name.toLowerCase()}`,
          city: hub.name,
          state: hub.state,
          lat: hub.lat,
          lng: hub.lng,
          role: 'hub' as const,
          rideCount: 0,
          popularHub: hub.popularHub,
          onFilterCity: handleFilterCityFromMap,
        };
      });
    }

    interface CityBucket {
      id: string;
      city: string;
      state?: string;
      lat: number;
      lng: number;
      originRideCount: number;
      destinationRideCount: number;
      minPricePaise?: number;
      popularHub?: string;
      connectedSet: Record<string, true>;
      routesPreview: Array<{
        rideId: string;
        label: string;
        priceInr: number;
        departureLabel?: string;
      }>;
    }

    const buckets: Record<string, CityBucket> = {};

    const ensureBucket = (cityName: string, rawLat: number, rawLng: number): CityBucket => {
      const cleanName = (cityName || '').trim() || 'Hyderabad';
      const key = cleanName.toLowerCase();
      if (!buckets[key]) {
        const cityMeta = matchCityCoordinates(cleanName);
        const fallbackCoords = findCityCoordinates(cleanName);
        const lat = Number.isFinite(rawLat) && rawLat !== 0 ? rawLat : fallbackCoords.lat;
        const lng = Number.isFinite(rawLng) && rawLng !== 0 ? rawLng : fallbackCoords.lng;
        buckets[key] = {
          id: `city:${key}`,
          city: cityMeta?.name || cleanName,
          state: cityMeta?.state,
          lat,
          lng,
          originRideCount: 0,
          destinationRideCount: 0,
          popularHub: cityMeta?.popularHub,
          connectedSet: {},
          routesPreview: [],
        };
      }
      return buckets[key];
    };

    for (const r of rides) {
      const origBucket = ensureBucket(r.originCity, r.originLat, r.originLng);
      const destBucket = ensureBucket(r.destinationCity, r.destinationLat, r.destinationLng);

      origBucket.originRideCount += 1;
      origBucket.connectedSet[destBucket.city] = true;
      if (
        origBucket.minPricePaise === undefined ||
        r.pricePerSeatPaise < origBucket.minPricePaise
      ) {
        origBucket.minPricePaise = r.pricePerSeatPaise;
      }
      if (origBucket.routesPreview.length < 3) {
        origBucket.routesPreview.push({
          rideId: r.id,
          label: `${r.originCity} → ${r.destinationCity}`,
          priceInr: Math.round(r.pricePerSeatPaise / 100),
        });
      }

      destBucket.destinationRideCount += 1;
      destBucket.connectedSet[origBucket.city] = true;
      if (
        destBucket.minPricePaise === undefined ||
        r.pricePerSeatPaise < destBucket.minPricePaise
      ) {
        destBucket.minPricePaise = r.pricePerSeatPaise;
      }
      if (destBucket.routesPreview.length < 3 && origBucket.id !== destBucket.id) {
        destBucket.routesPreview.push({
          rideId: r.id,
          label: `${r.originCity} → ${r.destinationCity}`,
          priceInr: Math.round(r.pricePerSeatPaise / 100),
        });
      }
    }

    return Object.values(buckets).map((b) => {
      const role: OverviewPinRole =
        b.originRideCount > 0 && b.destinationRideCount > 0
          ? 'both'
          : b.originRideCount > 0
          ? 'origin'
          : 'destination';
      return {
        id: b.id,
        city: b.city,
        state: b.state,
        lat: b.lat,
        lng: b.lng,
        role,
        rideCount: b.originRideCount + b.destinationRideCount,
        originRideCount: b.originRideCount,
        destinationRideCount: b.destinationRideCount,
        minPricePaise: b.minPricePaise,
        popularHub: b.popularHub,
        connectedCities: Object.keys(b.connectedSet),
        routesPreview: b.routesPreview,
        onSelectRide: handleSelectRideFromMap,
        onFilterCity: handleFilterCityFromMap,
      };
    });
  }, [rides, handleSelectRideFromMap, handleFilterCityFromMap]);

  const filteredOverviewPins = useMemo(() => {
    if (rides.length === 0 || overviewRoleFilter === 'all') return allOverviewPins;
    return allOverviewPins.filter((p) => {
      if (overviewRoleFilter === 'origin') return p.role === 'origin' || p.role === 'both';
      return p.role === 'destination' || p.role === 'both';
    });
  }, [allOverviewPins, overviewRoleFilter, rides.length]);

  const originCitiesCount = useMemo(
    () => allOverviewPins.filter((p) => p.role === 'origin' || p.role === 'both').length,
    [allOverviewPins]
  );
  const destinationCitiesCount = useMemo(
    () => allOverviewPins.filter((p) => p.role === 'destination' || p.role === 'both').length,
    [allOverviewPins]
  );

  const searchDirectionsUrl = buildGoogleMapsDirectionsUrl({
    origin: fromLoc,
    destination: toLoc,
    originText: from,
    destinationText: to,
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-20">
      <BackgroundRouteDistance
        origin={fromLoc}
        destination={toLoc}
        mapsEnabled={mapsEnabled}
        onMetricsChange={setSearchRouteMetrics}
      />

      {rides.slice(0, 10).map((r) => (
        <BackgroundRouteDistance
          key={r.id}
          origin={{ lat: r.originLat, lng: r.originLng, label: r.originCity }}
          destination={{ lat: r.destinationLat, lng: r.destinationLng, label: r.destinationCity }}
          stops={r.stops.map((s) => ({ lat: s.lat, lng: s.lng, label: s.city }))}
          mapsEnabled={mapsEnabled}
          onMetricsChange={(metrics) => {
            if (!metrics) return;
            setRideMetricsMap((prev) => {
              const existing = prev[r.id];
              if (
                existing &&
                existing.distanceKm === metrics.distanceKm &&
                existing.durationMinutes === metrics.durationMinutes &&
                existing.source === metrics.source
              ) {
                return prev;
              }
              return { ...prev, [r.id]: metrics };
            });
          }}
        />
      ))}

      {/* Search Bar */}
      <form
        onSubmit={handleSearchForm}
        className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
      >
        <div className="lg:col-span-3">
          <LocationInput
            label="Leaving From"
            placeholder="Hyderabad"
            value={from}
            onChange={handleFromInput}
            onSelectLocation={(loc) => {
              setFromLoc({ lat: loc.lat, lng: loc.lng, label: loc.city });
              if (toLoc) setMapFocus('search');
            }}
            allowCurrentLocation
            mapsEnabled={mapsEnabled}
          />
        </div>
        <div className="lg:col-span-3">
          <LocationInput
            label="Going To"
            placeholder="Bengaluru"
            value={to}
            onChange={handleToInput}
            onSelectLocation={(loc) => {
              setToLoc({ lat: loc.lat, lng: loc.lng, label: loc.city });
              if (fromLoc) setMapFocus('search');
            }}
            mapsEnabled={mapsEnabled}
          />
        </div>
        <div className="lg:col-span-2">
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Travel Date</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm text-[#172033]"
          />
        </div>
        <div className="lg:col-span-2">
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Seats Needed</label>
          <select
            value={seats}
            onChange={(e) => setSeats(Number(e.target.value))}
            className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm text-[#172033]"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'Seat' : 'Seats'}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-2 flex gap-2 min-w-0">
          <button
            type="submit"
            className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => {
              setFrom('');
              setTo('');
              setFromLoc(null);
              setToLoc(null);
              setMapFocus('overview');
              setOverviewRoleFilter('all');
              setFocusedOverviewPinId(null);
              setDate('');
              setSeats(1);
              setVehicleType('all');
              setDepartureWindow('all');
              setMaxPriceInr(2500);
              setMinRating(0);
              setSortBy('departure_asc');
            }}
            className="h-11 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            Reset
          </button>
        </div>
        {(searchRouteMetrics || searchDirectionsUrl) && (
          <div className="sm:col-span-2 lg:col-span-12 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 font-medium tabular-nums">
              {searchRouteMetrics
                ? `Route distance: ${searchRouteMetrics.distanceKm} km · Est. ${formatDurationCompact(searchRouteMetrics.durationMinutes)}${searchRouteMetrics.source === 'google_maps' ? ' (Google Maps)' : ''}`
                : `${from || 'Origin'} → ${to || 'Destination'}`}
            </span>
            {searchDirectionsUrl && (
              <a
                href={searchDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#20A66A] hover:text-[#14213D]"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Navigate in Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </form>

      {/* Main Content Split: Filters + Results + Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Filter Sidebar */}
        <aside className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#20A66A]" />
              <span>Filter Rides</span>
            </h2>
            <button
              type="button"
              onClick={() => setShowMapOnMobile((v) => !v)}
              className="lg:hidden text-xs font-semibold text-[#20A66A] flex items-center gap-1 cursor-pointer"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>{showMapOnMobile ? 'Hide Map' : 'India Map'}</span>
            </button>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">Departure Time</label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'all', label: 'Anytime' },
                { id: 'morning', label: 'Morning' },
                { id: 'afternoon', label: 'Afternoon' },
                { id: 'evening', label: 'Evening' },
                { id: 'night', label: 'Night' },
              ].map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setDepartureWindow(w.id)}
                  className={`py-2 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    departureWindow === w.id
                      ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D] font-semibold'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-semibold text-slate-600">
              <span>Max Seat Price</span>
              <span className="font-mono tabular-nums text-[#14213D]">₹{maxPriceInr}</span>
            </div>
            <input
              type="range"
              min={300}
              max={2500}
              step={50}
              value={maxPriceInr}
              onChange={(e) => setMaxPriceInr(Number(e.target.value))}
              className="w-full accent-[#20A66A]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">Vehicle Type</label>
            <div className="flex flex-wrap gap-1.5">
              {['all', 'ev', 'sedan', 'suv', 'mpv', 'hatchback'].map((vt) => (
                <button
                  key={vt}
                  type="button"
                  onClick={() => setVehicleType(vt)}
                  className={`py-1.5 px-3 rounded-lg text-xs font-medium border uppercase transition-colors cursor-pointer ${
                    vehicleType === vt
                      ? 'border-[#14213D] bg-[#14213D] text-white'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {vt === 'all' ? 'All' : vt}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">Minimum Driver Rating</label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { val: 0, label: 'Any' },
                { val: 4.0, label: '4.0+ ★' },
                { val: 4.5, label: '4.5+ ★' },
              ].map((r) => (
                <button
                  key={r.val}
                  type="button"
                  onClick={() => setMinRating(r.val)}
                  className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    minRating === r.val
                      ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D] font-semibold'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">Sort Results</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'departure_asc' | 'price_asc' | 'rating_desc')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs text-[#172033]"
            >
              <option value="departure_asc">Earliest Departure</option>
              <option value="price_asc">Lowest Seat Price</option>
              <option value="rating_desc">Highest Driver Rating</option>
            </select>
          </div>
        </aside>

        {/* Ride Listings */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#14213D]">
              {loading ? 'Searching available rides...' : `${rides.length} shared ride(s) found`}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowMapOnMobile((v) => !v)}
                className="lg:hidden font-semibold text-[#20A66A] inline-flex items-center gap-1 cursor-pointer"
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>{showMapOnMobile ? 'Hide Map' : 'India Cities Map'}</span>
              </button>
              <span>All prices in INR (₹)</span>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((sk) => (
                <div key={sk} className="bg-white rounded-2xl border border-slate-200 p-5 animate-pulse space-y-3">
                  <div className="h-4 bg-slate-200 rounded w-2/3" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                  <div className="h-10 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : rides.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <Car className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="font-bold text-[#14213D]">No matching rides right now</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Click any city pinpoint on the India overview map to filter corridors, clear the date filter, or publish your own trip.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('offer')}
                  className="px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white text-xs font-semibold cursor-pointer"
                >
                  Offer a Ride
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {rides.map((ride, idx) => {
                const dep = new Date(ride.departureTime);
                const arr = new Date(ride.estimatedArrivalTime);
                const isSelected = selectedRide?.id === ride.id;
                return (
                  <React.Fragment key={ride.id}>
                  <div
                    onClick={() => {
                      setSelectedRide(ride);
                      setMapFocus('ride');
                    }}
                    className={`bg-white rounded-2xl border p-5 transition-colors cursor-pointer space-y-4 ${
                      isSelected ? 'border-[#20A66A]' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {/* Top Row: Times, Route & Price */}
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-base font-bold text-[#14213D]">
                          {ride.originCity} to {ride.destinationCity}
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-[#20A66A]" />
                          <span>
                            {dep.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ·{' '}
                            {dep.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} →{' '}
                            {arr.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rideMetricsMap[ride.id]?.distanceKm ?? ride.distanceKm} km</span>
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-xs">
                          Pickup: {ride.originAddress}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A]">
                          {formatINR(ride.pricePerSeatPaise)}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {ride.availableSeats} of {ride.totalSeats} seats left
                        </div>
                      </div>
                    </div>

                    {/* Stops & Preferences (Clean unboxed metadata) */}
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                      <span className="font-medium text-[#14213D]">
                        {ride.vehicle.makeModel} ({ride.vehicle.vehicleType.toUpperCase()})
                      </span>
                      {ride.stops.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Via {ride.stops.map((s) => s.city).join(', ')}</span>
                        </>
                      )}
                      {ride.instantBook && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#20A66A] font-semibold inline-flex items-center gap-0.5">
                            <Zap className="w-3 h-3" /> Instant Book
                          </span>
                        </>
                      )}
                      {ride.recurrenceRule && ride.recurrenceRule !== 'none' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-700 font-semibold inline-flex items-center gap-0.5 capitalize">
                            <Repeat className="w-3 h-3" /> {ride.recurrenceRule}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Driver Row & Action */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-slate-200 shrink-0 flex items-center justify-center text-xs font-bold text-[#14213D]">
                          {ride.driver.avatarUrl ? (
                            <img
                              src={ride.driver.avatarUrl}
                              alt={ride.driver.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            ride.driver.fullName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#172033] truncate flex items-center gap-1">
                            <span>{ride.driver.fullName}</span>
                            {ride.driver.licenseVerified && (
                              <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 tabular-nums">
                            <Star className="w-3 h-3 text-[#FFB703] fill-[#FFB703]" />
                            <span>{(ride.driver.ratingAvg / 100).toFixed(2)}</span>
                            <span>({ride.driver.ratingCount})</span>
                            <span aria-hidden="true">·</span>
                            <span>{ride.driver.totalTrips} trips</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {(() => {
                          const rideMapsUrl = buildGoogleMapsDirectionsUrl({
                            origin: { lat: ride.originLat, lng: ride.originLng },
                            destination: { lat: ride.destinationLat, lng: ride.destinationLng },
                            stops: ride.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
                          });
                          return rideMapsUrl ? (
                            <a
                              href={rideMapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-3 py-2 rounded-xl border border-slate-200 hover:border-[#20A66A] text-[#14213D] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                            >
                              <Navigation className="w-3.5 h-3.5 text-[#20A66A]" />
                              <span>Maps</span>
                            </a>
                          ) : null;
                        })()}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailRide(ride);
                          }}
                          className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-[#14213D] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Ride Details
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBookingRide(ride);
                          }}
                          className="px-4 py-2 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Book Seat
                        </button>
                      </div>
                    </div>
                  </div>
                  {rides.length >= 3 && idx === 1 && (
                    <AdSenseUnit
                      page="find"
                      slotId={ADSENSE_SLOTS.findResults}
                      format="auto"
                    />
                  )}
                  </React.Fragment>
                );
              })}
              {rides.length > 0 && rides.length < 3 && (
                <AdSenseUnit
                  page="find"
                  slotId={ADSENSE_SLOTS.findResults}
                  format="auto"
                />
              )}
            </div>
          )}
        </div>

        {/* Interactive India Cities Overview & Route Navigation Map Column */}
        {(() => {
          const hasSearchRoute = Boolean(fromLoc || toLoc);
          const effectiveFocus: 'overview' | 'search' | 'ride' =
            mapFocus === 'search' && hasSearchRoute
              ? 'search'
              : mapFocus === 'ride' && selectedRide
              ? 'ride'
              : 'overview';

          const isOverviewMode = effectiveFocus === 'overview';
          const showSearchRoute = effectiveFocus === 'search';
          const activeOrigin = showSearchRoute
            ? fromLoc || toLoc!
            : effectiveFocus === 'ride' && selectedRide
            ? {
                lat: selectedRide.originLat,
                lng: selectedRide.originLng,
                label: selectedRide.originCity,
              }
            : undefined;
          const activeDestination = showSearchRoute
            ? fromLoc && toLoc
              ? toLoc
              : undefined
            : effectiveFocus === 'ride' && selectedRide
            ? {
                lat: selectedRide.destinationLat,
                lng: selectedRide.destinationLng,
                label: selectedRide.destinationCity,
              }
            : undefined;
          const activeStops =
            effectiveFocus === 'ride' && selectedRide
              ? selectedRide.stops.map((s) => ({ lat: s.lat, lng: s.lng, label: s.city }))
              : [];

          return (
            <div className={`lg:col-span-4 lg:sticky lg:top-20 ${showMapOnMobile ? 'block' : 'hidden lg:block'}`}>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#14213D] truncate flex items-center gap-1.5">
                    {isOverviewMode && <Globe2 className="w-4 h-4 text-[#20A66A] shrink-0" />}
                    <span className="truncate">
                      {isOverviewMode
                        ? rides.length > 0
                          ? `India Cities Overview (${allOverviewPins.length})`
                          : `Pan-India City Hubs (${allOverviewPins.length})`
                        : showSearchRoute
                        ? fromLoc && toLoc
                          ? `${fromLoc.label} → ${toLoc.label}`
                          : `${(fromLoc || toLoc)?.label} Navigation`
                        : selectedRide
                        ? `${selectedRide.originCity} → ${selectedRide.destinationCity}`
                        : 'India Cities Overview'}
                    </span>
                  </h3>
                  {effectiveFocus === 'ride' && selectedRide && (
                    <span className="text-xs font-mono tabular-nums text-[#20A66A] font-semibold shrink-0">
                      {formatINR(selectedRide.pricePerSeatPaise)}/seat
                    </span>
                  )}
                </div>

                {/* Map Mode Switcher */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMapFocus('overview')}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                      isOverviewMode
                        ? 'bg-[#14213D] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    India Overview
                  </button>
                  {selectedRide && (
                    <button
                      type="button"
                      onClick={() => setMapFocus('ride')}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                        effectiveFocus === 'ride'
                          ? 'bg-[#14213D] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Selected Ride
                    </button>
                  )}
                  {hasSearchRoute && (
                    <button
                      type="button"
                      onClick={() => setMapFocus('search')}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                        showSearchRoute
                          ? 'bg-[#14213D] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Searched Route
                    </button>
                  )}
                </div>

                {/* Origin / Destination Role Filter in India Overview */}
                {isOverviewMode && rides.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
                    <div className="flex items-center gap-1">
                      {[
                        { id: 'all' as const, label: `All (${allOverviewPins.length})` },
                        { id: 'origin' as const, label: `Origins (${originCitiesCount})` },
                        { id: 'destination' as const, label: `Destinations (${destinationCitiesCount})` },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setOverviewRoleFilter(tab.id);
                            setFocusedOverviewPinId(null);
                          }}
                          className={`px-2 py-1 rounded-md font-medium border cursor-pointer transition-colors ${
                            overviewRoleFilter === tab.id
                              ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D] font-semibold'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <MapsView
                  origin={activeOrigin}
                  destination={activeDestination}
                  stops={activeStops}
                  overviewPins={isOverviewMode ? filteredOverviewPins : []}
                  focusedOverviewPinId={isOverviewMode ? focusedOverviewPinId : null}
                  onSelectOverviewPin={(pinId) => setFocusedOverviewPinId(pinId)}
                  heightClass="h-[380px]"
                  quotaExceeded={quotaExceeded}
                />

                {/* Pin Legend & Interactive City Quick-Select */}
                {isOverviewMode ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                      {rides.length > 0 ? (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#20A66A]" />
                            Origin City
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#14213D]" />
                            Destination City
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#FFB703]" />
                            Both
                          </span>
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
                          Pan-India Corridor Hubs — click any pin on the map to filter routes
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
                      {filteredOverviewPins.map((pin) => {
                        const isFocused = focusedOverviewPinId === pin.id;
                        return (
                          <button
                            key={pin.id}
                            type="button"
                            onClick={() => setFocusedOverviewPinId(isFocused ? null : pin.id)}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                              isFocused
                                ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D] font-semibold'
                                : 'border-slate-200 text-slate-700 hover:border-slate-300 bg-slate-50'
                            }`}
                          >
                            {pin.city}
                            {pin.rideCount > 0 ? ` (${pin.rideCount})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  (() => {
                    const mapDirectionsUrl = buildGoogleMapsDirectionsUrl({
                      origin: activeOrigin,
                      destination: activeDestination,
                      stops: activeStops,
                    });
                    return mapDirectionsUrl ? (
                      <div className="flex justify-end">
                        <a
                          href={mapDirectionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#20A66A] hover:underline"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>Open Directions in Google Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : null;
                  })()
                )}

                {effectiveFocus === 'ride' && selectedRide && (
                  <div className="text-xs text-slate-600 space-y-1.5 pt-1">
                    <div>
                      <span className="font-semibold text-[#14213D]">Pickup:</span> {selectedRide.originAddress}
                    </div>
                    <div>
                      <span className="font-semibold text-[#14213D]">Drop-off:</span> {selectedRide.destinationAddress}
                    </div>
                    <div>
                      <span className="font-semibold text-[#14213D]">Distance:</span>{' '}
                      {rideMetricsMap[selectedRide.id]?.distanceKm ?? selectedRide.distanceKm} km
                    </div>
                    <div>
                      <span className="font-semibold text-[#14213D]">Luggage:</span> {selectedRide.luggageAllowance}
                    </div>
                    {selectedRide.instructions && (
                      <div className="text-slate-500 italic">"{selectedRide.instructions}"</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {detailRide && (
        <RideDetailsModal
          ride={detailRide}
          mapsEnabled={mapsEnabled}
          onClose={() => setDetailRide(null)}
          onBookSeat={(rideToBook) => {
            setDetailRide(null);
            setBookingRide(rideToBook);
          }}
        />
      )}

      {bookingRide && (
        <BookingModal
          ride={bookingRide}
          onClose={() => setBookingRide(null)}
          onNavigate={onNavigate}
          onSuccess={() => {
            fetchRides();
          }}
        />
      )}
    </div>
  );
}
