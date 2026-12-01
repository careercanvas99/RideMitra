import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RegistrationStepper } from '../components/RegistrationStepper';
import { AppPage } from '../types/ridemitra';

interface AadhaarStatusPayload {
  fullName: string;
  email: string;
  aadhaarStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED' | 'EXPIRED';
  verificationMethod: string;
  providerConfigured: boolean;
  providerName: string;
  verificationRecord: {
    id: string;
    providerName: string;
    providerTransactionId: string;
    verificationMethod: string;
    status: string;
    consentAccepted: boolean;
    consentTimestamp: string | null;
    maskedAadhaar: string;
    alternativeIdType: string;
    alternativeIdLast4: string;
    failureReason: string;
    verifiedAt: string | null;
    updatedAt: string;
  } | null;
}

export function AadhaarVerificationPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const {
    userAccount,
    authFetch,
    initiateAadhaarVerification,
    submitAlternativeVerification,
    refreshSession,
    logout,
  } = useAuth();

  const [statusData, setStatusData] = useState<AadhaarStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Alternative KYC workflow state
  const [showAlternativeForm, setShowAlternativeForm] = useState(false);
  const [altIdType, setAltIdType] = useState('driving_licence');
  const [altIdLast4, setAltIdLast4] = useState('');
  const [altReason, setAltReason] = useState('');
  const [altConsent, setAltConsent] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!userAccount) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await authFetch('/api/aadhaar/status');
      if (res.ok) {
        setStatusData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, userAccount]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  if (!userAccount) {
    return (
      <div className="min-h-[calc(100vh-140px)] bg-white py-16 px-4 flex items-center justify-center">
        <div className="max-w-md w-full border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <ShieldCheck className="w-10 h-10 text-blue-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">Sign In Required</h1>
          <p className="text-sm text-slate-600">
            Please sign in with your registered email and password to complete mandatory identity verification.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
          >
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  const currentStatus = statusData?.aadhaarStatus || userAccount.aadhaarStatus;
  const isVerified = currentStatus === 'VERIFIED';

  const handleStartAadhaar = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!consentAccepted) {
      setErrorMsg('You must provide explicit consent before starting Aadhaar verification.');
      return;
    }
    setSubmitting(true);
    const res = await initiateAadhaarVerification(true);
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Could not initiate Aadhaar verification.');
      if (res.notConfigured) {
        setShowAlternativeForm(true);
      }
      return;
    }

    if (res.redirectUrl) {
      setInfoMsg('Redirecting to authorized UIDAI verification provider...');
      window.location.assign(res.redirectUrl);
    }
  };

  const handleSubmitAlternative = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    const res = await submitAlternativeVerification({
      consentAccepted: altConsent,
      idType: altIdType,
      idLast4: altIdLast4.trim().toUpperCase(),
      reason: altReason.trim(),
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Alternative verification submission failed.');
      return;
    }
    setInfoMsg(res.message || 'Alternative verification request submitted for administrator review.');
    await loadStatus();
  };

  const handleRefreshCheck = async () => {
    await refreshSession();
    await loadStatus();
  };

  const statusTone =
    currentStatus === 'VERIFIED'
      ? 'text-emerald-700'
      : currentStatus === 'PENDING'
      ? 'text-amber-700'
      : ['FAILED', 'REJECTED', 'EXPIRED'].includes(currentStatus)
      ? 'text-rose-700'
      : 'text-slate-700';

  return (
    <div className="min-h-[calc(100vh-140px)] bg-white py-8 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <RegistrationStepper currentStep={isVerified ? 3 : 2} />

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Mandatory Aadhaar Identity Verification
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Account Holder: <span className="font-semibold text-slate-900">{userAccount.fullName}</span>
                <span aria-hidden="true"> · </span>
                <span>{userAccount.email}</span>
              </p>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-xs text-slate-500 font-medium">Verification Status</div>
              <div className={`text-sm font-bold inline-flex items-center gap-1.5 ${statusTone}`}>
                {currentStatus === 'VERIFIED' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : currentStatus === 'PENDING' ? (
                  <Clock className="w-4 h-4 text-amber-600" />
                ) : ['FAILED', 'REJECTED', 'EXPIRED'].includes(currentStatus) ? (
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                )}
                <span>{currentStatus}</span>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-8 flex items-center justify-center text-sm text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking verification status...
            </div>
          ) : isVerified ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-4">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900">Step 3: Account Activated</h2>
                <p className="text-sm text-emerald-900">
                  Your identity verification is complete ({statusData?.verificationMethod || userAccount.verificationMethod}).
                  {statusData?.verificationRecord?.maskedAadhaar
                    ? ` Reference: ${statusData.verificationRecord.maskedAadhaar}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                Open User Dashboard
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm text-slate-700">
                <h2 className="font-semibold text-slate-900">Why Aadhaar verification is required</h2>
                <p className="text-xs sm:text-sm leading-relaxed">
                  To protect every community member against impersonation and unauthorized access, identity verification is required before activating your account dashboard. Verification is performed solely through an authorized UIDAI-compliant provider redirect—our application never asks for or stores your Aadhaar number, Aadhaar OTP, or Aadhaar password.
                </p>
              </div>

              {statusData && !statusData.providerConfigured && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-1">
                  <div className="font-semibold">
                    Authorized UIDAI Provider Not Connected Yet
                  </div>
                  <p>
                    Live UIDAI / DigiLocker verification requires <code className="font-mono">AADHAAR_PROVIDER_BASE_URL</code>,{' '}
                    <code className="font-mono">AADHAAR_PROVIDER_CLIENT_ID</code>,{' '}
                    <code className="font-mono">AADHAAR_PROVIDER_CLIENT_SECRET</code>, and{' '}
                    <code className="font-mono">AADHAAR_WEBHOOK_SECRET</code> in server environment variables. Until connected, you may submit the <strong>Alternative Verification</strong> request below for compliance review.
                  </p>
                </div>
              )}

              {errorMsg && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {statusData?.verificationRecord?.status === 'PENDING' && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 space-y-2">
                  <div className="font-semibold">Verification Pending</div>
                  <p className="text-xs">
                    Transaction Reference:{' '}
                    <span className="font-mono">{statusData.verificationRecord.providerTransactionId}</span>
                    <span aria-hidden="true"> · </span>
                    Method: {statusData.verificationRecord.verificationMethod}
                  </p>
                  <button
                    type="button"
                    onClick={handleRefreshCheck}
                    className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Refresh Verification Status
                  </button>
                </div>
              )}

              <div className="space-y-4">
                <label className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    I explicitly consent to verify my identity via the authorized UIDAI-compliant verification provider ({statusData?.providerName || 'Authorized UIDAI Provider'}) in accordance with applicable Indian law and the Privacy Policy. I understand only my verification status and masked reference are stored.
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={submitting || !consentAccepted}
                    onClick={handleStartAadhaar}
                    className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
                    Verify Aadhaar
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAlternativeForm((v) => !v)}
                    className="h-11 px-5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
                  >
                    {showAlternativeForm ? 'Hide Alternative Verification' : 'Use Alternative Verification'}
                  </button>
                </div>
              </div>

              {showAlternativeForm && (
                <form
                  onSubmit={handleSubmitAlternative}
                  className="pt-5 border-t border-slate-200 space-y-4"
                >
                  <div className="flex items-start gap-2.5">
                    <FileCheck2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Alternative Verification Process
                      </h3>
                      <p className="text-xs text-slate-600">
                        Available when Aadhaar verification is unavailable or legally inappropriate. Enter only the last 4 characters of an approved government ID for compliance review.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Government ID Type
                      </label>
                      <select
                        value={altIdType}
                        onChange={(e) => setAltIdType(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm"
                      >
                        <option value="driving_licence">Driving Licence</option>
                        <option value="passport">Passport</option>
                        <option value="voter_id">Voter ID (EPIC)</option>
                        <option value="pan_card">PAN Card</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Last 4 Characters Only
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={4}
                        value={altIdLast4}
                        onChange={(e) =>
                          setAltIdLast4(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4))
                        }
                        placeholder="e.g. 9A2F"
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Reason for Alternative Verification
                    </label>
                    <input
                      type="text"
                      required
                      minLength={5}
                      value={altReason}
                      onChange={(e) => setAltReason(e.target.value)}
                      placeholder="e.g. Aadhaar provider unavailable / Exempted user category"
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={altConsent}
                      onChange={(e) => setAltConsent(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>
                      I confirm the information submitted is accurate and consent to compliance review by an authorized administrator.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting || altIdLast4.length !== 4 || !altConsent}
                    className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    Submit Alternative Verification Request
                  </button>
                </form>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>Dashboard access unlocks automatically once verified.</span>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    onNavigate('login');
                  }}
                  className="text-slate-700 hover:text-slate-900 font-semibold underline cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
