import React, { useState } from 'react';
import { Calendar, Car, CheckCircle2, CreditCard, Receipt, Search, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../lib/commission';
import { TripwisePaymentEntry, TripwisePaymentGroup, TripwisePaymentsResponse } from '../types/ridemitra';
import { CashfreeReceiptModal } from './CashfreeCheckoutModal';

interface TripwisePaymentsViewProps {
  role: 'passenger' | 'driver' | 'admin';
  data: TripwisePaymentsResponse | null;
  loading?: boolean;
  searchValue: string;
  onSearchChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  onPayPendingBooking?: (bookingId: string) => void;
}

export function formatCashfreeStatusLabel(
  status: string,
  gatewayName = 'Online Payment'
): string {
  switch (status) {
    case 'cashfree_paid':
    case 'successful':
      return 'Payment Successful';
    case 'pending_trip_start':
    case 'pending':
      return 'Pay After Trip Completion';
    case 'cashfree_pending':
    case 'processing':
      return `${gatewayName} Processing`;
    case 'failed':
      return 'Payment Failed';
    case 'refunded':
      return 'Refunded';
    case 'cancelled':
      return 'Cancelled';
    case 'cash_collected':
      return 'Cash Collected';
    case 'upi_paid':
      return 'UPI Paid';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function TripwisePaymentsView({
  role,
  data,
  loading,
  searchValue,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onPayPendingBooking,
}: TripwisePaymentsViewProps) {
  const { systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [inspectReceipt, setInspectReceipt] = useState<{
    trip: TripwisePaymentGroup;
    entry: TripwisePaymentEntry;
  } | null>(null);

  const trips = data?.trips || [];
  const summary = data?.summary || {
    totalTrips: 0,
    totalTransactions: 0,
    paidTransactions: 0,
    totalPaidPaise: 0,
    totalDriverNetPaise: 0,
    totalCommissionPaise: 0,
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Trips with Payments</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
            {summary.totalTrips}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {summary.paidTransactions} of {summary.totalTransactions} online txn(s) paid
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Total Paid via {gwName}</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A] mt-1">
            {formatINR(summary.totalPaidPaise)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Verified {gwName} transactions</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">
            {role === 'passenger' ? 'Gateway Method' : 'Driver Bank Payout (90%)'}
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
            {role === 'passenger' ? gwName : formatINR(summary.totalDriverNetPaise)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {role === 'passenger' ? 'Pay full fare after trip completion' : 'Released after trip completion / EOD'}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Platform Commission (10%/person)</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#14213D] mt-1">
            {formatINR(summary.totalCommissionPaise)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">10% per-person bill split</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#20A66A]" />
          <h2 className="text-sm font-bold text-[#14213D]">
            Tripwise {gwName} Records ({trips.length} trip{trips.length === 1 ? '' : 's'})
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search city, Order ID, Payment ID, UTR..."
              className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 text-xs w-60"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
          >
            <option value="all">All Payment Statuses</option>
            <option value="cashfree_paid">Payment Successful</option>
            <option value="pending_trip_start">Pay After Trip Completion</option>
            <option value="pending">{gwName} Pending</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      </div>

      {/* Tripwise List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          Loading tripwise {gwName} records...
        </div>
      ) : trips.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-[#14213D]">No tripwise payments found</p>
          <p className="text-xs text-slate-500">
            Completed and pending {gwName} transactions appear here grouped by trip.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {trips.map((trip) => (
            <div
              key={trip.rideId}
              className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
            >
              {/* Trip Header */}
              <div className="bg-[#F8FAFC] border-b border-slate-200 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-[#14213D]">
                      {trip.originCity} → {trip.destinationCity}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      #{trip.rideId.slice(0, 8)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold capitalize ${
                        trip.rideStatus === 'completed'
                          ? 'text-[#20A66A]'
                          : trip.rideStatus === 'cancelled'
                          ? 'text-red-700'
                          : 'text-[#14213D]'
                      }`}
                    >
                      · {trip.rideStatus}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#20A66A]" />
                      {new Date(trip.departureTime).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Car className="w-3.5 h-3.5 text-[#14213D]" />
                      {trip.driverName} · {trip.vehicleModel} ({trip.registrationNumber})
                    </span>
                  </div>
                </div>

                {/* Trip Totals Summary */}
                <div className="flex flex-wrap items-center gap-4 text-xs bg-white border border-slate-200 rounded-xl px-4 py-2.5">
                  <div>
                    <div className="text-[10px] text-slate-500">Trip Total Paid</div>
                    <div className="font-mono tabular-nums font-extrabold text-[#20A66A] text-sm">
                      {formatINR(trip.totalPaidPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Driver Share (90%)</div>
                    <div className="font-mono tabular-nums font-bold text-[#14213D]">
                      {formatINR(trip.totalDriverNetPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Platform Fee (10%)</div>
                    <div className="font-mono tabular-nums font-bold text-[#14213D]">
                      {formatINR(trip.totalCommissionPaise)}
                    </div>
                  </div>
                  {role !== 'passenger' && trip.rideStatus === 'completed' && (
                    <div>
                      <div className="text-[10px] text-slate-500">Commission Settled</div>
                      <div className="font-mono tabular-nums font-semibold">
                        <span className="text-[#20A66A]">{formatINR(trip.commissionPaidPaise)}</span>
                        {trip.commissionPendingPaise > 0 && (
                          <span className="text-amber-700">
                            {' '}
                            / {formatINR(trip.commissionPendingPaise)} due
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Recorded Cashfree Transactions for this Trip */}
              <div className="p-4 sm:px-5 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Passenger &amp; Seats</th>
                      <th className="py-2 pr-4">Order ID / Payment ID</th>
                      <th className="py-2 pr-4">Bank Ref / UTR</th>
                      <th className="py-2 pr-4">Mode &amp; Gateway</th>
                      <th className="py-2 pr-4 text-right">Amount Paid</th>
                      <th className="py-2 pr-4">Payment Status</th>
                      <th className="py-2 pr-4">Recorded At</th>
                      <th className="py-2 text-right">Receipt / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trip.payments.map((p) => {
                      const details = p.cashfreeDetails;
                      const isPaid = p.paymentStatus === 'cashfree_paid';
                      const isPending =
                        p.paymentStatus === 'cashfree_pending' ||
                        p.paymentStatus === 'pending_trip_start' ||
                        p.paymentStatus === 'pending' ||
                        p.paymentStatus === 'processing' ||
                        p.paymentStatus === 'failed';
                      const canPayNow =
                        isPending &&
                        ['confirmed', 'completed'].includes(p.bookingStatus) &&
                        trip.rideStatus === 'completed';
                      return (
                        <tr key={p.bookingId}>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#14213D]">{p.passengerName}</div>
                            <div className="text-[11px] text-slate-500">
                              {p.seatsBooked} seat(s) · {p.pickupStop} → {p.dropoffStop}
                            </div>
                          </td>
                          <td className="py-3 pr-4 font-mono">
                            <div className="font-semibold text-[#14213D]">
                              {details?.orderId || '—'}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {details?.txnId ||
                                (trip.rideStatus === 'completed'
                                  ? `Ready for ${gwName}`
                                  : 'Awaiting Trip Completion')}
                            </div>
                          </td>
                          <td className="py-3 pr-4 font-mono text-[#14213D]">
                            {details?.bankTxnId || '—'}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#14213D]">
                              {details?.paymentMode && !/^cashfree/i.test(details.paymentMode)
                                ? details.paymentMode
                                : gwName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {details?.gatewayName && !/^cashfree/i.test(details.gatewayName)
                                ? details.gatewayName
                                : gwName}
                              {p.verifiedServerSide ? ' · Verified' : ''}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums font-bold text-[#14213D]">
                            {formatINR(p.amountPaise)}
                          </td>
                          <td className="py-3 pr-4">
                            <div
                              className={`font-semibold inline-flex items-center gap-1 ${
                                isPaid
                                  ? 'text-[#20A66A]'
                                  : isPending
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {isPaid && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                              <span>{formatCashfreeStatusLabel(p.paymentStatus, gwName)}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 capitalize">
                              Booking: {p.bookingStatus}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-slate-500 tabular-nums whitespace-nowrap">
                            {new Date(details?.txnDate || p.createdAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                            {canPayNow && onPayPendingBooking && (
                              <button
                                type="button"
                                onClick={() => onPayPendingBooking(p.bookingId)}
                                className="px-3 py-1 rounded-lg bg-[#20A66A] hover:bg-[#198e59] text-white font-bold cursor-pointer"
                              >
                                PAY NOW
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInspectReceipt({ trip, entry: p })}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3 h-3 text-[#20A66A]" />
                              Receipt
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {inspectReceipt && (
        <CashfreeReceiptModal
          bookingId={inspectReceipt.entry.bookingId}
          routeLabel={`${inspectReceipt.trip.originCity} → ${inspectReceipt.trip.destinationCity}`}
          pickupStop={inspectReceipt.entry.pickupStop}
          dropoffStop={inspectReceipt.entry.dropoffStop}
          driverName={inspectReceipt.trip.driverName}
          vehicleDetails={`${inspectReceipt.trip.vehicleModel} (${inspectReceipt.trip.registrationNumber})`}
          passengerName={inspectReceipt.entry.passengerName}
          amountPaise={inspectReceipt.entry.amountPaise}
          driverNetPaise={inspectReceipt.entry.driverNetPaise}
          adminCommissionPaise={inspectReceipt.entry.adminCommissionPaise}
          paymentStatus={inspectReceipt.entry.paymentStatus}
          cashfreeDetails={inspectReceipt.entry.cashfreeDetails}
          onClose={() => setInspectReceipt(null)}
        />
      )}
    </div>
  );
}
