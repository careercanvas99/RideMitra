import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, ShieldCheck, Smartphone, X } from 'lucide-react';
import { RideListing } from '../types/ridemitra';
import { calculateTripCommission, CommissionType, formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';

interface BookingModalProps {
  ride: RideListing;
  onClose: () => void;
  onSuccess: () => void;
}

export function BookingModal({ ride, onClose, onSuccess }: BookingModalProps) {
  const { profile, authFetch, signInWithGoogle, showToast } = useAuth();
  const [seatsBooked, setSeatsBooked] = useState(1);
  const [pickupStop, setPickupStop] = useState(ride.originCity);
  const [dropoffStop, setDropoffStop] = useState(ride.destinationCity);
  const [passengerName, setPassengerName] = useState(profile?.fullName || '');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi'>('cash');
  const [step, setStep] = useState<'review' | 'done'>('review');
  const [submitting, setSubmitting] = useState(false);
  const [bookedSummary, setBookedSummary] = useState<{
    bookingId: string;
    bookingStatus: string;
    paymentStatus: string;
    paymentRef: string;
    totalPayablePaise: number;
  } | null>(null);

  const pickupOptions = [ride.originCity, ...ride.stops.map((s) => s.city)];
  const dropoffOptions = [...ride.stops.map((s) => s.city), ride.destinationCity];

  const preview = useMemo(() => {
    const subtotalPaise = ride.pricePerSeatPaise * seatsBooked;
    if (ride.pricingPreview) {
      const ruleType = (ride.commissionOverrideType || ride.pricingPreview.commissionType) as CommissionType;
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

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      await signInWithGoogle();
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          rideId: ride.id,
          seatsBooked,
          pickupStop,
          dropoffStop,
          paymentMethod,
          passengers: Array.from({ length: seatsBooked }).map((_, i) => ({
            fullName: i === 0 ? passengerName || profile.fullName : `Co-traveller ${i + 1}`,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not complete booking.', 'error');
        return;
      }

      setBookedSummary({
        bookingId: data.booking.id,
        bookingStatus: data.booking.bookingStatus,
        paymentStatus: data.booking.paymentStatus,
        paymentRef: data.payment?.paymentRef || '',
        totalPayablePaise: data.booking.totalPayablePaise,
      });
      setStep('done');
      showToast(
        ride.instantBook
          ? 'Seat confirmed! Pay driver directly on trip pickup.'
          : 'Booking request sent to driver!',
        'success'
      );
      onSuccess();
    } catch {
      showToast('Network error while reserving seats.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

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
          <form onSubmit={handleConfirmBooking} className="p-6 space-y-5">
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
                  Seat Contribution ({seatsBooked} × {formatINR(ride.pricePerSeatPaise)})
                </span>
                <span className="font-mono tabular-nums font-medium text-[#172033]">
                  {formatINR(preview.commissionableAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500 text-xs">
                <span>Platform Fee (10%, settled by driver after ride)</span>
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
                <span>Pay Directly to Driver</span>
                <span className="font-mono tabular-nums text-[#20A66A]">
                  {formatINR(preview.commissionableAmountPaise)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-2">
                Select Payment Option (Zero Gateway Fees)
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: 'cash', label: 'Cash to Driver (Primary)', icon: Banknote },
                  { id: 'upi', label: 'Direct UPI to Driver', icon: Smartphone },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id as 'cash' | 'upi')}
                      className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        paymentMethod === m.id
                          ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D]'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#20A66A]" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-2 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                <span>
                  {paymentMethod === 'cash'
                    ? 'Pay the full fare directly in cash to the driver on your journey. No online convenience fee.'
                    : 'Scan or transfer directly to your driver’s UPI app at pickup. No extra charges.'}
                </span>
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {!profile
                ? 'Sign in with Google to Reserve'
                : submitting
                ? 'Confirming Reservation...'
                : ride.instantBook
                ? `Confirm Seat (${paymentMethod === 'cash' ? 'Cash' : 'Direct UPI'} · ${formatINR(
                    preview.commissionableAmountPaise
                  )})`
                : `Send Request (${paymentMethod === 'cash' ? 'Cash' : 'Direct UPI'} · ${formatINR(
                    preview.commissionableAmountPaise
                  )})`}
            </button>
          </form>
        )}

        {step === 'done' && bookedSummary && (
          <div className="p-6 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-[#20A66A] mx-auto" />
            <div>
              <h3 className="text-lg font-bold text-[#14213D]">
                {bookedSummary.bookingStatus === 'confirmed'
                  ? 'Seat Confirmed'
                  : 'Booking Request Sent'}
              </h3>
              <p className="text-sm text-slate-600 mt-1">
                {seatsBooked} seat(s) reserved on {ride.originCity} to {ride.destinationCity}.
                Pay <span className="font-mono font-bold text-[#14213D]">{formatINR(bookedSummary.totalPayablePaise)}</span> directly to{' '}
                {ride.driver.fullName} via {paymentMethod === 'cash' ? 'Cash' : 'Direct UPI'}.
              </p>
              {bookedSummary.paymentRef && (
                <p className="text-xs font-mono text-slate-500 mt-2">
                  Booking Ref: {bookedSummary.paymentRef}
                </p>
              )}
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
