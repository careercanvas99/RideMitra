import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Flag,
  LifeBuoy,
  MapPin,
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
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
  RouteMetrics,
} from '../components/BackgroundRouteDistance';
import { formatINR } from '../lib/commission';
import { haversineDistanceKm, matchCityCoordinates } from '../lib/indianCities';
import { downloadRidePaymentReceipt } from '../lib/receipt';
import { supabase } from '../lib/supabaseClient';
import {
  AppPage,
  CashfreeDetails,
  LiveLocationPoint,
  RidePaymentHistorySummary,
  RidePaymentItem,
  RidePaymentNotificationItem,
  TripwisePaymentsResponse,
} from '../types/ridemitra';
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
  passengers?: Array<{
    id: string;
    fullName: string;
    seatNumber: number;
    onboardingStatus?: string;
    onboardedAt?: string | null;
    droppedOffAt?: string | null;
  }>;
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
    distanceKm?: number;
    isDemo?: boolean;
    departureTime: string;
    updatedAt?: string;
    status: string;
    driverProfileId?: string;
    driverName: string;
    driverAvatar?: string;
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
  ridePayment?: RidePaymentItem | null;
  refund?: {
    id: string;
    amountPaise: number;
    refundMethod: string;
    refundReference: string;
    status: string;
    processedAt?: string | null;
  } | null;
}

export type PassengerTab = 'upcoming' | 'payments' | 'history' | 'profile' | 'support';

