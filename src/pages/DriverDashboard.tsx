import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  IndianRupee,
  Play,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DRIVER_RESTRICTION_MESSAGE,
  DRIVER_VERIFICATION_MESSAGE,
  DRIVER_WARNING_MESSAGE,
  formatINR,
} from '../lib/commission';
import { AppPage, DriverAccountStatus } from '../types/ridemitra';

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
    departureTime: string;
    availableSeats: number;
    totalSeats: number;
    pricePerSeatPaise: number;
    status: string;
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
    };
  }>;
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
  platformPaymentSettings: {
    upiId: string;
    accountHolderName: string;
    bankName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    paymentInstructions: string;
    qrCodeDataUrl: string;
    dynamicQrDataUrl: string;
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

function formatPassengerPaymentStatus(status: string, method?: string): string {
  if (status === 'cash_collected') return 'Cash Collected';
  if (status === 'cash_pending') return 'Cash Pending';
  if (status === 'upi_paid') return 'Direct UPI Paid';
  if (status === 'upi_pending') return 'Direct UPI Pending';
  if (method === 'cash') return 'Cash';
  return status;
}

export function DriverDashboard({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const { profile, authFetch, refreshProfile, showToast } = useAuth();
  const [data, setData] = useState<DriverDashboardData | null>(null);
  const [walletData, setWalletData] = useState<DriverWalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'rides' | 'wallet'>('wallet');
  const [walletStatusFilter, setWalletStatusFilter] = useState<'all' | 'pending' | 'payment_verification' | 'paid' | 'reversed'>('all');

  // Pay Pending Commission Modal / Inline Flow state
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [utrNumber, setUtrNumber] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [submittingProof, setSubmittingProof] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [dashRes, walletRes] = await Promise.all([
        authFetch('/api/driver/dashboard'),
        authFetch('/api/driver/wallet'),
      ]);
      if (dashRes.ok) {
        const dashJson: DriverDashboardData = await dashRes.json();
        setData(dashJson);
      }
      if (walletRes.ok) {
        setWalletData(await walletRes.json());
      } else {
        setWalletData(null);
      }
    } catch (err) {
      console.error('Failed to load driver dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, [authFetch, profile]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Sign In Required</h1>
          <p className="text-sm text-slate-600">
            Sign in to manage your published rides, booking requests, and 10% Commission Wallet.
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

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading Driver Hub & Commission Wallet...
        </div>
      </div>
    );
  }

  if (!data?.registered) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Not Registered as a Driver Yet</h1>
          <p className="text-sm text-slate-600">
            Complete a quick driver & vehicle verification on your existing RideMitra account to start offering seats.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('offer')}
            className="px-6 py-2.5 rounded-xl bg-[#20A66A] text-white text-sm font-semibold cursor-pointer"
          >
            Complete Driver Registration
          </button>
        </div>
      </div>
    );
  }

  const wallet = walletData?.wallet;
  const accountStatus: DriverAccountStatus =
    wallet?.accountStatus || data.driverProfile?.accountStatus || 'active';
  const unpaidCount = wallet?.unpaidCompletedRidesCount ?? data.summary.unpaidCompletedRidesCount ?? 0;
  const pendingPaise = wallet?.pendingCommissionPaise ?? data.summary.pendingCommissionPaise ?? 0;
  const isBlocked =
    accountStatus === 'temporarily_restricted' || accountStatus === 'payment_verification';
  const hasPendingSettlementSubmission = (walletData?.settlements || []).some(
    (s) => s.status === 'payment_verification'
  );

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
      showToast(`Booking ${decision}ed.`, 'success');
      await loadDashboard();
    } catch {
      showToast('Network error updating booking.', 'error');
    }
  };

  const handleRideStatus = async (rideId: string, status: 'active' | 'completed' | 'cancelled') => {
    try {
      const res = await authFetch(`/api/rides/${rideId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to update ride.', 'error');
        return;
      }
      showToast(
        status === 'completed'
          ? 'Ride completed. 10% platform commission updated in your Driver Wallet.'
          : status === 'cancelled'
          ? 'Ride cancelled cleanly with ₹0 commission.'
          : 'Ride marked as active.',
        'success'
      );
      await Promise.all([loadDashboard(), refreshProfile()]);
    } catch {
      showToast('Network error updating ride.', 'error');
    }
  };

  const handleScreenshotFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showToast('Please select a PNG, JPG, or WebP screenshot.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showToast('Screenshot must be 2 MB or smaller.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotDataUrl(reader.result);
        setScreenshotName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCopyUpi = async () => {
    const upi = walletData?.platformPaymentSettings.upiId;
    if (!upi) return;
    try {
      await navigator.clipboard.writeText(upi);
      showToast(`Copied UPI ID: ${upi}`, 'success');
    } catch {
      showToast(`Platform UPI ID: ${upi}`, 'info');
    }
  };

  const handleSubmitSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!utrNumber.trim()) {
      showToast('Enter your UPI UTR / Transaction Reference number.', 'error');
      return;
    }
    if (!screenshotDataUrl) {
      showToast('Please upload your UPI payment screenshot.', 'error');
      return;
    }
    setSubmittingProof(true);
    try {
      const res = await authFetch('/api/driver/settlements', {
        method: 'POST',
        body: JSON.stringify({
          utrNumber: utrNumber.trim(),
          screenshotDataUrl,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to submit payment proof.', 'error');
        return;
      }
      showToast('UPI proof submitted! Status is now awaiting Super Admin verification.', 'success');
      setPayModalOpen(false);
      setUtrNumber('');
      setScreenshotDataUrl('');
      setScreenshotName('');
      await Promise.all([loadDashboard(), refreshProfile()]);
    } catch {
      showToast('Network error submitting payment proof.', 'error');
    } finally {
      setSubmittingProof(false);
    }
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
          <h1 className="text-2xl font-bold text-[#14213D]">Driver Hub & Commission Wallet</h1>
          <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-[#14213D]">
              <ShieldCheck className="w-4 h-4 text-[#20A66A]" />
              Licence: {data.driverProfile?.licenseNumber} ({data.driverProfile?.licenseStatus})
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
              onClick={() => {
                setActiveTab('wallet');
                setPayModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-[#FFB703] hover:bg-[#eab308] text-[#14213D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <IndianRupee className="w-3.5 h-3.5" />
              Pay Pending Commission ({formatINR(pendingPaise)})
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
          aria-selected={activeTab === 'wallet'}
          onClick={() => setActiveTab('wallet')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'wallet'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <Wallet className="w-3.5 h-3.5 text-[#20A66A]" />
          <span>Wallet</span>
          {pendingPaise > 0 && (
            <span className="font-mono tabular-nums text-[11px] font-bold text-amber-700">
              ({formatINR(pendingPaise)} due)
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rides'}
          onClick={() => setActiveTab('rides')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'rides'
              ? 'bg-white text-[#14213D] shadow-sm'
              : 'text-slate-600 hover:text-[#14213D]'
          }`}
        >
          <span>Rides &amp; Booking Requests ({data.rides.length})</span>
        </button>
      </div>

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
                Your profile, trip history, and earnings are completely safe. Submit your UPI payment proof below to restore access.
              </p>
            </div>
          </div>
          {pendingPaise > 0 && !hasPendingSettlementSubmission && (
            <button
              type="button"
              onClick={() => setPayModalOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Pay {formatINR(pendingPaise)} Now
            </button>
          )}
        </div>
      )}

      {accountStatus === 'payment_verification' && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 flex items-start gap-3">
          <Clock className="w-6 h-6 text-sky-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="text-sm font-bold text-sky-950">
              Payment Proof Under Manual Admin Verification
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
              onClick={() => setPayModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              Pay {formatINR(pendingPaise)} via UPI
            </button>
          )}
        </div>
      )}

      {/* TAB: WALLET */}
      {activeTab === 'wallet' && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#14213D] text-white flex items-center justify-center">
                <Wallet className="w-4 h-4 text-[#20A66A]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#14213D]">Driver Commission Wallet (90% / 10% Split)</h2>
                <p className="text-xs text-slate-500">
                  Track completed rides, earned commission, pending commission dues, and per-ride settlement status.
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
                  onClick={() => setPayModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Pay Pending Commission
                </button>
              )}
            </div>
          </div>

          {pendingPaise > 0 && !hasPendingSettlementSubmission && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-[#14213D]">
                  Outstanding Platform Commission: <span className="font-mono tabular-nums">{formatINR(pendingPaise)}</span> ({unpaidCount} unpaid ride{unpaidCount === 1 ? '' : 's'})
                </div>
                <p className="text-xs text-slate-600">
                  Pay via UPI ID <span className="font-mono font-semibold text-[#14213D]">{walletData?.platformPaymentSettings.upiId}</span> and upload your UTR + payment screenshot for manual Admin verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-[#FFB703]" />
                Pay Pending Commission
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
                      <th className="py-2 pr-4">Passenger &amp; Cash Status</th>
                      <th className="py-2 pr-4 text-right">Trip Fare</th>
                      <th className="py-2 pr-4 text-right">Driver (90%)</th>
                      <th className="py-2 pr-4 text-right">Commission (10%)</th>
                      <th className="py-2 pr-4">Commission Status</th>
                      <th className="py-2">UTR / Date</th>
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
                              {formatPassengerPaymentStatus(t.bookingPaymentStatus, t.paymentMethod)}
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
                UPI Settlement Proof Submissions ({walletData?.settlements.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">UTR Reference</th>
                      <th className="py-2 pr-4 text-right">Amount</th>
                      <th className="py-2 pr-4">Rides</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Admin Remarks</th>
                      <th className="py-2">Submitted</th>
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
                        <td className="py-2.5 pr-4 text-slate-600">{s.adminNotes || 'Awaiting review'}</td>
                        <td className="py-2.5 text-slate-500 tabular-nums">
                          {new Date(s.createdAt).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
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
                        <span className="font-semibold">
                          {formatPassengerPaymentStatus(br.paymentStatus, br.paymentMethod)}
                        </span>{' '}
                        · Gross{' '}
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
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#14213D]">My Published Rides ({data.rides.length})</h2>
            {data.rides.length === 0 ? (
              <p className="text-xs text-slate-500">You have not published any rides yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.rides.map((r) => (
                  <div key={r.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[#14213D]">
                        {r.originCity} to {r.destinationCity}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {new Date(r.departureTime).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}{' '}
                        · {r.availableSeats}/{r.totalSeats} seats open ·{' '}
                        <span className="font-mono font-semibold text-[#14213D]">
                          {formatINR(r.pricePerSeatPaise)}
                        </span>{' '}
                        · Status: <span className="capitalize font-semibold">{r.status}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.status === 'scheduled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRideStatus(r.id, 'active')}
                            className="px-3 py-1.5 rounded-lg bg-[#14213D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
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
                            onClick={() => handleRideStatus(r.id, 'completed')}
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
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pay Pending Commission Modal */}
      {payModalOpen && walletData && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-6 space-y-5 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#14213D]">Pay Pending Commission via UPI</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Transfer the exact pending balance and submit your UTR + screenshot for Admin verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 flex flex-col sm:flex-row items-center gap-4">
              {walletData.platformPaymentSettings.dynamicQrDataUrl && (
                <img
                  src={walletData.platformPaymentSettings.dynamicQrDataUrl}
                  alt="RideMitra Platform Commission UPI QR Code"
                  className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1.5 shrink-0"
                />
              )}
              <div className="space-y-2 text-xs w-full">
                <div>
                  <div className="text-slate-500 font-semibold">Pending Commission Due</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums text-[#14213D]">
                    {formatINR(pendingPaise)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Covers {unpaidCount} unpaid completed ride(s)
                  </div>
                </div>

                <div className="pt-1 border-t border-slate-200 space-y-1">
                  <div className="text-slate-500">Platform UPI ID</div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#14213D] text-sm">
                      {walletData.platformPaymentSettings.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyUpi}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                  <div className="text-slate-600">
                    Payee: {walletData.platformPaymentSettings.accountHolderName}
                  </div>
                  {walletData.platformPaymentSettings.bankAccountNumber && (
                    <div className="text-[11px] text-slate-500">
                      Bank: {walletData.platformPaymentSettings.bankName} · A/C{' '}
                      {walletData.platformPaymentSettings.bankAccountNumber} · IFSC{' '}
                      {walletData.platformPaymentSettings.bankIfsc}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmitSettlement} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  UPI UTR / Transaction Reference Number *
                </label>
                <input
                  type="text"
                  required
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. 432918274651"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Upload Payment Screenshot (PNG, JPG, WebP · max 2 MB) *
                </label>
                <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 rounded-xl p-4 hover:bg-slate-50 cursor-pointer text-xs font-semibold text-[#14213D]">
                  <Upload className="w-4 h-4 text-[#20A66A]" />
                  <span>{screenshotName || 'Choose UPI payment screenshot image'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleScreenshotFile}
                    className="hidden"
                  />
                </label>
                {screenshotDataUrl && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={screenshotDataUrl}
                      alt="Uploaded payment proof preview"
                      className="w-16 h-16 object-cover rounded-lg border border-slate-200"
                    />
                    <span className="text-xs text-[#20A66A] font-semibold">Screenshot ready for submission</span>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingProof}
                  className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {submittingProof ? 'Submitting Proof...' : 'Submit for Admin Verification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
