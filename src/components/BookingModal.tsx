import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppPage, PayuDetails, RideListing } from '../types/ridemitra';
import { calculateTripCommission, CommissionType, formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';
import { PayUCheckoutModal, PayUInitPayload } from './PaytmCheckoutModal';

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
    showToast,
  } = useAuth();
  const [seatsBooked, setSeatsBooked] = useState(1);
  const [pickupStop, setPickupStop] = useState(ride.originCity);
  const [dropoffStop, setDropoffStop] = useState(ride.destinationCity);
  const [passengerName, setPassengerName] = useState(profile?.fullName || '');
  const [step, setStep] = useState<'review' | 'done'>('review');
  const [submitting, setSubmitting] = useState(false);
  const [payuInit, setPayuInit] = useState<PayUInitPayload | null>(null);
  const [bookedSummary, setBookedSummary] = useState<{
    bookingId: string;
    bookingStatus: string;
    paymentStatus: string;
    totalPayablePaise: number;
    payuDetails: PayuDetails;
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

  const handleInitiatePayuBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      onClose();
      onNavigate?.('login');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/payments/payu/initiate', {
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
        showToast(data.error || 'Could not initiate PayU PG payment.', 'error');
        return;
      }

      setPayuInit({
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
        paymentUrl: data.paymentUrl,
        oauthVerified: data.oauthVerified,
      });
    } catch {
      showToast('Network error while connecting to PayU PG.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (payuInit) {
    return (
      <PayUCheckoutModal
        initData={payuInit}
        title={`${ride.originCity} to ${ride.destinationCity}`}
        subtitle={`${seatsBooked} seat(s) · Driver: ${ride.driver.fullName}`}
        onSuccess={({ payuDetails, booking }) => {
          setPayuInit(null);
          setBookedSummary({
            bookingId: booking?.id || payuInit.bookingId || '',
            bookingStatus: booking?.bookingStatus || (ride.instantBook ? 'confirmed' : 'requested'),
            paymentStatus: booking?.paymentStatus || 'payu_paid',
            totalPayablePaise: booking?.totalPayablePaise ?? payuInit.amountPaise,
            payuDetails,
          });
          setStep('done');
          showToast(
            ride.instantBook
              ? 'PayU payment verified & seat confirmed!'
              : 'PayU payment verified & booking request sent!',
            'success'
          );
          onSuccess();
        }}
        onClose={() => {
          setPayuInit(null);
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
          <form onSubmit={handleInitiatePayuBooking} className="p-6 space-y-5">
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
                <span>Payable via PayU PG</span>
                <span className="font-mono tabular-nums text-[#20A66A]">
                  {formatINR(preview.commissionableAmountPaise)}
                </span>
              </div>
            </div>

            {/* PayU Payment Gateway Only Box */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[#14213D]">
                  <CreditCard className="w-4 h-4 text-[#20A66A]" />
                  <span>PayU Payment Gateway</span>
                </div>
                <span className="text-[11px] font-semibold text-[#20A66A]">UPI · Wallet · Cards · NetBanking</span>
              </div>
              <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                <span>
                  All bookings are paid online through PayU PG and recorded tripwise with Order ID, Txn ID &amp; Bank UTR.
                </span>
              </p>
            </div>

            {!profile ? (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 text-center">
                  Sign in with your verified email account to complete your booking via PayU PG.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate?.('login');
                  }}
                  className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white font-semibold text-xs cursor-pointer"
                >
                  Sign In with Email
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white font-bold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Initiating PayU PG Order...'
                  : `Pay ${formatINR(preview.commissionableAmountPaise)} via PayU PG`}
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
                  ? 'Seat Confirmed · PayU PG Paid'
                  : 'Booking Request Sent · PayU PG Paid'}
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
                <span className="text-slate-500">PayU Order ID</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.payuDetails.orderId}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">PayU Txn ID</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.payuDetails.txnId}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Bank Txn / UTR</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {bookedSummary.payuDetails.bankTxnId || '—'}
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Payment Mode / Gateway</span>
                <span className="font-semibold text-[#14213D]">
                  {bookedSummary.payuDetails.paymentMode} ({bookedSummary.payuDetails.gatewayName})
                </span>
              </div>
              <div className="px-3.5 py-2 flex justify-between">
                <span className="text-slate-500">Status</span>
                <span className="font-semibold text-[#20A66A]">
                  {bookedSummary.payuDetails.respCode} · {bookedSummary.payuDetails.respMsg}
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
