import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatINR } from '../lib/commission';
import { downloadRidePaymentReceipt } from '../lib/receipt';
import { useAuth } from '../context/AuthContext';
import { CashfreeDetails, RidePaymentItem } from '../types/ridemitra';

declare global {
  interface Window {
    Cashfree?: (opts: { mode: 'production' | 'sandbox' }) => {
      checkout: (opts: {
        paymentSessionId: string;
        redirectTarget?: '_modal' | '_self' | '_blank' | string;
      }) => Promise<{
        error?: { message?: string };
        redirect?: boolean;
        paymentDetails?: { paymentMessage?: string };
      }>;
    };
  }
}

export interface CashfreeInitPayload {
  purpose: 'booking' | 'driver_commission';
  bookingId?: string;
  rideId?: string;
  orderId: string;
  cfOrderId?: string;
  paymentSessionId: string;
  paymentLinkUrl?: string;
  txnToken: string;
  mid: string;
  env: 'production' | 'sandbox';
  mode: 'production' | 'sandbox';
  amountPaise: number;
  amountInr: string;
  rideCount?: number;
  apiVersion?: string;
}

interface CashfreeCheckoutModalProps {
  initData: CashfreeInitPayload;
  title: string;
  subtitle?: string;
  onSuccess: (result: {
    cashfreeDetails: CashfreeDetails;
    booking?: any;
    payment?: any;
    ridePayment?: RidePaymentItem | null;
  }) => void;
  onClose: (
    reason?: 'cancelled' | 'failed',
    failureInfo?: {
      orderId: string;
      bookingId?: string;
      amountPaise: number;
      message: string;
    }
  ) => void;
}

let cashfreeSdkLoadPromise: Promise<void> | null = null;

function ensureCashfreeSdkLoaded(): Promise<void> {
  if (typeof window !== 'undefined' && typeof window.Cashfree === 'function') {
    return Promise.resolve();
  }
  if (cashfreeSdkLoadPromise) {
    return cashfreeSdkLoadPromise;
  }
  cashfreeSdkLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]'
    );
    if (existing) {
      if (typeof window.Cashfree === 'function') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Could not load Payment Gateway Checkout SDK.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Payment Gateway Checkout SDK.'));
    document.head.appendChild(script);
  }).catch((err) => {
    cashfreeSdkLoadPromise = null;
    throw err;
  });
  return cashfreeSdkLoadPromise;
}

