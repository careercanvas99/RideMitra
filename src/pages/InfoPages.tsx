import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Mail,
  MapPin,
  Shield,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { extractErrorMessage, useAuth } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';

export function InfoPage({ page, onNavigate }: { page: AppPage; onNavigate: (p: AppPage) => void }) {
  const {
    profile,
    roles,
    signInWithCredentials,
    registerWithCredentials,
    claimAdminCredentials,
    completeOAuthLogin,
    sendMobileOtp,
    verifyMobileOtp,
    showToast,
    authFetch,
  } = useAuth();

  const [authMode, setAuthMode] = useState<'login' | 'mobile-otp' | 'register' | 'admin-claim'>(
    page === 'register' ? 'register' : 'login'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('Hyderabad');
  const [regPassword, setRegPassword] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [adminEnvConfigured, setAdminEnvConfigured] = useState(false);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [submittingMeta, setSubmittingMeta] = useState(false);
  const [metaConfigured, setMetaConfigured] = useState(false);
  const [metaApiUnreachable, setMetaApiUnreachable] = useState(false);
  const [showMetaSetupInfo, setShowMetaSetupInfo] = useState(false);
  const [mobileConfigured, setMobileConfigured] = useState(false);
  const [showMobileSetupInfo, setShowMobileSetupInfo] = useState(false);
  const [otpPhone, setOtpPhone] = useState('');
  const [otpFullName, setOtpFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpMaskedPhone, setOtpMaskedPhone] = useState('');
  const [otpChallengeToken, setOtpChallengeToken] = useState<string | undefined>(undefined);
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpResendWait, setOtpResendWait] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const redirectToUserDashboard = (userRoles: string[]) => {
    if (userRoles.includes('super_admin')) {
      onNavigate('admin');
    } else if (userRoles.includes('driver')) {
      onNavigate('driver');
    } else {
      onNavigate('passenger');
    }
  };

  useEffect(() => {
    setAuthMode(page === 'register' ? 'register' : 'login');
    setAuthError(null);
    setShowMetaSetupInfo(false);
    setShowMobileSetupInfo(false);
    setOtpStep('phone');
    setOtpCode('');
  }, [page]);

  useEffect(() => {
    if (otpResendWait <= 0) return;
    const t = window.setTimeout(() => setOtpResendWait((w) => Math.max(0, w - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpResendWait]);

  useEffect(() => {
    if (page !== 'login' && page !== 'register') return;
    fetch('/api/auth/admin-claim-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setAdminClaimed(Boolean(d.claimed));
          setAdminEnvConfigured(Boolean(d.envConfigured));
          if (d.adminEmail) setAdminEmail(d.adminEmail);
        }
      })
      .catch(() => {});

    fetch('/api/auth/meta/status', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) {
          setMetaApiUnreachable(r.status === 404);
          return null;
        }
        setMetaApiUnreachable(false);
        return r.json();
      })
      .then((d) => {
        if (d && typeof d.configured === 'boolean') {
          setMetaConfigured(d.configured);
        }
      })
      .catch(() => {
        setMetaApiUnreachable(true);
      });

    fetch('/api/auth/mobile/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.configured === 'boolean') {
          setMobileConfigured(d.configured);
        }
      })
      .catch(() => {});
  }, [page]);

  useEffect(() => {
    if (page !== 'login' && page !== 'register') return;
    const handleMetaMessage = async (event: MessageEvent) => {
      const origin = event.origin || '';
      const isTrustedOrigin =
        origin === window.location.origin ||
        origin.endsWith('.run.app') ||
        origin.includes('localhost');
      if (!isTrustedOrigin) return;

      const payload = event.data as
        | { type?: string; token?: string; user?: Record<string, any>; error?: unknown }
        | undefined;
      if (!payload || typeof payload.type !== 'string') return;

      if (payload.type === 'META_OAUTH_SUCCESS' && typeof payload.token === 'string') {
        setSubmittingMeta(true);
        const res = await completeOAuthLogin(payload.token, payload.user);
        setSubmittingMeta(false);
        if (res.ok) {
          redirectToUserDashboard(res.roles || []);
        } else if (res.error) {
          setAuthError(extractErrorMessage(res.error, 'Meta sign-in failed.'));
        }
      } else if (payload.type === 'META_OAUTH_ERROR') {
        setSubmittingMeta(false);
        const msg = extractErrorMessage(payload.error, 'Meta sign-in was cancelled or failed.');
        setAuthError(msg);
        showToast(msg, 'error');
      }
    };

    window.addEventListener('message', handleMetaMessage);
    return () => window.removeEventListener('message', handleMetaMessage);
  }, [page, completeOAuthLogin, showToast]);

  if (page === 'login' || page === 'register') {
    const handleMetaLogin = async () => {
      setAuthError(null);
      setShowMetaSetupInfo(false);
      if (metaApiUnreachable) {
        const msg =
          'Backend API (/api/auth/meta/status) returned 404. Please redeploy this site with the backend serverless config (vercel.json + api/index.ts) and add META_APP_ID & META_APP_SECRET.';
        setAuthError(msg);
        showToast(msg, 'error');
        return;
      }
      if (!metaConfigured) {
        setShowMetaSetupInfo(true);
        return;
      }

      setSubmittingMeta(true);
      const popup = window.open(
        'about:blank',
        'ridemitra_meta_oauth',
        'width=560,height=680,menubar=no,toolbar=no,status=no'
      );

      if (!popup) {
        setSubmittingMeta(false);
        const msg = 'Please allow popups for this site to sign in with Meta.';
        setAuthError(msg);
        showToast(msg, 'error');
        return;
      }

      try {
        const redirectUri = `${window.location.origin}/auth/meta/callback`;
        const res = await fetch(
          `/api/auth/meta/url?redirectUri=${encodeURIComponent(redirectUri)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: unknown };
        if (!res.ok || !data.url) {
          popup.close();
          setSubmittingMeta(false);
          if (res.status === 503) {
            setMetaConfigured(false);
            setShowMetaSetupInfo(true);
            return;
          }
          const msg = extractErrorMessage(data.error ?? data, 'Unable to start Meta sign-in.');
          setAuthError(msg);
          showToast(msg, 'error');
          return;
        }

        popup.location.href = data.url;
        const pollClosed = window.setInterval(() => {
          if (popup.closed) {
            window.clearInterval(pollClosed);
            setSubmittingMeta(false);
          }
        }, 500);
      } catch (err) {
        console.error('Meta OAuth URL error:', err);
        popup.close();
        setSubmittingMeta(false);
        const msg = 'Unable to connect to Meta Login right now.';
        setAuthError(msg);
        showToast(msg, 'error');
      }
    };

    const handleCredentialLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setSubmittingAuth(true);
      const res = await signInWithCredentials(identifier.trim(), password);
      setSubmittingAuth(false);
      if (res.ok) {
        redirectToUserDashboard(res.roles || []);
      } else if (res.error) {
        setAuthError(extractErrorMessage(res.error, 'Invalid credentials.'));
      }
    };

    const handleCredentialRegister = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setSubmittingAuth(true);
      const res = await registerWithCredentials({
        fullName: regFullName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        city: regCity.trim() || 'Hyderabad',
        password: regPassword,
      });
      setSubmittingAuth(false);
      if (res.ok) {
        redirectToUserDashboard(res.roles || ['passenger']);
      } else if (res.error) {
        setAuthError(res.error);
      }
    };

    const handleAdminClaim = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setSubmittingAuth(true);
      const res = await claimAdminCredentials({
        email: adminEmail.trim(),
        username: adminUsername.trim() || undefined,
        password: adminPassword,
      });
      setSubmittingAuth(false);
      if (res.ok) {
        setAdminClaimed(true);
        redirectToUserDashboard(res.roles || ['super_admin']);
      } else if (res.error) {
        setAuthError(res.error);
      }
    };

    const handleSendMobileOtp = async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      setAuthError(null);
      setShowMobileSetupInfo(false);
      if (!otpPhone.trim()) {
        setAuthError('Please enter your mobile number.');
        return;
      }
      setSubmittingAuth(true);
      const res = await sendMobileOtp(otpPhone.trim());
      setSubmittingAuth(false);
      if (res.ok) {
        setMobileConfigured(true);
        setOtpMaskedPhone(res.maskedPhone || otpPhone.trim());
        setOtpChallengeToken(res.challengeToken);
        setOtpStep('verify');
        setOtpResendWait(30);
      } else if (res.status === 503) {
        setMobileConfigured(false);
        setShowMobileSetupInfo(true);
      } else if (res.error) {
        setAuthError(res.error);
      }
    };

    const handleVerifyMobileOtp = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setSubmittingAuth(true);
      const res = await verifyMobileOtp({
        phone: otpPhone.trim(),
        otp: otpCode.trim(),
        fullName: otpFullName.trim() || undefined,
        challengeToken: otpChallengeToken,
      });
      setSubmittingAuth(false);
      if (res.ok) {
        redirectToUserDashboard(res.roles || ['passenger']);
      } else if (res.error) {
        setAuthError(res.error);
      }
    };

    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-24">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="w-48 h-12 rounded-xl overflow-hidden mx-auto bg-white">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_u2okrnu2okrnu2ok_9c4a15cb.png"
                alt="RideMitra"
                className="w-full h-full object-cover object-center scale-[1.28] mix-blend-multiply"
              />
            </div>
            <h1 className="text-2xl font-bold text-[#14213D]">
              {authMode === 'register'
                ? 'Create Your RideMitra Account'
                : authMode === 'admin-claim'
                ? 'First-Run Admin Setup'
                : 'Sign In to RideMitra'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Sign in or register directly on RideMitra as a Passenger, Driver, or Super Admin with encrypted credentials.
            </p>
          </div>

          {profile ? (
            <div className="space-y-3 text-center">
              <p className="text-sm font-semibold text-[#20A66A]">
                Signed in as {String(profile.fullName || 'RideMitra User')} ({String(profile.email || '')})
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('passenger')}
                  className="w-full h-11 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
                >
                  Open Passenger Dashboard
                </button>
                {roles.includes('driver') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('driver')}
                    className="w-full h-11 rounded-xl bg-[#20A66A] text-white text-sm font-semibold cursor-pointer"
                  >
                    Open Driver Commission Wallet
                  </button>
                )}
                {roles.includes('super_admin') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="w-full h-11 rounded-xl border border-slate-200 text-[#14213D] text-sm font-semibold cursor-pointer"
                  >
                    Open Super Admin Console
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleMetaLogin}
                  disabled={submittingMeta || submittingAuth}
                  className="w-full h-11 rounded-xl bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition cursor-pointer shadow-sm"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
                    <path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02Z" />
                  </svg>
                  {submittingMeta ? 'Connecting to Meta...' : 'Continue with Meta (Free)'}
                </button>

                {showMetaSetupInfo && (
                  <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-slate-700 space-y-1.5">
                    <div className="font-semibold text-[#14213D]">Meta Login Setup Required (Free)</div>
                    <p>
                      Create a free Meta app at <span className="font-medium">developers.facebook.com</span>, add{' '}
                      <code className="bg-white px-1 py-0.5 rounded border border-blue-200 text-[11px] break-all">
                        {`${window.location.origin}/auth/meta/callback`}
                      </code>{' '}
                      as a Valid OAuth Redirect URI, and set <code className="font-mono">META_APP_ID</code> &amp;{' '}
                      <code className="font-mono">META_APP_SECRET</code> in Secrets.
                    </p>
                  </div>
                )}
              </div>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  or with credentials
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                    authMode === 'login' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('mobile-otp');
                    setAuthError(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer inline-flex items-center justify-center gap-1 ${
                    authMode === 'mobile-otp' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 text-[#20A66A]" />
                  Mobile OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                    authMode === 'register' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Register
                </button>
                {!adminClaimed && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('admin-claim');
                      setAuthError(null);
                    }}
                    className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                      authMode === 'admin-claim' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Admin
                  </button>
                )}
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{extractErrorMessage(authError, 'Sign-in error.')}</span>
                </div>
              )}

              {authMode === 'login' && (
                <form onSubmit={handleCredentialLogin} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Username or Email
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="username or email@example.com"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    {submittingAuth ? 'Signing In...' : 'Sign In with Password'}
                  </button>
                </form>
              )}

              {authMode === 'mobile-otp' && (
                <div className="space-y-3">
                  {(showMobileSetupInfo || !mobileConfigured) && otpStep === 'phone' && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-slate-700 space-y-1">
                      <div className="font-semibold text-[#14213D]">Twilio SMS Configuration Needed</div>
                      <p>
                        Set <code className="font-mono">TWILIO_ACCOUNT_SID</code>,{' '}
                        <code className="font-mono">TWILIO_AUTH_TOKEN</code>, and{' '}
                        <code className="font-mono">TWILIO_VERIFY_SERVICE_SID</code> (or{' '}
                        <code className="font-mono">TWILIO_PHONE_NUMBER</code>) in Secrets to deliver real SMS OTPs.
                      </p>
                    </div>
                  )}

                  {otpStep === 'phone' ? (
                    <form onSubmit={handleSendMobileOtp} className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Mobile Number (+91 India or E.164)
                        </label>
                        <input
                          type="tel"
                          required
                          value={otpPhone}
                          onChange={(e) => setOtpPhone(e.target.value)}
                          placeholder="+91 98480 12345"
                          className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Your Name (optional for new accounts)
                        </label>
                        <input
                          type="text"
                          value={otpFullName}
                          onChange={(e) => setOtpFullName(e.target.value)}
                          placeholder="Aarav Reddy"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingAuth}
                        className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Smartphone className="w-4 h-4 text-[#20A66A]" />
                        {submittingAuth ? 'Sending OTP...' : 'Send Verification OTP'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyMobileOtp} className="space-y-3">
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                        OTP sent via Twilio SMS to <span className="font-semibold">{otpMaskedPhone}</span>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Enter SMS Verification OTP
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          required
                          maxLength={8}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="6-digit OTP"
                          className="w-full h-11 px-3 rounded-xl border border-slate-200 text-center text-base font-mono tracking-[0.3em]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingAuth || otpCode.length < 4}
                        className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                      >
                        {submittingAuth ? 'Verifying...' : 'Verify OTP & Open Dashboard'}
                      </button>
                      <div className="flex items-center justify-between text-xs pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpStep('phone');
                            setOtpCode('');
                            setAuthError(null);
                          }}
                          className="text-slate-600 hover:text-[#14213D] underline cursor-pointer"
                        >
                          Change Mobile Number
                        </button>
                        <button
                          type="button"
                          disabled={otpResendWait > 0 || submittingAuth}
                          onClick={() => handleSendMobileOtp()}
                          className="text-[#14213D] font-semibold disabled:text-slate-400 cursor-pointer"
                        >
                          {otpResendWait > 0 ? `Resend in ${otpResendWait}s` : 'Resend OTP'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {authMode === 'register' && (
                <form onSubmit={handleCredentialRegister} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={regFullName}
                        onChange={(e) => setRegFullName(e.target.value)}
                        placeholder="Aarav Reddy"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                      <input
                        type="text"
                        required
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="aarav_hyd"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Email Address</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile (+91)</label>
                      <input
                        type="tel"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="+91 98480 12345"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">City</label>
                      <input
                        type="text"
                        value={regCity}
                        onChange={(e) => setRegCity(e.target.value)}
                        placeholder="Hyderabad"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    {submittingAuth ? 'Creating Account...' : 'Create Encrypted Account'}
                  </button>
                </form>
              )}

              {authMode === 'admin-claim' && !adminClaimed && (
                <form onSubmit={handleAdminClaim} className="space-y-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                    Set the initial encrypted password for the configured Super Admin account.
                    {adminEnvConfigured ? ' Server ADMIN_PASSCODE is also active.' : ''}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Admin Email</label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Admin Username (optional)</label>
                    <input
                      type="text"
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      placeholder="ridemitra_admin"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Admin Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Set Super Admin password"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full h-11 rounded-xl bg-[#14213D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-[#FFB703]" />
                    {submittingAuth ? 'Activating...' : 'Claim Super Admin Credentials'}
                  </button>
                </form>
              )}
            </>
          )}

          <p className="text-xs text-slate-500 text-center">
            By continuing, you agree to RideMitra's{' '}
            <button type="button" onClick={() => onNavigate('terms')} className="underline cursor-pointer">
              Terms
            </button>{' '}
            and{' '}
            <button type="button" onClick={() => onNavigate('privacy')} className="underline cursor-pointer">
              Privacy Policy
            </button>
            .
          </p>
        </div>
      </div>
    );
  }

  if (page === 'how-it-works') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-10">
        <div className="space-y-2">
          <h1 className="text-3xl font-extrabold text-[#14213D]">How RideMitra Works</h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Simple, transparent cost-sharing for intercity highways and daily office commutes in India.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              step: '01. Search or Publish',
              desc: 'Enter your origin, destination, and travel date in INR. Drivers publish spare seats along their planned route with optional intermediate stops.',
            },
            {
              step: '02. Book & Pay via Paytm PG',
              desc: 'Review verified driver profiles, vehicle details, and clear INR breakdown. Pay securely through Paytm Payment Gateway (UPI, Wallet, Cards, NetBanking).',
            },
            {
              step: '03. Complete & Track Tripwise',
              desc: 'Every trip payment records Paytm Order ID, Txn ID, Bank UTR, 90% driver earnings, and 10% platform commission—settled directly via Paytm PG.',
            },
          ].map((s) => (
            <div key={s.step} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
              <h2 className="text-lg font-bold text-[#14213D]">{s.step}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'safety') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-8">
        <div className="space-y-2">
          <h1 className="text-3xl font-extrabold text-[#14213D]">Trust & Safety at RideMitra</h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Every journey is backed by identity verification, masked contact privacy, and admin moderation.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              title: 'Driver Licence & Vehicle RC Verification',
              body: 'Drivers submit driving licence numbers and vehicle RC registration details reviewed by our Trust & Safety team before verification badges appear.',
            },
            {
              title: 'Zero Public Phone Exposure',
              body: 'Private mobile numbers and identity document numbers are never shown on public search listings. Contact details unlock only after booking confirmation.',
            },
            {
              title: 'Consent-Based Location & Emergency Contacts',
              body: 'Passengers and drivers can save emergency contacts and share live route milestones only with explicit permission.',
            },
            {
              title: 'Two-Way Ratings & Incident Reporting',
              body: 'Report unsafe behaviour or payment disputes directly from your Passenger Dashboard for rapid Super Admin review.',
            },
          ].map((item) => (
            <div key={item.title} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
              <ShieldCheck className="w-6 h-6 text-[#20A66A]" />
              <h2 className="text-base font-bold text-[#14213D]">{item.title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'about') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
        <h1 className="text-3xl font-extrabold text-[#14213D]">About RideMitra</h1>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
          <p>
            <strong className="text-[#14213D]">RideMitra</strong> (Your Journey. Your People. Your Savings.) is an Indian
            intercity and daily carpooling platform launching in <strong className="text-[#14213D]">Hyderabad, Telangana</strong> and connecting major corridors including Bengaluru, Vijayawada, Mumbai, Chennai, and Pune.
          </p>
          <p>
            Thousands of personal cars travel India's national highways with empty seats every day. RideMitra helps verified car owners offset fuel and FASTag toll costs while giving passengers a comfortable, affordable, and community-vetted alternative to crowded buses and last-minute surge fares.
          </p>
        </div>
      </div>
    );
  }

  if (page === 'contact') {
    const handleContactSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (profile) {
        await authFetch('/api/support-tickets', {
          method: 'POST',
          body: JSON.stringify({
            category: 'general',
            subject: `Contact Inquiry from ${contactName}`,
            description: `${contactMessage} (Reply to: ${contactEmail})`,
          }),
        });
      }
      setContactSent(true);
      showToast('Inquiry received! Our Hyderabad support team will respond shortly.', 'success');
    };

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
        <h1 className="text-3xl font-extrabold text-[#14213D]">Contact RideMitra</h1>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-[#20A66A] shrink-0" />
              <div>
                <div className="font-bold text-[#14213D]">Hyderabad Launch Office</div>
                <p className="text-xs text-slate-500 mt-0.5">HITEC City, Madhapur, Hyderabad, Telangana 500081</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-5 h-5 text-[#20A66A] shrink-0" />
              <div>
                <div className="font-bold text-[#14213D]">Support Desk</div>
                <p className="text-xs text-slate-500 mt-0.5">support@ridemitra.in</p>
              </div>
            </div>
          </div>

          <form onSubmit={handleContactSubmit} className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            {contactSent ? (
              <div className="py-6 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-[#20A66A] mx-auto" />
                <h2 className="font-bold text-[#14213D]">Message Sent</h2>
                <p className="text-xs text-slate-500">Thank you for contacting RideMitra.</p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Your Name</label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Message</label>
                  <textarea
                    rows={3}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#20A66A] text-white text-sm font-semibold cursor-pointer"
                >
                  Send Message
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    );
  }

  // Legal Policies
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">
        {page === 'terms'
          ? 'Terms and Conditions'
          : page === 'privacy'
          ? 'Privacy Policy'
          : 'Cancellation and Refund Policy'}
      </h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        {page === 'terms' && (
          <>
            <p>
              RideMitra operates as an online carpooling marketplace connecting private vehicle drivers and co-travelling passengers in India to share trip expenses in INR (₹). Drivers must hold a valid Indian driving licence, RC book, and motor insurance.
            </p>
            <p>
              RideMitra integrates Google Maps Platform features for route discovery and place selection; by using map features, users are also bound by the{' '}
              <a
                href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-[#14213D] font-medium"
              >
                Google Maps/Google Earth Additional Terms of Service
              </a>{' '}
              and{' '}
              <a
                href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-[#14213D] font-medium"
              >
                Google Privacy Policy
              </a>
              .
            </p>
          </>
        )}
        {page === 'privacy' && (
          <>
            <p>
              We collect your registered account email, display name, and optional mobile number &amp; emergency contact strictly for trip coordination and safety compliance.
            </p>
            <p>
              Phone numbers and identity verification identifiers (driving licence number, vehicle RC) are never exposed on public ride cards and are protected by server-side access control. Location permission is requested only with explicit user consent.
            </p>
          </>
        )}
        {page === 'refund-policy' && (
          <>
            <p>
              <strong className="text-[#14213D]">Driver Cancellation:</strong> If a driver cancels a scheduled ride prior to completion, seats are released cleanly and zero platform commission is charged.
            </p>
            <p>
              <strong className="text-[#14213D]">Passenger Cancellation:</strong> Passengers may cancel pending or confirmed bookings prior to trip departure from their Passenger Dashboard with full audit logging and ₹0 commission applied.
            </p>
          </>
        )}
        <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated November 2026 · RideMitra India</span>
        </div>
      </div>
    </div>
  );
}
