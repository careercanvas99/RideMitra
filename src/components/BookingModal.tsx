import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppPage, PaytmDetails, RideListing } from '../types/ridemitra';
import { calculateTripCommission, CommissionType, formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';
import { PaytmCheckoutModal, PaytmInitPayload } from './PaytmCheckoutModal';

interface BookingModalProps {
  ride: RideListing;
  onClose: () => void;
  onSuccess: () => void;
  onNavigate?: (page: AppPage) => void;
}

export function BookingModal({ ride, onClose, onSuccess, onNavigate }: BookingModalProps) {
  const {
    profile,
    authFetch,
    signInWithGoogle,
    authDomainError,
    clearAuthDomainError,
    showToast,
  } = useAuth();
  const [seatsBooked, setSeatsBooked] = useState(1);
  const [pickupStop, setPickupStop] = useState(ride.originCity);
  const [dropoffStop, setDropoffStop] = useState(ride.destinationCity);
  const [passengerName, setPassengerName] = useState(profile?.fullName || '');
  const [step, setStep] = useState<'review' | 'done'>('review');
  const [submitting, setSubmitting] = useState(false);
  const [paytmInit, setPaytmInit] = useState<PaytmInitPayload | null>(null);
  const [bookedSummary, setBookedSummary] = useState<{
    bookingId: string;
    bookingStatus: string;
    paymentStatus: string;
    totalPayablePaise: number;
    paytmDetails: PaytmDetails;
  } | null>(null);

  const pickupOptions = [ride.originCity, ...ride.stops.map((s) => s.city)];
  const dropoffOptions = [...ride.stops.map((s) => s.city), ride.destinationCity];

  const preview = useMemo(() => {
    const subtotalPaise = ride.pricePerSeatPaise * seatsBooked;
    if (ride.pricingPreview) {
      const ruleType = (ride.commissionOverrideType ||
        ride.pricingPreview.commissionType) as CommissionType;
      return calculateTripCommission(subtotalPaise, {
        commissionType: ruleType,
        fixedAmountPaise:
          ruleType === 'fixed'
            ? ride.commissionOverrideValue ?? ride.pricingPreview.adminCommissionPaise
            : 0,
        percentageBps:
          ruleType === 'percentage'
            ? ride.commissionOverrideValue ?? Math.round(ride.pricingPreview.effectivePercent * 100)
            : 0,
        minCommissionPaise: 0,
        maxCommissionPaise: 0,
      });
    }
    return calculateTripCommission(subtotalPaise);
  }, [ride, seatsBooked]);

  const handleCopyHostname = async () => {
    if (!authDomainError?.hostname) return;
    try {
      await navigator.clipboard.writeText(authDomainError.hostname);
      showToast(`Copied domain: ${authDomainError.hostname}`, 'success');
    } catch {
      showToast(`Domain: ${authDomainError.hostname}`, 'info');
    }
  };

  const handleInitiatePaytmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      await signInWithGoogle();
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/payments/paytm/initiate', {
        method: 'POST',
        body: JSON.stringify({
          purpose: 'booking',
          rideId: ride.id,
          seatsBooked,
          pickupStop,
          dropoffStop,
          passengers: Array.from({ length: seatsBooked }).map((_, i) => ({
            fullName: i === 0 ? passengerName || profile.fullName : `Co-traveller ${i + 1}`,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not initiate Paytm PG payment.', 'error');
        return;
      }

      setPaytmInit({
        purpose: 'booking',
        bookingId: data.bookingId,
        rideId: data.rideId,
        orderId: data.orderId,
        txnToken: data.txnToken,
        mid: data.mid,
        env: data.env,
        host: data.host,
        mode: data.mode,
        amountPaise: data.amountPaise,
        amountInr: data.amountInr,
      });
    } catch {
      showToast('Network error while connecting to Paytm PG.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (paytmInit) {
    return (
      <PaytmCheckoutModal
        initData={paytmInit}
        title={`${ride.originCity} to ${ride.destinationCity}`}
        subtitle={`${seatsBooked} seat(s) · Driver: ${ride.driver.fullName}`}
        onSuccess={({ paytmDetails, booking }) => {
          setPaytmInit(null);
          setBookedSummary({
            bookingId: booking?.id || paytmInit.bookingId || '',
            bookingStatus: booking?.bookingStatus || (ride.instantBook ? 'confirmed' : 'requested'),
            paymentStatus: booking?.paymentStatus || 'paytm_paid',
            totalPayablePaise: booking?.totalPayablePaise ?? paytmInit.amountPaise,
            paytmDetails,
          });
          setStep('done');
          showToast(
            ride.instantBook
              ? 'Paytm payment verified & seat confirmed!'
              : 'Paytm payment verified & booking request sent!',
            'success'
          );
          onSuccess();
        }}
        onClose={() => {
          setPaytmInit(null);
          onSuccess();
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#14213D]">
              {ride.originCity} to {ride.destinationCity}
            </h2>
            <p className="text-xs text-slate-500">
              {new Date(ride.departureTime).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}{' '}
              · {ride.driver.fullName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'review' && (
          <form onSubmit={handleInitiatePaytmBooking} className="p-6 space-y-5">
            {authDomainError && !profile && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
                <div className="flex items-start gap-2 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>Google Sign-In Domain Authorization Needed</span>
                </div>
                <p className="text-amber-900">
                  Add <span className="font-mono font-semibold">{authDomainError.hostname}</span> in
                  Firebase Console ({authDomainError.projectId}) → Authentication → Settings →
                  Authorized domains, or sign in directly with Email &amp; Password below.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopyHostname}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> Copy Domain
                  </button>
                  <button
                    type="button"
                    onClick={clearAuthDomainError}
                    className="px-2.5 py-1 rounded-lg text-amber-800 underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Seats to Book
                </label>
                <select
                  value={seatsBooked}
                  onChange={(e) => setSeatsBooked(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#172033]"
                >
                  {Array.from({ length: ride.availableSeats }).map((_, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {idx + 1} {idx === 0 ? 'Seat' : 'Seats'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Primary Passenger Name
                </label>
                <input
                  type="text"
                  required
                  value={passengerName}
                  onChange={(e) => setPassengerName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm text-[#172033]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Pickup Hub
                </label>
                <select
                  value={pickupStop}
                  onChange={(e) => setPickupStop(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm text-[#172033]"
                >
                  {pickupOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Drop-off Hub
                </label>
                <select
                  value={dropoffStop}
                  onChange={(e) => setDropoffStop(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm text-[#172033]"
                >
                  {dropoffOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Transparent INR Pricing Breakdown */}
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>
                  Seat Fare ({seatsBooked} × {formatINR(ride.pricePerSeatPaise)})
                </span>
                <span className="font-mono tabular-nums font-medium text-[#172033]">
                  {formatINR(preview.commissionableAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500 text-xs">
                <span>Platform Commission (10%)</span>
                <span className="font-mono tabular-nums">
                  {formatINR(preview.adminCommissionPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500 text-xs">
                <span>Driver Net Earnings (90%)</span>
                <span className="font-mono tabular-nums">
                  {formatINR(preview.driverNetPaise)}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-[#14213D] text-base">
                <span>Payable via Paytm PG</span>
                <span className="font-mono tabular-nums text-[#20A66A]">
                  {formatINR(preview.commissionableAmountPaise)}
                </span>
              </div>
            </div>

            {/* Paytm Payment Gateway Only Box */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#002E6E]">
                  <CreditCard className="w-4 h-4 text-[#00BAF2]" />
                  <span>Paytm Payment Gateway (Exclusive)</span>
                </div>
                <span className="text-[11px] font-semibold text-[#20A66A]">UPI · Wallet · Cards · NetBanking</span>
              </div>
              <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                <span>
                  All bookings are paid online through Paytm PG and recorded tripwise with Order ID, Txn ID &amp; Bank UTR.
                </span>
              </p>
            </div>

            {!profile ? (
              <div className="space-y-2.5">
                {onNavigate && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('login');
                      }}
                      className="h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-xs cursor-pointer"
                    >
                      Sign In with Password
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('register');
                      }}
                      className="h-11 rounded-xl border border-slate-200 hover:bg-slate-50 text-[#14213D] font-semibold text-xs cursor-pointer"
                    >
                      Create Account
                    </button>
                  </div>
                )}
                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white font-semibold text-xs cursor-pointer"
                >
                  Continue with Google to Pay via Paytm PG
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-[#002E6E] hover:bg-[#002354] text-white font-bold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Initiating Paytm PG Order...'
                  : `Pay ${formatINR(preview.commissionableAmountPaise)} via Paytm PG`}
              </button>
            )}
          </form>
        )}

        {step === 'done' && bookedSummary && (
          <div className="p-6 space-y-4">
            <div className="text-center space-y-2">
              <CheckCircle2 className="w-12 h-12 text-[#20A66A] mx-auto" />
              <h3 className="text-lg font-bold text-[#14213D]">
                {bookedSummary.bookingStatus === 'confirmed'
                  ? 'Seat Confirmed · Paytm PG Paid'
                  : 'Booking Request Sent · Paytm PG Paid'}
              </h3>
              <p className="text-xs text-slate-600">
                {seatsBooked} seat(s) reserved on {ride.originCity} to {ride.destinationCity} with{' '}
                {ride.driver.fullName}.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] divide-y divide-slate-200 text-xs">
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Amount Paid</span>
                <span className="font-mono font-bold text-[#20A66A]">
                  {formatINR(bookedSummary.totalPayablePaise)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Paytm Order ID</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.paytmDetails.orderId}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Paytm Txn ID</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.paytmDetails.txnId}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Bank Txn / UTR</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.paytmDetails.bankTxnId || '—'}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Payment Mode / Gateway</span>
                <span className="font-semibold text-[#14213D]">
                  {bookedSummary.paytmDetails.paymentMode} ({bookedSummary.paytmDetails.gatewayName})
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Status</span>
                <span className="font-semibold text-[#20A66A]">
                  {bookedSummary.paytmDetails.respCode} · {bookedSummary.paytmDetails.respMsg}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

