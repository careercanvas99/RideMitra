import React, { useState } from 'react';
import { Car, Clock, ExternalLink, Navigation, Plus, Repeat, ShieldCheck, Trash2 } from 'lucide-react';
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
} from '../components/BackgroundRouteDistance';
import { LocationInput, SelectedLocation } from '../components/LocationInput';
import { MapsView } from '../components/MapsView';
import { useAuth } from '../context/AuthContext';
import { findCityCoordinates, haversineDistanceKm } from '../lib/indianCities';
import { AppPage } from '../types/ridemitra';

interface OfferRidePageProps {
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  onNavigate: (page: AppPage) => void;
}

export function OfferRidePage({ mapsEnabled, quotaExceeded, onNavigate }: OfferRidePageProps) {
  const {
    profile,
    driverProfile,
    vehicles,
    systemStatus,
    authFetch,
    refreshProfile,
    showToast,
  } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';

  // Driver onboarding form state
  const [drvName, setDrvName] = useState(profile?.fullName || '');
  const [drvPhone, setDrvPhone] = useState(profile?.phone || '');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [aadhaarLast4, setAadhaarLast4] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [makeModel, setMakeModel] = useState('');
  const [vehicleType, setVehicleType] = useState<'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev'>('sedan');
  const [color, setColor] = useState('Pearl White');
  const [seatCapacity, setSeatCapacity] = useState(4);
  const [registering, setRegistering] = useState(false);

  // Offer a Ride form state
  const [originCity, setOriginCity] = useState('Hyderabad');
  const [originLoc, setOriginLoc] = useState<SelectedLocation>({
    city: 'Hyderabad',
    address: 'HITEC City / Gachibowli ORR, Hyderabad',
    lat: 17.385,
    lng: 78.4867,
  });
  const [destCity, setDestCity] = useState('Bengaluru');
  const [destLoc, setDestLoc] = useState<SelectedLocation>({
    city: 'Bengaluru',
    address: 'Hebbal Flyover, Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
  });
  const [stops, setStops] = useState<string[]>([]);
  const [newStop, setNewStop] = useState('');
  const [departureDate, setDepartureDate] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [departureTime, setDepartureTime] = useState('07:30');
  const [availableSeats, setAvailableSeats] = useState(3);
  const [pricePerSeatInr, setPricePerSeatInr] = useState(950);
  const [distanceKm, setDistanceKm] = useState(() =>
    haversineDistanceKm(17.385, 78.4867, 12.9716, 77.5946)
  );
  const [durationMinutes, setDurationMinutes] = useState(() =>
    Math.max(30, Math.round((haversineDistanceKm(17.385, 78.4867, 12.9716, 77.5946) / 62) * 60))
  );
  const [luggageAllowance, setLuggageAllowance] = useState('1 cabin bag + 1 small backpack');
  const [musicPreference, setMusicPreference] = useState('Soft instrumental / Bollywood');
  const [smokingAllowed, setSmokingAllowed] = useState(false);
  const [petsAllowed, setPetsAllowed] = useState(false);
  const [womenOnly, setWomenOnly] = useState(false);
  const [instantBook, setInstantBook] = useState(true);
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays' | 'weekends' | 'weekly'>('none');
  const [recurrenceCount, setRecurrenceCount] = useState(5);
  const [instructions, setInstructions] = useState('Meet at Gachibowli ORR Exit 1. Toll charges included.');
  const [publishing, setPublishing] = useState(false);
  const [pickTarget, setPickTarget] = useState<'origin' | 'destination'>('destination');

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <Car className="w-12 h-12 text-[#20A66A] mx-auto" />
          <h1 className="text-2xl font-bold text-[#14213D]">Offer a Ride on RideMitra</h1>
          <p className="text-sm text-slate-600">
            Sign in with your verified email account to register your vehicle and publish shared seats.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="px-5 py-2.5 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-sm font-semibold cursor-pointer"
            >
              Sign In with Email
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleDriverRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegistering(true);
    try {
      const res = await authFetch('/api/driver/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: drvName || profile.fullName,
          phone: drvPhone || profile.phone,
          licenseNumber,
          aadhaarLast4,
          registrationNumber,
          makeModel,
          vehicleType,
          color,
          seatCapacity,
          acAvailable: true,
          instantBookDefault: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Driver registration failed.', 'error');
        return;
      }
      await refreshProfile();
      showToast('Driver profile and vehicle registered!', 'success');
    } catch {
      showToast('Network error during registration.', 'error');
    } finally {
      setRegistering(false);
    }
  };

  if (!driverProfile || vehicles.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-20">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-[#14213D]">Complete Driver & Vehicle Onboarding</h1>
            <p className="text-sm text-slate-600">
              Use the same RideMitra account as both passenger and driver. Submit your licence and vehicle details to offer seats.
            </p>
          </div>

          <form onSubmit={handleDriverRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={drvName || profile.fullName}
                  onChange={(e) => setDrvName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number (+91)</label>
                <input
                  type="tel"
                  required
                  value={drvPhone}
                  onChange={(e) => setDrvPhone(e.target.value)}
                  placeholder="+91 98480 12345"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Driving Licence Number</label>
                <input
                  type="text"
                  required
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="TS09-2020-0012345"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Aadhaar Last 4 Digits (Optional)</label>
                <input
                  type="text"
                  maxLength={4}
                  value={aadhaarLast4}
                  onChange={(e) => setAadhaarLast4(e.target.value.replace(/\D/g, ''))}
                  placeholder="4821"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Vehicle Registration Number</label>
                <input
                  type="text"
                  required
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  placeholder="TS 09 EV 4421"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Vehicle Make & Model</label>
                <input
                  type="text"
                  required
                  value={makeModel}
                  onChange={(e) => setMakeModel(e.target.value)}
                  placeholder="Tata Nexon EV / Hyundai Creta"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Vehicle Type</label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as 'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev')}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="hatchback">Hatchback</option>
                  <option value="sedan">Sedan</option>
                  <option value="suv">SUV</option>
                  <option value="mpv">MPV (6-Seater)</option>
                  <option value="ev">Electric Vehicle (EV)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Color</label>
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Passenger Seats</label>
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={seatCapacity}
                    onChange={(e) => setSeatCapacity(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={registering}
              className="w-full h-12 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
            >
              {registering ? 'Saving Driver Profile...' : 'Register as Driver & Continue'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handlePublishRide = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      const isoDep = new Date(`${departureDate}T${departureTime}:00`).toISOString();
      const res = await authFetch('/api/rides', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: vehicles[0]?.id,
          originCity: originLoc.city || originCity,
          originAddress: originLoc.address,
          originLat: originLoc.lat,
          originLng: originLoc.lng,
          destinationCity: destLoc.city || destCity,
          destinationAddress: destLoc.address,
          destinationLat: destLoc.lat,
          destinationLng: destLoc.lng,
          departureTime: isoDep,
          availableSeats,
          pricePerSeatInr,
          distanceKm,
          durationMinutes,
          stops: stops.map((s) => ({ city: s })),
          luggageAllowance,
          musicPreference,
          smokingAllowed,
          petsAllowed,
          womenOnly,
          instantBook,
          recurrenceRule,
          recurrenceCount: recurrenceRule === 'none' ? 1 : recurrenceCount,
          instructions,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to publish ride.', 'error');
        return;
      }
      const createdCount = Number(data?.createdCount || 1);
      showToast(
        createdCount > 1
          ? `Published ${createdCount} recurring rides! Passengers across India can now book seats.`
          : data?.emailNotification?.sent
          ? 'Ride published! Confirmation sent from admin@ridemitra.live to your driver email.'
          : 'Ride published! Passengers across India can now discover and book seats.',
        'success'
      );
      onNavigate('driver');
    } catch {
      showToast('Network error while publishing ride.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const stopPoints = stops.map((st) => {
    const c = findCityCoordinates(st);
    return { lat: c.lat, lng: c.lng, label: st };
  });

  const isDriverRestricted =
    driverProfile.accountStatus === 'temporarily_restricted' ||
    driverProfile.accountStatus === 'payment_verification' ||
    (driverProfile.unpaidCompletedRidesCount || 0) >= 2;

  const offerDirectionsUrl = buildGoogleMapsDirectionsUrl({
    origin: { lat: originLoc.lat, lng: originLoc.lng, label: originCity },
    destination: { lat: destLoc.lat, lng: destLoc.lng, label: destCity },
    stops: stopPoints,
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      <BackgroundRouteDistance
        origin={{ lat: originLoc.lat, lng: originLoc.lng, label: originCity }}
        destination={{ lat: destLoc.lat, lng: destLoc.lng, label: destCity }}
        stops={stopPoints}
        mapsEnabled={mapsEnabled}
        onMetricsChange={(metrics) => {
          if (metrics) {
            setDistanceKm(metrics.distanceKm);
            setDurationMinutes(metrics.durationMinutes);
          }
        }}
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#14213D]">Offer a Shared Ride</h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
            {driverProfile.licenseStatus === 'verified' ? (
              <ShieldCheck className="w-4 h-4 text-[#20A66A]" />
            ) : (
              <Clock className="w-4 h-4 text-amber-600" />
            )}
            <span>
              Vehicle: {vehicles[0]?.makeModel} ({vehicles[0]?.registrationNumber}) · Licence{' '}
              {driverProfile.licenseStatus === 'verified'
                ? 'Verified'
                : driverProfile.licenseStatus === 'rejected'
                ? 'Rejected'
                : 'Verification Pending'}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('driver')}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#14213D] hover:bg-slate-50 cursor-pointer self-start"
        >
          Open Driver Wallet & Hub
        </button>
      </div>

      {isDriverRestricted && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-red-900">
              {driverProfile.accountStatus === 'payment_verification'
                ? 'Commission Payment Verification Pending'
                : 'Publishing Suspended — Unpaid Platform Commission'}
            </h2>
            <p className="text-xs text-red-800">
              {driverProfile.accountStatus === 'payment_verification'
                ? `Your ${gwName} commission settlement is currently under review. You can publish rides again as soon as it completes.`
                : driverProfile.restrictionReason ||
                  `Your commission payment is pending for 2 completed rides. Settle your outstanding balance via ${gwName} to receive new ride bookings.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('driver')}
            className="px-4 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            Pay Pending Commission
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handlePublishRide}
          className={`lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 ${
            isDriverRestricted ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <LocationInput
              label="Starting Location"
              placeholder="Hyderabad"
              value={originCity}
              onChange={(val) => {
                setOriginCity(val);
                const c = findCityCoordinates(val);
                setOriginLoc({ city: val, address: `${val} Central Hub`, lat: c.lat, lng: c.lng });
              }}
              onSelectLocation={(loc) => {
                setOriginCity(loc.city);
                setOriginLoc(loc);
              }}
              allowCurrentLocation
              mapsEnabled={mapsEnabled}
            />
            <LocationInput
              label="Destination"
              placeholder="Bengaluru"
              value={destCity}
              onChange={(val) => {
                setDestCity(val);
                const c = findCityCoordinates(val);
                setDestLoc({ city: val, address: `${val} Drop Hub`, lat: c.lat, lng: c.lng });
              }}
              onSelectLocation={(loc) => {
                setDestCity(loc.city);
                setDestLoc(loc);
              }}
              mapsEnabled={mapsEnabled}
            />
          </div>

          {/* Intermediate Stops */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-600">Intermediate Stops (Optional)</label>
            <div className="flex gap-2 items-start">
              <div className="flex-1">
                <LocationInput
                  compact
                  placeholder="Add highway stopover (e.g. Kurnool, Kamareddy, Suryapet)"
                  value={newStop}
                  onChange={setNewStop}
                  onSelectLocation={(loc) => setNewStop(loc.city)}
                  mapsEnabled={mapsEnabled}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (newStop.trim()) {
                    setStops((prev) => [...prev, newStop.trim()]);
                    setNewStop('');
                  }
                }}
                className="px-3.5 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#14213D] flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            {stops.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {stops.map((s, idx) => (
                  <button
                    key={`${s}-${idx}`}
                    type="button"
                    onClick={() => setStops((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-medium text-[#14213D] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                  >
                    <span>Stop {idx + 1}: {s}</span>
                    <Trash2 className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Departure Date</label>
              <input
                type="date"
                required
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Departure Time</label>
              <input
                type="time"
                required
                value={departureTime}
                onChange={(e) => setDepartureTime(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Available Seats</label>
              <input
                type="number"
                min={1}
                max={vehicles[0]?.seatCapacity || 6}
                value={availableSeats}
                onChange={(e) => setAvailableSeats(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Price / Seat (₹)</label>
              <input
                type="number"
                min={50}
                max={10000}
                step={10}
                value={pricePerSeatInr}
                onChange={(e) => setPricePerSeatInr(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-slate-500">Total Trip Contribution (if all {availableSeats} seats filled):</span>{' '}
              <span className="font-mono font-bold text-[#14213D] tabular-nums">
                ₹{(pricePerSeatInr * availableSeats).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-600">
              <span>
                Est. {distanceKm} km · {Math.floor(durationMinutes / 60)}h {durationMinutes % 60}m
              </span>
              {offerDirectionsUrl && (
                <a
                  href={offerDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-sans inline-flex items-center gap-1 font-semibold text-[#20A66A] hover:underline"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Luggage Allowance</label>
              <input
                type="text"
                value={luggageAllowance}
                onChange={(e) => setLuggageAllowance(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Music Preference</label>
              <input
                type="text"
                value={musicPreference}
                onChange={(e) => setMusicPreference(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs font-medium text-[#172033]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={instantBook}
                onChange={(e) => setInstantBook(e.target.checked)}
                className="accent-[#20A66A] w-4 h-4"
              />
              <span>Instant Booking Enabled</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={smokingAllowed}
                onChange={(e) => setSmokingAllowed(e.target.checked)}
                className="accent-[#20A66A] w-4 h-4"
              />
              <span>Smoking Allowed</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={petsAllowed}
                onChange={(e) => setPetsAllowed(e.target.checked)}
                className="accent-[#20A66A] w-4 h-4"
              />
              <span>Pets Allowed</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={womenOnly}
                onChange={(e) => setWomenOnly(e.target.checked)}
                className="accent-[#20A66A] w-4 h-4"
              />
              <span>Women-Only Co-travellers</span>
            </label>
          </div>

          {/* Recurring Ride Schedule */}
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#14213D] flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-[#20A66A]" />
                <span>Recurring Ride Schedule (Optional)</span>
              </label>
              <span className="text-[11px] text-slate-500">Great for daily office & weekend highway commutes</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Repeat Pattern</label>
                <select
                  value={recurrenceRule}
                  onChange={(e) =>
                    setRecurrenceRule(e.target.value as 'none' | 'daily' | 'weekdays' | 'weekends' | 'weekly')
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs text-[#172033]"
                >
                  <option value="none">One-time ride only</option>
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays (Mon–Fri)</option>
                  <option value="weekends">Weekends (Sat–Sun)</option>
                  <option value="weekly">Weekly (same day)</option>
                </select>
              </div>
              {recurrenceRule !== 'none' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Total Departures to Publish (2–14)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={14}
                    value={recurrenceCount}
                    onChange={(e) => setRecurrenceCount(Math.max(2, Math.min(14, Number(e.target.value) || 2)))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono tabular-nums"
                  />
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Pickup & Trip Instructions</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={publishing}
            className="w-full h-12 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
          >
            {publishing ? 'Publishing Ride...' : 'Publish Shared Ride'}
          </button>
        </form>

        {/* Live Route Visualization & Map Click Picker */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#14213D]">Route Visualization</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setPickTarget('origin')}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${
                  pickTarget === 'origin' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                }`}
              >
                Pin Origin
              </button>
              <button
                type="button"
                onClick={() => setPickTarget('destination')}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${
                  pickTarget === 'destination' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                }`}
              >
                Pin Dest
              </button>
            </div>
          </div>

          <MapsView
            origin={{ lat: originLoc.lat, lng: originLoc.lng, label: originCity }}
            destination={{ lat: destLoc.lat, lng: destLoc.lng, label: destCity }}
            stops={stopPoints}
            heightClass="h-[390px]"
            quotaExceeded={quotaExceeded}
            onMapPick={({ lat, lng, nearestCity }) => {
              if (pickTarget === 'origin') {
                setOriginCity(nearestCity);
                setOriginLoc({ city: nearestCity, address: `Pinned near ${nearestCity}`, lat, lng });
              } else {
                setDestCity(nearestCity);
                setDestLoc({ city: nearestCity, address: `Pinned near ${nearestCity}`, lat, lng });
              }
            }}
            onRouteCalculated={({ distanceKm: km, durationMinutes: mins }) => {
              setDistanceKm(km);
              setDurationMinutes(mins);
            }}
          />
          <p className="text-xs text-slate-500">
            Click anywhere on Google Maps to set your exact pickup or drop-off coordinates, or search Indian addresses above.
          </p>
        </div>
      </div>
    </div>
  );
}
