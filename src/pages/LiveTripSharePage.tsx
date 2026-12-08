import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Clock,
  Navigation,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { MapsView } from '../components/MapsView';
import { AppPage } from '../types/ridemitra';

interface LiveTripData {
  shareToken: string;
  emergencyContactName: string;
  expiresAt: string;
  ride: {
    id: string;
    originCity: string;
    originAddress: string;
    originLat: number;
    originLng: number;
    destinationCity: string;
    destinationAddress: string;
    destinationLat: number;
    destinationLng: number;
    departureTime: string;
    estimatedArrivalTime: string;
    status: string;
  };
  driver?: {
    firstName: string;
    licenseVerified: boolean;
  };
  vehicle?: {
    makeModel: string;
    color: string;
    maskedRegistration: string;
    verified: boolean;
  };
  liveLocation: {
    lat: number;
    lng: number;
    speedKmph?: number | null;
    recordedAt: string;
  } | null;
}

interface LiveTripSharePageProps {
  shareToken: string;
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  onNavigate: (page: AppPage) => void;
}

export function LiveTripSharePage({
  quotaExceeded,
  shareToken,
  onNavigate,
}: LiveTripSharePageProps) {
  const [trip, setTrip] = useState<LiveTripData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const rideStatusRef = useRef<string>('');

  const loadLiveTrip = useCallback(async () => {
    if (!shareToken) {
      setError('Invalid live tracking link.');
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/trips/live/${encodeURIComponent(shareToken)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'This live trip share link is expired or inactive.');
        setTrip(null);
        rideStatusRef.current = '';
      } else {
        setTrip(data);
        rideStatusRef.current = data?.ride?.status || '';
        setError('');
      }
    } catch {
      setError('Unable to reach live tracking service.');
    } finally {
      setLoading(false);
    }
  }, [shareToken]);

  useEffect(() => {
    setLoading(true);
    loadLiveTrip();
    const timer = setInterval(() => {
      if (rideStatusRef.current !== 'completed' && rideStatusRef.current !== 'cancelled') {
        loadLiveTrip();
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [loadLiveTrip]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-3">
        <RefreshCw className="w-8 h-8 text-[#20A66A] animate-spin mx-auto" />
        <p className="text-sm text-slate-600">Loading live trip telemetry...</p>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="text-xl font-bold text-[#14213D]">Live Trip Link Unavailable</h1>
          <p className="text-xs text-slate-600">{error || 'This shared trip link has expired or the journey ended.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
          >
            Go to RideMitra Home
          </button>
        </div>
      </div>
    );
  }

  const dep = new Date(trip.ride.departureTime);
  const eta = new Date(trip.ride.estimatedArrivalTime);
  const driverFirstName = trip.driver?.firstName || 'Driver';
  const driverLicenseVerified = Boolean(trip.driver?.licenseVerified);
  const vehicleModel = trip.vehicle?.makeModel || 'Registered Vehicle';
  const vehicleColor = trip.vehicle?.color || 'Standard';
  const vehiclePlate = trip.vehicle?.maskedRegistration || 'Registered';
  const vehicleVerified = Boolean(trip.vehicle?.verified);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A] flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5" />
            <span>RideMitra Live Trip Share</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14213D]">
            {trip.ride.originCity} → {trip.ride.destinationCity}
          </h1>
          <p className="text-xs text-slate-600 tabular-nums">
            Status: <span className="font-semibold uppercase text-[#14213D]">{trip.ride.status}</span> · Departure{' '}
            {dep.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · Est. Arrival{' '}
            {eta.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadLiveTrip}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#14213D] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh GPS
          </button>
          <a
            href="tel:112"
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            Emergency 112
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <MapsView
            origin={{
              lat: Number(trip.ride.originLat) || 17.385,
              lng: Number(trip.ride.originLng) || 78.4867,
              label: trip.ride.originCity,
            }}
            destination={{
              lat: Number(trip.ride.destinationLat) || 12.9716,
              lng: Number(trip.ride.destinationLng) || 77.5946,
              label: trip.ride.destinationCity,
            }}
            driverMarker={
              trip.liveLocation
                ? {
                    lat: Number(trip.liveLocation.lat),
                    lng: Number(trip.liveLocation.lng),
                    label: `${driverFirstName} · Live`,
                  }
                : undefined
            }
            heightClass="h-[380px]"
            quotaExceeded={quotaExceeded}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            {trip.liveLocation ? (
              <span className="font-mono tabular-nums text-[#20A66A] font-semibold">
                Last GPS ping: {Number(trip.liveLocation.lat).toFixed(4)}, {Number(trip.liveLocation.lng).toFixed(4)} ·{' '}
                {new Date(trip.liveLocation.recordedAt).toLocaleTimeString('en-IN')}
                {trip.liveLocation.speedKmph ? ` · ${trip.liveLocation.speedKmph} km/h` : ''}
              </span>
            ) : (
              <span>Waiting for active GPS ping from the driver&apos;s device...</span>
            )}
            <span>Auto-refreshes every 12s</span>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <Car className="w-4 h-4 text-[#20A66A]" />
              <span>Driver & Vehicle Info</span>
            </h2>
            <div className="text-xs space-y-2 text-slate-600">
              <div>
                <span className="font-semibold text-[#14213D]">Driver:</span> {driverFirstName}
              </div>
              <div>
                <span className="font-semibold text-[#14213D]">Vehicle:</span> {vehicleModel} (
                {vehicleColor})
              </div>
              <div>
                <span className="font-semibold text-[#14213D]">Plate:</span>{' '}
                <span className="font-mono">{vehiclePlate}</span>
              </div>
              <div className="pt-1 flex items-center gap-1.5">
                {driverLicenseVerified ? (
                  <span className="text-[#20A66A] font-semibold inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Licence Verified
                  </span>
                ) : (
                  <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Licence Pending
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {vehicleVerified ? (
                  <span className="text-[#20A66A] font-semibold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> RC Verified
                  </span>
                ) : (
                  <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> RC Pending
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 text-xs text-slate-600">
            <div className="font-bold text-[#14213D]">Shared With</div>
            <div>{trip.emergencyContactName || 'Trusted Emergency Contact'}</div>
            <div className="text-[11px] text-slate-500">
              Pickup: {trip.ride.originAddress || trip.ride.originCity}
              <br />
              Drop: {trip.ride.destinationAddress || trip.ride.destinationCity}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
