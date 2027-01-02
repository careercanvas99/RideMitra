import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2, ExternalLink, Globe2, MapPin, Navigation, Shield, Users } from 'lucide-react';
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
  formatDurationCompact,
  RouteMetrics,
} from '../components/BackgroundRouteDistance';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { LocationInput } from '../components/LocationInput';
import { MapsView, OverviewCityPin, OverviewPinRole } from '../components/MapsView';
import { useAuth } from '../context/AuthContext';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { findCityCoordinates, haversineDistanceKm, INDIAN_CITIES, matchCityCoordinates } from '../lib/indianCities';
import { AppPage, RideListing } from '../types/ridemitra';
// Imported (not literal /src/... paths) so Vite bundles/hashes them for production.
import heroHighwayJpg from '../assets/images/hero_indian_highway_1795674178190.jpg';
import safetyCarJpg from '../assets/images/safety_verified_car_1795674179064.jpg';

interface HomePageProps {
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  onSearch: (params: { from: string; to: string; date: string; seats: number }) => void;
  onNavigate: (page: AppPage) => void;
}

interface ActiveHomeTrip {
  id: string;
  kind: 'booking' | 'driver_ride' | 'available_ride';
  role: 'passenger' | 'driver' | 'public';
  rideId: string;
  originCity: string;
  destinationCity: string;
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  stops: Array<{ lat: number; lng: number; label: string }>;
  distanceKm: number;
  durationMinutes: number;
  departureTime: string;
  pricePaise: number;
  seatsLabel: string;
  statusLabel: string;
  metaLabel?: string;
}

const HOME_PAN_INDIA_HUBS = [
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
];

