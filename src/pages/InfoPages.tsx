import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Shield,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';

export function InfoPage({ page, onNavigate }: { page: AppPage; onNavigate: (p: AppPage) => void }) {
  const {
    profile,
    roles,
    authDomainError,
    clearAuthDomainError,
    signInWithGoogle,
    signInWithCredentials,
    registerWithCredentials,
    claimAdminCredentials,
    showToast,
    authFetch,
  } = useAuth();

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'admin-claim'>(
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

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSent, setContactSent] = useState(false);

  useEffect(() => {
    setAuthMode(page === 'register' ? 'register' : 'login');
  }, [page]);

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
  }, [page]);

  if (page === 'login' || page === 'register') {
    const handleCredentialLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmittingAuth(true);
      const ok = await signInWithCredentials(identifier.trim(), password);
      setSubmittingAuth(false);
      if (ok) {
        onNavigate('home');
      }
    };

    const handleCredentialRegister = async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmittingAuth(true);
      const ok = await registerWithCredentials({
        fullName: regFullName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        city: regCity.trim() || 'Hyderabad',
        password: regPassword,
      });
      setSubmittingAuth(false);
      if (ok) {
        onNavigate('passenger');
      }
    };

    const handleAdminClaim = async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmittingAuth(true);
      const ok = await claimAdminCredentials({
        email: adminEmail.trim(),
        username: adminUsername.trim() || undefined,
        password: adminPassword,
      });
      setSubmittingAuth(false);
      if (ok) {
        setAdminClaimed(true);
        onNavigate('admin');
      }
    };

    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-24">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#14213D] text-white flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-[#20A66A]" />
            </div>
            <h1 className="text-2xl font-bold text-[#14213D]">
              {authMode === 'register'
                ? 'Create Your RideMitra Account'
                : authMode === 'admin-claim'
                ? 'First-Run Admin Setup'
                : 'Sign In to RideMitra'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Travel as a Passenger or host seats as a Driver with encrypted credentials or Google Sign-In.
            </p>
          </div>

          {profile ? (
            <div className="space-y-3 text-center">
              <p className="text-sm font-semibold text-[#20A66A]">
                Signed in as {profile.fullName} ({profile.email})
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
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                    authMode === 'login' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                    authMode === 'register' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Register
                </button>
                {!adminClaimed && (
                  <button
                    type="button"
                    onClick={() => setAuthMode('admin-claim')}
                    className={`flex-1 py-2 rounded-lg font-semibold cursor-pointer ${
                      authMode === 'admin-claim' ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Admin Setup
                  </button>
                )}
              </div>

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

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-semibold text-slate-400">OR</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full h-11 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Continue with Google
              </button>

              {authDomainError && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-left text-xs text-amber-950 space-y-2">
                  <div className="flex items-start gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>Firebase Google Sign-In: Unauthorized Domain</span>
                  </div>
                  <p className="text-amber-900 leading-relaxed">
                    Use <strong>Sign In with Password</strong> or <strong>Register</strong> right above — both work immediately without Google popup. To enable Google Sign-In on this preview URL, add{' '}
                    <span className="font-mono font-semibold break-all">{authDomainError.hostname}</span> in Firebase Console ({authDomainError.projectId}) → Authentication → Settings → Authorized domains.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(authDomainError.hostname);
                          showToast(`Copied domain: ${authDomainError.hostname}`, 'success');
                        } catch {
                          showToast(`Domain: ${authDomainError.hostname}`, 'info');
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy Hostname
                    </button>
                    <button
                      type="button"
                      onClick={clearAuthDomainError}
                      className="text-amber-800 underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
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
              We collect your verified Google account email, display name, and optional mobile number & emergency contact strictly for trip coordination and safety compliance.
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
