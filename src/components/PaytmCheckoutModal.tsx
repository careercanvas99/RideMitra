import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { formatINR } from '../lib/commission';
import { useAuth } from '../context/AuthContext';
import { PaytmDetails } from '../types/ridemitra';

export interface PaytmInitPayload {
  purpose: 'booking' | 'driver_commission';
  bookingId?: string;
  rideId?: string;
  orderId: string;
  txnToken: string;
  mid: string;
  env: 'staging' | 'production';
  host: string;
  mode: 'live' | 'sandbox';
  amountPaise: number;
  amountInr: string;
  rideCount?: number;
}

interface PaytmCheckoutModalProps {
  initData: PaytmInitPayload;
  title: string;
  subtitle?: string;
  onSuccess: (result: { paytmDetails: PaytmDetails; booking?: any; payment?: any }) => void;
  onClose: (reason?: 'cancelled' | 'failed') => void;
}

declare global {
  interface Window {
    Paytm?: {
      CheckoutJS?: {
        init: (config: Record<string, unknown>) => Promise<void>;
        invoke: () => void;
      };
    };
  }
}

const PAYTM_MODES = [
  {
    id: 'UPI',
    label: 'Paytm UPI',
    sub: 'GPay, PhonePe, Paytm UPI ID',
    placeholder: 'e.g. passenger@paytm',
    icon: Smartphone,
  },
  {
    id: 'PAYTM_WALLET',
    label: 'Paytm Wallet / Postpaid',
    sub: 'Instant balance debit',
    placeholder: 'Registered Paytm Mobile (+91)',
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

export function PaytmCheckoutModal({
  initData,
  title,
  subtitle,
  onSuccess,
  onClose,
}: PaytmCheckoutModalProps) {
  const { authFetch, showToast } = useAuth();
  const [selectedMode, setSelectedMode] = useState<string>('UPI');
  const [payerInfo, setPayerInfo] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [liveSdkReady, setLiveSdkReady] = useState(false);

  const verifyWithServer = async (simulateOutcome: 'success' | 'failed' = 'success') => {
    setProcessing(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/payments/paytm/verify', {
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
        const msg = data.error || 'Paytm PG transaction declined.';
        setErrorMsg(msg);
        showToast(msg, 'error');
        return;
      }
      onSuccess({
        paytmDetails: data.paytmDetails,
        booking: data.booking,
        payment: data.payment,
      });
    } catch {
      setErrorMsg('Network error verifying Paytm PG transaction.');
    } finally {
      setProcessing(false);
    }
  };

  useEffect(() => {
    if (initData.mode !== 'live') return;
    const scriptId = 'paytm-checkoutjs-sdk';
    const invokeCheckout = () => {
      if (!window.Paytm?.CheckoutJS) return;
      const config = {
        root: '',
        flow: 'DEFAULT',
        data: {
          orderId: initData.orderId,
          token: initData.txnToken,
          tokenType: 'TXN_TOKEN',
          amount: initData.amountInr,
        },
        handler: {
          notifyMerchant: (eventName: string, eventData: unknown) => {
            if (eventName === 'APP_CLOSED') {
              onClose('cancelled');
            } else if (eventName === 'TRANSACTION_STATUS' || eventData) {
              void verifyWithServer('success');
            }
          },
          transactionStatus: () => {
            void verifyWithServer('success');
          },
        },
      };
      window.Paytm.CheckoutJS.init(config)
        .then(() => {
          setLiveSdkReady(true);
          window.Paytm?.CheckoutJS?.invoke();
        })
        .catch(() => {
          setErrorMsg('Could not launch Paytm CheckoutJS popup. Verify merchant settings.');
        });
    };

    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existing && window.Paytm?.CheckoutJS) {
      invokeCheckout();
      return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = `${initData.host}/merchantpgpui/checkoutjs/merchants/${encodeURIComponent(
      initData.mid
    )}.js`;
    script.crossOrigin = 'anonymous';
    script.onload = invokeCheckout;
    script.onerror = () => setErrorMsg('Unable to load Paytm CheckoutJS SDK from gateway.');
    document.body.appendChild(script);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initData.orderId]);

  const handleClose = async () => {
    if (initData.purpose === 'booking' && initData.bookingId) {
      try {
        await authFetch('/api/payments/paytm/cancel', {
          method: 'POST',
          body: JSON.stringify({ bookingId: initData.bookingId }),
        });
      } catch {
        // Ignore release error on close
      }
    }
    onClose('cancelled');
  };

  const activeInstrument = PAYTM_MODES.find((m) => m.id === selectedMode) || PAYTM_MODES[0];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden my-auto">
        {/* Paytm Branded Top Header */}
        <div className="bg-[#002E6E] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-tight text-base text-white">Paytm</span>
              <span className="text-[11px] font-semibold text-[#00BAF2] uppercase tracking-wider">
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
            aria-label="Cancel Paytm payment"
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
            <span className="font-mono font-semibold text-[#002E6E]">
              {initData.mode === 'live' ? `LIVE · ${initData.mid}` : 'PAYTM PG SANDBOX'}
            </span>
          </div>

          {initData.mode === 'live' ? (
            <div className="py-6 text-center space-y-3">
              <Lock className="w-8 h-8 text-[#00BAF2] mx-auto" />
              <p className="text-xs text-slate-600">
                {liveSdkReady
                  ? 'Complete your payment inside the Paytm CheckoutJS window.'
                  : 'Initializing secure Paytm Payment Gateway session...'}
              </p>
              <button
                type="button"
                disabled={processing}
                onClick={() => verifyWithServer('success')}
                className="w-full h-11 rounded-xl bg-[#002E6E] hover:bg-[#002354] text-white text-xs font-bold cursor-pointer"
              >
                {processing ? 'Verifying Transaction Status...' : 'Verify Payment Status with Server'}
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600">
                  Select Paytm PG Instrument
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PAYTM_MODES.map((m) => {
                    const Icon = m.icon;
                    const active = selectedMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMode(m.id)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                          active
                            ? 'border-[#00BAF2] bg-sky-50/60'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#14213D]">
                          <Icon className="w-4 h-4 text-[#002E6E]" />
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
                  className="w-full h-11 rounded-xl bg-[#00BAF2] hover:bg-[#00a6d9] disabled:opacity-60 text-[#002E6E] font-extrabold text-sm cursor-pointer transition-colors"
                >
                  {processing
                    ? 'Verifying Paytm Checksum...'
                    : `Pay ${formatINR(initData.amountPaise)} via Paytm PG`}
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
            <span>AES-128-CBC + SHA-256 checksum &amp; server-side Paytm PG verification</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PaytmReceiptModal({
  title,
  routeLabel,
  passengerName,
  amountPaise,
  driverNetPaise,
  adminCommissionPaise,
  paymentStatus,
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
  paytmDetails: PaytmDetails;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden my-auto">
        <div className="bg-[#002E6E] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-[#00BAF2]" />
            <div>
              <h3 className="text-sm font-bold">{title || 'Paytm PG Transaction Receipt'}</h3>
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
              <div className="text-slate-500">Total Paid via Paytm PG</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[#20A66A]">
                {formatINR(amountPaise)}
              </div>
            </div>
            <div className="text-right">
              <div className="font-bold text-[#14213D] uppercase">{paymentStatus.replace('_', ' ')}</div>
              <div className="text-[11px] text-slate-500">{paytmDetails.paymentMode}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
            {[
              { label: 'Passenger', value: passengerName },
              { label: 'Paytm Order ID', value: paytmDetails.orderId || '—', mono: true },
              { label: 'Paytm Txn ID', value: paytmDetails.txnId || '—', mono: true },
              { label: 'Bank Txn / UTR', value: paytmDetails.bankTxnId || '—', mono: true },
              { label: 'Payment Mode', value: paytmDetails.paymentMode || 'UPI' },
              { label: 'Gateway / MID', value: `${paytmDetails.gatewayName} (${paytmDetails.mid})` },
              { label: 'Gateway Response', value: `${paytmDetails.respCode} · ${paytmDetails.respMsg}` },
              {
                label: 'Checksum Verification',
                value: paytmDetails.checksumVerified ? 'Verified Server-Side' : 'Pending',
              },
              {
                label: 'Transaction Date',
                value: paytmDetails.txnDate
                  ? new Date(paytmDetails.txnDate).toLocaleString('en-IN', {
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
