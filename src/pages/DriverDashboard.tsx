import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  IndianRupee,
  Navigation,
  Play,
  Receipt,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  BackgroundRouteDistance,
  buildGoogleMapsDirectionsUrl,
  RouteMetrics,
} from '../components/BackgroundRouteDistance';
import {
  DRIVER_RESTRICTION_MESSAGE,
  DRIVER_VERIFICATION_MESSAGE,
  DRIVER_WARNING_MESSAGE,
  formatINR,
} from '../lib/commission';
import { findCityCoordinates, haversineDistanceKm } from '../lib/indianCities';
import { supabase } from '../lib/supabaseClient';
import {
  AppPage,
  DriverAccountStatus,
  DriverPayoutItem,
  RidePaymentHistorySummary,
  RidePaymentItem,
  RidePaymentNotificationItem,
  TripwisePaymentsResponse,
} from '../types/ridemitra';
import {
  CashfreeCheckoutModal,
  CashfreeInitPayload,
} from '../components/CashfreeCheckoutModal';
import {
  formatCashfreeStatusLabel,
  TripwisePaymentsView,
} from '../components/TripwisePaymentsView';

interface DriverDashboardData {
  registered: boolean;
  driverProfile: {
    id: string;
    licenseNumber: string;
    licenseStatus: string;
    totalTrips: number;
    ratingAvg: number;
    accountStatus: DriverAccountStatus;
    unpaidCompletedRidesCount: number;
    pendingCommissionPaise: number;
    paidCommissionPaise: number;
    restrictionReason?: string | null;
    lastPaymentVerifiedAt?: string | null;
    bankAccountHolderName?: string;
    bankAccountNumberMasked?: string;
    bankIfscCode?: string;
    bankName?: string;
    upiId?: string;
    bankDetailsVerified?: boolean;
  } | null;
  vehicles: Array<{
    id: string;
    makeModel: string;
    registrationNumber: string;
    vehicleType: string;
    seatCapacity: number;
    verificationStatus: string;
  }>;
  rides: Array<{
    id: string;
    originCity: string;
    destinationCity: string;
    originLat?: number;
    originLng?: number;
    destinationLat?: number;
    destinationLng?: number;
    distanceKm?: number;
    departureTime: string;
    startedAt?: string | null;
    completedAt?: string | null;
    availableSeats: number;
    totalSeats: number;
    pricePerSeatPaise: number;
    status: string;
    passengers?: Array<{
      id: string;
      bookingId: string;
      fullName: string;
      seatNumber: number;
      age: number;
      gender: string;
      pickupStop: string;
      dropoffStop: string;
      bookingStatus: string;
      onboardingStatus: 'pending' | 'onboarded' | 'dropped_off' | string;
      onboardedAt?: string | null;
      droppedOffAt?: string | null;
    }>;
  }>;
  bookingRequests: Array<{
    id: string;
    rideId: string;
    seatsBooked: number;
    totalPayablePaise: number;
    adminCommissionPaise: number;
    driverNetPaise: number;
    bookingStatus: string;
    paymentStatus: string;
    paymentMethod?: string;
    passengerName: string;
    passengerPhone: string;
    passengerCity: string;
    ride: {
      originCity: string;
      destinationCity: string;
      departureTime: string;
      status?: string;
    };
  }>;
  payouts?: DriverPayoutItem[];
  summary: {
    totalEarnedPaise: number;
    totalCommissionPaise: number;
    pendingCommissionPaise: number;
    paidCommissionPaise: number;
    unpaidCompletedRidesCount: number;
    completedTrips: number;
    accountStatus: DriverAccountStatus;
  };
}

interface DriverWalletData {
  wallet: {
    accountStatus: DriverAccountStatus;
    restrictionReason?: string | null;
    unpaidCompletedRidesCount: number;
    maxAllowedUnpaidRides: number;
    totalCompletedRides: number;
    totalTripValuePaise: number;
    totalDriverEarningsPaise: number;
    totalCommissionGeneratedPaise: number;
    commissionAlreadyPaidPaise: number;
    pendingCommissionPaise: number;
    lastPaymentVerifiedAt?: string | null;
    alertMessage: string;
  };
  transactions: Array<{
    id: string;
    rideId: string;
    bookingId: string;
    originCity: string;
    destinationCity: string;
    departureTime: string;
    passengerName: string;
    bookingPaymentStatus: string;
    paymentMethod: string;
    commissionableAmountPaise: number;
    adminCommissionPaise: number;
    driverNetPaise: number;
    status: string;
    paymentReference?: string | null;
    createdAt: string;
  }>;
  settlements: Array<{
    id: string;
    amountPaise: number;
    utrNumber: string;
    screenshotDataUrl?: string;
    rideCount: number;
    status: string;
    adminNotes?: string | null;
    createdAt: string;
    reviewedAt?: string | null;
  }>;
}

function getAccountStatusLabel(
  status: DriverAccountStatus,
  lastPaymentVerifiedAt?: string | null,
  unpaidCount?: number
): string {
  if (status === 'temporarily_restricted') return 'Temporarily Restricted';
  if (status === 'payment_verification') return 'Payment Verification';
  if (status === 'payment_pending') return 'Payment Pending';
  if (status === 'active' && lastPaymentVerifiedAt && (unpaidCount || 0) === 0) {
    return 'Active Again';
  }
  return 'Active';
}

function formatPayoutStatusLabel(status: string): string {
  switch (status) {
    case 'released':
      return 'Released (NEFT / UPI)';
    case 'scheduled_eod':
      return 'EOD Scheduled (11:59 PM IST)';
    case 'ready_for_release':
      return 'Ready for Release';
    case 'bank_details_required':
      return 'Bank / UPI Details Required';
    case 'awaiting_rider_payment':
      return 'Awaiting Rider Payment';
    default:
      return status.replace(/_/g, ' ');
  }
}

function getTripStartWindowInfo(departureTimeIso: string, nowMs: number = Date.now()) {
  const dep = new Date(departureTimeIso);
  const now = new Date(nowMs);
  const istDateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const isSameDate = istDateFmt.format(now) === istDateFmt.format(dep);
  const bufferStart = new Date(dep.getTime() - 2 * 60 * 60 * 1000);
  const isBufferOpen = now.getTime() >= bufferStart.getTime();
  const canStart = isSameDate && isBufferOpen;
  const dateLabel = dep.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const bufferTimeLabel = bufferStart.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
  return {
    canStart,
    isSameDate,
    isBufferOpen,
    dateLabel,
    bufferTimeLabel,
  };
}

export type DriverTab = 'earnings' | 'wallet' | 'tripwise' | 'rides' | 'documents';