export function PassengerDashboard({
  onNavigate,
  requestedTab,
  onTabChange,
}: {
  onNavigate: (page: AppPage) => void;
  requestedTab?: PassengerTab;
  onTabChange?: (tab: PassengerTab) => void;
}) {
  const { authUser, profile, roles, notifications, systemStatus, authFetch, refreshProfile, updateUserProfile, showToast } =
    useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [bookings, setBookings] = useState<PassengerBookingItem[]>([]);
  const [tripwiseData, setTripwiseData] = useState<TripwisePaymentsResponse | null>(null);
  const [ridePaymentsHistory, setRidePaymentsHistory] = useState<RidePaymentItem[]>([]);
  const [ridePaymentSummary, setRidePaymentSummary] = useState<RidePaymentHistorySummary | null>(null);
  const [ridePaymentNotifs, setRidePaymentNotifs] = useState<RidePaymentNotificationItem[]>([]);
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<PassengerTab>(requestedTab || 'upcoming');
  const [routeMetricsMap, setRouteMetricsMap] = useState<Record<string, RouteMetrics>>({});

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab);
    }
  }, [requestedTab]);

  const selectTab = (nextTab: PassengerTab) => {
    setTab(nextTab);
    onTabChange?.(nextTab);
  };

  // Cashfree checkout & receipt inspection state
  const [cashfreeInit, setCashfreeInit] = useState<CashfreeInitPayload | null>(null);
  const [cashfreeTitle, setCashfreeTitle] = useState('');
  const [failedPaymentModal, setFailedPaymentModal] = useState<{
    bookingId?: string;
    title: string;
    orderId: string;
    amountPaise: number;
    message: string;
  } | null>(null);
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
    Array<{ id: string; subject: string; status: string; category: string; adminNotes?: string | null; createdAt: string }>
  >([]);

  // Live GPS Tracking, Share Trip, SOS & Report Suspicious User states
  const [trackingBooking, setTrackingBooking] = useState<PassengerBookingItem | null>(null);
  const [liveLocation, setLiveLocation] = useState<LiveLocationPoint | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [shareToken, setShareToken] = useState('');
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
      const [bRes, tRes, twRes, rpRes] = await Promise.all([
        authFetch('/api/bookings/my'),
        authFetch('/api/support-tickets'),
        authFetch(`/api/payments/tripwise?${qs}`),
        authFetch('/api/ride-payments/passenger-history'),
      ]);
      if (bRes.ok) {
        const d = await bRes.json();
        setBookings((d.bookings || []).filter((b: PassengerBookingItem) => !b.ride?.isDemo));
      }
      if (tRes.ok) {
        const d = await tRes.json();
        setTickets(d.tickets || []);
      }
      if (twRes.ok) {
        setTripwiseData(await twRes.json());
      }
      if (rpRes.ok) {
        const rpJson = await rpRes.json();
        setRidePaymentsHistory(rpJson.payments || []);
        setRidePaymentSummary(rpJson.summary || null);
        setRidePaymentNotifs(rpJson.notifications || []);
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

  // Real-time Supabase subscription for passenger ride payments & payment notifications
  useEffect(() => {
    const client = supabase;
    const uid = authUser?.id || profile?.uid;
    if (!client || !uid) return;

    const channel = client
      .channel(`passenger-ride-payments-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'ride_payments',
          filter: `passenger_id=eq.${uid}`,
        },
        (payload) => {
          const nextRow = payload.new as { payment_status?: string; amount?: string | number } | undefined;
          const prevRow = payload.old as { payment_status?: string } | undefined;
          if (nextRow?.payment_status === 'successful' && prevRow?.payment_status !== 'successful') {
            showToast(
              `Payment confirmed! ₹${Number(nextRow.amount || 0).toLocaleString('en-IN')} verified via ${gwName}.`,
              'success'
            );
          } else if (payload.eventType === 'INSERT' && nextRow?.payment_status === 'pending') {
            showToast(`Trip completed! You can now pay your fare securely via ${gwName}.`, 'info');
          }
          loadData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ride_payment_notifications',
          filter: `recipient_id=eq.${uid}`,
        },
        (payload) => {
          const notif = payload.new as
            | {
                notification_title?: string;
                notification_message?: string;
                title?: string;
                message?: string;
              }
            | undefined;
          const msg = notif?.notification_message || notif?.message;
          if (msg) {
            showToast(msg, 'success');
          }
          loadData();
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [authUser?.id, gwName, loadData, profile?.uid, showToast]);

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
            Sign in to view your upcoming journeys, tripwise {gwName} payments, and profile.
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
        showToast(data.error || `Could not initiate ${gwName} payment.`, 'error');
        return;
      }
      setCashfreeTitle(label || `Complete Full Trip Fare via ${gwName}`);
      setCashfreeInit({
        purpose: 'booking',
        bookingId: data.bookingId || bookingId,
        rideId: data.rideId,
        orderId: data.orderId,
        cfOrderId: data.cfOrderId,
        paymentSessionId: data.paymentSessionId,
        paymentLinkUrl: data.paymentLinkUrl,
        txnToken: data.txnToken,
        mid: data.mid,
        env: data.env,
        mode: data.mode,
        amountPaise: data.amountPaise,
        amountInr: data.amountInr,
      });
    } catch {
      showToast(`Network error initiating ${gwName} payment.`, 'error');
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
      const token = String(d.shareToken || d.shareLink?.shareToken || d.share?.shareToken || '').trim();
      const link = token ? `${window.location.origin}/?track=${encodeURIComponent(token)}` : d.shareUrl;
      setShareToken(token);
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
      showToast('Ticket submitted & routed to info@ridemitra.live / admin@ridemitra.live.', 'success');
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
            onClick={() => selectTab(t.id as PassengerTab)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              tab === t.id ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600 hover:text-[#14213D]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Pending Post-Trip Payment Banner */}
      {(() => {
        const dueCount = bookings.filter(
          (b) =>
            b.ride?.status === 'completed' &&
            ['confirmed', 'completed'].includes(b.bookingStatus) &&
            b.ridePayment?.paymentStatus !== 'successful' &&
            b.paymentStatus !== 'cashfree_paid'
        ).length;
        if (dueCount === 0) return null;
        return (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <CreditCard className="w-5 h-5 text-[#20A66A] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-[#14213D]">
                  {dueCount} Completed Trip{dueCount === 1 ? '' : 's'} Ready for Payment
                </div>
                <p className="text-xs text-slate-600">
                  Your driver has completed the trip. Review trip details and pay securely via {gwName} (UPI, Cards, NetBanking, Wallets).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectTab('payments')}
              className="px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              View &amp; Pay Now
            </button>
          </div>
        );
      })()}

      {tab === 'payments' ? (
        <div className="space-y-6">
          {/* Post-Trip Payment Cards & Receipts */}
          {ridePaymentsHistory.length > 0 && (
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#14213D]">
                    Completed Trip Payments &amp; Receipts
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pay only after trip completion. Verified via {gwName} with instant Realtime updates.
                  </p>
                </div>
                {ridePaymentSummary && (
                  <div className="flex items-center gap-4 text-xs">
                    <div>
                      <span className="text-slate-500">Paid:</span>{' '}
                      <span className="font-mono font-bold text-[#20A66A]">
                        ₹{Number(ridePaymentSummary.totalPaidInr || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Due:</span>{' '}
                      <span className="font-mono font-bold text-amber-700">
                        ₹{Number(ridePaymentSummary.totalDueInr || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ridePaymentsHistory.map((rp) => {
                  const isSuccessful = rp.paymentStatus === 'successful';
                  const isActiveCheckout = Boolean(cashfreeInit && cashfreeInit.bookingId === rp.bookingId);
                  const matchingBooking = bookings.find((b) => b.id === rp.bookingId);
                  const shortId = rp.bookingShortId || rp.bookingId.slice(0, 8).toUpperCase();
                  const txnId = rp.gatewayTransactionId || rp.gatewayPaymentId || rp.gatewayOrderId || '—';
                  return (
                    <div
                      key={rp.id}
                      className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {rp.driverAvatarUrl ? (
                            <img
                              src={rp.driverAvatarUrl}
                              alt={rp.driverName || 'Driver'}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#14213D] text-white text-xs font-bold flex items-center justify-center shrink-0">
                              {(rp.driverName || 'D').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-mono text-slate-500">Booking #{shortId}</div>
                            <div className="text-sm font-bold text-[#14213D] truncate">
                              {rp.driverName || 'Driver'}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {rp.vehicleDetails || 'Verified Vehicle'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-extrabold font-mono tabular-nums text-[#14213D]">
                            ₹{Number(rp.amountInr || rp.amount).toLocaleString('en-IN')}
                          </div>
                          <span
                            className={`text-[11px] font-bold uppercase ${
                              isSuccessful
                                ? 'text-[#20A66A]'
                                : rp.paymentStatus === 'failed'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {isSuccessful ? 'PAYMENT SUCCESSFUL' : rp.paymentStatus}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1 border-t border-slate-200 pt-2.5">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                          <span>
                            {rp.pickupStop || rp.tripOrigin} → {rp.dropoffStop || rp.tripDestination}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                          <span>
                            Completed:{' '}
                            {rp.tripCompletedAt
                              ? new Date(rp.tripCompletedAt).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : '—'}
                          </span>
                          <span>
                            Method:{' '}
                            {(rp.paymentMethod && !/^cashfree/i.test(rp.paymentMethod)
                              ? rp.paymentMethod
                              : gwName
                            ).toUpperCase()}
                          </span>
                        </div>
                      </div>

                      {isSuccessful ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 space-y-2 text-xs">
                          <div className="flex items-center justify-between font-bold text-[#0B7A53]">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" /> PAYMENT SUCCESSFUL
                            </span>
                            <span className="font-mono">{rp.receiptNumber || `RM-${shortId}`}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                            <div>
                              <span className="text-slate-500">Txn ID:</span>{' '}
                              <span className="font-mono font-semibold break-all">{txnId}</span>
                            </div>
                            <div className="text-right tabular-nums">
                              <span className="text-slate-500">Paid:</span>{' '}
                              {rp.paidAt
                                ? new Date(rp.paidAt).toLocaleString('en-IN', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })
                                : 'Verified'}
                            </div>
                          </div>
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                downloadRidePaymentReceipt({
                                  receiptNumber: rp.receiptNumber,
                                  bookingId: rp.bookingId,
                                  routeLabel: `${rp.tripOrigin || rp.pickupStop} → ${rp.tripDestination || rp.dropoffStop}`,
                                  pickupStop: rp.pickupStop,
                                  dropoffStop: rp.dropoffStop,
                                  passengerName: profile.fullName,
                                  driverName: rp.driverName,
                                  vehicleDetails: rp.vehicleDetails,
                                  amountInr: Number(rp.amountInr || rp.amount),
                                  paymentMethod:
                                    rp.paymentMethod && !/^cashfree/i.test(rp.paymentMethod)
                                      ? rp.paymentMethod
                                      : gwName,
                                  gatewayDisplayName: gwName,
                                  paymentStatus: rp.paymentStatus,
                                  gatewayOrderId: rp.gatewayOrderId,
                                  gatewayPaymentId: rp.gatewayPaymentId,
                                  gatewayTransactionId: rp.gatewayTransactionId,
                                  paidAt: rp.paidAt,
                                  tripCompletedAt: rp.tripCompletedAt,
                                })
                              }
                              className="flex-1 h-9 rounded-lg bg-[#20A66A] hover:bg-[#198e59] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download Receipt</span>
                            </button>
                            {matchingBooking?.payment && (
                              <button
                                type="button"
                                onClick={() => setInspectReceipt(matchingBooking)}
                                className="px-3 h-9 rounded-lg border border-slate-300 bg-white text-[#14213D] font-semibold cursor-pointer"
                              >
                                Details
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isActiveCheckout}
                          onClick={() =>
                            handlePayPendingBooking(
                              rp.bookingId,
                              `${rp.tripOrigin || rp.pickupStop} to ${rp.tripDestination || rp.dropoffStop}`
                            )
                          }
                          className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>
                            {isActiveCheckout
                              ? 'Payment Processing — Complete in Checkout'
                              : rp.paymentStatus === 'failed'
                              ? `Retry Payment · PAY NOW · ₹${Number(rp.amountInr || rp.amount).toLocaleString('en-IN')}`
                              : `PAY NOW · ₹${Number(rp.amountInr || rp.amount).toLocaleString('en-IN')}`}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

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
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {(tab === 'upcoming' || tab === 'history') && (
              <>
                {upcomingBookings.slice(0, 8).map((b) => {
                  const oCoords = matchCityCoordinates(b.ride?.originCity || '');
                  const dCoords = matchCityCoordinates(b.ride?.destinationCity || '');
                  const oLat = b.ride?.originLat ?? oCoords?.lat;
                  const oLng = b.ride?.originLng ?? oCoords?.lng;
                  const dLat = b.ride?.destinationLat ?? dCoords?.lat;
                  const dLng = b.ride?.destinationLng ?? dCoords?.lng;
                  return (
                    <BackgroundRouteDistance
                      key={b.id}
                      origin={
                        typeof oLat === 'number' && typeof oLng === 'number'
                          ? { lat: oLat, lng: oLng, label: b.ride?.originCity }
                          : null
                      }
                      destination={
                        typeof dLat === 'number' && typeof dLng === 'number'
                          ? { lat: dLat, lng: dLng, label: b.ride?.destinationCity }
                          : null
                      }
                      mapsEnabled={Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)}
                      onMetricsChange={(metrics) => {
                        if (!metrics) return;
                        setRouteMetricsMap((prev) => {
                          const existing = prev[b.id];
                          if (
                            existing &&
                            existing.distanceKm === metrics.distanceKm &&
                            existing.durationMinutes === metrics.durationMinutes &&
                            existing.source === metrics.source
                          ) {
                            return prev;
                          }
                          return { ...prev, [b.id]: metrics };
                        });
                      }}
                    />
                  );
                })}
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
                    const rp = b.ridePayment || null;
                    const isAccepted =
                      b.bookingStatus === 'confirmed' || b.bookingStatus === 'completed';
                    const isTripCompleted = b.ride?.status === 'completed';
                    const isCashfreePaid =
                      rp?.paymentStatus === 'successful' || b.paymentStatus === 'cashfree_paid';
                    const isActiveCheckout = Boolean(cashfreeInit && cashfreeInit.bookingId === b.id);
                    const isPendingPayment =
                      !isCashfreePaid &&
                      (rp?.paymentStatus === 'pending' ||
                        rp?.paymentStatus === 'failed' ||
                        rp?.paymentStatus === 'processing' ||
                        b.paymentStatus === 'pending_trip_start' ||
                        b.paymentStatus === 'cashfree_pending' ||
                        b.paymentStatus === 'pending');
                    const canPayNow =
                      isAccepted &&
                      isTripCompleted &&
                      !isCashfreePaid &&
                      !isActiveCheckout &&
                      b.bookingStatus !== 'cancelled' &&
                      b.bookingStatus !== 'rejected';

                    const hasRealDriverPhone =
                      isAccepted &&
                      Boolean(b.ride?.driverPhone) &&
                      b.ride.driverPhone !== 'Shared when driver accepts';

                    const shortBookingId = `#${b.id.slice(0, 8).toUpperCase()}`;
                    const vehicleDetails = `${b.ride.vehicle.makeModel}${
                      b.ride.vehicle.color ? ` · ${b.ride.vehicle.color}` : ''
                    } (${b.ride.vehicle.registrationNumber})`;
                    const txnId =
                      rp?.gatewayTransactionId ||
                      rp?.gatewayPaymentId ||
                      b.payment?.utrReference ||
                      b.payment?.rawPayload?.txnId ||
                      b.payment?.paymentRef ||
                      '—';

                    return (
                      <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-bold text-[#14213D]">
                                {b.ride?.originCity || 'Origin'} to {b.ride?.destinationCity || 'Destination'}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                {shortBookingId}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              {b.ride?.departureTime
                                ? new Date(b.ride.departureTime).toLocaleString('en-IN', {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })
                                : 'Scheduled'}{' '}
                              · {b.seatsBooked} seat(s) · {b.pickupStop} → {b.dropoffStop} ·{' '}
                              {(() => {
                                const oCoords = matchCityCoordinates(b.ride?.originCity || '');
                                const dCoords = matchCityCoordinates(b.ride?.destinationCity || '');
                                const km =
                                  routeMetricsMap[b.id]?.distanceKm ??
                                  (Number(b.ride?.distanceKm) > 0
                                    ? Number(b.ride?.distanceKm)
                                    : oCoords && dCoords
                                    ? haversineDistanceKm(
                                        b.ride?.originLat ?? oCoords.lat,
                                        b.ride?.originLng ?? oCoords.lng,
                                        b.ride?.destinationLat ?? dCoords.lat,
                                        b.ride?.destinationLng ?? dCoords.lng
                                      )
                                    : null);
                                return km ? `${km} km · ` : '';
                              })()}
                              Trip:{' '}
                              <span className="capitalize font-semibold text-[#14213D]">
                                {b.ride?.status || 'scheduled'}
                              </span>
                            </div>
                            {Array.isArray(b.passengers) && b.passengers.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {b.passengers.map((pax) => {
                                  const st = pax.onboardingStatus || 'pending';
                                  return (
                                    <span
                                      key={pax.id}
                                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                        st === 'dropped_off'
                                          ? 'bg-emerald-50 border-emerald-200 text-[#0B7A53]'
                                          : st === 'onboarded'
                                          ? 'bg-blue-50 border-blue-200 text-blue-800'
                                          : 'bg-slate-50 border-slate-200 text-slate-600'
                                      }`}
                                    >
                                      {pax.fullName} (Seat #{pax.seatNumber}):{' '}
                                      {st === 'dropped_off'
                                        ? 'Dropped Off'
                                        : st === 'onboarded'
                                        ? 'Onboarded in Car'
                                        : 'Pending Boarding'}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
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
                                {isCashfreePaid
                                  ? 'PAYMENT SUCCESSFUL'
                                  : formatCashfreeStatusLabel(rp?.paymentStatus || b.paymentStatus, gwName)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Dedicated Post-Trip Completion Payment Screen */}
                        {isTripCompleted &&
                          isAccepted &&
                          b.bookingStatus !== 'cancelled' &&
                          b.bookingStatus !== 'rejected' && (
                            <div
                              className={`rounded-xl border p-4 space-y-3 ${
                                isCashfreePaid
                                  ? 'border-emerald-200 bg-emerald-50/70'
                                  : 'border-slate-200 bg-[#F8FAFC]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  {b.ride.driverAvatar ? (
                                    <img
                                      src={b.ride.driverAvatar}
                                      alt={b.ride.driverName}
                                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-full bg-[#14213D] text-white text-xs font-bold flex items-center justify-center shrink-0">
                                      {b.ride.driverName.slice(0, 2).toUpperCase()}
                                    </div>
                                  )}
                                  <div>
                                    <div className="text-xs font-bold text-[#14213D]">
                                      {isCashfreePaid ? 'PAYMENT SUCCESSFUL' : 'Trip Completed · Payment Summary'}
                                    </div>
                                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                                      <span>Booking {shortBookingId}</span>
                                      <span>·</span>
                                      <span>Driver: {b.ride.driverName}</span>
                                      <span>·</span>
                                      <span className="inline-flex items-center gap-1">
                                        <Car className="w-3 h-3 text-[#20A66A]" />
                                        {vehicleDetails}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-[11px] text-slate-500">
                                    {isCashfreePaid ? 'Amount Paid' : 'Total Payable'}
                                  </div>
                                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#0B7A53]">
                                    {formatINR(b.totalPayablePaise)}
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-white border border-slate-200 rounded-lg p-3">
                                <div>
                                  <span className="text-slate-500 block">Pickup &amp; Drop</span>
                                  <span className="font-semibold text-[#14213D]">
                                    {b.pickupStop} → {b.dropoffStop}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">Trip Completed Date &amp; Time</span>
                                  <span className="font-semibold text-[#14213D] tabular-nums">
                                    {new Date(
                                      rp?.tripCompletedAt || b.ride.updatedAt || b.ride.departureTime
                                    ).toLocaleString('en-IN', {
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    })}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">Payment Method &amp; Status</span>
                                  <span className="font-semibold text-[#14213D] uppercase">
                                    {((rp?.paymentMethod || b.paymentMethod) &&
                                    !/^cashfree/i.test(rp?.paymentMethod || b.paymentMethod || '')
                                      ? (rp?.paymentMethod || b.paymentMethod)!
                                      : gwName
                                    ).toUpperCase()}{' '}
                                    ·{' '}
                                    {isCashfreePaid
                                      ? 'SUCCESSFUL'
                                      : rp?.paymentStatus === 'failed'
                                      ? 'FAILED · RETRY'
                                      : 'PENDING'}
                                  </span>
                                </div>
                              </div>

                              {isCashfreePaid ? (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-xs">
                                  <div className="space-y-0.5 text-[11px] text-slate-700">
                                    <div className="font-bold text-[#0B7A53] inline-flex items-center gap-1.5">
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>
                                        PAYMENT SUCCESSFUL · Paid{' '}
                                        {rp?.paidAt || b.payment?.rawPayload?.txnDate
                                          ? new Date(
                                              (rp?.paidAt || b.payment?.rawPayload?.txnDate) as string
                                            ).toLocaleString('en-IN', {
                                              dateStyle: 'medium',
                                              timeStyle: 'short',
                                            })
                                          : 'Verified'}
                                      </span>
                                    </div>
                                    <div className="font-mono text-slate-600">
                                      Txn ID: {txnId}
                                      {rp?.receiptNumber ? ` · Receipt: ${rp.receiptNumber}` : ''}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        downloadRidePaymentReceipt({
                                          receiptNumber: rp?.receiptNumber,
                                          bookingId: b.id,
                                          routeLabel: `${b.ride.originCity} → ${b.ride.destinationCity}`,
                                          pickupStop: b.pickupStop,
                                          dropoffStop: b.dropoffStop,
                                          passengerName: profile.fullName,
                                          driverName: b.ride.driverName,
                                          vehicleDetails,
                                          amountInr: Number((b.totalPayablePaise / 100).toFixed(2)),
                                          paymentMethod:
                                            (rp?.paymentMethod || b.paymentMethod) &&
                                            !/^cashfree/i.test(rp?.paymentMethod || b.paymentMethod || '')
                                              ? rp?.paymentMethod || b.paymentMethod
                                              : gwName,
                                          gatewayDisplayName: gwName,
                                          paymentStatus: 'successful',
                                          gatewayOrderId: rp?.gatewayOrderId || b.payment?.paymentRef,
                                          gatewayPaymentId: rp?.gatewayPaymentId || b.payment?.rawPayload?.txnId,
                                          gatewayTransactionId: txnId,
                                          paidAt: rp?.paidAt || b.payment?.rawPayload?.txnDate || b.createdAt,
                                          tripCompletedAt: rp?.tripCompletedAt || b.ride.updatedAt,
                                        })
                                      }
                                      className="px-3.5 py-2 rounded-lg bg-[#20A66A] hover:bg-[#198e59] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>Download Receipt</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                  <span className="text-[11px] text-slate-600">
                                    Supports UPI, UPI QR, Credit/Debit Cards, NetBanking &amp; Wallets via {gwName}.
                                  </span>
                                  <button
                                    type="button"
                                    disabled={!canPayNow}
                                    onClick={() =>
                                      handlePayPendingBooking(
                                        b.id,
                                        `${b.ride.originCity} to ${b.ride.destinationCity}`
                                      )
                                    }
                                    className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                                  >
                                    <CreditCard className="w-4 h-4" />
                                    <span>
                                      {isActiveCheckout
                                        ? 'Payment Processing...'
                                        : rp?.paymentStatus === 'failed'
                                        ? `Retry PAY NOW · ${formatINR(b.totalPayablePaise)}`
                                        : `PAY NOW · ${formatINR(b.totalPayablePaise)}`}
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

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
                            {!isTripCompleted &&
                              isPendingPayment &&
                              b.bookingStatus !== 'cancelled' &&
                              b.bookingStatus !== 'rejected' && (
                                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {!isAccepted
                                    ? 'Waiting for driver acceptance'
                                    : b.ride?.status === 'active'
                                    ? 'Trip in progress — PAY NOW unlocks after completion'
                                    : `${gwName} payment opens after trip completion`}
                                </span>
                              )}
                            {(() => {
                              const oCoords = matchCityCoordinates(b.ride?.originCity || '');
                              const dCoords = matchCityCoordinates(b.ride?.destinationCity || '');
                              const originPt =
                                typeof b.ride?.originLat === 'number' && typeof b.ride?.originLng === 'number'
                                  ? { lat: b.ride.originLat, lng: b.ride.originLng }
                                  : oCoords
                                  ? { lat: oCoords.lat, lng: oCoords.lng }
                                  : null;
                              const destPt =
                                typeof b.ride?.destinationLat === 'number' &&
                                typeof b.ride?.destinationLng === 'number'
                                  ? { lat: b.ride.destinationLat, lng: b.ride.destinationLng }
                                  : dCoords
                                  ? { lat: dCoords.lat, lng: dCoords.lng }
                                  : null;
                              const gmapsUrl = buildGoogleMapsDirectionsUrl({
                                origin: originPt,
                                destination: destPt,
                                originText: b.pickupStop || b.ride?.originCity,
                                destinationText: b.dropoffStop || b.ride?.destinationCity,
                              });
                              return gmapsUrl ? (
                                <a
                                  href={gmapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:border-[#20A66A] text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <Navigation className="w-3.5 h-3.5 text-[#20A66A]" /> Google Maps
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : null;
                            })()}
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
                            {['requested', 'accepted', 'confirmed'].includes(b.bookingStatus) &&
                              b.ride?.status === 'scheduled' && (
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
                    <span>Report Technical / Safety Issue or Raise Support Ticket</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    All tickets are routed directly to <strong>info@ridemitra.live</strong> &amp; <strong>admin@ridemitra.live</strong>. Updates and resolutions are emailed to your registered address.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                      <select
                        value={ticketCategory}
                        onChange={(e) => setTicketCategory(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                      >
                        <option value="technical">Technical / App Issue</option>
                        <option value="safety">Safety / Report User</option>
                        <option value="payment">Online Payment Issue</option>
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
                      placeholder="Provide trip details, booking ID, Order Reference ID, or technical issue..."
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
                        <div key={t.id} className="py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-[#172033]">{t.subject}</div>
                              <div className="text-slate-500 capitalize">
                                {t.category} · {new Date(t.createdAt).toLocaleDateString('en-IN')}
                              </div>
                            </div>
                            <span className="font-semibold capitalize text-[#20A66A]">
                              {String(t.status || '').replace(/_/g, ' ')}
                            </span>
                          </div>
                          {t.adminNotes && (
                            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
                              <strong>Resolution from Support (info@ridemitra.live):</strong> {t.adminNotes}
                            </div>
                          )}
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

      {/* Payment Notifications in Sidebar */}
      {ridePaymentNotifs.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#20A66A]" />
              <span>Payment Confirmation Alerts</span>
            </h2>
            {ridePaymentNotifs.some((n) => !n.isRead) && (
              <button
                type="button"
                onClick={async () => {
                  await authFetch('/api/ride-payments/notifications/read', {
                    method: 'POST',
                    body: JSON.stringify({}),
                  });
                  loadData();
                }}
                className="text-xs font-semibold text-[#20A66A] cursor-pointer"
              >
                Mark read
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {ridePaymentNotifs.slice(0, 5).map((n) => (
              <div key={n.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-[#14213D]">
                    {n.notificationTitle || n.title}:{' '}
                  </span>
                  <span className="text-slate-600">{n.notificationMessage || n.message}</span>
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {new Date(n.createdAt).toLocaleString('en-IN', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Cashfree Checkout Modal for bookings after trip completion */}
      {cashfreeInit && (
        <CashfreeCheckoutModal
          initData={cashfreeInit}
          title={cashfreeTitle}
          onSuccess={({ cashfreeDetails }) => {
            setCashfreeInit(null);
            setFailedPaymentModal(null);
            showToast(`Payment verified! Transaction ID: ${cashfreeDetails.txnId}`, 'success');
            loadData();
          }}
          onClose={(reason, failureInfo) => {
            const activeTitle = cashfreeTitle;
            setCashfreeInit(null);
            if (reason === 'failed' && failureInfo) {
              setFailedPaymentModal({
                bookingId: failureInfo.bookingId,
                title: activeTitle || 'Trip Payment',
                orderId: failureInfo.orderId,
                amountPaise: failureInfo.amountPaise,
                message: failureInfo.message,
              });
              showToast('Payment failed: not completed within 30 seconds.', 'error');
            }
            loadData();
          }}
        />
      )}

      {/* 30-Second Timeout Payment Failed Popup */}
      {failedPaymentModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-red-600 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-5 h-5" />
                <h3 className="text-base font-bold">Payment Failed</h3>
              </div>
              <button
                type="button"
                onClick={() => setFailedPaymentModal(null)}
                aria-label="Close failed payment popup"
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-red-900 space-y-1">
                <div className="font-bold text-sm">Transaction Timed Out (30s)</div>
                <p className="leading-relaxed">{failedPaymentModal.message}</p>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-slate-500">Order Reference</div>
                  <div className="font-mono font-semibold text-[#14213D]">
                    {failedPaymentModal.orderId}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500">Pending Amount</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#14213D]">
                    {formatINR(failedPaymentModal.amountPaise)}
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                {failedPaymentModal.bookingId && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = failedPaymentModal.bookingId!;
                      const targetTitle = failedPaymentModal.title;
                      setFailedPaymentModal(null);
                      handlePayPendingBooking(targetId, targetTitle);
                    }}
                    className="flex-1 h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>PAY NOW · {formatINR(failedPaymentModal.amountPaise)}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFailedPaymentModal(null)}
                  className="px-4 h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#14213D] font-bold text-xs cursor-pointer"
                >
                  Show Pending Payment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Inspection Modal */}
      {inspectReceipt && inspectReceipt.payment && (
        <CashfreeReceiptModal
          bookingId={inspectReceipt.id}
          receiptNumber={inspectReceipt.ridePayment?.receiptNumber}
          routeLabel={`${inspectReceipt.ride.originCity} → ${inspectReceipt.ride.destinationCity}`}
          pickupStop={inspectReceipt.pickupStop}
          dropoffStop={inspectReceipt.dropoffStop}
          driverName={inspectReceipt.ride.driverName}
          vehicleDetails={`${inspectReceipt.ride.vehicle.makeModel} (${inspectReceipt.ride.vehicle.registrationNumber})`}
          tripCompletedAt={inspectReceipt.ridePayment?.tripCompletedAt || inspectReceipt.ride.updatedAt}
          passengerName={profile.fullName}
          amountPaise={inspectReceipt.totalPayablePaise}
          driverNetPaise={inspectReceipt.driverNetPaise}
          adminCommissionPaise={inspectReceipt.adminCommissionPaise}
          paymentStatus={
            inspectReceipt.ridePayment?.paymentStatus === 'successful'
              ? 'successful'
              : inspectReceipt.paymentStatus
          }
          cashfreeDetails={{
            orderId:
              inspectReceipt.ridePayment?.gatewayOrderId ||
              inspectReceipt.payment.rawPayload?.orderId ||
              inspectReceipt.payment.paymentRef ||
              '',
            txnId:
              inspectReceipt.ridePayment?.gatewayPaymentId ||
              inspectReceipt.payment.rawPayload?.txnId ||
              '',
            bankTxnId:
              inspectReceipt.ridePayment?.gatewayTransactionId ||
              inspectReceipt.payment.rawPayload?.bankTxnId ||
              inspectReceipt.payment.utrReference ||
              '',
            paymentMode:
              (inspectReceipt.ridePayment?.paymentMethod ||
                inspectReceipt.payment.rawPayload?.paymentMode) &&
              !/^cashfree/i.test(
                inspectReceipt.ridePayment?.paymentMethod ||
                  inspectReceipt.payment.rawPayload?.paymentMode ||
                  ''
              )
                ? (
                    inspectReceipt.ridePayment?.paymentMethod ||
                    inspectReceipt.payment.rawPayload?.paymentMode ||
                    gwName
                  ).toUpperCase()
                : gwName,
            gatewayName:
              inspectReceipt.payment.rawPayload?.gatewayName &&
              !/^cashfree/i.test(inspectReceipt.payment.rawPayload.gatewayName)
                ? inspectReceipt.payment.rawPayload.gatewayName
                : gwName,
            respCode: inspectReceipt.payment.rawPayload?.respCode || '00',
            respMsg:
              inspectReceipt.payment.rawPayload?.respMsg ||
              formatCashfreeStatusLabel(inspectReceipt.paymentStatus, gwName),
            txnDate:
              inspectReceipt.ridePayment?.paidAt ||
              inspectReceipt.payment.rawPayload?.txnDate ||
              inspectReceipt.createdAt,
            mid: inspectReceipt.payment.rawPayload?.mid || 'MERCHANT',
            checksumVerified: Boolean(
              inspectReceipt.ridePayment?.paymentStatus === 'successful' ||
                inspectReceipt.payment.rawPayload?.checksumVerified
            ),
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
              <button type="button" onClick={() => { setShareUrl(''); setShareToken(''); }} className="p-1 cursor-pointer">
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
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {shareToken && (
                <button
                  type="button"
                  onClick={() => {
                    const tok = shareToken;
                    setShareUrl('');
                    setShareToken('');
                    window.dispatchEvent(new CustomEvent('ridemitra:open-live-track', { detail: { token: tok } }));
                  }}
                  className="flex-1 px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" /> Open Live Track
                </button>
              )}
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-[#14213D] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open in New Tab
              </a>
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
                <div className="flex items-center gap-2">
                  {(() => {
                    const liveGmapsUrl = buildGoogleMapsDirectionsUrl({
                      origin: liveLocation ? { lat: liveLocation.lat, lng: liveLocation.lng } : originPt,
                      destination: destPt,
                    });
                    return liveGmapsUrl ? (
                      <a
                        href={liveGmapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:border-[#20A66A] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#20A66A]" /> Navigate in Google Maps
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null;
                  })()}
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
