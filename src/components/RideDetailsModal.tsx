import { useEffect, useState } from 'react';
import {
  Briefcase,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Music,
  Navigation,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
  formatDurationCompact,
  RouteMetrics,
} from './BackgroundRouteDistance';
import { formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';
import { RideListing } from '../types/ridemitra';

interface PublicDriverDetail {
  id: string;
  profileId: string;
  fullName: string;
  avatarUrl?: string;
  city?: string;
  state?: string;
  bio?: string;
  memberSince?: string;
  licenseStatus: 'pending' | 'verified' | 'rejected';
  licenseVerified: boolean;
  mobileVerified: boolean;
  emailVerified: boolean;
  ratingAvg: number;
  ratingCount: number;
  totalTrips: number;
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    createdAt: string;
    reviewerName: string;
  }>;
}

interface RideDetailsModalProps {
  ride: RideListing;
  mapsEnabled?: boolean;
  onClose: () => void;
  onBookSeat: (ride: RideListing) => void;
}

export function RideDetailsModal({ ride, mapsEnabled = true, onClose, onBookSeat }: RideDetailsModalProps) {
  const { systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [driverDetail, setDriverDetail] = useState<PublicDriverDetail | null>(null);
  const [loadingDriver, setLoadingDriver] = useState(true);
  const [liveMetrics, setLiveMetrics] = useState<RouteMetrics | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingDriver(true);
    fetch(`/api/drivers/${encodeURIComponent(ride.driver.id)}/public`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.driver) {
          setDriverDetail(data.driver);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDriver(false);
      });
    return () => {
      active = false;
    };
  }, [ride.driver.id]);

  const dep = new Date(ride.departureTime);
  const arr = new Date(ride.estimatedArrivalTime);
  const displayKm = liveMetrics?.distanceKm ?? ride.distanceKm;
  const displayMins = liveMetrics?.durationMinutes ?? ride.durationMinutes;
  const directionsUrl = buildGoogleMapsDirectionsUrl({
    origin: { lat: ride.originLat, lng: ride.originLng },
    destination: { lat: ride.destinationLat, lng: ride.destinationLng },
    stops: ride.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
  });

  const isLicenseVerified = driverDetail
    ? driverDetail.licenseVerified
    : ride.driver.licenseVerified;
  const isMobileVerified = driverDetail
    ? driverDetail.mobileVerified
    : ride.driver.mobileVerified;
  const isEmailVerified = driverDetail
    ? driverDetail.emailVerified
    : Boolean(ride.driver.emailVerified);
  const isVehicleVerified = ride.vehicle.verificationStatus === 'verified';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <BackgroundRouteDistance
        origin={{ lat: ride.originLat, lng: ride.originLng, label: ride.originCity }}
        destination={{ lat: ride.destinationLat, lng: ride.destinationLng, label: ride.destinationCity }}
        stops={ride.stops.map((s) => ({ lat: s.lat, lng: s.lng, label: s.city }))}
        mapsEnabled={mapsEnabled && Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)}
        onMetricsChange={setLiveMetrics}
      />
      <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4 z-10">
          <div>
            <h2 className="text-lg font-bold text-[#14213D]">
              {ride.originCity} → {ride.destinationCity}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              {dep.toLocaleDateString('en-IN', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}{' '}
              · {dep.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} →{' '}
              {arr.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} ({formatDurationCompact(displayMins)})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ride details"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Route Timeline & Fare */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-8 bg-[#F8FAFC] rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#20A66A] shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-[#14213D]">Pickup · {ride.originCity}</div>
                  <div className="text-xs text-slate-600">{ride.originAddress}</div>
                </div>
              </div>

              {ride.stops.length > 0 && (
                <div className="pl-6 space-y-1.5 border-l-2 border-dashed border-slate-300 ml-2">
                  {ride.stops.map((st) => (
                    <div key={st.id} className="text-xs text-slate-600">
                      <span className="font-semibold text-[#14213D]">Stop {st.stopOrder}:</span> {st.city}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#14213D] shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-[#14213D]">Drop-off · {ride.destinationCity}</div>
                  <div className="text-xs text-slate-600">{ride.destinationAddress}</div>
                </div>
              </div>

              {ride.recurrenceRule && ride.recurrenceRule !== 'none' && (
                <div className="text-[11px] font-semibold text-blue-700 flex items-center gap-1.5 pt-1">
                  <Repeat className="w-3.5 h-3.5" />
                  <span className="capitalize">Recurring {ride.recurrenceRule} schedule</span>
                </div>
              )}

              {directionsUrl && (
                <div className="pt-1">
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#20A66A] hover:underline"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Open Directions in Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            <div className="sm:col-span-4 bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-center">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Seat Contribution
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#20A66A]">
                {formatINR(ride.pricePerSeatPaise)}
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                {ride.availableSeats} of {ride.totalSeats} seats left
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {displayKm} km · {ride.instantBook ? 'Instant booking' : 'Driver approval'}
              </div>
            </div>
          </div>

          {/* Vehicle Details */}
          <div className="rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
            <div className="flex items-center gap-3.5 min-w-0">
              {ride.vehicle.photoUrl ? (
                <img
                  src={ride.vehicle.photoUrl}
                  alt={ride.vehicle.makeModel}
                  className="w-20 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-20 h-14 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                  <Car className="w-6 h-6 text-slate-400" />
                </div>
              )}
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-bold text-[#14213D] flex flex-wrap items-center gap-2">
                  <span>{ride.vehicle.makeModel}</span>
                  <span className="text-xs font-medium text-slate-500 uppercase">
                    {ride.vehicle.vehicleType}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  Color: {ride.vehicle.color || 'Standard'} · {ride.vehicle.acAvailable ? 'AC Cabin' : 'Non-AC'}
                </div>
                <div className="text-xs flex items-center gap-1.5">
                  {isVehicleVerified ? (
                    <span className="text-[#20A66A] font-semibold inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> RC Verified
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> RC Verification Pending
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 space-y-1">
              <div className="flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                <span>{ride.luggageAllowance}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-slate-400" />
                <span>{ride.musicPreference}</span>
              </div>
            </div>
          </div>

          {/* Preferences */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 border-y border-slate-100 py-3">
            {ride.instantBook && (
              <span className="inline-flex items-center gap-1 text-[#20A66A] font-semibold">
                <Zap className="w-3.5 h-3.5" /> Instant Confirm
              </span>
            )}
            <span>{ride.womenOnly ? 'Women co-travellers only' : 'Open to all verified travellers'}</span>
            <span aria-hidden="true">·</span>
            <span>{ride.smokingAllowed ? 'Smoking allowed' : 'No smoking'}</span>
            <span aria-hidden="true">·</span>
            <span>{ride.petsAllowed ? 'Pets welcome' : 'No pets'}</span>
          </div>

          {ride.instructions && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-700">
              <span className="font-semibold text-[#14213D]">Driver Note:</span> {ride.instructions}
            </div>
          )}

          {/* Driver Profile & Verification Trust Section (Strictly Verified Only) */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-200 flex items-center justify-center text-sm font-bold text-[#14213D] shrink-0">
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
                <div>
                  <div className="text-sm font-bold text-[#14213D] flex items-center gap-1.5">
                    <span>{ride.driver.fullName}</span>
                    {isLicenseVerified && (
                      <ShieldCheck className="w-4 h-4 text-[#20A66A]" aria-label="Verified Licence" />
                    )}
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
                    <Star className="w-3.5 h-3.5 text-[#FFB703] fill-[#FFB703]" />
                    <span className="font-semibold text-[#14213D]">
                      {(ride.driver.ratingAvg / 100).toFixed(2)}
                    </span>
                    <span>({ride.driver.ratingCount} ratings)</span>
                    <span aria-hidden="true">·</span>
                    <span>{ride.driver.totalTrips} completed trips</span>
                  </div>
                </div>
              </div>
            </div>

            {driverDetail?.bio && (
              <p className="text-xs text-slate-600 leading-relaxed">{driverDetail.bio}</p>
            )}

            {/* Strict Verification Checks — Never show verified unless actually true */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 bg-[#F8FAFC]">
                {isLicenseVerified ? (
                  <CheckCircle2 className="w-4 h-4 text-[#20A66A] shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span className={isLicenseVerified ? 'font-semibold text-[#14213D]' : 'text-slate-600'}>
                  {isLicenseVerified ? 'Driving Licence Verified' : 'Licence Pending Review'}
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 bg-[#F8FAFC]">
                {isMobileVerified ? (
                  <UserCheck className="w-4 h-4 text-[#20A66A] shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className={isMobileVerified ? 'font-semibold text-[#14213D]' : 'text-slate-600'}>
                  {isMobileVerified ? 'Mobile Verified' : 'Mobile Unverified'}
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 bg-[#F8FAFC]">
                {isEmailVerified ? (
                  <CheckCircle2 className="w-4 h-4 text-[#20A66A] shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className={isEmailVerified ? 'font-semibold text-[#14213D]' : 'text-slate-600'}>
                  {isEmailVerified ? 'Email Verified' : 'Email Unverified'}
                </span>
              </div>
            </div>

            {/* Real Passenger Reviews */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-bold text-[#14213D]">Recent Co-Traveller Reviews</div>
              {loadingDriver ? (
                <div className="text-xs text-slate-400">Loading reviews...</div>
              ) : driverDetail && driverDetail.reviews.length > 0 ? (
                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {driverDetail.reviews.map((rev) => (
                    <div key={rev.id} className="rounded-lg bg-slate-50 border border-slate-100 p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#14213D]">{rev.reviewerName}</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 font-semibold">
                          <Star className="w-3 h-3 fill-[#FFB703] text-[#FFB703]" />
                          {rev.rating.toFixed(1)}
                        </span>
                      </div>
                      {rev.comment && <p className="text-slate-600">{rev.comment}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No passenger reviews submitted for this driver yet.</p>
              )}
            </div>
          </div>

          {/* Payment & Cancellation Policy */}
          <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-4 py-3 text-xs text-blue-950 space-y-1">
            <div className="font-semibold">Booking, Payment & Cancellation Rules</div>
            <p className="text-blue-900/90">
              Online payment via {gwName} opens after the driver starts the trip, and driver mobile number unlocks upon booking acceptance. Free 100% refund when cancelled 2+ hours before departure or if the driver cancels (75% refund within 2 hours).
            </p>
          </div>
        </div>

        {/* Sticky Footer CTA */}
        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500">Per seat fare</div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-[#20A66A]">
              {formatINR(ride.pricePerSeatPaise)}
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => onBookSeat(ride)}
              className="px-5 py-2.5 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold cursor-pointer"
            >
              Continue to Book Seat
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
