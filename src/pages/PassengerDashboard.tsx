import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Flag,
  LifeBuoy,
  Navigation,
  Phone,
  PhoneCall,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../lib/commission';
import { matchCityCoordinates } from '../lib/indianCities';
import { AppPage, CashfreeDetails, LiveLocationPoint, TripwisePaymentsResponse } from '../types/ridemitra';
import {
  CashfreeCheckoutModal,
  CashfreeInitPayload,
  CashfreeReceiptModal,
} from '../components/CashfreeCheckoutModal';
import {
  formatCashfreeStatusLabel,
  TripwisePaymentsView,
} from '../components/TripwisePaymentsView';
import { LocationInput } from '../components/LocationInput';
import { MapsView } from '../components/MapsView';

interface PassengerBookingItem {
  id: string;
  rideId: string;
  pickupStop: string;
  dropoffStop: string;
  seatsBooked: number;
  subtotalPaise: number;
  adminCommissionPaise: number;
  driverNetPaise: number;
  totalPayablePaise: number;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
  ride: {
    id: string;
    originCity: string;
    destinationCity: string;
    originAddress: string;
    destinationAddress: string;
    originLat?: number;
    originLng?: number;
    destinationLat?: number;
    destinationLng?: number;
    departureTime: string;
    status: string;
    driverProfileId?: string;
    driverName: string;
    driverPhone: string;
    vehicle: {
      makeModel: string;
      vehicleType: string;
      color: string;
      registrationNumber: string;
    };
  };
  payment: {
    paymentRef: string;
    utrReference: string;
    paymentMethod: string;
    status: string;
    collectedByDriver: boolean;
    rawPayload?: Partial<CashfreeDetails> | null;
  } | null;
  refund?: {
    id: string;
    amountPaise: number;
    refundMethod: string;
    refundReference: string;
    status: string;
    processedAt?: string | null;
  } | null;
}