export function HomePage({ mapsEnabled, quotaExceeded, onSearch, onNavigate }: HomePageProps) {
  const { authUser, authFetch, systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [fromCoords, setFromCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [toCoords, setToCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [heroRouteMetrics, setHeroRouteMetrics] = useState<RouteMetrics | null>(null);
  const [showRouteInHero, setShowRouteInHero] = useState(false);
  const [date, setDate] = useState('');
  const [seats, setSeats] = useState(1);

  const [publicRides, setPublicRides] = useState<RideListing[]>([]);
  const [activeBookings, setActiveBookings] = useState<ActiveHomeTrip[]>([]);
  const [loadingActiveBookings, setLoadingActiveBookings] = useState(true);
  const [selectedTrip, setSelectedTrip] = useState<ActiveHomeTrip | null>(null);
  const [sectionMapMode, setSectionMapMode] = useState<'route' | 'overview'>('route');
  const [focusedOverviewPinId, setFocusedOverviewPinId] = useState<string | null>(null);
  const [tripRouteMetricsMap, setTripRouteMetricsMap] = useState<Record<string, RouteMetrics>>({});

  useEffect(() => {
    let cancelled = false;

    const loadActiveTripsAndBookings = async () => {
      setLoadingActiveBookings(true);
      try {
        const combined: ActiveHomeTrip[] = [];
        const seenBookingIds = new Set<string>();
        const coveredRideIds = new Set<string>();

        const [publicRidesRes, myBookingsRes, driverDashRes] = await Promise.all([
          fetch('/api/rides').catch(() => null),
          authUser ? authFetch('/api/bookings/my').catch(() => null) : Promise.resolve(null),
          authUser ? authFetch('/api/driver/dashboard').catch(() => null) : Promise.resolve(null),
        ]);

        let fetchedPublicRides: RideListing[] = [];
        if (publicRidesRes && publicRidesRes.ok) {
          const rJson = await publicRidesRes.json();
          fetchedPublicRides = (Array.isArray(rJson.rides) ? rJson.rides : []).filter(
            (r: RideListing) => !r.isDemo && !r.driver?.isDemo
          );
        }

        if (myBookingsRes && myBookingsRes.ok) {
          const bJson = await myBookingsRes.json();
          const rawBookings = Array.isArray(bJson.bookings) ? bJson.bookings : [];
          for (const b of rawBookings) {
            const ride = b.ride;
            if (!ride || ride.isDemo || b.isDemo) continue;
            const isBookingActive = ['requested', 'accepted', 'confirmed'].includes(
              String(b.bookingStatus || '').toLowerCase()
            );
            const isRideActive = ['scheduled', 'active'].includes(
              String(ride.status || '').toLowerCase()
            );
            if (!isBookingActive || !isRideActive) continue;
            if (seenBookingIds.has(String(b.id))) continue;

            const oFallback = findCityCoordinates(ride.originCity || 'Hyderabad');
            const dFallback = findCityCoordinates(ride.destinationCity || 'Bengaluru');
            const oLat = Number(ride.originLat ?? oFallback.lat);
            const oLng = Number(ride.originLng ?? oFallback.lng);
            const dLat = Number(ride.destinationLat ?? dFallback.lat);
            const dLng = Number(ride.destinationLng ?? dFallback.lng);
            const km =
              Number(ride.distanceKm) > 0
                ? Number(ride.distanceKm)
                : haversineDistanceKm(oLat, oLng, dLat, dLng);

            seenBookingIds.add(String(b.id));
            coveredRideIds.add(String(ride.id));
            combined.push({
              id: `booking-${b.id}`,
              kind: 'booking',
              role: 'passenger',
              rideId: ride.id,
              originCity: ride.originCity,
              destinationCity: ride.destinationCity,
              originLat: oLat,
              originLng: oLng,
              destinationLat: dLat,
              destinationLng: dLng,
              stops: [],
              distanceKm: km,
              durationMinutes:
                Number(ride.durationMinutes) > 0
                  ? Number(ride.durationMinutes)
                  : Math.max(20, Math.round(km)),
              departureTime: ride.departureTime,
              pricePaise: Number(b.totalPayablePaise || 0),
              seatsLabel: `${b.seatsBooked} seat${b.seatsBooked === 1 ? '' : 's'} booked`,
              statusLabel: `Active Booking (${b.bookingStatus})`,
            });
          }
        }

        if (driverDashRes && driverDashRes.ok) {
          const dJson = await driverDashRes.json();
          const driverRidesList: RideListing[] = Array.isArray(dJson.rides) ? dJson.rides : [];
          const driverRideMap = new Map(driverRidesList.map((r) => [r.id, r]));
          const bookingReqs = Array.isArray(dJson.bookingRequests) ? dJson.bookingRequests : [];

          for (const br of bookingReqs) {
            const b = br.booking || br;
            const rideSummary = br.ride;
            const fullRide = rideSummary?.id ? driverRideMap.get(rideSummary.id) : undefined;
            if (!b || !rideSummary || b.isDemo || fullRide?.isDemo) continue;
            if (seenBookingIds.has(String(b.id))) continue;

            const isBookingActive = ['requested', 'accepted', 'confirmed'].includes(
              String(b.bookingStatus || '').toLowerCase()
            );
            const isRideActive = ['scheduled', 'active'].includes(
              String(rideSummary.status || '').toLowerCase()
            );
            if (!isBookingActive || !isRideActive) continue;

            const oFallback = findCityCoordinates(rideSummary.originCity || 'Hyderabad');
            const dFallback = findCityCoordinates(rideSummary.destinationCity || 'Bengaluru');
            const oLat = Number(fullRide?.originLat ?? oFallback.lat);
            const oLng = Number(fullRide?.originLng ?? oFallback.lng);
            const dLat = Number(fullRide?.destinationLat ?? dFallback.lat);
            const dLng = Number(fullRide?.destinationLng ?? dFallback.lng);
            const km =
              Number(fullRide?.distanceKm) > 0
                ? Number(fullRide!.distanceKm)
                : haversineDistanceKm(oLat, oLng, dLat, dLng);

            seenBookingIds.add(String(b.id));
            coveredRideIds.add(String(rideSummary.id));
            combined.push({
              id: `booking-${b.id}`,
              kind: 'booking',
              role: 'driver',
              rideId: rideSummary.id,
              originCity: rideSummary.originCity,
              destinationCity: rideSummary.destinationCity,
              originLat: oLat,
              originLng: oLng,
              destinationLat: dLat,
              destinationLng: dLng,
              stops: (fullRide?.stops || []).map((s) => ({ lat: s.lat, lng: s.lng, label: s.city })),
              distanceKm: km,
              durationMinutes:
                Number(fullRide?.durationMinutes) > 0
                  ? Number(fullRide!.durationMinutes)
                  : Math.max(20, Math.round(km)),
              departureTime: rideSummary.departureTime,
              pricePaise: Number(b.totalPayablePaise || 0),
              seatsLabel: `${b.seatsBooked} seat${b.seatsBooked === 1 ? '' : 's'} · ${br.passengerName || 'Co-traveller'}`,
              statusLabel: `Driver Booking (${b.bookingStatus})`,
            });
          }

          // Also surface driver's published active/scheduled rides even before bookings arrive
          for (const dr of driverRidesList) {
            if (dr.isDemo || coveredRideIds.has(String(dr.id))) continue;
            if (!['scheduled', 'active'].includes(String(dr.status || '').toLowerCase())) continue;

            const oFallback = findCityCoordinates(dr.originCity || 'Hyderabad');
            const dFallback = findCityCoordinates(dr.destinationCity || 'Bengaluru');
            const oLat = Number(dr.originLat ?? oFallback.lat);
            const oLng = Number(dr.originLng ?? oFallback.lng);
            const dLat = Number(dr.destinationLat ?? dFallback.lat);
            const dLng = Number(dr.destinationLng ?? dFallback.lng);
            const km = Number(dr.distanceKm) > 0 ? Number(dr.distanceKm) : haversineDistanceKm(oLat, oLng, dLat, dLng);

            coveredRideIds.add(String(dr.id));
            combined.push({
              id: `driver-ride-${dr.id}`,
              kind: 'driver_ride',
              role: 'driver',
              rideId: dr.id,
              originCity: dr.originCity,
              destinationCity: dr.destinationCity,
              originLat: oLat,
              originLng: oLng,
              destinationLat: dLat,
              destinationLng: dLng,
              stops: (dr.stops || []).map((s) => ({ lat: s.lat, lng: s.lng, label: s.city })),
              distanceKm: km,
              durationMinutes:
                Number(dr.durationMinutes) > 0
                  ? Number(dr.durationMinutes)
                  : Math.max(20, Math.round(km)),
              departureTime: dr.departureTime,
              pricePaise: Number(dr.pricePerSeatPaise || 0),
              seatsLabel: `${dr.availableSeats} of ${dr.totalSeats} seats left`,
              statusLabel: `Your Published Ride (${dr.status})`,
              metaLabel: dr.vehicle?.makeModel ? `${dr.vehicle.makeModel}` : undefined,
            });
          }
        }

        // Reflect active/scheduled live trips from Find a Ride (/api/rides) on Home Page too
        for (const r of fetchedPublicRides) {
          if (coveredRideIds.has(String(r.id))) continue;
          const oFallback = findCityCoordinates(r.originCity || 'Hyderabad');
          const dFallback = findCityCoordinates(r.destinationCity || 'Bengaluru');
          const oLat = Number(r.originLat ?? oFallback.lat);
          const oLng = Number(r.originLng ?? oFallback.lng);
          const dLat = Number(r.destinationLat ?? dFallback.lat);
          const dLng = Number(r.destinationLng ?? dFallback.lng);
          const km = Number(r.distanceKm) > 0 ? Number(r.distanceKm) : haversineDistanceKm(oLat, oLng, dLat, dLng);

          coveredRideIds.add(String(r.id));
          combined.push({
            id: `ride-${r.id}`,
            kind: 'available_ride',
            role: 'public',
            rideId: r.id,
            originCity: r.originCity,
            destinationCity: r.destinationCity,
            originLat: oLat,
            originLng: oLng,
            destinationLat: dLat,
            destinationLng: dLng,
            stops: (r.stops || []).map((s) => ({ lat: s.lat, lng: s.lng, label: s.city })),
            distanceKm: km,
            durationMinutes:
              Number(r.durationMinutes) > 0 ? Number(r.durationMinutes) : Math.max(20, Math.round(km)),
            departureTime: r.departureTime,
            pricePaise: Number(r.pricePerSeatPaise || 0),
            seatsLabel: `${r.availableSeats} of ${r.totalSeats} seats left`,
            statusLabel: r.status === 'active' ? 'Live Trip' : 'Available Ride',
            metaLabel: [r.driver?.fullName, r.vehicle?.makeModel].filter(Boolean).join(' · '),
          });
        }

        // Prioritize user's bookings/driver rides first, then Hyderabad corridors, then earliest departure
        combined.sort((a, b) => {
          const rank = (k: ActiveHomeTrip['kind']) => (k === 'booking' ? 0 : k === 'driver_ride' ? 1 : 2);
          if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
          const aHyd =
            a.originCity.toLowerCase().includes('hyderabad') ||
            a.destinationCity.toLowerCase().includes('hyderabad')
              ? 1
              : 0;
          const bHyd =
            b.originCity.toLowerCase().includes('hyderabad') ||
            b.destinationCity.toLowerCase().includes('hyderabad')
              ? 1
              : 0;
          if (aHyd !== bHyd) return bHyd - aHyd;
          return new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime();
        });

        if (!cancelled) {
          const topList = combined.slice(0, 8);
          setPublicRides(fetchedPublicRides);
          setActiveBookings(topList);
          setSelectedTrip((prev) => {
            if (prev && topList.some((t) => t.id === prev.id)) return prev;
            return topList[0] || null;
          });
        }
      } catch (err) {
        console.error('Failed to load active trips & bookings on home:', err);
      } finally {
        if (!cancelled) setLoadingActiveBookings(false);
      }
    };

    void loadActiveTripsAndBookings();
    return () => {
      cancelled = true;
    };
  }, [authFetch, authUser]);

  const handleSelectRideFromMap = useCallback(
    (rideId: string) => {
      const existingTrip = activeBookings.find((t) => t.rideId === rideId);
      if (existingTrip) {
        setSelectedTrip(existingTrip);
        setSectionMapMode('route');
        return;
      }
      const found = publicRides.find((r) => r.id === rideId);
      if (found) {
        onSearch({ from: found.originCity, to: found.destinationCity, date: '', seats: 1 });
      }
    },
    [activeBookings, publicRides, onSearch]
  );

  const handleFilterCityFromMap = useCallback(
    (city: string, role: OverviewPinRole) => {
      onSearch({
        from: role === 'destination' ? '' : city,
        to: role === 'destination' ? city : '',
        date: '',
        seats: 1,
      });
    },
    [onSearch]
  );

  const homeOverviewPins = useMemo<OverviewCityPin[]>(() => {
    if (publicRides.length === 0) {
      return HOME_PAN_INDIA_HUBS.map((cityName) => {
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
      routesPreview: Array<{ rideId: string; label: string; priceInr: number }>;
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

    for (const r of publicRides) {
      const origBucket = ensureBucket(r.originCity, r.originLat, r.originLng);
      const destBucket = ensureBucket(r.destinationCity, r.destinationLat, r.destinationLng);
      origBucket.originRideCount += 1;
      origBucket.connectedSet[destBucket.city] = true;
      if (origBucket.minPricePaise === undefined || r.pricePerSeatPaise < origBucket.minPricePaise) {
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
      if (destBucket.minPricePaise === undefined || r.pricePerSeatPaise < destBucket.minPricePaise) {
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
  }, [publicRides, handleSelectRideFromMap, handleFilterCityFromMap]);

  const handleFromChange = (val: string) => {
    setFrom(val);
    const matched = matchCityCoordinates(val);
    if (matched) {
      setFromCoords({ lat: matched.lat, lng: matched.lng, label: matched.name });
      setShowRouteInHero(true);
    } else if (!val.trim()) {
      setFromCoords(null);
    }
  };

  const handleToChange = (val: string) => {
    setTo(val);
    const matched = matchCityCoordinates(val);
    if (matched) {
      setToCoords({ lat: matched.lat, lng: matched.lng, label: matched.name });
      setShowRouteInHero(true);
    } else if (!val.trim()) {
      setToCoords(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch({ from, to, date, seats });
  };

  const orig = selectedTrip
    ? { lat: selectedTrip.originLat, lng: selectedTrip.originLng, label: selectedTrip.originCity }
    : fromCoords || undefined;

  const dest = selectedTrip
    ? {
        lat: selectedTrip.destinationLat,
        lng: selectedTrip.destinationLng,
        label: selectedTrip.destinationCity,
      }
    : fromCoords && toCoords
    ? toCoords
    : undefined;

  const hasTwoPointHeroSearch = Boolean(fromCoords && toCoords);
  const heroMapOrigin = hasTwoPointHeroSearch
    ? fromCoords!
    : fromCoords || toCoords
    ? fromCoords || toCoords!
    : selectedTrip
    ? { lat: selectedTrip.originLat, lng: selectedTrip.originLng, label: selectedTrip.originCity }
    : undefined;
  const heroMapDestination = hasTwoPointHeroSearch
    ? toCoords!
    : !fromCoords && !toCoords && selectedTrip
    ? { lat: selectedTrip.destinationLat, lng: selectedTrip.destinationLng, label: selectedTrip.destinationCity }
    : undefined;
  const heroOverviewPins =
    !heroMapDestination && homeOverviewPins.length > 0 ? homeOverviewPins : [];

  const hasUserRouteSelection = Boolean(fromCoords || toCoords);
  const heroDirectionsUrl = buildGoogleMapsDirectionsUrl({
    origin: heroMapOrigin || null,
    destination: heroMapDestination || null,
    originText: from || heroMapOrigin?.label,
    destinationText: to || heroMapDestination?.label,
  });

  const effectiveSectionMode: 'route' | 'overview' =
    sectionMapMode === 'route' && orig && dest ? 'route' : 'overview';

  const sectionDirectionsUrl =
    effectiveSectionMode === 'route' && orig && dest
      ? buildGoogleMapsDirectionsUrl({
          origin: orig,
          destination: dest,
          stops: selectedTrip?.stops || [],
        })
      : null;

  return (
    <div className="space-y-16 pb-16">
      {/* Background Google Maps route kilometer calculator for Leaving From -> Going To */}
      <BackgroundRouteDistance
        origin={fromCoords}
        destination={toCoords}
        mapsEnabled={mapsEnabled}
        onMetricsChange={setHeroRouteMetrics}
      />

      {/* Background Google Maps route kilometer calculator for the selected trip (avoids N parallel quota calls) */}
      {selectedTrip && effectiveSectionMode !== 'route' && (
        <BackgroundRouteDistance
          key={selectedTrip.id}
          origin={{ lat: selectedTrip.originLat, lng: selectedTrip.originLng, label: selectedTrip.originCity }}
          destination={{ lat: selectedTrip.destinationLat, lng: selectedTrip.destinationLng, label: selectedTrip.destinationCity }}
          stops={selectedTrip.stops}
          mapsEnabled={mapsEnabled}
          onMetricsChange={(metrics) => {
            if (!metrics) return;
            setTripRouteMetricsMap((prev) => {
              const existing = prev[selectedTrip.id];
              if (
                existing &&
                existing.distanceKm === metrics.distanceKm &&
                existing.durationMinutes === metrics.durationMinutes &&
                existing.source === metrics.source
              ) {
                return prev;
              }
              return { ...prev, [selectedTrip.id]: metrics };
            });
          }}
        />
      )}

      {/* Hero Section */}
      <section className="bg-[#14213D] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold tracking-wide text-[#FFB703]">
              Pan-India Carpooling · Verified Drivers &amp; Co-Travellers
            </p>
            <h1
              className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              India&apos;s Trusted Intercity Carpooling &amp; Shared Ride Platform.
            </h1>
            <p className="text-base sm:text-lg text-slate-200 max-w-xl leading-relaxed">
              Share empty car seats across Hyderabad, Bengaluru, Mumbai, Pune, Delhi &amp; all Indian highways. Split fuel and toll costs transparently in INR.
            </p>

            {/* Primary Search Form */}
            <form
              onSubmit={handleSubmit}
              className="bg-white text-[#172033] rounded-2xl p-4 sm:p-5 shadow-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-6 min-w-0">
                <LocationInput
                  label="Leaving From"
                  placeholder="Hyderabad"
                  value={from}
                  onChange={handleFromChange}
                  onSelectLocation={(loc) => {
                    setFromCoords({ lat: loc.lat, lng: loc.lng, label: loc.city });
                    setShowRouteInHero(true);
                  }}
                  allowCurrentLocation
                  mapsEnabled={mapsEnabled}
                />
              </div>
              <div className="sm:col-span-6 min-w-0">
                <LocationInput
                  label="Going To"
                  placeholder="Bengaluru"
                  value={to}
                  onChange={handleToChange}
                  onSelectLocation={(loc) => {
                    setToCoords({ lat: loc.lat, lng: loc.lng, label: loc.city });
                    setShowRouteInHero(true);
                  }}
                  mapsEnabled={mapsEnabled}
                />
              </div>
              <div className="sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Travel Date
                </label>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-11 pl-9 pr-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#172033]"
                  />
                </div>
              </div>
              <div className="sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Passengers
                </label>
                <div className="relative flex items-center">
                  <Users className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                  <select
                    value={seats}
                    onChange={(e) => setSeats(Number(e.target.value))}
                    className="w-full h-11 pl-9 pr-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#172033]"
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'Seat' : 'Seats'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="sm:col-span-4 min-w-0">
                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap px-4 flex items-center justify-center"
                >
                  Search Rides
                </button>
              </div>
              {(heroRouteMetrics || heroDirectionsUrl) && (
                <div className="sm:col-span-12 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 font-medium tabular-nums">
                    {heroRouteMetrics
                      ? `Route distance: ${heroRouteMetrics.distanceKm} km · Est. ${formatDurationCompact(heroRouteMetrics.durationMinutes)}${heroRouteMetrics.source === 'google_maps' ? ' (Google Maps)' : ''}`
                      : heroMapOrigin && heroMapDestination
                      ? `${heroMapOrigin.label} → ${heroMapDestination.label}`
                      : `${from || 'Origin'} → ${to || 'Destination'}`}
                  </span>
                  {heroDirectionsUrl && (
                    <a
                      href={heroDirectionsUrl}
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
          </div>

          {/* Right Hero Visual / Live Route Navigation Map */}
          <div className="lg:col-span-5 flex flex-col gap-2">
            {showRouteInHero || hasUserRouteSelection ? (
              <div className="bg-white rounded-2xl p-3 text-[#172033] shadow-lg flex-1 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-xs font-bold text-[#14213D] inline-flex items-center gap-1.5 truncate">
                    <Navigation className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                    <span className="truncate">
                      {heroMapOrigin && heroMapDestination
                        ? `${heroMapOrigin.label} → ${heroMapDestination.label}`
                        : heroMapOrigin
                        ? `${heroMapOrigin.label} Route Preview`
                        : 'Pan-India Active Routes'}
                    </span>
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {heroDirectionsUrl && (
                      <a
                        href={heroDirectionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-semibold text-[#20A66A] hover:underline inline-flex items-center gap-1"
                      >
                        Google Maps <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRouteInHero(false)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-[#14213D] shrink-0 cursor-pointer"
                    >
                      Photo View
                    </button>
                  </div>
                </div>
                <MapsView
                  origin={heroMapOrigin}
                  destination={heroMapDestination}
                  stops={!hasUserRouteSelection && selectedTrip ? selectedTrip.stops : []}
                  overviewPins={heroOverviewPins}
                  heightClass="h-[280px] sm:h-[310px]"
                  quotaExceeded={quotaExceeded}
                />
              </div>
            ) : (
              <div className="relative w-full min-h-[280px] lg:h-full rounded-2xl overflow-hidden bg-[#1b2b4e] border border-white/10">
                <img
                  src={heroHighwayJpg}
                  alt="Modern SUV travelling on an Indian expressway at golden hour"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#14213D]/95 via-[#14213D]/70 to-transparent p-5 flex items-end justify-between gap-3">
                  <p className="text-xs font-medium text-slate-200">
                    Pan-India Intercity &amp; Daily Commutes · Transparent INR Pricing
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRouteInHero(true)}
                    className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer backdrop-blur-sm"
                  >
                    <Navigation className="w-3 h-3 text-[#20A66A]" />
                    Map Preview
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Active Bookings & Live Published Rides + Interactive Google Maps Route Preview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
              Active Bookings &amp; Live Rides
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Live bookings and published rides reflected directly from Find a Ride with interactive Google Maps route navigation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('find')}
            className="text-sm font-semibold text-[#20A66A] hover:text-[#14213D] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>Browse all available rides</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-2.5">
            {loadingActiveBookings ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((sk) => (
                  <div key={sk} className="rounded-xl border border-slate-200 bg-white p-4 animate-pulse space-y-2">
                    <div className="h-4 bg-slate-200 rounded w-2/3" />
                    <div className="h-3 bg-slate-100 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : activeBookings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
                <MapPin className="w-8 h-8 text-[#20A66A] mx-auto" />
                <div className="font-bold text-[#14213D] text-sm sm:text-base">
                  No active rides or bookings right now
                </div>
                <p className="text-xs text-slate-500">
                  Publish a ride or search Pan-India routes to see live corridors and Google Maps navigation here.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('find')}
                    className="px-4 py-2 rounded-lg bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold cursor-pointer"
                  >
                    Search Rides
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('offer')}
                    className="px-4 py-2 rounded-lg bg-[#20A66A] hover:bg-[#1a8d59] text-white text-xs font-semibold cursor-pointer"
                  >
                    Offer a Ride
                  </button>
                </div>
              </div>
            ) : (
              activeBookings.map((trip) => {
                const isSelected = selectedTrip?.id === trip.id;
                const liveMetrics = tripRouteMetricsMap[trip.id];
                const displayKm = liveMetrics?.distanceKm ?? trip.distanceKm;
                const displayMins = liveMetrics?.durationMinutes ?? trip.durationMinutes;
                const tripMapsUrl = buildGoogleMapsDirectionsUrl({
                  origin: { lat: trip.originLat, lng: trip.originLng },
                  destination: { lat: trip.destinationLat, lng: trip.destinationLng },
                  stops: trip.stops,
                });
                const departureLabel = trip.departureTime
                  ? new Date(trip.departureTime).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })
                  : '';
                return (
                  <div
                    key={trip.id}
                    className={`rounded-xl border p-4 transition-colors bg-white flex items-center justify-between gap-4 ${
                      isSelected ? 'border-[#20A66A] ring-1 ring-[#20A66A]/20' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTrip(trip);
                        setSectionMapMode('route');
                      }}
                      className="text-left flex-1 cursor-pointer min-w-0 space-y-0.5"
                    >
                      <div className="font-bold text-[#14213D] text-sm sm:text-base truncate">
                        {trip.originCity} to {trip.destinationCity}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums truncate">
                        {displayKm} km · {formatDurationCompact(displayMins)} · {trip.statusLabel} · {trip.seatsLabel}
                      </div>
                      {(trip.metaLabel || departureLabel) && (
                        <div className="text-[11px] text-slate-500 truncate">
                          {[departureLabel, trip.metaLabel].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums font-bold text-sm text-[#20A66A]">
                        ₹{Math.round(trip.pricePaise / 100).toLocaleString('en-IN')}
                      </span>
                      {tripMapsUrl && (
                        <a
                          href={tripMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Navigate in Google Maps"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-[#20A66A] text-[#14213D] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Navigation className="w-3 h-3 text-[#20A66A]" />
                          <span>Maps</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (trip.kind === 'available_ride') {
                            onSearch({
                              from: trip.originCity,
                              to: trip.destinationCity,
                              date: '',
                              seats: 1,
                            });
                          } else {
                            onNavigate(trip.role === 'driver' ? 'driver-rides' : 'passenger-upcoming');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {trip.kind === 'available_ride' ? 'Book' : 'View'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5 text-xs">
                {orig && dest && (
                  <button
                    type="button"
                    onClick={() => setSectionMapMode('route')}
                    className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                      effectiveSectionMode === 'route'
                        ? 'bg-[#14213D] text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Route Preview
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSectionMapMode('overview')}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                    effectiveSectionMode === 'overview'
                      ? 'bg-[#14213D] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Globe2 className="w-3.5 h-3.5 text-[#20A66A]" />
                  <span>India Overview ({homeOverviewPins.length})</span>
                </button>
              </div>

              {sectionDirectionsUrl && (
                <a
                  href={sectionDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#20A66A] hover:underline"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Open Directions in Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <MapsView
              origin={effectiveSectionMode === 'route' ? orig : undefined}
              destination={effectiveSectionMode === 'route' ? dest : undefined}
              stops={effectiveSectionMode === 'route' && selectedTrip ? selectedTrip.stops : []}
              overviewPins={effectiveSectionMode === 'overview' ? homeOverviewPins : []}
              focusedOverviewPinId={effectiveSectionMode === 'overview' ? focusedOverviewPinId : null}
              onSelectOverviewPin={(pinId) => setFocusedOverviewPinId(pinId)}
              heightClass="h-[420px]"
              quotaExceeded={quotaExceeded}
              onRouteCalculated={({ distanceKm, durationMinutes }) => {
                if (!selectedTrip) return;
                setTripRouteMetricsMap((prev) => ({
                  ...prev,
                  [selectedTrip.id]: {
                    distanceKm,
                    durationMinutes,
                    source: 'google_maps',
                  },
                }));
              }}
            />

            {effectiveSectionMode === 'route' && orig && dest ? (
              <div className="flex items-center justify-between text-xs text-slate-600 px-1">
                <span>
                  {orig.label} → {dest.label}
                </span>
                {selectedTrip && (
                  <span className="font-mono tabular-nums font-semibold text-[#14213D]">
                    {tripRouteMetricsMap[selectedTrip.id]?.distanceKm ?? selectedTrip.distanceKm} km · ₹
                    {Math.round(selectedTrip.pricePaise / 100).toLocaleString('en-IN')}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 px-1">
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
                  Origin &amp; Destination
                </span>
                <span className="text-slate-500">Click any city pin to preview or book rides</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Safety & Value Proposition */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-slate-200 bg-white">
          <img
            src={safetyCarJpg}
            loading="lazy"
            alt="Clean Indian SUV cabin with live highway navigation"
            referrerPolicy="no-referrer"
            className="w-full h-72 sm:h-80 object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
        <div className="lg:col-span-6 space-y-5">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
            Built for Indian Highways & Daily Commutes
          </h2>
          <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
            Every RideMitra driver completes driving licence and vehicle registration verification before hosting seats.
            Split fuel and toll costs fairly in INR while keeping your phone number private until booking confirmation.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
              <Shield className="w-5 h-5 text-[#20A66A]" />
              <div className="font-semibold text-sm text-[#14213D]">Verified Drivers & Vehicles</div>
              <p className="text-xs text-slate-500">
                Licence, RC book, and emergency contact checks reviewed by RideMitra Trust & Safety.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
              <CheckCircle2 className="w-5 h-5 text-[#20A66A]" />
              <div className="font-semibold text-sm text-[#14213D]">{gwName}</div>
              <p className="text-xs text-slate-500">
                Pay full fare via {gwName} only after the trip is completed, with 10% per-person commission and direct driver bank payouts.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="/?page=offer"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigate('offer');
                }
              }}
              className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold hover:bg-[#1e2f54] transition-colors cursor-pointer inline-block"
            >
              Offer Empty Seats
            </a>
            <a
              href="/?page=safety"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigate('safety');
                }
              }}
              className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-[#14213D] text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer inline-block"
            >
              Safety Standards
            </a>
          </div>
        </div>
      </section>

      {/* Responsive Display Ad Placement (renders only when AdSense is configured) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 empty:hidden">
        <AdSenseUnit page="home" slotId={ADSENSE_SLOTS.homeContent} format="horizontal" />
      </section>

      {/* Carpooling FAQ (Aligned with FAQPage Schema.org) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8" aria-labelledby="carpool-faq-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 id="carpool-faq-heading" className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
              Carpooling in India — Frequently Asked Questions
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Everything passengers and car owners need to know about safe intercity and daily ride sharing.
            </p>
          </div>
          <a
            href="/?page=how-it-works"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('how-it-works');
              }
            }}
            className="text-sm font-semibold text-[#20A66A] hover:text-[#14213D] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>See how RideMitra works</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              q: 'How does carpooling on RideMitra work?',
              a: 'Search your starting city and destination across India, pick a verified driver with open seats, and reserve your seat with zero upfront payment. Driver contact unlocks on acceptance, and fare payment opens after trip completion.',
            },
            {
              q: 'Are RideMitra carpooling drivers and vehicles verified?',
              a: 'Yes. Every driver completes email verification and submits driving licence and vehicle RC registration details before receiving verified badges, plus live GPS trip sharing and 112 SOS support.',
            },
            {
              q: 'Which Indian routes and cities are supported for carpooling?',
              a: 'RideMitra supports intercity highway corridors and daily commutes starting from Hyderabad and across all 28 Indian states and 8 union territories.',
            },
            {
              q: 'When do passengers pay for a shared ride on RideMitra?',
              a: 'Passengers reserve seats with ₹0 upfront charge and pay the transparent INR fare online via UPI, cards, netbanking, or wallets only after the driver completes the trip.',
            },
            {
              q: 'How can car owners offer empty seats and split fuel costs?',
              a: 'Car owners can sign in, register their vehicle and driving licence in minutes, publish one-time or recurring carpooling rides with stopovers, and receive direct bank or UPI payouts for completed trips.',
            },
          ].map((item) => (
            <article key={item.q} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
              <h3 className="text-sm sm:text-base font-bold text-[#14213D]">{item.q}</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.a}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
