import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';
import { PayuDetails } from '../types/ridemitra';

export interface PayUInitPayload {
  purpose: 'booking' | 'driver_commission';
  bookingId?: string;
  rideId?: string;
  orderId: string;
  txnToken: string;
  mid: string;
  env: 'uat' | 'production' | 'staging';
  host: string;
  mode: 'live' | 'sandbox';
  amountPaise: number;
  amountInr: string;
  rideCount?: number;
  paymentUrl?: string;
  oauthVerified?: boolean;
}

export type PaytmInitPayload = PayUInitPayload;

interface PayUCheckoutModalProps {
  initData: PayUInitPayload;
  title: string;
  subtitle?: string;
  onSuccess: (result: { payuDetails: PayuDetails; booking?: any; payment?: any }) => void;
  onClose: (reason?: 'cancelled' | 'failed') => void;
}

const PAYU_MODES = [
  {
    id: 'UPI',
    label: 'UPI / QR',
    sub: 'GPay, PhonePe, BHIM, Paytm UPI',
    placeholder: 'e.g. passenger@upi',
    icon: Smartphone,
  },
  {
    id: 'WALLET',
    label: 'Wallets',
    sub: 'PayU Money, Amazon Pay, Mobikwik',
    placeholder: 'Registered Wallet Mobile (+91)',
    icon: Wallet,
  },
  {
    id: 'DEBIT_CARD',
    label: 'Debit / Credit Card',
    sub: 'Visa, Mastercard, RuPay',
    placeholder: 'Card ending e.g. 4242',
    icon: CreditCard,
  },
  {
    id: 'NET_BANKING',
    label: 'Net Banking',
    sub: 'HDFC, SBI, ICICI, Axis, Kotak',
    placeholder: 'Bank name e.g. HDFC Bank',
    icon: Building2,
  },
] as const;

function sanitizeSafeHttpsUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function PayUCheckoutModal({
  initData,
  title,
  subtitle,
  onSuccess,
  onClose,
}: PayUCheckoutModalProps) {
  const { authFetch, showToast } = useAuth();
  const [selectedMode, setSelectedMode] = useState<string>('UPI');
  const [payerInfo, setPayerInfo] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const safePaymentUrl = useMemo(
    () => sanitizeSafeHttpsUrl(initData.paymentUrl),
    [initData.paymentUrl]
  );

  const verifyWithServer = async (simulateOutcome: 'success' | 'failed' = 'success') => {
    setProcessing(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/payments/payu/verify', {
        method: 'POST',
        body: JSON.stringify({
          purpose: initData.purpose,
          orderId: initData.orderId,
          txnToken: initData.txnToken,
          bookingId: initData.bookingId,
          paymentMode: selectedMode,
          payerInfo: payerInfo.trim(),
          simulateOutcome,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.verified) {
        const msg = data.error || 'PayU PG transaction was not completed.';
        setErrorMsg(msg);
        showToast(msg, 'error');
        return;
      }
      onSuccess({
        payuDetails: data.payuDetails,
        booking: data.booking,
        payment: data.payment,
      });
    } catch {
      setErrorMsg('Network error verifying PayU PG transaction.');
    } finally {
      setProcessing(false);
    }
  };

  const handleClose = async () => {
    if (initData.purpose === 'booking' && initData.bookingId) {
      try {
        await authFetch('/api/payments/payu/cancel', {
          method: 'POST',
          body: JSON.stringify({ bookingId: initData.bookingId }),
        });
      } catch {
        // Ignore release error on close
      }
    }
    onClose('cancelled');
  };

  const activeInstrument = PAYU_MODES.find((m) => m.id === selectedMode) || PAYU_MODES[0];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden my-auto">
        {/* PayU Branded Top Header */}
        <div className="bg-[#14213D] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-tight text-base text-white">PayU</span>
              <span className="text-[11px] font-semibold text-[#20A66A] uppercase tracking-wider">
                Payment Gateway
              </span>
            </div>
            <h2 className="text-sm font-bold text-white">{title}</h2>
            {subtitle && <p className="text-[11px] text-slate-200">{subtitle}</p>}
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={handleClose}
            aria-label="Cancel PayU payment"
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Amount & Order Info Bar */}
        <div className="bg-[#F8FAFC] border-b border-slate-200 px-5 py-3 flex items-center justify-between text-xs">
          <div>
            <div className="text-slate-500">Order ID</div>
            <div className="font-mono font-semibold text-[#14213D]">{initData.orderId}</div>
          </div>
          <div className="text-right">
            <div className="text-slate-500">Payable Amount</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#20A66A]">
              {formatINR(initData.amountPaise)}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <span>Merchant: RideMitra Mobility India</span>
            <span className="font-mono font-semibold text-[#14213D]">
              {initData.mode === 'live'
                ? `LIVE · ${initData.oauthVerified ? 'OAuth2 Verified' : initData.mid}`
                : 'PAYU PG SANDBOX'}
            </span>
          </div>

          {initData.mode === 'live' && safePaymentUrl ? (
            <div className="py-4 text-center space-y-3">
              <Lock className="w-8 h-8 text-[#20A66A] mx-auto" />
              <p className="text-xs text-slate-600">
                Your PayU OneAPI payment link is ready. Complete payment on PayU and then verify the transaction status here.
              </p>
              <a
                href={safePaymentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Open PayU Payment Link</span>
                <ExternalLink className="w-4 h-4" />
              </a>
              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2 text-left">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <button
                type="button"
                disabled={processing}
                onClick={() => verifyWithServer('success')}
                className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {processing ? 'Verifying with PayU OneAPI...' : 'Verify Payment Status with PayU'}
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={handleClose}
                className="text-[11px] text-slate-500 hover:text-[#14213D] font-semibold cursor-pointer"
              >
                Cancel Payment
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600">
                  Select PayU PG Instrument
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PAYU_MODES.map((m) => {
                    const Icon = m.icon;
                    const active = selectedMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMode(m.id)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                          active
                            ? 'border-[#20A66A] bg-emerald-50/60'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#14213D]">
                          <Icon className="w-4 h-4 text-[#20A66A]" />
                          <span>{m.label}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{m.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {activeInstrument.label} Reference (Optional)
                </label>
                <input
                  type="text"
                  value={payerInfo}
                  onChange={(e) => setPayerInfo(e.target.value)}
                  placeholder={activeInstrument.placeholder}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => verifyWithServer('success')}
                  className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white font-extrabold text-sm cursor-pointer transition-colors"
                >
                  {processing
                    ? 'Verifying PayU Payment...'
                    : `Pay ${formatINR(initData.amountPaise)} via PayU PG`}
                </button>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => verifyWithServer('failed')}
                    className="text-[11px] text-slate-500 hover:text-red-700 underline cursor-pointer"
                  >
                    Simulate Bank Decline
                  </button>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={handleClose}
                    className="text-[11px] text-slate-500 hover:text-[#14213D] font-semibold cursor-pointer"
                  >
                    Cancel Payment
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
            <span>OAuth2 &amp; HMAC-SHA256 server-side PayU PG verification</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export const PaytmCheckoutModal = PayUCheckoutModal;

export function PayUReceiptModal({
  title,
  routeLabel,
  passengerName,
  amountPaise,
  driverNetPaise,
  adminCommissionPaise,
  paymentStatus,
  payuDetails,
  paytmDetails,
  onClose,
}: {
  title?: string;
  routeLabel: string;
  passengerName: string;
  amountPaise: number;
  driverNetPaise: number;
  adminCommissionPaise: number;
  paymentStatus: string;
  payuDetails?: PayuDetails;
  paytmDetails?: PayuDetails;
  onClose: () => void;
}) {
  const details = payuDetails || paytmDetails || {
    orderId: '—',
    txnId: '—',
    bankTxnId: '—',
    paymentMode: 'UPI',
    gatewayName: 'PAYU_PG',
    respCode: '00',
    respMsg: 'Success',
    txnDate: '',
    mid: 'RM_PAYU_SANDBOX',
    checksumVerified: true,
    mode: 'sandbox',
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden my-auto">
        <div className="bg-[#14213D] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-[#20A66A]" />
            <div>
              <h3 className="text-sm font-bold">{title || 'PayU PG Transaction Receipt'}</h3>
              <p className="text-[11px] text-slate-200">{routeLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 flex items-center justify-between">
            <div>
              <div className="text-slate-500">Total Paid via PayU PG</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#20A66A]">
                {formatINR(amountPaise)}
              </div>
            </div>
            <div className="text-right">
              <div className="font-bold text-[#14213D] uppercase">{paymentStatus.replace('_', ' ')}</div>
              <div className="text-[11px] text-slate-500">{details.paymentMode}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            {[
              { label: 'Passenger', value: passengerName },
              { label: 'PayU Order ID', value: details.orderId || '—', mono: true },
              { label: 'PayU Txn ID', value: details.txnId || '—', mono: true },
              { label: 'Bank Txn / UTR', value: details.bankTxnId || '—', mono: true },
              { label: 'Payment Mode', value: details.paymentMode || 'UPI' },
              { label: 'Gateway / MID', value: `${details.gatewayName} (${details.mid})` },
              { label: 'Gateway Response', value: `${details.respCode} · ${details.respMsg}` },
              {
                label: 'Verification',
                value: details.checksumVerified ? 'Verified Server-Side' : 'Pending',
              },
              {
                label: 'Transaction Date',
                value: details.txnDate
                  ? new Date(details.txnDate).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—',
              },
              { label: 'Driver Net Share (90%)', value: formatINR(driverNetPaise), mono: true },
              { label: 'Platform Commission (10%)', value: formatINR(adminCommissionPaise), mono: true },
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

          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
          >
            Close Receipt
          </button>
        </div>
      </div>
    </div>
  );
}

export const PaytmReceiptModal = PayUReceiptModal;