export function PassengerDashboard({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const { profile, roles, notifications, authFetch, refreshProfile, updateUserProfile, showToast } =
    useAuth();
  const [bookings, setBookings] = useState<PassengerBookingItem[]>([]);
  const [tripwiseData, setTripwiseData] = useState<TripwisePaymentsResponse | null>(null);
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'upcoming' | 'payments' | 'history' | 'profile' | 'support'>(
    'upcoming'
  );

  // Cashfree checkout & receipt inspection state
  const [cashfreeInit, setCashfreeInit] = useState<CashfreeInitPayload | null>(null);
  const [cashfreeTitle, setCashfreeTitle] = useState('');
  const [inspectReceipt, setInspectReceipt] = useState<PassengerBookingItem | null>(null);

  // Profile form state
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [dateOfBirth, setDateOfBirth] = useState(profile?.dateOfBirth || '');
  const [gender, setGender] = useState(profile?.gender || '');
  const [address, setAddress] = useState(profile?.address || '');
  const [city, setCity] = useState(profile?.city || 'Hyderabad');
  const [emergencyName, setEmergencyName] = useState(profile?.emergencyContactName || '');
  const [emergencyPhone, setEmergencyPhone] = useState(profile?.emergencyContactPhone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Review state
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Support / Report user form
  const [ticketCategory, setTicketCategory] = useState('safety');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [tickets, setTickets] = useState<
    Array<{ id: string; subject: string; status: string; category: string; createdAt: string }>
  >([]);

  // Live GPS Tracking, Share Trip, SOS & Report Suspicious User states
  const [trackingBooking, setTrackingBooking] = useState<PassengerBookingItem | null>(null);
  const [liveLocation, setLiveLocation] = useState<LiveLocationPoint | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [sharingRideId, setSharingRideId] = useState<string | null>(null);
  const [sosBooking, setSosBooking] = useState<PassengerBookingItem | null>(null);
  const [sosMessage, setSosMessage] = useState('');
  const [triggeringSos, setTriggeringSos] = useState(false);
  const [reportBooking, setReportBooking] = useState<PassengerBookingItem | null>(null);
  const [reportCategory, setReportCategory] = useState('unsafe_driving');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        role: 'passenger',
        status: payStatusFilter,
        q: paySearch.trim(),
      }).toString();
      const [bRes, tRes, twRes] = await Promise.all([
        authFetch('/api/bookings/my'),
        authFetch('/api/support-tickets'),
        authFetch(`/api/payments/tripwise?${qs}`),
      ]);
      if (bRes.ok) {
        const d = await bRes.json();
        setBookings(d.bookings || []);
      }
      if (tRes.ok) {
        const d = await tRes.json();
        setTickets(d.tickets || []);
      }
      if (twRes.ok) {
        setTripwiseData(await twRes.json());
      }
    } catch (err) {
      console.error('Failed to load passenger data:', err);
    } finally {
      setLoading(false);
    }
  }, [authFetch, paySearch, payStatusFilter, profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName || '');
      setPhone(profile.phone || '');
      setDateOfBirth(profile.dateOfBirth || '');
      setGender(profile.gender || '');
      setAddress(profile.address || '');
      setCity(profile.city || 'Hyderabad');
      setEmergencyName(profile.emergencyContactName || '');
      setEmergencyPhone(profile.emergencyContactPhone || '');
    }
  }, [profile]);

  // Poll live driver GPS location when Live Tracker modal is open
  useEffect(() => {
    if (!trackingBooking) {
      setLiveLocation(null);
      return;
    }
    let active = true;
    const poll = async () => {
      try {
        const res = await authFetch(`/api/rides/${trackingBooking.rideId}/live-location`);
        if (res.ok && active) {
          const d = await res.json();
          setLiveLocation(d.location || null);
        }
      } catch {
        // ignore transient poll failures
      }
    };
    poll();
    const timer = setInterval(poll, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [authFetch, trackingBooking]);

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Sign In Required</h1>
          <p className="text-sm text-slate-600">
            Sign in to view your upcoming journeys, tripwise Cashfree PG payments, and profile.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="px-6 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
          >
            Go to Sign In
          </button>
        </div>
      </div>
    );
  }

  const handlePayPendingBooking = async (bookingId: string, label?: string) => {
    try {
      const res = await authFetch('/api/payments/cashfree/initiate', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'booking', bookingId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not initiate Cashfree payment.', 'error');
        return;
      }
      setCashfreeTitle(label || 'Complete Full Trip Fare via Cashfree');
      setCashfreeInit({
        purpose: 'booking',
        bookingId: data.bookingId || bookingId,
        rideId: data.rideId,
        orderId: data.orderId,
        cfOrderId: data.cfOrderId,
        paymentSessionId: data.paymentSessionId,
        txnToken: data.txnToken,
        mid: data.mid,
        env: data.env,
        mode: data.mode,
        amountPaise: data.amountPaise,
        amountInr: data.amountInr,
      });
    } catch {
      showToast('Network error initiating Cashfree payment.', 'error');
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by passenger from dashboard' }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Cancellation failed.', 'error');
        return;
      }
      showToast(
        data?.refund?.amountPaise > 0
          ? `Booking cancelled. Refund of ${formatINR(data.refund.amountPaise)} queued.`
          : 'Booking cancelled cleanly.',
        'success'
      );
      loadData();
    } catch {
      showToast('Network error cancelling booking.', 'error');
    }
  };

  const handleShareLiveTrip = async (b: PassengerBookingItem) => {
    setSharingRideId(b.rideId);
    try {
      const res = await authFetch('/api/trips/share', {
        method: 'POST',
        body: JSON.stringify({
          rideId: b.rideId,
          bookingId: b.id,
          emergencyContactName: profile?.emergencyContactName || 'Emergency Contact',
          emergencyContactPhone: profile?.emergencyContactPhone || '',
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Could not generate live trip share link.', 'error');
        return;
      }
      const link = d.shareUrl || `${window.location.origin}/?track=${d.share?.shareToken}`;
      setShareUrl(link);
      try {
        await navigator.clipboard.writeText(link);
        showToast('Live trip tracking link copied to clipboard!', 'success');
      } catch {
        showToast('Live trip link generated below.', 'success');
      }
    } catch {
      showToast('Network error generating trip share link.', 'error');
    } finally {
      setSharingRideId(null);
    }
  };

  const handleTriggerSos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sosBooking) return;
    setTriggeringSos(true);
    try {
      let lat: number | undefined;
      let lng: number | undefined;
      if (navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3500 })
          );
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        } catch {
          // Proceed even without browser GPS permission
        }
      }
      const res = await authFetch('/api/safety/sos', {
        method: 'POST',
        body: JSON.stringify({
          rideId: sosBooking.rideId,
          bookingId: sosBooking.id,
          reporterRole: 'passenger',
          lat,
          lng,
          message:
            sosMessage.trim() ||
            `Passenger SOS during ${sosBooking.ride.originCity} → ${sosBooking.ride.destinationCity}`,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to trigger SOS alert.', 'error');
        return;
      }
      showToast('Emergency SOS alerted Trust & Safety team! Call 112 immediately if in danger.', 'error');
      setSosBooking(null);
      setSosMessage('');
    } catch {
      showToast('Network error sending SOS alert.', 'error');
    } finally {
      setTriggeringSos(false);
    }
  };

  const handleSubmitUserReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportBooking || !reportDetails.trim()) return;
    setSubmittingReport(true);
    try {
      const res = await authFetch('/api/safety/report-user', {
        method: 'POST',
        body: JSON.stringify({
          rideId: reportBooking.rideId,
          reportedName: reportBooking.ride.driverName,
          category: reportCategory,
          details: reportDetails.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to submit safety report.', 'error');
        return;
      }
      showToast('Safety report logged with RideMitra Trust & Safety.', 'success');
      setReportBooking(null);
      setReportDetails('');
      loadData();
    } catch {
      showToast('Network error submitting report.', 'error');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: reviewBookingId,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to submit review.', 'error');
        return;
      }
      showToast('Review submitted. Thank you!', 'success');
      setReviewBookingId(null);
      setReviewComment('');
    } catch {
      showToast('Network error submitting review.', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const result = await updateUserProfile({
        fullName,
        phone,
        dateOfBirth: dateOfBirth || undefined,
        gender: gender || undefined,
        address,
        city,
        emergencyContactName: emergencyName,
        emergencyContactPhone: emergencyPhone,
      });
      if (!result.ok) {
        return;
      }
      showToast('Profile updated.', 'success');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/support-tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          subject: ticketSubject,
          description: ticketDesc,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to submit ticket.', 'error');
        return;
      }
      setTicketSubject('');
      setTicketDesc('');
      showToast('Support ticket submitted to Trust & Safety team.', 'success');
      loadData();
    } catch {
      showToast('Error submitting ticket.', 'error');
    }
  };

  const upcomingBookings = bookings.filter((b) =>
    ['requested', 'accepted', 'confirmed'].includes(b.bookingStatus)
  );
  const pastBookings = bookings.filter((b) =>
    ['completed', 'cancelled', 'rejected'].includes(b.bookingStatus)
  );

  const isAdmin = roles.includes('super_admin');
  const isDriver = roles.includes('driver');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      {/* Header & Role Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14213D]">Passenger Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {profile.fullName} · {profile.email} · {profile.city}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('find')}
            className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
          >
            Find a Ride
          </button>
          <button
            type="button"
            onClick={() => onNavigate(isDriver ? 'driver' : 'offer')}
            className="px-4 py-2 rounded-xl border border-slate-200 text-[#14213D] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            {isDriver ? 'Switch to Driver Hub' : 'Become a Driver'}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
            >
              Super Admin Console
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit overflow-x-auto max-w-full">
        {[
          { id: 'upcoming', label: `Upcoming (${upcomingBookings.length})` },
          { id: 'payments', label: `Tripwise Payments (${tripwiseData?.summary.totalTrips ?? 0})` },
          { id: 'history', label: `History (${pastBookings.length})` },
          { id: 'profile', label: 'Safety & Profile' },
          { id: 'support', label: `Support (${tickets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              tab === t.id ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600 hover:text-[#14213D]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'payments' ? (
        <TripwisePaymentsView
          role="passenger"
          data={tripwiseData}
          loading={loading}
          searchValue={paySearch}
          onSearchChange={setPaySearch}
          statusFilter={payStatusFilter}
          onStatusFilterChange={setPayStatusFilter}
          onPayPendingBooking={(bookingId) => handlePayPendingBooking(bookingId)}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {(tab === 'upcoming' || tab === 'history') && (
              <>
                {loading ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                    Loading journeys...
                  </div>
                ) : (tab === 'upcoming' ? upcomingBookings : pastBookings).length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#14213D]">
                      {tab === 'upcoming' ? 'No upcoming journeys yet.' : 'No past bookings yet.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('find')}
                      className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
                    >
                      Search Shared Rides
                    </button>
                  </div>
                ) : (
                  (tab === 'upcoming' ? upcomingBookings : pastBookings).map((b) => {
                    const isAccepted =
                      b.bookingStatus === 'confirmed' || b.bookingStatus === 'completed';
                    const isTripStartedOrDone =
                      b.ride?.status === 'active' || b.ride?.status === 'completed';
                    const isCashfreePaid = b.paymentStatus === 'cashfree_paid';
                    const isPendingPayment =
                      b.paymentStatus === 'pending_trip_start' ||
                      b.paymentStatus === 'cashfree_pending' ||
                      b.paymentStatus === 'pending';
                    const canPayNow =
                      isAccepted &&
                      isTripStartedOrDone &&
                      !isCashfreePaid &&
                      b.bookingStatus !== 'cancelled';

                    const hasRealDriverPhone =
                      isAccepted &&
                      Boolean(b.ride?.driverPhone) &&
                      b.ride.driverPhone !== 'Shared when driver accepts';

                    return (
                      <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="text-base font-bold text-[#14213D]">
                              {b.ride?.originCity || 'Origin'} to {b.ride?.destinationCity || 'Destination'}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              {b.ride?.departureTime
                                ? new Date(b.ride.departureTime).toLocaleString('en-IN', {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })
                                : 'Scheduled'}{' '}
                              · {b.seatsBooked} seat(s) · Pickup: {b.pickupStop} · Trip:{' '}
                              <span className="capitalize font-semibold text-[#14213D]">
                                {b.ride?.status || 'scheduled'}
                              </span>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-lg font-extrabold font-mono tabular-nums text-[#20A66A]">
                              {formatINR(b.totalPayablePaise)}
                            </div>
                            <div className="text-xs text-slate-500">
                              Booking:{' '}
                              <span className="font-semibold capitalize text-[#14213D]">
                                {b.bookingStatus}
                              </span>{' '}
                              ·{' '}
                              <span
                                className={`font-semibold ${
                                  isCashfreePaid
                                    ? 'text-[#20A66A]'
                                    : isPendingPayment
                                    ? 'text-amber-700'
                                    : 'text-[#14213D]'
                                }`}
                              >
                                {formatCashfreeStatusLabel(b.paymentStatus)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                Driver: <span className="font-semibold text-[#14213D]">{b.ride.driverName}</span>
                              </span>
                              <span>·</span>
                              <span>
                                {b.ride.vehicle.makeModel} ({b.ride.vehicle.registrationNumber})
                              </span>
                              <span>·</span>
                              {hasRealDriverPhone ? (
                                <a
                                  href={`tel:${b.ride.driverPhone}`}
                                  className="inline-flex items-center gap-1 font-mono font-bold text-[#0B7A53] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md hover:bg-emerald-100"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>{b.ride.driverPhone}</span>
                                </a>
                              ) : (
                                <span className="text-slate-500 inline-flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-slate-400" />
                                  <span>Shared when driver accepts</span>
                                </span>
                              )}
                            </div>
                            {b.payment?.paymentRef && (
                              <div className="text-[11px] font-mono text-slate-500">
                                Order: {b.payment.paymentRef}
                                {b.payment.utrReference ? ` · Ref: ${b.payment.utrReference}` : ''}
                                {b.payment.rawPayload?.paymentMode
                                  ? ` · ${b.payment.rawPayload.paymentMode}`
                                  : ''}
                              </div>
                            )}
                            {b.refund && (
                              <div className="text-[11px] font-semibold text-blue-800">
                                Refund: {formatINR(b.refund.amountPaise)} ·{' '}
                                <span className="capitalize">{b.refund.status}</span>
                                {b.refund.refundReference ? ` · Ref: ${b.refund.refundReference}` : ''}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {canPayNow ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handlePayPendingBooking(
                                    b.id,
                                    `${b.ride.originCity} to ${b.ride.destinationCity}`
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-[#0B7A53] hover:bg-[#096444] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5 text-emerald-200" /> Pay Full Fare via Cashfree
                              </button>
                            ) : (
                              isPendingPayment &&
                              b.bookingStatus !== 'cancelled' &&
                              b.bookingStatus !== 'rejected' && (
                                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {!isAccepted
                                    ? 'Waiting for driver acceptance'
                                    : 'Cashfree payment opens after trip starts'}
                                </span>
                              )
                            )}
                            {isAccepted && b.bookingStatus !== 'cancelled' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setTrackingBooking(b)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Navigation className="w-3.5 h-3.5 text-[#20A66A]" /> Live GPS
                                </button>
                                <button
                                  type="button"
                                  disabled={sharingRideId === b.rideId}
                                  onClick={() => handleShareLiveTrip(b)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Share2 className="w-3.5 h-3.5 text-blue-600" />
                                  {sharingRideId === b.rideId ? 'Sharing...' : 'Share Live Trip'}
                                </button>
                                {b.ride?.status === 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => setSosBooking(b)}
                                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5" /> SOS
                                  </button>
                                )}
                              </>
                            )}
                            {b.payment && (
                              <button
                                type="button"
                                onClick={() => setInspectReceipt(b)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A]" /> Receipt
                              </button>
                            )}
                            {['requested', 'accepted', 'confirmed'].includes(b.bookingStatus) && (
                              <button
                                type="button"
                                onClick={() => handleCancelBooking(b.id)}
                                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Cancel
                              </button>
                            )}
                            {b.bookingStatus === 'completed' && (
                              <button
                                type="button"
                                onClick={() => setReviewBookingId(b.id)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5 text-[#FFB703]" /> Rate Driver
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setReportBooking(b)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Flag className="w-3 h-3" /> Report
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {tab === 'profile' && (
              <form
                onSubmit={handleSaveProfile}
                className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
              >
                <h2 className="text-lg font-bold text-[#14213D]">Account &amp; Emergency Contact</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Contact Phone (For Ride Coordination)
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98480 12345"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      {profile.emailVerified ? (
                        <span className="text-[#20A66A] font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Email Authorized ({profile.email})
                        </span>
                      ) : (
                        'Shared only with your confirmed driver or passengers.'
                      )}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Gender</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                    >
                      <option value="">Select gender</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Residential Address
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House/Flat No., Street, Area, Landmark"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <LocationInput
                      label="Home City"
                      placeholder="Select your city (e.g. Hyderabad, Bengaluru)"
                      value={city}
                      onChange={setCity}
                      onSelectLocation={(loc) => setCity(loc.city)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Emergency Contact Name
                    </label>
                    <input
                      type="text"
                      value={emergencyName}
                      onChange={(e) => setEmergencyName(e.target.value)}
                      placeholder="Parent / Spouse / Sibling"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Emergency Contact Phone
                    </label>
                    <input
                      type="tel"
                      value={emergencyPhone}
                      onChange={(e) => setEmergencyPhone(e.target.value)}
                      placeholder="+91 98480 99999"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
                >
                  {savingProfile ? 'Saving...' : 'Save Safety Settings'}
                </button>
              </form>
            )}

            {tab === 'support' && (
              <div className="space-y-4">
                <form
                  onSubmit={handleCreateTicket}
                  className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-[#14213D] flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-[#20A66A]" />
                    <span>Report Safety Issue or Raise Support Ticket</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                      <select
                        value={ticketCategory}
                        onChange={(e) => setTicketCategory(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                      >
                        <option value="safety">Safety / Report User</option>
                        <option value="payment">Cashfree Payment Issue</option>
                        <option value="refund">Refund Request</option>
                        <option value="driver_issue">Driver / Ride Concern</option>
                        <option value="general">General Support</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                      <input
                        type="text"
                        required
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        placeholder="Brief summary of the issue"
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
                    <textarea
                      rows={3}
                      required
                      value={ticketDesc}
                      onChange={(e) => setTicketDesc(e.target.value)}
                      placeholder="Provide trip details, booking ID, Cashfree Order ID, or user concern..."
                      className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
                  >
                    Submit Ticket
                  </button>
                </form>

                {tickets.length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#14213D]">Your Tickets</h3>
                    <div className="divide-y divide-slate-100">
                      {tickets.map((t) => (
                        <div key={t.id} className="py-2.5 flex items-center justify-between text-xs">
                          <div>
                            <div className="font-semibold text-[#172033]">{t.subject}</div>
                            <div className="text-slate-500 capitalize">
                              {t.category} · {new Date(t.createdAt).toLocaleDateString('en-IN')}
                            </div>
                          </div>
                          <span className="font-semibold capitalize text-[#20A66A]">{t.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Notifications Sidebar */}
          <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#20A66A]" />
                <span>Notifications</span>
              </h2>
              {notifications.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={async () => {
                    await authFetch('/api/notifications/read-all', { method: 'POST' });
                    refreshProfile();
                  }}
                  className="text-xs font-semibold text-[#20A66A] cursor-pointer"
                >
                  Mark all read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">No new alerts right now.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {notifications.map((n) => (
                  <div key={n.id} className="py-3 space-y-1">
                    <div className={`text-xs font-semibold ${n.isRead ? 'text-slate-600' : 'text-[#14213D]'}`}>
                      {n.title}
                    </div>
                    <p className="text-xs text-slate-500">{n.body}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#14213D] shrink-0" />
              <span>Need urgent highway assistance? Call 112 or raise a Safety Ticket.</span>
            </div>
          </aside>
        </div>
      )}

      {/* Cashfree Checkout Modal for bookings after trip starts */}
      {cashfreeInit && (
        <CashfreeCheckoutModal
          initData={cashfreeInit}
          title={cashfreeTitle}
          onSuccess={({ cashfreeDetails }) => {
            setCashfreeInit(null);
            showToast(`Cashfree payment verified! Payment ID: ${cashfreeDetails.txnId}`, 'success');
            loadData();
          }}
          onClose={() => {
            setCashfreeInit(null);
            loadData();
          }}
        />
      )}

      {/* Receipt Inspection Modal */}
      {inspectReceipt && inspectReceipt.payment && (
        <CashfreeReceiptModal
          routeLabel={`${inspectReceipt.ride.originCity} → ${inspectReceipt.ride.destinationCity}`}
          passengerName={profile.fullName}
          amountPaise={inspectReceipt.totalPayablePaise}
          driverNetPaise={inspectReceipt.driverNetPaise}
          adminCommissionPaise={inspectReceipt.adminCommissionPaise}
          paymentStatus={inspectReceipt.paymentStatus}
          cashfreeDetails={{
            orderId: inspectReceipt.payment.rawPayload?.orderId || inspectReceipt.payment.paymentRef || '',
            txnId: inspectReceipt.payment.rawPayload?.txnId || '',
            bankTxnId:
              inspectReceipt.payment.rawPayload?.bankTxnId || inspectReceipt.payment.utrReference || '',
            paymentMode: inspectReceipt.payment.rawPayload?.paymentMode || 'CASHFREE',
            gatewayName: inspectReceipt.payment.rawPayload?.gatewayName || 'CASHFREE_PG',
            respCode: inspectReceipt.payment.rawPayload?.respCode || '00',
            respMsg:
              inspectReceipt.payment.rawPayload?.respMsg ||
              formatCashfreeStatusLabel(inspectReceipt.paymentStatus),
            txnDate: inspectReceipt.payment.rawPayload?.txnDate || inspectReceipt.createdAt,
            mid: inspectReceipt.payment.rawPayload?.mid || 'CASHFREE',
            checksumVerified: Boolean(inspectReceipt.payment.rawPayload?.checksumVerified ?? false),
            mode: inspectReceipt.payment.rawPayload?.mode || 'production',
          }}
          onClose={() => setInspectReceipt(null)}
        />
      )}

      {/* Shared Live Trip Link Banner Modal */}
      {shareUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Share2 className="w-4 h-4 text-[#20A66A]" /> Live Trip Share Link Ready
              </h3>
              <button type="button" onClick={() => setShareUrl('')} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Send this URL to family or your emergency contact ({profile.emergencyContactName || 'Trusted Contact'}) to watch real-time trip progress.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    showToast('Copied!', 'success');
                  } catch {}
                }}
                className="px-3 rounded-xl bg-[#14213D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live GPS Tracking Modal */}
      {trackingBooking && (() => {
        const oCoords = matchCityCoordinates(trackingBooking.ride.originCity);
        const dCoords = matchCityCoordinates(trackingBooking.ride.destinationCity);
        const originPt = {
          lat: trackingBooking.ride.originLat ?? oCoords?.lat ?? 17.385,
          lng: trackingBooking.ride.originLng ?? oCoords?.lng ?? 78.4867,
          label: trackingBooking.ride.originCity,
        };
        const destPt = {
          lat: trackingBooking.ride.destinationLat ?? dCoords?.lat ?? 12.9716,
          lng: trackingBooking.ride.destinationLng ?? dCoords?.lng ?? 77.5946,
          label: trackingBooking.ride.destinationCity,
        };
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#14213D]">
                    Live GPS Tracking · {trackingBooking.ride.originCity} → {trackingBooking.ride.destinationCity}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Driver: {trackingBooking.ride.driverName} · {trackingBooking.ride.vehicle.makeModel} (
                    {trackingBooking.ride.vehicle.registrationNumber})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTrackingBooking(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <MapsView
                origin={originPt}
                destination={destPt}
                driverMarker={
                  liveLocation
                    ? {
                        lat: liveLocation.lat,
                        lng: liveLocation.lng,
                        label: `${trackingBooking.ride.driverName.split(' ')[0]} · Live`,
                      }
                    : undefined
                }
                heightClass="h-[340px]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                {liveLocation ? (
                  <span className="font-mono tabular-nums text-[#20A66A] font-semibold">
                    Latest GPS: {liveLocation.lat.toFixed(4)}, {liveLocation.lng.toFixed(4)} ·{' '}
                    {new Date(liveLocation.recordedAt).toLocaleTimeString('en-IN')}
                  </span>
                ) : (
                  <span>Awaiting live GPS broadcast from driver once trip is active.</span>
                )}
                <button
                  type="button"
                  onClick={() => setSosBooking(trackingBooking)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" /> Emergency SOS
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Emergency SOS Confirmation Modal */}
      {sosBooking && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleTriggerSos}
            className="bg-white rounded-2xl border border-rose-300 p-6 w-full max-w-md space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" /> Trigger Emergency SOS
              </h3>
              <button type="button" onClick={() => setSosBooking(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              This sends an immediate high-priority SOS alert with your live coordinates to RideMitra Trust &amp; Safety for{' '}
              <span className="font-semibold text-[#14213D]">
                {sosBooking.ride.originCity} → {sosBooking.ride.destinationCity}
              </span>
              .
            </p>
            <textarea
              rows={2}
              value={sosMessage}
              onChange={(e) => setSosMessage(e.target.value)}
              placeholder="Optional note (e.g. route deviation, breakdown, urgent assistance needed)..."
              className="w-full p-3 rounded-xl border border-slate-200 text-xs"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href="tel:112"
                className="px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <PhoneCall className="w-3.5 h-3.5" /> Call 112 Police/Help
              </a>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSosBooking(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={triggeringSos}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                >
                  {triggeringSos ? 'Sending SOS...' : 'Send SOS Alert'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Report Suspicious User Modal */}
      {reportBooking && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitUserReport}
            className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-600" /> Report Safety / User Concern
              </h3>
              <button type="button" onClick={() => setReportBooking(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Issue Category</label>
              <select
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="unsafe_driving">Unsafe / Rash Driving</option>
                <option value="suspicious_behaviour">Suspicious Behaviour / Identity Mismatch</option>
                <option value="vehicle_mismatch">Wrong Vehicle / Plate Mismatch</option>
                <option value="overcharging">Off-Platform Cash Demand / Overcharging</option>
                <option value="other">Other Safety Concern</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
              <textarea
                rows={3}
                required
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe what happened so our Trust & Safety team can investigate..."
                className="w-full p-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportBooking(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
              >
                {submittingReport ? 'Submitting...' : 'Submit Safety Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review Modal */}
      {reviewBookingId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReview}
            className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14213D]">Rate Your Journey</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Rating (1–5 Stars)</label>
              <select
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Comment</label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share punctuality, driving comfort, and pickup experience..."
                className="w-full p-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setReviewBookingId(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
              >
                Submit Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