export function DriverDashboard({
  onNavigate,
  requestedTab,
  onTabChange,
}: {
  onNavigate: (page: AppPage) => void;
  requestedTab?: DriverTab;
  onTabChange?: (tab: DriverTab) => void;
}) {
  const { authUser, profile, authFetch, refreshProfile, showToast, systemStatus } = useAuth();
  const gwName = systemStatus.paymentGatewayName || 'Online Payment';
  const [data, setData] = useState<DriverDashboardData | null>(null);
  const [walletData, setWalletData] = useState<DriverWalletData | null>(null);
  const [tripwiseData, setTripwiseData] = useState<TripwisePaymentsResponse | null>(null);
  const [driverRidePayments, setDriverRidePayments] = useState<RidePaymentItem[]>([]);
  const [driverPaySummary, setDriverPaySummary] = useState<RidePaymentHistorySummary | null>(null);
  const [paymentNotifications, setPaymentNotifications] = useState<RidePaymentNotificationItem[]>([]);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [livePaymentAlert, setLivePaymentAlert] = useState<{
    title: string;
    message: string;
    amountInr?: number;
    passengerName?: string;
    transactionRef?: string;
    paidAt?: string;
    notificationId?: string;
  } | null>(null);
  const [tripwiseSearch, setTripwiseSearch] = useState('');
  const [tripwiseStatusFilter, setTripwiseStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<DriverTab>(requestedTab || 'earnings');
  const [rideMetricsMap, setRideMetricsMap] = useState<Record<string, RouteMetrics>>({});

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  const selectTab = (nextTab: DriverTab) => {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
  };
  const [walletStatusFilter, setWalletStatusFilter] = useState<
    'all' | 'pending' | 'payment_verification' | 'paid' | 'reversed'
  >('all');

  // Driver Verification Documents, Recurring Series, Reviews & Live GPS Broadcast State
  const [driverDocs, setDriverDocs] = useState<
    Array<{
      id: string;
      vehicleId: string;
      docType: string;
      docNumber: string;
      docUrl: string;
      verificationStatus: string;
      createdAt: string;
    }>
  >([]);
  const [docType, setDocType] = useState<'driving_license' | 'rc_book' | 'insurance' | 'puc'>('driving_license');
  const [docNumber, setDocNumber] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [vehiclePhotoUrl, setVehiclePhotoUrl] = useState('');
  const [submittingDoc, setSubmittingDoc] = useState(false);

  const [recurringSeries, setRecurringSeries] = useState<
    Array<{
      recurrenceGroupId: string;
      recurrenceRule: string;
      originCity: string;
      destinationCity: string;
      totalCount: number;
      scheduledCount: number;
      nextDeparture: string;
    }>
  >([]);
  const [driverReviews, setDriverReviews] = useState<
    Array<{ id: string; rating: number; comment: string; createdAt: string; reviewerName: string }>
  >([]);
  const [broadcastRideId, setBroadcastRideId] = useState<string | null>(null);
  const [lastGpsPing, setLastGpsPing] = useState<string>('');
  const [triggeringDriverSos, setTriggeringDriverSos] = useState(false);

  // Driver Bank Account State
  const [bankHolderName, setBankHolderName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountMasked, setBankAccountMasked] = useState('');
  const [bankIfscCode, setBankIfscCode] = useState('');
  const [bankName, setBankName] = useState('');
  const [driverUpiId, setDriverUpiId] = useState('');
  const [bankVerified, setBankVerified] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Cashfree PG Commission Settlement Modal State
  const [cashfreeCommInit, setCashfreeCommInit] = useState<CashfreeInitPayload | null>(null);
  const [initiatingCashfree, setInitiatingCashfree] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<{
    utrNumber: string;
    amountPaise: number;
    screenshotDataUrl: string;
    adminNotes?: string | null;
  } | null>(null);
  const [downloadingCsv, setDownloadingCsv] = useState(false);

  // Passenger Onboarding & Drop-Off Selection State (by passenger name)
  const [selectedPaxByRide, setSelectedPaxByRide] = useState<Record<string, string[]>>({});
  const [paxActionBusyRideId, setPaxActionBusyRideId] = useState<string | null>(null);
  const [completeTripModalRide, setCompleteTripModalRide] = useState<
    DriverDashboardData['rides'][number] | null
  >(null);
  const [completeDropoffSelectedIds, setCompleteDropoffSelectedIds] = useState<string[]>([]);
  const [completingRideBusy, setCompletingRideBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        role: 'driver',
        status: tripwiseStatusFilter,
        q: tripwiseSearch.trim(),
      }).toString();

      const [dashRes, walletRes, twRes, bankRes, docsRes, recRes, rpRes] = await Promise.all([
        authFetch('/api/driver/dashboard'),
        authFetch('/api/driver/wallet'),
        authFetch(`/api/payments/tripwise?${qs}`),
        authFetch('/api/driver/bank-account'),
        authFetch('/api/driver/documents'),
        authFetch('/api/driver/recurring-rides'),
        authFetch('/api/ride-payments/driver-history'),
      ]);
      if (dashRes.ok) {
        const dashJson: DriverDashboardData = await dashRes.json();
        setData(dashJson);
        if (dashJson.driverProfile?.id) {
          fetch(`/api/drivers/${encodeURIComponent(dashJson.driverProfile.id)}/public`)
            .then((r) => (r.ok ? r.json() : null))
            .then((pub) => {
              if (pub?.driver?.reviews) setDriverReviews(pub.driver.reviews);
            })
            .catch(() => {});
        }
      }
      if (walletRes.ok) {
        setWalletData(await walletRes.json());
      } else {
        setWalletData(null);
      }
      if (twRes.ok) {
        setTripwiseData(await twRes.json());
      }
      if (bankRes.ok) {
        const bankJson = await bankRes.json();
        const ba = bankJson.bankAccount;
        if (ba) {
          setBankHolderName(ba.bankAccountHolderName || '');
          setBankAccountMasked(ba.bankAccountNumberMasked || '');
          setBankIfscCode(ba.bankIfscCode || '');
          setBankName(ba.bankName || '');
          setDriverUpiId(ba.upiId || '');
          setBankVerified(Boolean(ba.bankDetailsVerified));
        }
      }
      if (docsRes.ok) {
        const docJson = await docsRes.json();
        setDriverDocs(docJson.documents || []);
      }
      if (recRes.ok) {
        const recJson = await recRes.json();
        setRecurringSeries(recJson.series || []);
      }
      if (rpRes.ok) {
        const rpJson = await rpRes.json();
        setDriverRidePayments(rpJson.payments || []);
        setDriverPaySummary(rpJson.summary || null);
        setPaymentNotifications(rpJson.notifications || []);
      }
    } catch (err) {
      console.error('Failed to load driver dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, [authFetch, profile, tripwiseSearch, tripwiseStatusFilter]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Live Supabase Realtime listener for passenger post-trip payments & notifications
  useEffect(() => {
    const client = supabase;
    const uid = authUser?.id || profile?.uid;
    if (!client || !uid) return;

    const channel = client
      .channel(`driver-ride-payments-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'ride_payments',
          filter: `driver_id=eq.${uid}`,
        },
        (payload) => {
          const nextRow = payload.new as
            | {
                payment_status?: string;
                amount?: string | number;
                gateway_transaction_id?: string | null;
                gateway_payment_id?: string | null;
                paid_at?: string | null;
                booking_id?: string;
              }
            | undefined;
          const prevRow = payload.old as { payment_status?: string } | undefined;
          if (nextRow?.payment_status === 'successful' && prevRow?.payment_status !== 'successful') {
            showToast(
              `Payment Received Successfully! ₹${Number(nextRow.amount || 0).toLocaleString('en-IN')} confirmed.`,
              'success'
            );
          }
          loadDashboard();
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
                id?: string;
                notification_type?: string;
                notification_title?: string;
                notification_message?: string;
                title?: string;
                message?: string;
                created_at?: string;
              }
            | undefined;
          const title = notif?.notification_title || notif?.title || 'Payment Received Successfully!';
          const message = notif?.notification_message || notif?.message;
          if (message) {
            setLivePaymentAlert({
              title,
              message,
              paidAt: notif?.created_at,
              notificationId: notif?.id,
            });
            showToast(message, 'success');
          }
          loadDashboard();
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      setRealtimeLive(false);
      client.removeChannel(channel);
    };
  }, [authUser?.id, loadDashboard, profile?.uid, showToast]);

  // Broadcast live GPS telemetry when driver enables Live GPS Broadcast on an active ride
  useEffect(() => {
    if (!broadcastRideId) return;
    let active = true;
    const sendPing = async () => {
      const targetRide = data?.rides.find((r) => r.id === broadcastRideId);
      if (!targetRide || targetRide.status !== 'active') {
        if (active) setBroadcastRideId(null);
        return;
      }
      let lat: number | undefined;
      let lng: number | undefined;
      let speedKmph: number | undefined;
      if (navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 4500,
            })
          );
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
          if (typeof pos.coords.speed === 'number' && pos.coords.speed >= 0) {
            speedKmph = Math.round(pos.coords.speed * 3.6);
          }
        } catch {
          return;
        }
      }
      if (lat === undefined || lng === undefined || !active) return;
      try {
        const res = await authFetch(`/api/rides/${broadcastRideId}/live-location`, {
          method: 'POST',
          body: JSON.stringify({ lat, lng, speedKmph }),
        });
        if (res.ok && active) {
          setLastGpsPing(`${lat.toFixed(4)}, ${lng.toFixed(4)} at ${new Date().toLocaleTimeString('en-IN')}`);
        }
      } catch {
        // ignore transient errors
      }
    };
    sendPing();
    const interval = setInterval(sendPing, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [authFetch, broadcastRideId, data?.rides]);

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Sign In Required</h1>
          <p className="text-sm text-slate-600">
            Sign in to manage your published rides, tripwise {gwName} records, bank &amp; UPI payouts, and 10% Commission Wallet.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="px-6 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading Driver Hub &amp; Commission Wallet...
        </div>
      </div>
    );
  }

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBank(true);
    try {
      const res = await authFetch('/api/driver/bank-account', {
        method: 'PUT',
        body: JSON.stringify({
          bankAccountHolderName: bankHolderName,
          bankAccountNumber: bankAccountNumber.trim() || undefined,
          bankIfscCode: bankIfscCode.trim().toUpperCase(),
          bankName,
          upiId: driverUpiId,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not save bank & UPI details.', 'error');
        return;
      }
      setBankAccountNumber('');
      if (d.bankAccount) {
        setBankHolderName(d.bankAccount.bankAccountHolderName || bankHolderName);
        setBankAccountMasked(d.bankAccount.bankAccountNumberMasked || '');
        setBankIfscCode(d.bankAccount.bankIfscCode || '');
        setBankName(d.bankAccount.bankName || '');
        setDriverUpiId(d.bankAccount.upiId || '');
        setBankVerified(Boolean(d.bankAccount.bankDetailsVerified));
      }
      showToast(
        d.releasedPendingPayouts > 0
          ? `Bank & UPI details saved (no admin approval needed) & ${d.releasedPendingPayouts} payout(s) released!`
          : 'Driver Bank & UPI details saved and activated immediately — no admin approval required.',
        'success'
      );
      await Promise.all([loadDashboard(), refreshProfile()]);
    } catch {
      showToast('Network error saving bank & UPI details.', 'error');
    } finally {
      setSavingBank(false);
    }
  };

  if (!data?.registered) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Add Your Vehicle or Payout Details</h1>
          <p className="text-sm text-slate-600">
            Save your Bank Account or UPI ID below anytime (no admin approval required), or register your driving licence and vehicle to publish rides.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('offer')}
            className="px-6 py-2.5 rounded-xl bg-[#20A66A] text-white text-sm font-semibold cursor-pointer"
          >
            Add Vehicle &amp; Licence to Offer Rides
          </button>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0B7A53] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#14213D]">
                  Driver Bank &amp; UPI Payout Details (No Admin Approval Needed)
                </h2>
                <p className="text-xs text-slate-500">
                  Enter your Bank Account, your UPI ID, or both. Details become active immediately.
                </p>
              </div>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-lg border bg-emerald-50 border-emerald-200 text-[#0B7A53]">
              Instant Self-Service
            </span>
          </div>

          <form onSubmit={handleSaveBankAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Account Holder Name
              </label>
              <input
                type="text"
                value={bankHolderName}
                onChange={(e) => setBankHolderName(e.target.value)}
                placeholder="Full name as per bank"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Account Number {bankAccountMasked ? `(${bankAccountMasked})` : ''}
              </label>
              <input
                type="text"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder={bankAccountMasked ? 'Enter new to update' : '8–20 digit account no.'}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                IFSC Code
              </label>
              <input
                type="text"
                value={bankIfscCode}
                onChange={(e) => setBankIfscCode(e.target.value.toUpperCase())}
                placeholder="HDFC0000512"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Bank Name
              </label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="HDFC / SBI / ICICI"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                UPI ID (or Bank above)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={driverUpiId}
                  onChange={(e) => setDriverUpiId(e.target.value)}
                  placeholder="driver@upi"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={savingBank}
                  className="h-10 px-4 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {savingBank ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>
    );
  }

  const wallet = walletData?.wallet;
  const accountStatus: DriverAccountStatus =
    wallet?.accountStatus || data.driverProfile?.accountStatus || 'active';
  const unpaidCount = wallet?.unpaidCompletedRidesCount ?? data.summary?.unpaidCompletedRidesCount ?? 0;
  const pendingPaise = wallet?.pendingCommissionPaise ?? data.summary?.pendingCommissionPaise ?? 0;
  const isBlocked =
    accountStatus === 'temporarily_restricted' || accountStatus === 'payment_verification';
  const hasPendingSettlementSubmission = (walletData?.settlements || []).some(
    (s) => s.status === 'payment_verification'
  );
  const payouts = data.payouts || [];

  const handlePayCommissionViaCashfree = async () => {
    setInitiatingCashfree(true);
    try {
      const res = await authFetch('/api/payments/cashfree/initiate', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'driver_commission' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || `Could not initiate ${gwName} commission payment.`, 'error');
        return;
      }
      setCashfreeCommInit({
        purpose: 'driver_commission',
        orderId: d.orderId,
        cfOrderId: d.cfOrderId,
        paymentSessionId: d.paymentSessionId,
        paymentLinkUrl: d.paymentLinkUrl,
        txnToken: d.txnToken,
        mid: d.mid,
        env: d.env,
        mode: d.mode,
        amountPaise: d.amountPaise,
        amountInr: d.amountInr,
        rideCount: d.rideCount,
      });
    } catch {
      showToast(`Network error connecting to ${gwName}.`, 'error');
    } finally {
      setInitiatingCashfree(false);
    }
  };

  const handleBookingDecision = async (bookingId: string, decision: 'accept' | 'reject') => {
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Action failed.', 'error');
        return;
      }
      showToast(
        decision === 'accept'
          ? 'Booking accepted. Your mobile number has been shared with the rider.'
          : 'Booking rejected.',
        'success'
      );
      await loadDashboard();
    } catch {
      showToast('Network error updating booking.', 'error');
    }
  };

  const handleRideStatus = async (
    rideId: string,
    status: 'active' | 'completed' | 'cancelled',
    dropoffPassengerIds?: string[]
  ) => {
    try {
      const res = await authFetch(`/api/rides/${rideId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          ...(Array.isArray(dropoffPassengerIds) ? { dropoffPassengerIds } : {}),
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to update ride.', 'error');
        return false;
      }
      showToast(
        status === 'completed'
          ? `Trip completed! Passengers can now complete payment via ${gwName}.`
          : status === 'cancelled'
          ? 'Ride cancelled cleanly with ₹0 commission.'
          : 'Trip started! Onboard your passengers by name once they enter the car.',
        'success'
      );
      await Promise.all([loadDashboard(), refreshProfile()]);
      return true;
    } catch {
      showToast('Network error updating ride.', 'error');
      return false;
    }
  };

  const toggleRidePassengerSelection = (rideId: string, paxId: string) => {
    setSelectedPaxByRide((prev) => {
      const current = prev[rideId] || [];
      const exists = current.includes(paxId);
      return {
        ...prev,
        [rideId]: exists ? current.filter((id) => id !== paxId) : [...current, paxId],
      };
    });
  };

  const handlePassengerLifecycleAction = async (
    rideId: string,
    action: 'onboard' | 'dropoff',
    explicitIds?: string[]
  ) => {
    const ids = explicitIds && explicitIds.length > 0 ? explicitIds : selectedPaxByRide[rideId] || [];
    if (ids.length === 0) {
      showToast(
        action === 'onboard'
          ? 'Select at least one passenger name to onboard.'
          : 'Select at least one passenger name to drop off.',
        'error'
      );
      return;
    }
    setPaxActionBusyRideId(rideId);
    try {
      const res = await authFetch(`/api/rides/${rideId}/passengers/${action}`, {
        method: 'POST',
        body: JSON.stringify({ passengerIds: ids }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || `Failed to ${action} selected passengers.`, 'error');
        return;
      }
      setSelectedPaxByRide((prev) => ({ ...prev, [rideId]: [] }));
      showToast(
        action === 'onboard'
          ? 'Selected passenger(s) onboarded into car!'
          : 'Selected passenger(s) marked as dropped off!',
        'success'
      );
      await loadDashboard();
    } catch {
      showToast('Network error updating passenger status.', 'error');
    } finally {
      setPaxActionBusyRideId(null);
    }
  };

  const openCompleteTripModal = (ride: DriverDashboardData['rides'][number]) => {
    const paxList = ride.passengers || [];
    const remaining = paxList.filter((p) => p.onboardingStatus !== 'dropped_off');
    if (remaining.length === 0) {
      void handleRideStatus(ride.id, 'completed');
      return;
    }
    const onboardedIds = remaining
      .filter((p) => p.onboardingStatus === 'onboarded')
      .map((p) => p.id);
    setCompleteDropoffSelectedIds(
      onboardedIds.length > 0 ? onboardedIds : remaining.map((p) => p.id)
    );
    setCompleteTripModalRide(ride);
  };

  const handleDownloadCsv = async () => {
    setDownloadingCsv(true);
    try {
      const res = await authFetch('/api/driver/wallet/export.csv');
      if (!res.ok) {
        showToast('Could not download CSV statement.', 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ridemitra-driver-commission-statement.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Commission statement CSV downloaded.', 'success');
    } catch {
      showToast('Network error downloading CSV.', 'error');
    } finally {
      setDownloadingCsv(false);
    }
  };

  const handleSubmitDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docNumber.trim()) return;
    setSubmittingDoc(true);
    try {
      const res = await authFetch('/api/driver/documents', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: data?.vehicles?.[0]?.id,
          docType,
          docNumber: docNumber.trim(),
          docUrl: docUrl.trim() || undefined,
          vehiclePhotoUrl: vehiclePhotoUrl.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Could not submit document.', 'error');
        return;
      }
      showToast('Verification document submitted for admin review.', 'success');
      setDocNumber('');
      setDocUrl('');
      await loadDashboard();
    } catch {
      showToast('Network error submitting document.', 'error');
    } finally {
      setSubmittingDoc(false);
    }
  };

  const handleCancelRecurringSeries = async (groupId: string) => {
    try {
      const res = await authFetch(`/api/driver/recurring-rides/${groupId}`, {
        method: 'DELETE',
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Could not cancel recurring rides.', 'error');
        return;
      }
      showToast(`Cancelled ${d.cancelledCount || 0} scheduled ride(s) in this series.`, 'success');
      await loadDashboard();
    } catch {
      showToast('Network error cancelling series.', 'error');
    }
  };

  const handleDriverSos = async (rideId: string) => {
    setTriggeringDriverSos(true);
    try {
      let lat: number | undefined;
      let lng: number | undefined;
      if (navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 })
          );
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        } catch {}
      }
      const res = await authFetch('/api/safety/sos', {
        method: 'POST',
        body: JSON.stringify({
          rideId,
          reporterRole: 'driver',
          lat,
          lng,
          message: 'Driver triggered emergency SOS during active trip',
        }),
      });
      if (res.ok) {
        showToast('Emergency SOS sent to Trust & Safety! Call 112 if urgent.', 'error');
      } else {
        showToast('Could not send SOS alert.', 'error');
      }
    } finally {
      setTriggeringDriverSos(false);
    }
  };

  const statusLabel = getAccountStatusLabel(
    accountStatus,
    wallet?.lastPaymentVerifiedAt,
    unpaidCount
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14213D]">Driver Hub &amp; Commission Wallet</h1>
          <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-[#14213D]">
              {data.driverProfile?.licenseStatus === 'verified' ? (
                <ShieldCheck className="w-4 h-4 text-[#20A66A]" />
              ) : (
                <Clock className="w-4 h-4 text-amber-600" />
              )}
              Licence:{' '}
              {data.driverProfile?.licenseNumber && data.driverProfile.licenseNumber !== 'PENDING_UPDATE'
                ? `${data.driverProfile.licenseNumber} (${
                    data.driverProfile?.licenseStatus === 'verified'
                      ? 'Verified'
                      : data.driverProfile?.licenseStatus === 'rejected'
                      ? 'Rejected'
                      : 'Verification Pending'
                  })`
                : 'Add Vehicle / Licence in Offer Ride'}
            </span>
            {data.vehicles[0] && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {data.vehicles[0].makeModel} ({data.vehicles[0].registrationNumber})
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                accountStatus === 'temporarily_restricted'
                  ? 'text-red-700'
                  : accountStatus === 'payment_verification'
                  ? 'text-sky-700'
                  : accountStatus === 'payment_pending'
                  ? 'text-amber-700'
                  : 'text-[#20A66A]'
              }`}
            >
              Account Status: {statusLabel}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {pendingPaise > 0 && !hasPendingSettlementSubmission && (
            <button
              type="button"
              disabled={initiatingCashfree}
              onClick={handlePayCommissionViaCashfree}
              className="px-4 py-2 rounded-xl bg-[#0B7A53] hover:bg-[#096444] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <IndianRupee className="w-3.5 h-3.5 text-emerald-200" />
              {initiatingCashfree
                ? `Connecting ${gwName}...`
                : `Pay Commission via ${gwName} (${formatINR(pendingPaise)})`}
            </button>
          )}
          <button
            type="button"
            disabled={isBlocked}
            onClick={() => onNavigate('offer')}
            title={isBlocked ? 'Clear pending commission to offer new rides' : 'Publish a new ride'}
            className="px-4 py-2 rounded-xl bg-[#20A66A] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer"
          >
            + Offer New Ride
          </button>
          <button
            type="button"
            onClick={() => onNavigate('passenger')}
            className="px-4 py-2 rounded-xl border border-slate-200 text-[#14213D] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Passenger View
          </button>
        </div>
      </div>

      {/* Driver Dashboard Tab Switcher */}
      <div
        role="tablist"
        aria-label="Driver Dashboard Sections"
        className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit max-w-full overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'earnings'}
          onClick={() => selectTab('earnings')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'earnings'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <IndianRupee className="w-3.5 h-3.5 text-[#20A66A]" />
          <span>Payments &amp; Earnings ({driverRidePayments.length})</span>
          {paymentNotifications.filter((n) => !n.isRead).length > 0 && (
            <span className="font-mono text-[11px] font-bold text-[#20A66A]">
              · {paymentNotifications.filter((n) => !n.isRead).length} new
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wallet'}
          onClick={() => selectTab('wallet')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'wallet'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <Wallet className="w-3.5 h-3.5 text-[#20A66A]" />
          <span>Wallet &amp; Bank Payouts</span>
          {pendingPaise > 0 && (
            <span className="font-mono tabular-nums text-[11px] font-bold text-amber-700">
              ({formatINR(pendingPaise)} due)
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tripwise'}
          onClick={() => selectTab('tripwise')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'tripwise'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5 text-[#20A66A]" />
          <span>Tripwise {gwName} ({tripwiseData?.summary.totalTrips ?? 0})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rides'}
          onClick={() => selectTab('rides')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'rides'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <span>Rides &amp; Booking Requests ({data.rides.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'documents'}
          onClick={() => selectTab('documents')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'documents'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5 text-[#20A66A]" />
          <span>Documents &amp; Reviews ({driverDocs.length})</span>
        </button>
      </div>

      {/* Live Realtime Payment Received Notification Banner */}
      {(() => {
        const unreadNotif = paymentNotifications.find((n) => !n.isRead);
        const latestSuccess = driverRidePayments.find((p) => p.paymentStatus === 'successful');
        const activeBanner = livePaymentAlert
          ? livePaymentAlert
          : unreadNotif
          ? {
              title: unreadNotif.notificationTitle || unreadNotif.title || 'Payment Received Successfully!',
              message: unreadNotif.notificationMessage || unreadNotif.message || '',
              paidAt: unreadNotif.createdAt,
              notificationId: unreadNotif.id,
              amountInr: latestSuccess?.amountInr,
              passengerName: latestSuccess?.passengerName,
              transactionRef:
                latestSuccess?.gatewayTransactionId ||
                latestSuccess?.gatewayPaymentId ||
                latestSuccess?.gatewayOrderId ||
                undefined,
            }
          : null;
        if (!activeBanner) return null;
        return (
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-[#20A66A] text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-[#0B7A53]">
                  {activeBanner.title}
                </div>
                <p className="text-xs sm:text-sm font-medium text-[#14213D]">
                  {activeBanner.message}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                  {activeBanner.passengerName && (
                    <span>Passenger: {activeBanner.passengerName}</span>
                  )}
                  {activeBanner.transactionRef && (
                    <span className="font-mono">Txn Ref: {activeBanner.transactionRef}</span>
                  )}
                  {activeBanner.paidAt && (
                    <span>
                      {new Date(activeBanner.paidAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                setLivePaymentAlert(null);
                if (activeBanner.notificationId) {
                  await authFetch('/api/ride-payments/notifications/read', {
                    method: 'POST',
                    body: JSON.stringify({ notificationId: activeBanner.notificationId }),
                  });
                  loadDashboard();
                }
              }}
              className="px-3.5 py-2 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100 text-[#0B7A53] text-xs font-bold shrink-0 cursor-pointer"
            >
              Mark Read
            </button>
          </div>
        );
      })()}

      {/* Compliance & Restriction Alerts */}
      {accountStatus === 'temporarily_restricted' && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-bold text-red-900">
                Ride Bookings Temporarily Restricted
              </div>
              <p className="text-xs sm:text-sm text-red-800 leading-relaxed">
                {wallet?.restrictionReason || DRIVER_RESTRICTION_MESSAGE}
              </p>
              <p className="text-xs text-red-700">
                Your profile, trip history, and earnings are completely safe. Settle your pending balance via {gwName} to restore instant ride eligibility.
              </p>
            </div>
          </div>
          {pendingPaise > 0 && !hasPendingSettlementSubmission && (
            <button
              type="button"
              disabled={initiatingCashfree}
              onClick={handlePayCommissionViaCashfree}
              className="px-5 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Pay {formatINR(pendingPaise)} via {gwName}
            </button>
          )}
        </div>
      )}

      {accountStatus === 'payment_verification' && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 flex items-start gap-3">
          <Clock className="w-6 h-6 text-sky-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="text-sm font-bold text-sky-950">
              Commission Settlement Under Review
            </div>
            <p className="text-xs sm:text-sm text-sky-900">{DRIVER_VERIFICATION_MESSAGE}</p>
          </div>
        </div>
      )}

      {accountStatus === 'payment_pending' && unpaidCount === 1 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-bold text-amber-950">
                1 Unpaid Ride Commission Warning
              </div>
              <p className="text-xs sm:text-sm text-amber-900">{DRIVER_WARNING_MESSAGE}</p>
            </div>
          </div>
          {!hasPendingSettlementSubmission && (
            <button
              type="button"
              disabled={initiatingCashfree}
              onClick={handlePayCommissionViaCashfree}
              className="px-4 py-2 rounded-xl bg-[#0B7A53] text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              Pay {formatINR(pendingPaise)} via {gwName}
            </button>
          )}
        </div>
      )}

      {/* TAB: PAYMENTS & EARNINGS (LIVE REALTIME POST-TRIP LEDGER) */}
      {activeTab === 'earnings' && (
        <div className="space-y-5">
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500">
                Total Payments Received
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#20A66A] mt-1">
                ₹{Number(driverPaySummary?.totalReceivedInr || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {driverPaySummary?.successfulCount || 0} verified transaction(s)
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500">
                Pending Passenger Payments
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-amber-700 mt-1">
                ₹{Number(driverPaySummary?.totalPendingInr || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {driverPaySummary?.pendingCount || 0} completed trip(s) awaiting payment
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500">
                Completed Trip Records
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
                {driverPaySummary?.totalTransactions || driverRidePayments.length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Auto-created upon trip completion
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500">
                Live Payment Stream
              </div>
              <div className="text-sm font-bold text-[#14213D] mt-1.5 flex items-center gap-1.5">
                <CheckCircle2
                  className={`w-4 h-4 ${realtimeLive ? 'text-[#20A66A]' : 'text-slate-400'}`}
                />
                <span>{realtimeLive ? 'Supabase Realtime Active' : 'Syncing Updates'}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Only {gwName}-verified payments mark successful
              </div>
            </div>
          </div>

          {/* Driver Payments Table */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#20A66A]" />
                <h2 className="text-base font-bold text-[#14213D]">
                  Passenger Payments After Trip Completion ({driverRidePayments.length})
                </h2>
              </div>
              {paymentNotifications.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={async () => {
                    await authFetch('/api/ride-payments/notifications/read', {
                      method: 'POST',
                      body: JSON.stringify({}),
                    });
                    setLivePaymentAlert(null);
                    loadDashboard();
                  }}
                  className="text-xs font-semibold text-[#20A66A] hover:underline cursor-pointer"
                >
                  Mark all notifications read
                </button>
              )}
            </div>

            {driverRidePayments.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-6 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[#14213D]">
                  No completed trip payment records yet
                </p>
                <p className="text-xs text-slate-500">
                  Start your ride and click <strong>Mark Completed</strong> once passengers arrive. Payable entries appear here automatically and update live when passengers pay via {gwName}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 pr-4">Passenger &amp; Booking ID</th>
                      <th className="py-2.5 pr-4">Completed Trip Details</th>
                      <th className="py-2.5 pr-4 text-right">Payable Amount</th>
                      <th className="py-2.5 pr-4">Payment Status</th>
                      <th className="py-2.5 pr-4">Received Date &amp; Time</th>
                      <th className="py-2.5">Transaction Reference &amp; Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {driverRidePayments.map((rp) => {
                      const isPaid = rp.paymentStatus === 'successful';
                      const shortBookingId = rp.bookingShortId || rp.bookingId.slice(0, 8).toUpperCase();
                      const txnRef =
                        rp.gatewayTransactionId || rp.gatewayPaymentId || rp.gatewayOrderId || '—';
                      return (
                        <tr key={rp.id}>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2.5">
                              {rp.passengerAvatarUrl ? (
                                <img
                                  src={rp.passengerAvatarUrl}
                                  alt={rp.passengerName || 'Passenger'}
                                  className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-[#14213D] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                  {(rp.passengerName || 'P').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div>
                                <div className="font-bold text-[#14213D]">
                                  {rp.passengerName || 'Passenger'}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  Booking #{shortBookingId}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#14213D]">
                              {rp.tripOrigin || rp.pickupStop} → {rp.tripDestination || rp.dropoffStop}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {rp.seatsBooked || 1} seat(s) · {rp.pickupStop} → {rp.dropoffStop}
                              {rp.tripCompletedAt
                                ? ` · Completed ${new Date(rp.tripCompletedAt).toLocaleString('en-IN', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums font-extrabold text-[#14213D]">
                            ₹{Number(rp.amountInr || rp.amount).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 pr-4">
                            {isPaid ? (
                              <span className="inline-flex items-center gap-1.5 font-bold text-[#0B7A53]">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                                <span>Payment Received</span>
                              </span>
                            ) : (
                              <span
                                className={`font-semibold capitalize ${
                                  rp.paymentStatus === 'failed'
                                    ? 'text-red-700'
                                    : rp.paymentStatus === 'processing'
                                    ? 'text-sky-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {rp.paymentStatus}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-slate-600 tabular-nums whitespace-nowrap">
                            {isPaid && rp.paidAt
                              ? new Date(rp.paidAt).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : 'Awaiting Payment'}
                          </td>
                          <td className="py-3 font-mono text-[11px]">
                            <div className="font-semibold text-[#14213D]">
                              {isPaid ? txnRef : `Pending ${gwName} Verification`}
                            </div>
                            {rp.receiptNumber && (
                              <div className="text-slate-500">Receipt: {rp.receiptNumber}</div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Recent Verified Payment Notifications Log */}
            {paymentNotifications.length > 0 && (
              <div className="pt-4 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold text-[#14213D] flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-[#20A66A]" />
                  <span>Verified Payment Notifications ({paymentNotifications.length})</span>
                </h3>
                <div className="divide-y divide-slate-100">
                  {paymentNotifications.slice(0, 6).map((pn) => (
                    <div
                      key={pn.id}
                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                        <span className="font-semibold text-[#14213D]">
                          {pn.notificationTitle || pn.title}:
                        </span>
                        <span className="text-slate-600">
                          {pn.notificationMessage || pn.message}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(pn.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: TRIPWISE PAYMENTS */}
      {activeTab === 'tripwise' && (
        <TripwisePaymentsView
          role="driver"
          data={tripwiseData}
          loading={loading}
          searchValue={tripwiseSearch}
          onSearchChange={setTripwiseSearch}
          statusFilter={tripwiseStatusFilter}
          onStatusFilterChange={setTripwiseStatusFilter}
        />
      )}

      {/* TAB: WALLET & BANK PAYOUTS */}
      {activeTab === 'wallet' && (
        <div className="space-y-6">
          {/* Driver Bank Account & UPI Setup for Auto-Release / EOD Settlement (No Admin Approval Needed) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0B7A53] flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#14213D]">
                    Driver Bank &amp; UPI Details for Trip Payouts (90% Net)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Add your Bank Account or UPI ID directly — activated immediately with no admin approval required. When a trip finishes and rider pays via {gwName}, 90% net fare is released here (or by 11:59 PM IST End of Day).
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-bold px-3 py-1 rounded-lg border shrink-0 ${
                  bankVerified || bankAccountMasked || driverUpiId.trim()
                    ? 'bg-emerald-50 border-emerald-200 text-[#0B7A53]'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {bankVerified || bankAccountMasked || driverUpiId.trim()
                  ? `Active · ${bankAccountMasked || driverUpiId} (No Admin Approval Needed)`
                  : 'Add Bank or UPI'}
              </span>
            </div>

            <form onSubmit={handleSaveBankAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  value={bankHolderName}
                  onChange={(e) => setBankHolderName(e.target.value)}
                  placeholder="Full name as per bank"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Account Number {bankAccountMasked ? `(${bankAccountMasked})` : ''}
                </label>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder={bankAccountMasked ? 'Enter new to update' : '8–20 digit account no.'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  value={bankIfscCode}
                  onChange={(e) => setBankIfscCode(e.target.value.toUpperCase())}
                  placeholder="HDFC0000512"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="HDFC / SBI / ICICI"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  UPI ID (or Bank details)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={driverUpiId}
                    onChange={(e) => setDriverUpiId(e.target.value)}
                    placeholder="driver@upi"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingBank}
                    className="h-10 px-4 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    {savingBank ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            </form>

            {/* Bank & UPI Payouts Ledger */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <h3 className="text-sm font-bold text-[#14213D]">
                Completed Trip Bank &amp; UPI Payouts ({payouts.length})
              </h3>
              {payouts.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No completed trip payouts yet. Complete a trip with {gwName}-paid riders to view payout releases and End-of-Day settlements here.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Booking / Trip</th>
                        <th className="py-2 pr-4 text-right">Gross Bill</th>
                        <th className="py-2 pr-4 text-right">10% Fee</th>
                        <th className="py-2 pr-4 text-right">90% Bank Payout</th>
                        <th className="py-2 pr-4">Payout Status</th>
                        <th className="py-2 pr-4">Due / EOD Cutoff</th>
                        <th className="py-2">Bank Ref / Account</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payouts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-[#14213D]">
                            Ride #{p.rideId.slice(0, 8)} · Booking #{p.bookingId.slice(0, 8)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {formatINR(p.grossPaise)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600">
                            {formatINR(p.commissionDeductedPaise)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                            {formatINR(p.netPayoutPaise)}
                          </td>
                          <td className="py-2.5 pr-4 font-semibold">
                            <div
                              className={
                                p.payoutStatus === 'released'
                                  ? p.gatewayProvider === 'cashfree_payouts' && Boolean(p.gatewayTransferId)
                                    ? 'text-[#20A66A]'
                                    : p.failureReason
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                                  : p.payoutStatus === 'bank_details_required'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                              }
                            >
                              {p.payoutStatus === 'released'
                                ? p.gatewayProvider === 'cashfree_payouts' && Boolean(p.gatewayTransferId)
                                  ? 'Sent Live to Bank/UPI'
                                  : p.failureReason
                                  ? 'Gateway Error (Pending Retry)'
                                  : 'Released (Ledger)'
                                : formatPayoutStatusLabel(p.payoutStatus)}
                            </div>
                            {p.failureReason && (
                              <div className="text-[11px] font-normal text-red-700 max-w-[200px] break-words">
                                {p.failureReason}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-500 tabular-nums">
                            {p.settledAt
                              ? `Settled ${new Date(p.settledAt).toLocaleString('en-IN', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}`
                              : p.payoutDueAt
                              ? `EOD ${new Date(p.payoutDueAt).toLocaleString('en-IN', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}`
                              : '—'}
                          </td>
                          <td className="py-2.5 font-mono text-[11px] text-slate-600">
                            <div>{p.upiOrBankRef || p.bankAccountMasked || '—'}</div>
                            {p.gatewayTransferId && (
                              <div className="text-[10px] text-slate-400">CF #{p.gatewayTransferId}</div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#14213D] text-white flex items-center justify-center">
                  <Wallet className="w-4 h-4 text-[#20A66A]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#14213D]">
                    Driver Commission Wallet (90% / 10% Per-Person Split)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Track completed rides, {gwName} collections, driver earnings, and instant {gwName} commission settlements.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={downloadingCsv}
                  onClick={handleDownloadCsv}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingCsv ? 'Preparing CSV...' : 'Download Statement CSV'}
                </button>
                {pendingPaise > 0 && !hasPendingSettlementSubmission && (
                  <button
                    type="button"
                    disabled={initiatingCashfree}
                    onClick={handlePayCommissionViaCashfree}
                    className="px-3.5 py-2 rounded-xl bg-[#0B7A53] hover:bg-[#096444] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-emerald-200" />
                    {initiatingCashfree ? `Opening ${gwName}...` : `Pay Commission via ${gwName}`}
                  </button>
                )}
              </div>
            </div>

            {pendingPaise > 0 && !hasPendingSettlementSubmission && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#0B7A53]">
                    Outstanding Platform Commission:{' '}
                    <span className="font-mono tabular-nums">{formatINR(pendingPaise)}</span> ({unpaidCount} unpaid ride
                    {unpaidCount === 1 ? '' : 's'})
                  </div>
                  <p className="text-xs text-slate-600">
                    Settle directly using {gwName} (UPI, Wallets, Cards, NetBanking) for instant server-side verification and automatic eligibility restoration.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={initiatingCashfree}
                  onClick={handlePayCommissionViaCashfree}
                  className="px-4 py-2 rounded-xl bg-[#0B7A53] hover:bg-[#096444] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5 text-emerald-200" />
                  {initiatingCashfree ? 'Starting...' : `Pay ${formatINR(pendingPaise)} via ${gwName}`}
                </button>
              </div>
            )}

            {/* 7 Wallet Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Total Completed Rides</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
                  {wallet?.totalCompletedRides ?? data.summary.completedTrips}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Total Trip Value</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
                  {formatINR(wallet?.totalTripValuePaise ?? 0)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Driver Earnings (90%)</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A] mt-1">
                  {formatINR(wallet?.totalDriverEarningsPaise ?? data.summary.totalEarnedPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Earned Commission (10%)</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
                  {formatINR(wallet?.totalCommissionGeneratedPaise ?? data.summary.totalCommissionPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Commission Paid</div>
                <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A] mt-1">
                  {formatINR(wallet?.commissionAlreadyPaidPaise ?? data.summary.paidCommissionPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Pending Commission</div>
                <div
                  className={`text-xl font-extrabold font-mono tabular-nums mt-1 ${
                    pendingPaise > 0 ? 'text-amber-700' : 'text-[#20A66A]'
                  }`}
                >
                  {formatINR(pendingPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                <div className="text-[11px] font-semibold text-slate-500">Unpaid Rides</div>
                <div
                  className={`text-xl font-extrabold font-mono tabular-nums mt-1 ${
                    unpaidCount >= 2 ? 'text-red-700' : unpaidCount === 1 ? 'text-amber-700' : 'text-[#14213D]'
                  }`}
                >
                  {unpaidCount} / {wallet?.maxAllowedUnpaidRides ?? 2}
                </div>
                <div className="text-[11px] font-semibold text-slate-600 mt-0.5 truncate">{statusLabel}</div>
              </div>
            </div>

            {/* Per-Ride Commission Status Breakdown */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#14213D]">
                  Commission Status Breakdown per Ride ({walletData?.transactions.length ?? 0})
                </h3>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg text-[11px]">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'payment_verification', label: 'In Verification' },
                    { id: 'paid', label: 'Paid' },
                    { id: 'reversed', label: 'Reversed' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setWalletStatusFilter(f.id as typeof walletStatusFilter)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        walletStatusFilter === f.id
                          ? 'bg-white text-[#14213D] shadow-sm'
                          : 'text-slate-600 hover:text-[#14213D]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {!walletData?.transactions.length ? (
                <p className="text-xs text-slate-500">
                  No completed ride commissions yet. Complete a ride to record your 90% earnings and 10% platform commission.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Ride / Corridor</th>
                        <th className="py-2 pr-4">Passenger &amp; Payment Status</th>
                        <th className="py-2 pr-4 text-right">Trip Fare</th>
                        <th className="py-2 pr-4 text-right">Driver (90%)</th>
                        <th className="py-2 pr-4 text-right">Commission (10%)</th>
                        <th className="py-2 pr-4">Commission Status</th>
                        <th className="py-2">Payment Ref / Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {walletData.transactions
                        .filter((t) => walletStatusFilter === 'all' || t.status === walletStatusFilter)
                        .map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold text-[#14213D]">
                                {t.originCity} → {t.destinationCity}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">{t.rideId.slice(0, 8)}</div>
                            </td>
                            <td className="py-2.5 pr-4">
                              <div className="font-medium text-[#14213D]">{t.passengerName}</div>
                              <div className="text-[11px] text-slate-500">
                                {formatCashfreeStatusLabel(t.bookingPaymentStatus, gwName)}
                              </div>
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                              {formatINR(t.commissionableAmountPaise)}
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#20A66A] font-semibold">
                              {formatINR(t.driverNetPaise)}
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#14213D]">
                              {formatINR(t.adminCommissionPaise)}
                            </td>
                            <td className="py-2.5 pr-4 font-semibold capitalize">
                              <span
                                className={
                                  t.status === 'paid'
                                    ? 'text-[#20A66A]'
                                    : t.status === 'payment_verification'
                                    ? 'text-sky-700'
                                    : t.status === 'rejected'
                                    ? 'text-red-700'
                                    : t.status === 'reversed'
                                    ? 'text-slate-400'
                                    : 'text-amber-700'
                                }
                              >
                                {t.status.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-2.5 text-slate-500 font-mono">
                              <div>{t.paymentReference || '—'}</div>
                              <div className="text-[10px]">
                                {new Date(t.createdAt).toLocaleDateString('en-IN', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Settlement History */}
            {(walletData?.settlements.length ?? 0) > 0 && (
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <h3 className="text-sm font-bold text-[#14213D]">
                  {gwName} Commission Settlements ({walletData?.settlements.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">UTR / Payment Ref</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Rides</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Gateway Remarks</th>
                        <th className="py-2 pr-4">Submitted</th>
                        <th className="py-2 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {walletData!.settlements.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-[#14213D]">{s.utrNumber}</td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold">
                            {formatINR(s.amountPaise)}
                          </td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums">{s.rideCount}</td>
                          <td className="py-2.5 pr-4 font-semibold capitalize">
                            <span
                              className={
                                s.status === 'approved'
                                  ? 'text-[#20A66A]'
                                  : s.status === 'rejected'
                                  ? 'text-red-700'
                                  : 'text-sky-700'
                              }
                            >
                              {s.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">{s.adminNotes || 'Verified'}</td>
                          <td className="py-2.5 pr-4 text-slate-500 tabular-nums">
                            {new Date(s.createdAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-2.5 text-right">
                            {s.screenshotDataUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReceiptPreview({
                                    utrNumber: s.utrNumber,
                                    amountPaise: s.amountPaise,
                                    screenshotDataUrl: s.screenshotDataUrl!,
                                    adminNotes: s.adminNotes,
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3 text-[#20A66A]" /> Receipt
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: RIDES & BOOKING REQUESTS */}
      {activeTab === 'rides' && (
        <div className="space-y-6">
          {/* Incoming Booking Requests */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#14213D]">
              Passenger Booking Requests ({data.bookingRequests.length})
            </h2>
            {data.bookingRequests.length === 0 ? (
              <p className="text-xs text-slate-500">No passenger booking requests yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.bookingRequests.map((br) => (
                  <div key={br.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[#14213D]">
                        {br.passengerName} · {br.seatsBooked} seat(s)
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {br.ride.originCity} → {br.ride.destinationCity} ·{' '}
                        {new Date(br.ride.departureTime).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}{' '}
                        · Booking: <span className="font-semibold capitalize">{br.bookingStatus}</span> ·{' '}
                        <span className="font-semibold">{formatCashfreeStatusLabel(br.paymentStatus, gwName)}</span> · Gross{' '}
                        <span className="font-mono font-semibold text-[#14213D]">
                          {formatINR(br.totalPayablePaise)}
                        </span>{' '}
                        · Your 90% Net:{' '}
                        <span className="font-mono font-semibold text-[#20A66A]">
                          {formatINR(br.driverNetPaise)}
                        </span>
                      </div>
                    </div>
                    {br.bookingStatus === 'requested' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBlocked}
                          onClick={() => handleBookingDecision(br.id, 'accept')}
                          title={isBlocked ? 'Clear pending commission to accept new bookings' : 'Accept booking'}
                          className="px-3 py-1.5 rounded-lg bg-[#20A66A] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBookingDecision(br.id, 'reject')}
                          className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Published Rides */}
          {(data.rides || []).slice(0, 8).map((r) => {
            const oCoords = findCityCoordinates(r.originCity);
            const dCoords = findCityCoordinates(r.destinationCity);
            return (
              <BackgroundRouteDistance
                key={r.id}
                origin={{ lat: r.originLat ?? oCoords.lat, lng: r.originLng ?? oCoords.lng, label: r.originCity }}
                destination={{
                  lat: r.destinationLat ?? dCoords.lat,
                  lng: r.destinationLng ?? dCoords.lng,
                  label: r.destinationCity,
                }}
                mapsEnabled={Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)}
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
            );
          })}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#14213D]">My Published Rides ({data.rides.length})</h2>
            {data.rides.length === 0 ? (
              <p className="text-xs text-slate-500">You have not published any rides yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.rides.map((r) => {
                  const win = getTripStartWindowInfo(r.departureTime, nowTick);
                  const paxList = r.passengers || [];
                  const selectedIds = selectedPaxByRide[r.id] || [];
                  const pendingCount = paxList.filter((p) => p.onboardingStatus === 'pending').length;
                  const onboardedCount = paxList.filter((p) => p.onboardingStatus === 'onboarded').length;
                  const droppedCount = paxList.filter((p) => p.onboardingStatus === 'dropped_off').length;

                  const oCoords = findCityCoordinates(r.originCity);
                  const dCoords = findCityCoordinates(r.destinationCity);
                  const oLat = r.originLat ?? oCoords.lat;
                  const oLng = r.originLng ?? oCoords.lng;
                  const dLat = r.destinationLat ?? dCoords.lat;
                  const dLng = r.destinationLng ?? dCoords.lng;
                  const rideDistanceKm =
                    rideMetricsMap[r.id]?.distanceKm ??
                    (Number(r.distanceKm) > 0
                      ? Number(r.distanceKm)
                      : haversineDistanceKm(oLat, oLng, dLat, dLng));
                  const rideGmapsUrl = buildGoogleMapsDirectionsUrl({
                    origin: { lat: oLat, lng: oLng },
                    destination: { lat: dLat, lng: dLng },
                  });

                  return (
                    <div key={r.id} className="py-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-[#14213D]">
                            {r.originCity} to {r.destinationCity}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {new Date(r.departureTime).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}{' '}
                            · {rideDistanceKm} km · {r.availableSeats}/{r.totalSeats} seats open ·{' '}
                            <span className="font-mono font-semibold text-[#14213D]">
                              {formatINR(r.pricePerSeatPaise)}
                            </span>{' '}
                            · Status: <span className="capitalize font-semibold">{r.status}</span>
                          </div>
                          {r.status === 'scheduled' && (
                            <div
                              className={`mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${
                                win.canStart
                                  ? 'bg-emerald-50 border-emerald-200 text-[#0B7A53]'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              {win.canStart
                                ? `Start window open (${win.dateLabel} · 2h buffer active)`
                                : `Starts only on ${win.dateLabel} from ${win.bufferTimeLabel} IST (2 hrs before trip)`}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rideGmapsUrl && (
                            <a
                              href={rideGmapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:border-[#20A66A] text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Navigation className="w-3 h-3 text-[#20A66A]" /> Google Maps
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {r.status === 'scheduled' && (
                            <>
                              <button
                                type="button"
                                disabled={!win.canStart}
                                title={
                                  win.canStart
                                    ? 'Start this trip'
                                    : `Trip starts only on ${win.dateLabel} from ${win.bufferTimeLabel} IST (2-hour buffer)`
                                }
                                onClick={() => handleRideStatus(r.id, 'active')}
                                className="px-3 py-1.5 rounded-lg bg-[#14213D] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Play className="w-3 h-3" /> Start Trip
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRideStatus(r.id, 'cancelled')}
                                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                              >
                                Cancel Ride
                              </button>
                            </>
                          )}
                          {r.status === 'active' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setBroadcastRideId((prev) => (prev === r.id ? null : r.id))
                                }
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                  broadcastRideId === r.id
                                    ? 'bg-blue-600 text-white'
                                    : 'border border-blue-200 text-blue-700 hover:bg-blue-50'
                                }`}
                              >
                                <Navigation className="w-3.5 h-3.5" />
                                {broadcastRideId === r.id ? 'Broadcasting GPS' : 'Share Live GPS'}
                              </button>
                              <button
                                type="button"
                                disabled={triggeringDriverSos}
                                onClick={() => handleDriverSos(r.id)}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" /> SOS
                              </button>
                              <button
                                type="button"
                                onClick={() => openCompleteTripModal(r)}
                                className="px-3 py-1.5 rounded-lg bg-[#20A66A] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRideStatus(r.id, 'cancelled')}
                                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                              >
                                Cancel Ride
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* In-Car Passenger Onboarding & Drop-Off Roster (Active or Completed Trips) */}
                      {(r.status === 'active' || r.status === 'completed') && (
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-bold text-[#14213D]">
                              <Users className="w-4 h-4 text-[#20A66A]" />
                              <span>
                                Passengers &amp; Riders ({paxList.length}) — Pending: {pendingCount} · Onboarded:{' '}
                                {onboardedCount} · Dropped Off: {droppedCount}
                              </span>
                            </div>
                            {paxList.some((p) => p.onboardingStatus !== 'dropped_off') && (
                              <div className="flex flex-wrap items-center gap-2">
                                {r.status === 'active' && (
                                  <button
                                    type="button"
                                    disabled={paxActionBusyRideId === r.id || selectedIds.length === 0}
                                    onClick={() => handlePassengerLifecycleAction(r.id, 'onboard')}
                                    className="px-2.5 py-1 rounded-lg bg-[#14213D] disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    Onboard Selected ({selectedIds.length})
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={paxActionBusyRideId === r.id || selectedIds.length === 0}
                                  onClick={() => handlePassengerLifecycleAction(r.id, 'dropoff')}
                                  className="px-2.5 py-1 rounded-lg bg-[#20A66A] disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                  Drop Off Selected ({selectedIds.length})
                                </button>
                              </div>
                            )}
                          </div>

                          {paxList.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No confirmed passengers on this ride yet.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {paxList.map((pax) => {
                                const isDropped = pax.onboardingStatus === 'dropped_off';
                                const isOnboarded = pax.onboardingStatus === 'onboarded';
                                const isChecked = selectedIds.includes(pax.id);

                                return (
                                  <label
                                    key={pax.id}
                                    className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-white text-xs ${
                                      isDropped
                                        ? 'border-emerald-200 bg-emerald-50/40'
                                        : isOnboarded
                                        ? 'border-blue-200 bg-blue-50/30'
                                        : 'border-slate-200'
                                    } ${!isDropped ? 'cursor-pointer' : ''}`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {!isDropped && (
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() => toggleRidePassengerSelection(r.id, pax.id)}
                                          className="w-4 h-4 rounded border-slate-300 text-[#14213D]"
                                        />
                                      )}
                                      <div className="min-w-0">
                                        <div className="font-bold text-[#14213D] truncate">
                                          {pax.fullName}{' '}
                                          <span className="font-mono text-[11px] text-slate-500 font-normal">
                                            · Seat #{pax.seatNumber}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 truncate">
                                          {pax.pickupStop} → {pax.dropoffStop}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {isDropped ? (
                                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-[#0B7A53] font-semibold text-[11px]">
                                          Dropped Off
                                          {pax.droppedOffAt
                                            ? ` · ${new Date(pax.droppedOffAt).toLocaleTimeString('en-IN', {
                                                hour: '2-digit',
                                                minute: '2-digit',
                                              })}`
                                            : ''}
                                        </span>
                                      ) : isOnboarded ? (
                                        <>
                                          <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-semibold text-[11px]">
                                            In Car
                                          </span>
                                          <button
                                            type="button"
                                            disabled={paxActionBusyRideId === r.id}
                                            onClick={(e) => {
                                              e.preventDefault();
                                              void handlePassengerLifecycleAction(r.id, 'dropoff', [
                                                pax.id,
                                              ]);
                                            }}
                                            className="px-2 py-1 rounded-md bg-[#20A66A] hover:bg-[#188c58] text-white font-semibold text-[11px] cursor-pointer"
                                          >
                                            Drop Off
                                          </button>
                                        </>
                                      ) : (
                                        <>
                                          {r.status === 'active' && (
                                            <button
                                              type="button"
                                              disabled={paxActionBusyRideId === r.id}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                void handlePassengerLifecycleAction(r.id, 'onboard', [
                                                  pax.id,
                                                ]);
                                              }}
                                              className="px-2 py-1 rounded-md bg-[#14213D] hover:bg-[#1e2f54] text-white font-semibold text-[11px] cursor-pointer"
                                            >
                                              Onboard
                                            </button>
                                          )}
                                          {r.status === 'completed' && (
                                            <button
                                              type="button"
                                              disabled={paxActionBusyRideId === r.id}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                void handlePassengerLifecycleAction(r.id, 'dropoff', [
                                                  pax.id,
                                                ]);
                                              }}
                                              className="px-2 py-1 rounded-md bg-[#20A66A] hover:bg-[#188c58] text-white font-semibold text-[11px] cursor-pointer"
                                            >
                                              Drop Off
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {broadcastRideId && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Live GPS telemetry active for Ride #{broadcastRideId.slice(0, 8)}
                  {lastGpsPing ? ` · Last ping: ${lastGpsPing}` : ' · Acquiring GPS...'}
                </span>
                <button
                  type="button"
                  onClick={() => setBroadcastRideId(null)}
                  className="font-semibold underline cursor-pointer"
                >
                  Stop GPS Broadcast
                </button>
              </div>
            )}
          </div>

          {/* Recurring Ride Series Management */}
          {recurringSeries.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Repeat className="w-4 h-4 text-[#20A66A]" />
                <span>Recurring Ride Schedules ({recurringSeries.length})</span>
              </h2>
              <div className="divide-y divide-slate-100">
                {recurringSeries.map((ser) => (
                  <div key={ser.recurrenceGroupId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-[#14213D]">
                        {ser.originCity} → {ser.destinationCity} ({ser.recurrenceRule})
                      </div>
                      <div className="text-slate-500 tabular-nums">
                        {ser.scheduledCount} of {ser.totalCount} departures scheduled · Next:{' '}
                        {new Date(ser.nextDeparture).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>
                    </div>
                    {ser.scheduledCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleCancelRecurringSeries(ser.recurrenceGroupId)}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Cancel Remaining Series
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: DOCUMENTS VERIFICATION & PASSENGER REVIEWS */}
      {activeTab === 'documents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-6">
            <form
              onSubmit={handleSubmitDocument}
              className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
            >
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#20A66A]" />
                  <span>Submit Driving Licence &amp; Vehicle RC / Insurance / PUC</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Verified badges only unlock after our Trust &amp; Safety team approves your submitted documents.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Document Type</label>
                  <select
                    value={docType}
                    onChange={(e) =>
                      setDocType(e.target.value as 'driving_license' | 'rc_book' | 'insurance' | 'puc')
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                  >
                    <option value="driving_license">Driving Licence (DL)</option>
                    <option value="rc_book">Vehicle RC Book</option>
                    <option value="insurance">Motor Insurance Policy</option>
                    <option value="puc">Pollution Under Control (PUC)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Document / Policy Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder="e.g. TS09-2020-0012345"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Document Scan URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={docUrl}
                    onChange={(e) => setDocUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Vehicle Photo URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={vehiclePhotoUrl}
                    onChange={(e) => setVehiclePhotoUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submittingDoc}
                className="px-5 py-2.5 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {submittingDoc ? 'Submitting...' : 'Submit for Admin Verification'}
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#14213D]">Submitted Documents ({driverDocs.length})</h3>
              {driverDocs.length === 0 ? (
                <p className="text-xs text-slate-500">No verification documents submitted yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {driverDocs.map((doc) => (
                    <div key={doc.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-[#14213D] uppercase">
                          {doc.docType.replace('_', ' ')} · <span className="font-mono">{doc.docNumber}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Submitted {new Date(doc.createdAt).toLocaleDateString('en-IN')}
                          {doc.docUrl && (
                            <>
                              {' '}
                              ·{' '}
                              <a
                                href={doc.docUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline text-blue-600"
                              >
                                View Link
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                      <span
                        className={`font-semibold capitalize ${
                          doc.verificationStatus === 'verified'
                            ? 'text-[#20A66A]'
                            : doc.verificationStatus === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {doc.verificationStatus}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <Star className="w-4 h-4 text-[#FFB703]" />
              <span>Passenger Ratings &amp; Reviews ({driverReviews.length})</span>
            </h3>
            {driverReviews.length === 0 ? (
              <p className="text-xs text-slate-500">
                Completed trip ratings from your passengers will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {driverReviews.map((rev) => (
                  <div key={rev.id} className="py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#14213D]">{rev.reviewerName}</span>
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-700">
                        <Star className="w-3 h-3 fill-[#FFB703] text-[#FFB703]" />
                        {rev.rating.toFixed(1)}
                      </span>
                    </div>
                    {rev.comment && <p className="text-slate-600">{rev.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Commission Settlement Checkout Modal */}
      {cashfreeCommInit && (
        <CashfreeCheckoutModal
          initData={cashfreeCommInit}
          title="Settle Pending Platform Commission"
          subtitle={`Covers ${cashfreeCommInit.rideCount || unpaidCount} unpaid completed ride(s)`}
          onSuccess={async ({ cashfreeDetails }) => {
            setCashfreeCommInit(null);
            showToast(
              `Commission settled via ${gwName} (Payment ${cashfreeDetails.txnId}). Driver account active!`,
              'success'
            );
            await Promise.all([loadDashboard(), refreshProfile()]);
          }}
          onClose={(reason, failureInfo) => {
            setCashfreeCommInit(null);
            if (reason === 'failed' && failureInfo) {
              showToast(
                'Payment Failed: commission payment was not completed within 30 seconds. Your balance remains pending and ready to pay.',
                'error'
              );
            }
          }}
        />
      )}

      {/* Digital Settlement Receipt Preview Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">{gwName} Settlement Receipt</h3>
                <p className="text-xs font-mono text-slate-500">
                  Ref: {receiptPreview.utrNumber} · {formatINR(receiptPreview.amountPaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={receiptPreview.screenshotDataUrl}
              alt={`${gwName} receipt ${receiptPreview.utrNumber}`}
              className="w-full rounded-xl border border-slate-200"
            />
            {receiptPreview.adminNotes && (
              <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">{receiptPreview.adminNotes}</p>
            )}
          </div>
        </div>
      )}

      {/* Complete Trip & Select Passenger Names to Drop Off Modal */}
      {completeTripModalRide && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">
                  Complete Trip &amp; Drop Off Passengers
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {completeTripModalRide.originCity} → {completeTripModalRide.destinationCity} · Select the passenger / rider names being dropped off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompleteTripModalRide(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(completeTripModalRide.passengers || [])
                .filter((p) => p.onboardingStatus !== 'dropped_off')
                .map((pax) => {
                  const checked = completeDropoffSelectedIds.includes(pax.id);
                  return (
                    <label
                      key={pax.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 hover:border-[#20A66A] cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCompleteDropoffSelectedIds((prev) =>
                              prev.includes(pax.id)
                                ? prev.filter((id) => id !== pax.id)
                                : [...prev, pax.id]
                            )
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#20A66A]"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-[#14213D] truncate">
                            {pax.fullName} (Seat #{pax.seatNumber})
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {pax.pickupStop} → {pax.dropoffStop}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[11px] shrink-0 ${
                          pax.onboardingStatus === 'onboarded'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {pax.onboardingStatus === 'onboarded' ? 'In Car' : 'Pending'}
                      </span>
                    </label>
                  );
                })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCompleteTripModalRide(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={completingRideBusy}
                onClick={async () => {
                  setCompletingRideBusy(true);
                  const ok = await handleRideStatus(
                    completeTripModalRide.id,
                    'completed',
                    completeDropoffSelectedIds
                  );
                  setCompletingRideBusy(false);
                  if (ok) {
                    setCompleteTripModalRide(null);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#188c58] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {completingRideBusy
                  ? 'Completing...'
                  : `Complete Trip & Drop Off (${completeDropoffSelectedIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