export function CashfreeCheckoutModal({
  initData,
  title,
  subtitle,
  onSuccess,
  onClose,
}: CashfreeCheckoutModalProps) {
  const { authFetch, showToast, systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [sdkReady, setSdkReady] = useState(
    typeof window !== 'undefined' && typeof window.Cashfree === 'function'
  );
  const [openingCheckout, setOpeningCheckout] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [domainWhitelistBlocked, setDomainWhitelistBlocked] = useState(false);
  const [openedHostedLink, setOpenedHostedLink] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const timedOutRef = React.useRef(false);

  useEffect(() => {
    let active = true;
    ensureCashfreeSdkLoaded()
      .then(() => {
        if (active) setSdkReady(true);
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(
            err instanceof Error ? err.message : `Unable to initialize ${gwName} SDK.`
          );
        }
      });
    return () => {
      active = false;
    };
  }, [gwName]);

  const verifyWithServer = React.useCallback(async (silentIfUnpaid = false) => {
    setVerifying(true);
    if (!silentIfUnpaid) setErrorMsg('');
    try {
      const res = await authFetch('/api/payments/cashfree/verify', {
        method: 'POST',
        body: JSON.stringify({
          purpose: initData.purpose,
          orderId: initData.orderId,
          txnToken: initData.txnToken,
          bookingId: initData.bookingId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.verified) {
        const msg =
          data.error ||
          `${gwName} payment is still pending or not completed yet. Complete checkout or retry verification.`;
        if (silentIfUnpaid) {
          setInfoMsg(msg);
        } else {
          setErrorMsg(msg);
          showToast(msg, 'error');
        }
        return false;
      }

      onSuccess({
        cashfreeDetails: data.cashfreeDetails,
        booking: data.booking,
        payment: data.payment,
        ridePayment: data.ridePayment || null,
      });
      return true;
    } catch {
      const msg = `Network error verifying ${gwName} transaction.`;
      setErrorMsg(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setVerifying(false);
    }
  }, [authFetch, gwName, initData.bookingId, initData.orderId, initData.purpose, initData.txnToken, onSuccess, showToast]);

  // Automatically re-check payment status when the user returns from Cashfree's hosted checkout tab
  useEffect(() => {
    if (!openedHostedLink) return;
    const handleReturnFocus = () => {
      if (document.visibilityState === 'hidden' || openingCheckout || verifying) return;
      void verifyWithServer(true);
    };
    window.addEventListener('focus', handleReturnFocus);
    document.addEventListener('visibilitychange', handleReturnFocus);
    return () => {
      window.removeEventListener('focus', handleReturnFocus);
      document.removeEventListener('visibilitychange', handleReturnFocus);
    };
  }, [openedHostedLink, openingCheckout, verifying, verifyWithServer]);

  const handleLaunchCashfreeCheckout = async () => {
    setOpeningCheckout(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await ensureCashfreeSdkLoaded();
      if (typeof window.Cashfree !== 'function') {
        throw new Error(`${gwName} JS SDK is not available in this browser.`);
      }

      const cashfree = window.Cashfree({
        mode: initData.mode === 'production' ? 'production' : 'sandbox',
      });

      const result = await cashfree.checkout({
        paymentSessionId: initData.paymentSessionId,
        redirectTarget: '_modal',
      });

      if (result?.error) {
        const rawErr = result.error.message || `${gwName} checkout was closed or declined.`;
        const isDomainWhitelist =
          /not enabled or approved|whitelist|whitelisting/i.test(rawErr);
        if (isDomainWhitelist) {
          setDomainWhitelistBlocked(true);
          setInfoMsg(
            initData.paymentLinkUrl
              ? `Embedded ${gwName} checkout is blocked on this preview domain. Use the Hosted Payment Page button below to complete payment immediately.`
              : rawErr
          );
          return;
        }
        setInfoMsg(rawErr);
        // Check server once in case payment finished just before modal close
        await verifyWithServer(true);
        return;
      }

      if (result?.paymentDetails || result?.redirect) {
        await verifyWithServer(false);
        return;
      }

      await verifyWithServer(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Unable to open ${gwName} checkout modal.`;
      if (/not enabled or approved|whitelist|whitelisting/i.test(msg)) {
        setDomainWhitelistBlocked(true);
        setInfoMsg(
          initData.paymentLinkUrl
            ? `Embedded ${gwName} checkout is blocked on this preview domain. Open the Hosted Payment Page below to pay now.`
            : msg
        );
      } else {
        setErrorMsg(
          initData.paymentLinkUrl
            ? `${msg} You can also pay via the Hosted Payment Link below.`
            : msg
        );
        showToast(msg, 'error');
      }
    } finally {
      setOpeningCheckout(false);
    }
  };

  // 30-second payment processing timer: if unpaid after 30s, verify once with Cashfree and show Payment Failed popup
  useEffect(() => {
    setSecondsLeft(30);
    timedOutRef.current = false;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [initData.orderId]);

  useEffect(() => {
    if (secondsLeft > 0 || timedOutRef.current) return;
    timedOutRef.current = true;
    let active = true;
    (async () => {
      const paid = await verifyWithServer(true);
      if (paid || !active) return;
      if (initData.purpose === 'booking' && initData.bookingId) {
        try {
          await authFetch('/api/payments/cashfree/cancel', {
            method: 'POST',
            body: JSON.stringify({ bookingId: initData.bookingId, reason: 'timeout' }),
          });
        } catch {
          // Ignore network error during timeout cleanup
        }
      }
      if (!active) return;
      onClose('failed', {
        orderId: initData.orderId,
        bookingId: initData.bookingId,
        amountPaise: initData.amountPaise,
        message: 'Payment was not completed within 30 seconds. You can retry payment anytime while the booking is pending.',
      });
    })();
    return () => {
      active = false;
    };
  }, [authFetch, initData.amountPaise, initData.bookingId, initData.orderId, initData.purpose, onClose, secondsLeft, verifyWithServer]);

  const handleClose = async () => {
    if (initData.purpose === 'booking' && initData.bookingId) {
      try {
        await authFetch('/api/payments/cashfree/cancel', {
          method: 'POST',
          body: JSON.stringify({ bookingId: initData.bookingId, reason: 'cancelled' }),
        });
      } catch {
        // Ignore cleanup failure when modal closes
      }
    }
    onClose('cancelled');
  };

  const isEmbeddedWhitelisted = React.useMemo(() => {
    if (initData.mode === 'sandbox') return true;
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    const extra = String(import.meta.env.VITE_CASHFREE_WHITELISTED_DOMAINS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return ['ridemitra.live', 'www.ridemitra.live', ...extra].includes(host);
  }, [initData.mode]);

  const useHostedCheckoutPrimary = Boolean(initData.paymentLinkUrl) && !isEmbeddedWhitelisted;
  const busy = openingCheckout || verifying;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden my-auto">
        {/* Payment Gateway Header */}
        <div className="bg-[#14213D] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-tight text-base text-white">{gwName}</span>
              <span className="text-[11px] font-semibold text-[#20A66A] uppercase tracking-wider">
                Payment Gateway
              </span>
            </div>
            <h2 className="text-sm font-bold text-white">{title}</h2>
            {subtitle && <p className="text-[11px] text-slate-200">{subtitle}</p>}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            aria-label={`Close ${gwName} payment`}
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 hover:text-white cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Order Summary Strip */}
        <div className="bg-[#F8FAFC] border-b border-slate-200 px-5 py-3 flex items-center justify-between text-xs">
          <div>
            <div className="text-slate-500">Order Reference ID</div>
            <div className="font-mono font-semibold text-[#14213D]">{initData.orderId}</div>
          </div>
          <div className="text-right">
            <div className="text-slate-500">Full Payable Amount</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A]">
              {formatINR(initData.amountPaise)}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <span>Merchant: RideMitra Mobility India</span>
            <span className="font-mono font-semibold text-[#14213D] flex items-center gap-2">
              <span>
                {initData.mode === 'production' ? `LIVE · ${initData.mid}` : `SANDBOX · ${initData.mid}`}
              </span>
              <span
                className={`tabular-nums font-bold ${
                  secondsLeft <= 10 ? 'text-rose-600' : 'text-amber-700'
                }`}
              >
                · {secondsLeft}s
              </span>
            </span>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-2 font-bold text-[#14213D]">
              <Lock className="w-4 h-4 text-[#20A66A]" />
              <span>Secure {gwName} Checkout (UPI · Cards · NetBanking · Wallets)</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Pay the full trip fare directly through {gwName} after trip completion (UPI, UPI QR, Cards, NetBanking &amp; Wallets). Only backend-verified transactions mark your ride payment as successful.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && !errorMsg && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
              <RefreshCw className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {domainWhitelistBlocked && initData.paymentLinkUrl && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-xs">
              <div className="font-bold text-amber-950">
                Use {gwName} Hosted Checkout Page
              </div>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                Embedded modal checkout requires domain approval in your Gateway Merchant Dashboard (Developers &rarr; Whitelisting). You can pay safely right now on the official hosted page, then click <strong>Verify {gwName} Payment Status</strong>.
              </p>
              <a
                href={initData.paymentLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpenedHostedLink(true)}
                className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open {gwName} Hosted Page ({formatINR(initData.amountPaise)})</span>
              </a>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            {useHostedCheckoutPrimary && initData.paymentLinkUrl ? (
              <a
                href={initData.paymentLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setOpenedHostedLink(true);
                  setErrorMsg('');
                  setInfoMsg(
                    `${gwName} Checkout opened in a new tab. Complete your UPI, Card, or NetBanking payment there, then return here to auto-verify.`
                  );
                }}
                className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <CreditCard className="w-4 h-4" />
                <span>Pay {formatINR(initData.amountPaise)} via {gwName}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              !domainWhitelistBlocked && (
                <button
                  type="button"
                  disabled={busy || !sdkReady}
                  onClick={handleLaunchCashfreeCheckout}
                  className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {openingCheckout ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Opening {gwName} Checkout...</span>
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>Pay {formatINR(initData.amountPaise)} via {gwName}</span>
                    </>
                  )}
                </button>
              )
            )}

            {initData.paymentLinkUrl && !domainWhitelistBlocked && !useHostedCheckoutPrimary && (
              <a
                href={initData.paymentLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpenedHostedLink(true)}
                className="w-full h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#14213D] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#20A66A]" />
                <span>Pay via {gwName} Hosted Link</span>
              </a>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => verifyWithServer(false)}
              className="w-full h-10 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {verifying ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Verifying {gwName} Status...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {openedHostedLink
                      ? `I've Paid · Verify ${gwName} Payment Status`
                      : `Verify ${gwName} Payment Status`}
                  </span>
                </>
              )}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleClose}
                className="text-[11px] text-slate-500 hover:text-[#14213D] font-semibold cursor-pointer"
              >
                Cancel &amp; Return
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
            <span>
              {gwName} server-side order &amp; webhook signature verification
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CashfreeReceiptModal({
  title,
  bookingId,
  receiptNumber,
  routeLabel,
  pickupStop,
  dropoffStop,
  driverName,
  vehicleDetails,
  tripCompletedAt,
  passengerName,
  amountPaise,
  driverNetPaise,
  adminCommissionPaise,
  paymentStatus,
  cashfreeDetails,
  onClose,
}: {
  title?: string;
  bookingId?: string;
  receiptNumber?: string | null;
  routeLabel: string;
  pickupStop?: string;
  dropoffStop?: string;
  driverName?: string;
  vehicleDetails?: string;
  tripCompletedAt?: string | null;
  passengerName: string;
  amountPaise: number;
  driverNetPaise: number;
  adminCommissionPaise: number;
  paymentStatus: string;
  cashfreeDetails?: CashfreeDetails;
  onClose: () => void;
}) {
  const { systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';

  const details: CashfreeDetails = cashfreeDetails || {
    orderId: '—',
    txnId: '—',
    bankTxnId: '—',
    paymentMode: gwName,
    gatewayName: gwName,
    respCode: '00',
    respMsg: 'Pending Trip Completion',
    txnDate: '',
    mid: 'MERCHANT',
    checksumVerified: false,
    mode: 'production',
  };

  const isPaid = paymentStatus === 'cashfree_paid' || paymentStatus === 'successful';
  const cleanMode =
    details.paymentMode && !/^cashfree/i.test(details.paymentMode)
      ? details.paymentMode
      : gwName;
  const cleanGateway =
    details.gatewayName && !/^cashfree/i.test(details.gatewayName)
      ? details.gatewayName
      : gwName;

  const handleDownloadReceipt = () => {
    downloadRidePaymentReceipt({
      receiptNumber,
      bookingId,
      routeLabel,
      pickupStop,
      dropoffStop,
      passengerName,
      driverName,
      vehicleDetails,
      amountInr: Number((amountPaise / 100).toFixed(2)),
      paymentMethod: cleanMode,
      gatewayDisplayName: gwName,
      paymentStatus: isPaid ? 'successful' : paymentStatus,
      gatewayOrderId: details.orderId,
      gatewayPaymentId: details.txnId,
      gatewayTransactionId: details.bankTxnId || details.txnId,
      paidAt: details.txnDate || undefined,
      tripCompletedAt,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden my-auto">
        <div className="bg-[#14213D] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-[#20A66A]" />
            <div>
              <h3 className="text-sm font-bold">
                {title || (isPaid ? 'PAYMENT SUCCESSFUL · Official Receipt' : `${gwName} Transaction Receipt`)}
              </h3>
              <p className="text-[11px] text-slate-200">{routeLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt modal"
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 flex items-center justify-between">
            <div>
              <div className="text-slate-500">Amount Paid ({gwName})</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#20A66A]">
                {formatINR(amountPaise)}
              </div>
            </div>
            <div className="text-right">
              <div className="font-bold text-[#14213D] uppercase">
                {isPaid ? 'PAYMENT SUCCESSFUL' : paymentStatus.replace(/_/g, ' ')}
              </div>
              <div className="text-[11px] text-slate-500">{cleanMode}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            {[
              ...(receiptNumber ? [{ label: 'Receipt Number', value: receiptNumber, mono: true }] : []),
              ...(bookingId ? [{ label: 'Booking ID', value: `#${bookingId.slice(0, 8).toUpperCase()}`, mono: true }] : []),
              { label: 'Passenger', value: passengerName },
              ...(driverName ? [{ label: 'Driver Name', value: driverName }] : []),
              ...(vehicleDetails ? [{ label: 'Vehicle Details', value: vehicleDetails }] : []),
              ...(pickupStop && dropoffStop ? [{ label: 'Route Segment', value: `${pickupStop} → ${dropoffStop}` }] : []),
              { label: 'Order Reference ID', value: details.orderId || '—', mono: true },
              { label: 'Payment Reference ID', value: details.txnId || '—', mono: true },
              { label: 'Bank Reference / UTR', value: details.bankTxnId || '—', mono: true },
              { label: 'Payment Mode', value: cleanMode },
              { label: 'Gateway', value: `${cleanGateway}${details.mid && !/^cashfree/i.test(details.mid) ? ` (${details.mid})` : ''}` },
              { label: 'Verification', value: details.checksumVerified ? 'Verified Server-Side' : 'Awaiting Payment' },
              {
                label: 'Payment Date & Time',
                value: details.txnDate
                  ? new Date(details.txnDate).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—',
              },
              { label: 'Driver Bank Payout (90%)', value: formatINR(driverNetPaise), mono: true },
              { label: 'Platform Commission (10%/person)', value: formatINR(adminCommissionPaise), mono: true },
            ].map((row) => (
              <div key={row.label} className="px-3.5 py-2 flex items-center justify-between gap-4">
                <span className="text-slate-500">{row.label}</span>
                <span
                  className={`font-semibold text-[#14213D] text-right break-all ${
                    row.mono ? 'font-mono' : ''
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            {isPaid && (
              <button
                type="button"
                onClick={handleDownloadReceipt}
                className="flex-1 h-10 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Receipt</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-10 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
            >
              Close Receipt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
