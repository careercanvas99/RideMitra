import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  MapPin,
  Shield,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { extractErrorMessage, useAuth, validateRegistrationFields } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';

export function InfoPage({ page, onNavigate }: { page: AppPage; onNavigate: (p: AppPage) => void }) {
  const {
    profile,
    roles,
    sendMobileOtp,
    verifyMobileOtp,
    showToast,
    authFetch,
  } = useAuth();

  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [mobileConfigured, setMobileConfigured] = useState(false);
  const [showMobileSetupInfo, setShowMobileSetupInfo] = useState(false);
  const [otpPhone, setOtpPhone] = useState('');
  const [otpFullName, setOtpFullName] = useState('');
  const [otpDateOfBirth, setOtpDateOfBirth] = useState('');
  const [otpGender, setOtpGender] = useState('');
  const [otpAddress, setOtpAddress] = useState('');
  const [otpCity, setOtpCity] = useState('Hyderabad');
  const [otpIsNewUser, setOtpIsNewUser] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMaskedPhone, setOtpMaskedPhone] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpResendWait, setOtpResendWait] = useState(0);
  const [redirectInfo, setRedirectInfo] = useState<{
    target: 'passenger' | 'driver' | 'admin';
    isNewUser: boolean;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const resolveDashboardTarget = (
    userRoles: string[],
    explicit?: 'passenger' | 'driver' | 'admin'
  ): 'passenger' | 'driver' | 'admin' => {
    if (explicit) return explicit;
    if (userRoles.includes('super_admin')) return 'admin';
    if (userRoles.includes('driver')) return 'driver';
    return 'passenger';
  };

  useEffect(() => {
    setAuthError(null);
    setShowMobileSetupInfo(false);
    setOtpStep('phone');
    setOtpCode('');
    setOtpIsNewUser(false);
    setRedirectInfo(null);
  }, [page]);

  useEffect(() => {
    if (otpResendWait <= 0) return;
    const t = window.setTimeout(() => setOtpResendWait((w) => Math.max(0, w - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpResendWait]);

  useEffect(() => {
    if (!redirectInfo) return;
    const t = window.setTimeout(() => {
      onNavigate(redirectInfo.target);
    }, 900);
    return () => window.clearTimeout(t);
  }, [redirectInfo, onNavigate]);

  useEffect(() => {
    if (page !== 'login' && page !== 'register') return;
    fetch('/api/auth/mobile/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.configured === 'boolean') {
          setMobileConfigured(d.configured);
        }
      })
      .catch(() => {});
  }, [page]);

  if (page === 'login' || page === 'register') {
    const registrationCheck = validateRegistrationFields({
      fullName: otpFullName,
      dateOfBirth: otpDateOfBirth,
      address: otpAddress,
      gender: otpGender,
      city: otpCity,
    });
    const isRegistrationReady = registrationCheck.ok;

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
        setOtpIsNewUser(Boolean(res.isNewUser));
        setOtpMaskedPhone(res.maskedPhone || otpPhone.trim());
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
      if (otpIsNewUser && !registrationCheck.ok) {
        setAuthError(registrationCheck.error || 'Please complete all required registration fields.');
        return;
      }
      setSubmittingAuth(true);
      const res = await verifyMobileOtp({
        phone: otpPhone.trim(),
        otp: otpCode.trim(),
        isNewUser: otpIsNewUser,
        fullName: otpFullName.trim() || undefined,
        dateOfBirth: otpDateOfBirth.trim() || undefined,
        address: otpAddress.trim() || undefined,
        gender: otpGender || undefined,
        city: otpCity.trim() || 'Hyderabad',
      });
      setSubmittingAuth(false);
      if (res.ok) {
        const target = resolveDashboardTarget(res.roles || ['passenger'], res.redirectTo);
        setRedirectInfo({ target, isNewUser: Boolean(res.isNewUser ?? otpIsNewUser) });
      } else {
        if (res.requiresRegistration) {
          setOtpIsNewUser(true);
        }
        if (res.error) {
          setAuthError(res.error);
        }
      }
    };

    const dashboardLabel =
      redirectInfo?.target === 'admin'
        ? 'Super Admin Console'
        : redirectInfo?.target === 'driver'
        ? 'Driver Dashboard'
        : 'Passenger Dashboard';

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
              {otpStep === 'verify' && otpIsNewUser
                ? 'Complete Mobile Registration'
                : 'Sign In with Mobile OTP'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              {otpStep === 'verify' && otpIsNewUser
                ? 'New mobile number detected. Fill in your registration details and enter the Supabase SMS OTP to save your profile and open your dashboard.'
                : 'Enter your mobile number to receive a Supabase Auth SMS OTP. New numbers automatically open the registration form before completing sign-in.'}
            </p>
          </div>

          {redirectInfo ? (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#20A66A] mx-auto" />
              <div className="text-base font-bold text-[#14213D]">
                {redirectInfo.isNewUser
                  ? 'Registration & Mobile Verification Successful!'
                  : 'Mobile OTP Verified!'}
              </div>
              <p className="text-xs text-emerald-900">
                Redirecting you to your <span className="font-semibold">{dashboardLabel}</span>...
              </p>
              <button
                type="button"
                onClick={() => onNavigate(redirectInfo.target)}
                className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white text-sm font-semibold cursor-pointer"
              >
                Open {dashboardLabel} Now
              </button>
            </div>
          ) : profile ? (
            <div className="space-y-3 text-center">
              <p className="text-sm font-semibold text-[#20A66A]">
                Signed in as {String(profile.fullName || 'RideMitra User')} (
                {String(profile.phone || profile.email || '')})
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
            <div className="space-y-3">
              {authError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{extractErrorMessage(authError, 'Sign-in error.')}</span>
                </div>
              )}

              {(showMobileSetupInfo || !mobileConfigured) && otpStep === 'phone' && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-slate-700 space-y-1">
                  <div className="font-semibold text-[#14213D]">Supabase Auth Phone OTP Setup</div>
                  <p>
                    Set <code className="font-mono">SUPABASE_URL</code> and{' '}
                    <code className="font-mono">SUPABASE_ANON_KEY</code> in Secrets, and enable the{' '}
                    <span className="font-semibold">Phone</span> provider inside Supabase Dashboard → Authentication → Providers.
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
                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4 text-[#20A66A]" />
                    {submittingAuth ? 'Sending Supabase OTP...' : 'Send Verification OTP'}
                  </button>
                  <p className="text-[11px] text-slate-500 text-center">
                    SMS OTP verification via Supabase Auth is required for every new and existing mobile number.
                  </p>
                </form>
              ) : (
                <form onSubmit={handleVerifyMobileOtp} className="space-y-3">
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                    {otpIsNewUser ? (
                      <>
                        New number <span className="font-semibold">{otpMaskedPhone}</span> — Supabase OTP sent via SMS. Complete your registration details &amp; enter OTP.
                      </>
                    ) : (
                      <>
                        Supabase OTP sent via SMS to <span className="font-semibold">{otpMaskedPhone}</span>.
                      </>
                    )}
                  </div>

                  {otpIsNewUser && (
                    <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#14213D]">
                        New User Registration Details
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Full Name <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={otpFullName}
                          onChange={(e) => setOtpFullName(e.target.value)}
                          placeholder="Enter your full name"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Date of Birth <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="date"
                            required
                            max={new Date().toISOString().slice(0, 10)}
                            value={otpDateOfBirth}
                            onChange={(e) => setOtpDateOfBirth(e.target.value)}
                            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Gender <span className="text-rose-600">*</span>
                          </label>
                          <select
                            required
                            value={otpGender}
                            onChange={(e) => setOtpGender(e.target.value)}
                            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                          >
                            <option value="">Select gender</option>
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                            <option value="other">Other</option>
                            <option value="prefer_not_to_say">Prefer not to say</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Address <span className="text-rose-600">*</span>
                        </label>
                        <textarea
                          required
                          minLength={4}
                          rows={2}
                          value={otpAddress}
                          onChange={(e) => setOtpAddress(e.target.value)}
                          placeholder="House/Flat No., Street, Area, Landmark"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Home City
                        </label>
                        <input
                          type="text"
                          value={otpCity}
                          onChange={(e) => setOtpCity(e.target.value)}
                          placeholder="Hyderabad"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Enter SMS Verification OTP <span className="text-rose-600">*</span>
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
                    disabled={
                      submittingAuth ||
                      otpCode.length < 4 ||
                      (otpIsNewUser && !isRegistrationReady)
                    }
                    className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    {submittingAuth
                      ? 'Verifying...'
                      : otpIsNewUser
                      ? 'Verify OTP, Register & Open Dashboard'
                      : 'Verify OTP & Open Dashboard'}
                  </button>
                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStep('phone');
                        setOtpCode('');
                        setOtpIsNewUser(false);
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
