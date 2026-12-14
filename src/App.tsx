import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { AuthProvider, extractErrorMessage, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { HomePage } from './pages/HomePage';
import { FindRidePage } from './pages/FindRidePage';
import { OfferRidePage } from './pages/OfferRidePage';
import { PassengerDashboard } from './pages/PassengerDashboard';
import { DriverDashboard } from './pages/DriverDashboard';
import { AdminDashboard, AdminTab } from './pages/AdminDashboard';
import { InfoPage } from './pages/InfoPages';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from './pages/AuthFlowPages';
import { UserDashboardPage } from './pages/UserDashboardPage';
import { LiveTripSharePage } from './pages/LiveTripSharePage';
import { applyPageSeo } from './lib/seo';
import { AppPage } from './types/ridemitra';

const PROTECTED_PAGES: AppPage[] = ['dashboard', 'passenger', 'driver', 'offer', 'admin'];
const PUBLIC_URL_PAGES: AppPage[] = [
  'home',
  'find',
  'offer',
  'how-it-works',
  'safety',
  'about',
  'contact',
  'terms',
  'privacy',
  'refund-policy',
];

function AppShell({
  mapsEnabled,
  quotaExceeded,
}: {
  mapsEnabled: boolean;
  quotaExceeded: boolean;
}) {
  const {
    authUser,
    profile,
    roles,
    adminUser,
    loading,
    recoveryMode,
    systemStatus,
    authFetch,
    showToast,
    toasts,
    dismissToast,
  } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [initialUrlState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const pageParam = params.get('page') || '';
    const trackToken = params.get('track') || '';
    const cfOrderId = params.get('cf_order_id') || '';
    const isRecovery =
      params.get('type') === 'recovery' || hashParams.get('type') === 'recovery';

    let startPage: AppPage = 'home';
    if (trackToken) startPage = 'live-trip';
    else if (cfOrderId) {
      startPage = cfOrderId.startsWith('RM_CF_COMM_') ? 'driver' : 'passenger';
    }
    else if (isRecovery || pageParam === 'reset-password') startPage = 'reset-password';
    else if (pageParam === 'forgot-password') startPage = 'forgot-password';
    else if (pageParam === 'register') startPage = 'register';
    else if (pageParam === 'login') startPage = 'login';
    else if (pageParam === 'find') startPage = 'find';
    else if (pageParam === 'how-it-works') startPage = 'how-it-works';
    else if (pageParam === 'safety') startPage = 'safety';
    else if (pageParam === 'about') startPage = 'about';
    else if (pageParam === 'contact') startPage = 'contact';
    else if (pageParam === 'terms') startPage = 'terms';
    else if (pageParam === 'privacy') startPage = 'privacy';
    else if (pageParam === 'refund-policy') startPage = 'refund-policy';
    else if (pageParam === 'dashboard') startPage = 'dashboard';
    else if (pageParam === 'passenger') startPage = 'passenger';
    else if (pageParam === 'driver') startPage = 'driver';
    else if (pageParam === 'offer') startPage = 'offer';
    else if (pageParam === 'admin') startPage = 'admin';

    return {
      startPage,
      trackToken,
      cfOrderId,
      initialSearch: {
        from: params.get('from') || '',
        to: params.get('to') || '',
        date: params.get('date') || '',
        seats: Math.max(1, Math.min(4, Number(params.get('seats') || 1) || 1)),
      },
    };
  });

  const [currentPage, setCurrentPage] = useState<AppPage>(initialUrlState.startPage);
  const [activeTrackToken, setActiveTrackToken] = useState<string>(initialUrlState.trackToken);
  const [adminRequestedTab, setAdminRequestedTab] = useState<AdminTab>('dashboard');
  const [searchParams, setSearchParams] = useState(initialUrlState.initialSearch);

  const isSuperAdmin = Array.isArray(roles) && roles.includes('super_admin');
  const hasAdminAccess = Boolean(adminUser) || (Boolean(profile) && isSuperAdmin);
  const verifiedReturnOrderRef = React.useRef<string>('');

  useEffect(() => {
    applyPageSeo(currentPage, { from: searchParams.from, to: searchParams.to });
  }, [currentPage, searchParams.from, searchParams.to]);

  useEffect(() => {
    const onPopState = () => {
      const p = new URLSearchParams(window.location.search);
      const nextPage = (p.get('page') || 'home') as AppPage;
      const track = p.get('track') || '';
      if (track) {
        setActiveTrackToken(track);
        setCurrentPage('live-trip');
        return;
      }
      if (PUBLIC_URL_PAGES.includes(nextPage)) {
        setCurrentPage(nextPage);
        if (nextPage === 'find') {
          setSearchParams({
            from: p.get('from') || '',
            to: p.get('to') || '',
            date: p.get('date') || '',
            seats: Math.max(1, Math.min(4, Number(p.get('seats') || 1) || 1)),
          });
        }
      } else {
        setCurrentPage('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (
      window.location.search.includes('code=') ||
      window.location.search.includes('type=') ||
      window.location.search.includes('cf_order_id=')
    ) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [loading]);

  useEffect(() => {
    const orderId = initialUrlState.cfOrderId;
    if (loading || !authUser || !orderId || verifiedReturnOrderRef.current === orderId) return;
    verifiedReturnOrderRef.current = orderId;
    const purpose = orderId.startsWith('RM_CF_COMM_') ? 'driver_commission' : 'booking';
    authFetch('/api/payments/cashfree/verify', {
      method: 'POST',
      body: JSON.stringify({ purpose, orderId }),
    })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (res.ok && d.verified) {
          showToast(
            `Payment verified! Transaction ID: ${d.cashfreeDetails?.txnId || orderId}`,
            'success'
          );
        } else {
          showToast(
            d.error || `${gwName} payment is still pending. Please verify from your dashboard.`,
            'info'
          );
        }
      })
      .catch(() => {
        showToast(`Could not auto-verify ${gwName} return order. Click Verify Payment Status in your dashboard.`, 'error');
      });
  }, [authFetch, authUser, gwName, initialUrlState.cfOrderId, loading, showToast]);

  useEffect(() => {
    if (loading) return;
    if (recoveryMode && currentPage !== 'reset-password') {
      setCurrentPage('reset-password');
      return;
    }
    if (!authUser && PROTECTED_PAGES.includes(currentPage)) {
      setCurrentPage('login');
      return;
    }
    if (authUser && profile && currentPage === 'admin' && !hasAdminAccess) {
      showToast('Administrator permissions are required to access the Admin Console.', 'error');
      setCurrentPage('dashboard');
    }
  }, [authUser, currentPage, hasAdminAccess, loading, profile, recoveryMode, showToast]);

  useEffect(() => {
    const onOpenLiveTrack = (ev: Event) => {
      const token = (ev as CustomEvent<{ token?: string }>).detail?.token || '';
      if (!token) return;
      setActiveTrackToken(token);
      setCurrentPage('live-trip');
      window.history.pushState({}, '', `/?track=${encodeURIComponent(token)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('ridemitra:open-live-track', onOpenLiveTrack);
    return () => window.removeEventListener('ridemitra:open-live-track', onOpenLiveTrack);
  }, []);

  const navigate = (page: AppPage, adminTab?: AdminTab) => {
    if (adminTab) {
      setAdminRequestedTab(adminTab);
    }
    if (!loading && !authUser && PROTECTED_PAGES.includes(page)) {
      showToast('Please sign in to continue.', 'info');
      setCurrentPage('login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!loading && page === 'admin' && !hasAdminAccess) {
      showToast('Administrator permissions are required to access the Admin Console.', 'error');
      setCurrentPage(authUser ? 'dashboard' : 'login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (page !== 'live-trip' && window.location.search.includes('track=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    if (PUBLIC_URL_PAGES.includes(page)) {
      const nextUrl = page === 'home' ? '/' : `/?page=${encodeURIComponent(page)}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
    }
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHeroSearch = (params: { from: string; to: string; date: string; seats: number }) => {
    setSearchParams(params);
    const qs = new URLSearchParams({ page: 'find' });
    if (params.from.trim()) qs.set('from', params.from.trim());
    if (params.to.trim()) qs.set('to', params.to.trim());
    if (params.date) qs.set('date', params.date);
    if (params.seats > 1) qs.set('seats', String(params.seats));
    window.history.pushState({}, '', `/?${qs.toString()}`);
    setCurrentPage('find');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#172033]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Navbar currentPage={currentPage} currentAdminTab={adminRequestedTab} onNavigate={navigate} />

      <main className="flex-1">
        {currentPage === 'home' && (
          <HomePage
            mapsEnabled={mapsEnabled}
            quotaExceeded={quotaExceeded}
            onSearch={handleHeroSearch}
            onNavigate={navigate}
          />
        )}
        {currentPage === 'find' && (
          <FindRidePage
            initialParams={searchParams}
            mapsEnabled={mapsEnabled}
            quotaExceeded={quotaExceeded}
            onNavigate={navigate}
          />
        )}
        {currentPage === 'offer' && (
          authUser ? (
            <OfferRidePage
              mapsEnabled={mapsEnabled}
              quotaExceeded={quotaExceeded}
              onNavigate={navigate}
            />
          ) : (
            <LoginPage onNavigate={navigate} />
          )
        )}
        {currentPage === 'passenger' && (
          authUser ? <PassengerDashboard onNavigate={navigate} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'driver' && (
          authUser ? <DriverDashboard onNavigate={navigate} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'admin' && (
          authUser ? (
            hasAdminAccess ? (
              <AdminDashboard onNavigate={navigate} requestedTab={adminRequestedTab} />
            ) : (
              <UserDashboardPage onNavigate={navigate} />
            )
          ) : (
            <LoginPage onNavigate={navigate} />
          )
        )}
        {currentPage === 'login' && <LoginPage onNavigate={navigate} />}
        {currentPage === 'register' && <RegisterPage onNavigate={navigate} />}
        {currentPage === 'forgot-password' && <ForgotPasswordPage onNavigate={navigate} />}
        {currentPage === 'reset-password' && <ResetPasswordPage onNavigate={navigate} />}
        {currentPage === 'dashboard' && (
          authUser ? <UserDashboardPage onNavigate={navigate} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'live-trip' && (
          <LiveTripSharePage
            shareToken={activeTrackToken}
            mapsEnabled={mapsEnabled}
            quotaExceeded={quotaExceeded}
            onNavigate={navigate}
          />
        )}
        {['how-it-works', 'safety', 'about', 'contact', 'terms', 'privacy', 'refund-policy'].includes(
          currentPage
        ) && <InfoPage page={currentPage} onNavigate={navigate} />}
      </main>

      <footer className="bg-[#14213D] text-slate-300 border-t border-slate-800 pb-20 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-2 md:grid-cols-4 gap-8 text-xs">
          <div className="col-span-2 md:col-span-1 space-y-2.5">
            <button
              type="button"
              onClick={() => navigate('home')}
              aria-label="RideMitra Home"
              className="inline-flex items-center rounded-xl bg-white overflow-hidden h-12 w-44 px-2 py-1 cursor-pointer"
            >
              <img
                src="/assets/aistudio/Gemini_Generated_Image_8vvvwg8vvvwg8vvv_15bf78bf.png"
                alt="RideMitra — Share Your Ride. Share Your Journey."
                className="w-full h-full object-contain object-center"
              />
            </button>
            <p className="text-slate-400 leading-relaxed">
              Your Journey. Your People. Your Savings. Pan-India Shared Mobility Accessible From Anywhere Across India.
            </p>
            <p className="text-[11px] text-slate-400">
              ridemitra.live · info@ridemitra.live · admin@ridemitra.live · INR (₹)
            </p>
          </div>

          <div className="space-y-2">
            <div className="text-white font-semibold uppercase tracking-wider text-[11px]">Explore</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => navigate('find')} className="hover:text-white cursor-pointer">
                  Find a Ride
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('offer')} className="hover:text-white cursor-pointer">
                  Offer a Ride
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('how-it-works')}
                  className="hover:text-white cursor-pointer"
                >
                  How It Works
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('safety')} className="hover:text-white cursor-pointer">
                  Safety
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <div className="text-white font-semibold uppercase tracking-wider text-[11px]">Company & Dashboards</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => navigate('about')} className="hover:text-white cursor-pointer">
                  About Us
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('contact')} className="hover:text-white cursor-pointer">
                  Contact Us
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('dashboard')} className="hover:text-white cursor-pointer">
                  User Dashboard
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('passenger')} className="hover:text-white cursor-pointer">
                  Passenger Dashboard
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('driver')} className="hover:text-white cursor-pointer">
                  Driver Dashboard
                </button>
              </li>
              {(isSuperAdmin || Boolean(adminUser)) && (
                <li>
                  <button
                    type="button"
                    onClick={() => navigate('admin', 'dashboard')}
                    className="text-[#FFB703] hover:text-white font-semibold cursor-pointer"
                  >
                    Super Admin Console
                  </button>
                </li>
              )}
            </ul>
          </div>

          <div className="space-y-2">
            <div className="text-white font-semibold uppercase tracking-wider text-[11px]">Legal & Policies</div>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => navigate('terms')} className="hover:text-white cursor-pointer">
                  Terms and Conditions
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('privacy')} className="hover:text-white cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('refund-policy')}
                  className="hover:text-white cursor-pointer"
                >
                  Cancellation & Refund Policy
                </button>
              </li>
            </ul>
          </div>
        </div>
      </footer>

      {/* Toast Notification Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-16 md:bottom-6 right-4 z-50 space-y-2 max-w-sm w-[calc(100%-2rem)]">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-4 py-3 shadow-lg text-xs font-medium flex items-start justify-between gap-3 ${
                t.type === 'success'
                  ? 'bg-emerald-950 text-white border-emerald-700'
                  : t.type === 'error'
                  ? 'bg-rose-950 text-white border-rose-700'
                  : 'bg-[#14213D] text-white border-slate-700'
              }`}
            >
              <div className="flex items-start gap-2">
                {t.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#20A66A] shrink-0 mt-0.5" />
                ) : t.type === 'error' ? (
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 text-[#FFB703] shrink-0 mt-0.5" />
                )}
                <span>{extractErrorMessage(t.message, 'Notification')}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-slate-300 hover:text-white cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('RideMitra UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-4 shadow-sm">
            <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-lg font-bold text-[#14213D]">Something went wrong loading this view</h1>
            <p className="text-xs text-slate-600">{this.state.message}</p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl border border-slate-200 text-[#14213D] text-xs font-semibold cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const mapsEnabled = Boolean(mapsApiKey) && !quotaExceeded;

  return (
    <AppErrorBoundary>
      <AuthProvider>
        {mapsApiKey ? (
          <APIProvider
            apiKey={mapsApiKey}
            language="en"
            region="IN"
          >
            <AppShell mapsEnabled={mapsEnabled} quotaExceeded={quotaExceeded} />
          </APIProvider>
        ) : (
          <AppShell mapsEnabled={false} quotaExceeded={quotaExceeded} />
        )}
      </AuthProvider>
    </AppErrorBoundary>
  );
}
