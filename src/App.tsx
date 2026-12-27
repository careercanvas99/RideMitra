import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { AuthProvider, extractErrorMessage, useAuth } from './context/AuthContext';
import { MapsRuntimeProvider, useMapsRuntime } from './context/MapsContext';
import { AdSenseUnit } from './components/AdSenseUnit';
import { Navbar } from './components/Navbar';
import { ADSENSE_SLOTS } from './lib/adsense';
import { HomePage } from './pages/HomePage';
import { FindRidePage } from './pages/FindRidePage';
import { OfferRidePage } from './pages/OfferRidePage';
import { PassengerDashboard, PassengerTab } from './pages/PassengerDashboard';
import {
  PassengerHistoryPage,
  PassengerPaymentsPage,
  PassengerProfilePage,
  PassengerSupportPage,
  PassengerUpcomingPage,
} from './pages/PassengerSectionPages';
import { DriverDashboard, DriverTab } from './pages/DriverDashboard';
import {
  DriverDocumentsPage,
  DriverEarningsPage,
  DriverRidesPage,
  DriverTripwisePage,
  DriverWalletPage,
} from './pages/DriverSectionPages';
import { AdminDashboard, AdminTab } from './pages/AdminDashboard';
import {
  AdminAuditPage,
  AdminBookingsPage,
  AdminCommissionsPage,
  AdminDriversPage,
  AdminNotificationsPage,
  AdminOverviewPage,
  AdminPassengersPage,
  AdminRefundsPage,
  AdminReportsPage,
  AdminReviewsPage,
  AdminRidesPage,
  AdminSettingsPage,
  AdminSosSafetyPage,
  AdminTeamRolesPage,
  AdminTicketsPage,
  AdminTripwisePaymentsPage,
  AdminUpiSettingsPage,
  AdminUsersPage,
  AdminVerificationsPage,
} from './pages/AdminSectionPages';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { SafetyPage } from './pages/SafetyPage';
import { AboutPage } from './pages/AboutPage';
import { ContactPage } from './pages/ContactPage';
import { TermsPage } from './pages/TermsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { RefundPolicyPage } from './pages/RefundPolicyPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { UserDashboardPage } from './pages/UserDashboardPage';
import { LiveTripSharePage } from './pages/LiveTripSharePage';
import { applyPageSeo } from './lib/seo';
import { AppPage } from './types/ridemitra';

const PASSENGER_SECTION_PAGES: Record<string, PassengerTab> = {
  'passenger-upcoming': 'upcoming',
  'passenger-payments': 'payments',
  'passenger-history': 'history',
  'passenger-profile': 'profile',
  'passenger-support': 'support',
};

const DRIVER_SECTION_PAGES: Record<string, DriverTab> = {
  'driver-earnings': 'earnings',
  'driver-wallet': 'wallet',
  'driver-tripwise': 'tripwise',
  'driver-rides': 'rides',
  'driver-documents': 'documents',
};

const ADMIN_SECTION_PAGES: Record<string, AdminTab> = {
  'admin-dashboard': 'dashboard',
  'admin-team-roles': 'team-roles',
  'admin-tripwise-payments': 'tripwise-payments',
  'admin-verifications': 'verifications',
  'admin-refunds': 'refunds',
  'admin-commissions': 'commissions',
  'admin-upi-settings': 'upi-settings',
  'admin-drivers': 'drivers',
  'admin-rides': 'rides',
  'admin-bookings': 'bookings',
  'admin-reports': 'reports',
  'admin-users': 'users',
  'admin-passengers': 'passengers',
  'admin-reviews': 'reviews',
  'admin-sos-safety': 'sos-safety',
  'admin-tickets': 'tickets',
  'admin-notifications': 'notifications',
  'admin-settings': 'settings',
  'admin-audit': 'audit',
};

const PROTECTED_PAGES: AppPage[] = [
  'dashboard',
  'passenger',
  'passenger-upcoming',
  'passenger-payments',
  'passenger-history',
  'passenger-profile',
  'passenger-support',
  'driver',
  'driver-earnings',
  'driver-wallet',
  'driver-tripwise',
  'driver-rides',
  'driver-documents',
  'offer',
  'admin',
  ...(Object.keys(ADMIN_SECTION_PAGES) as AppPage[]),
];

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
  'login',
  'register',
  'forgot-password',
  'reset-password',
];

const ALL_VALID_PAGES: Set<string> = new Set([
  ...PUBLIC_URL_PAGES,
  ...PROTECTED_PAGES,
  'live-trip',
]);

function isAdminPage(page: AppPage): boolean {
  return page === 'admin' || page in ADMIN_SECTION_PAGES;
}

function resolvePageFromUrl(params: URLSearchParams, hashParams?: URLSearchParams): {
  page: AppPage;
  adminTab: AdminTab;
  passengerTab: PassengerTab;
  driverTab: DriverTab;
  trackToken: string;
  cfOrderId: string;
} {
  const pageParam = params.get('page') || '';
  const tabParam = params.get('tab') || '';
  const trackToken = params.get('track') || '';
  const cfOrderId = params.get('cf_order_id') || '';
  const isRecovery =
    params.get('type') === 'recovery' || hashParams?.get('type') === 'recovery';

  let page: AppPage = 'home';
  let adminTab: AdminTab = 'dashboard';
  let passengerTab: PassengerTab = 'upcoming';
  let driverTab: DriverTab = 'earnings';

  if (trackToken) {
    page = 'live-trip';
  } else if (cfOrderId) {
    page = cfOrderId.startsWith('RM_CF_COMM_') ? 'driver' : 'passenger';
  } else if (isRecovery || pageParam === 'reset-password') {
    page = 'reset-password';
  } else if (pageParam && ALL_VALID_PAGES.has(pageParam)) {
    page = pageParam as AppPage;
  }

  if (page in PASSENGER_SECTION_PAGES) {
    passengerTab = PASSENGER_SECTION_PAGES[page];
  } else if (page === 'passenger' && tabParam && Object.values(PASSENGER_SECTION_PAGES).includes(tabParam as PassengerTab)) {
    passengerTab = tabParam as PassengerTab;
  }

  if (page in DRIVER_SECTION_PAGES) {
    driverTab = DRIVER_SECTION_PAGES[page];
  } else if (page === 'driver' && tabParam && Object.values(DRIVER_SECTION_PAGES).includes(tabParam as DriverTab)) {
    driverTab = tabParam as DriverTab;
  }

  if (page in ADMIN_SECTION_PAGES) {
    adminTab = ADMIN_SECTION_PAGES[page];
  } else if (page === 'admin' && tabParam && Object.values(ADMIN_SECTION_PAGES).includes(tabParam as AdminTab)) {
    adminTab = tabParam as AdminTab;
  }

  return { page, adminTab, passengerTab, driverTab, trackToken, cfOrderId };
}

function AppShell({
  mapsEnabled,
  quotaExceeded,
  mapsAuthError,
  onDismissMapsBanner,
}: {
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  mapsAuthError: string | null;
  onDismissMapsBanner: () => void;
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
    const resolved = resolvePageFromUrl(params, hashParams);

    return {
      ...resolved,
      initialSearch: {
        from: params.get('from') || '',
        to: params.get('to') || '',
        date: params.get('date') || '',
        seats: Math.max(1, Math.min(4, Number(params.get('seats') || 1) || 1)),
      },
    };
  });

  const [currentPage, setCurrentPage] = useState<AppPage>(initialUrlState.page);
  const [activeTrackToken, setActiveTrackToken] = useState<string>(initialUrlState.trackToken);
  const [adminRequestedTab, setAdminRequestedTab] = useState<AdminTab>(initialUrlState.adminTab);
  const [passengerRequestedTab, setPassengerRequestedTab] = useState<PassengerTab>(initialUrlState.passengerTab);
  const [driverRequestedTab, setDriverRequestedTab] = useState<DriverTab>(initialUrlState.driverTab);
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
      const resolved = resolvePageFromUrl(p);
      if (resolved.trackToken) {
        setActiveTrackToken(resolved.trackToken);
        setCurrentPage('live-trip');
        return;
      }
      setAdminRequestedTab(resolved.adminTab);
      setPassengerRequestedTab(resolved.passengerTab);
      setDriverRequestedTab(resolved.driverTab);
      setCurrentPage(resolved.page);
      if (resolved.page === 'find') {
        setSearchParams({
          from: p.get('from') || '',
          to: p.get('to') || '',
          date: p.get('date') || '',
          seats: Math.max(1, Math.min(4, Number(p.get('seats') || 1) || 1)),
        });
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
    if (authUser && profile && isAdminPage(currentPage) && !hasAdminAccess) {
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

  const pushPageUrl = (page: AppPage) => {
    const nextUrl = page === 'home' ? '/' : `/?page=${encodeURIComponent(page)}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
  };

  const navigate = (page: AppPage, adminTab?: AdminTab) => {
    let targetPage = page;
    if (page === 'admin' && adminTab) {
      setAdminRequestedTab(adminTab);
      targetPage = (`admin-${adminTab}` as AppPage);
    } else if (page in ADMIN_SECTION_PAGES) {
      setAdminRequestedTab(ADMIN_SECTION_PAGES[page]);
    } else if (page in PASSENGER_SECTION_PAGES) {
      setPassengerRequestedTab(PASSENGER_SECTION_PAGES[page]);
    } else if (page in DRIVER_SECTION_PAGES) {
      setDriverRequestedTab(DRIVER_SECTION_PAGES[page]);
    }

    if (!loading && !authUser && PROTECTED_PAGES.includes(targetPage)) {
      showToast('Please sign in to continue.', 'info');
      setCurrentPage('login');
      pushPageUrl('login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!loading && isAdminPage(targetPage) && !hasAdminAccess) {
      showToast('Administrator permissions are required to access the Admin Console.', 'error');
      const fallback = authUser ? 'dashboard' : 'login';
      setCurrentPage(fallback);
      pushPageUrl(fallback);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (targetPage !== 'live-trip' && window.location.search.includes('track=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    if (targetPage !== 'live-trip') {
      pushPageUrl(targetPage);
    }
    setCurrentPage(targetPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePassengerTabChange = (tab: PassengerTab) => {
    setPassengerRequestedTab(tab);
    const nextPage = (`passenger-${tab}` as AppPage);
    setCurrentPage(nextPage);
    pushPageUrl(nextPage);
  };

  const handleDriverTabChange = (tab: DriverTab) => {
    setDriverRequestedTab(tab);
    const nextPage = (`driver-${tab}` as AppPage);
    setCurrentPage(nextPage);
    pushPageUrl(nextPage);
  };

  const handleAdminTabChange = (tab: AdminTab) => {
    setAdminRequestedTab(tab);
    const nextPage = (`admin-${tab}` as AppPage);
    setCurrentPage(nextPage);
    pushPageUrl(nextPage);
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

  const renderAdminSectionPage = () => {
    switch (currentPage) {
      case 'admin-dashboard':
        return <AdminOverviewPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-team-roles':
        return <AdminTeamRolesPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-tripwise-payments':
        return <AdminTripwisePaymentsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-verifications':
        return <AdminVerificationsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-refunds':
        return <AdminRefundsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-commissions':
        return <AdminCommissionsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-upi-settings':
        return <AdminUpiSettingsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-drivers':
        return <AdminDriversPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-rides':
        return <AdminRidesPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-bookings':
        return <AdminBookingsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-reports':
        return <AdminReportsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-users':
        return <AdminUsersPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-passengers':
        return <AdminPassengersPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-reviews':
        return <AdminReviewsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-sos-safety':
        return <AdminSosSafetyPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-tickets':
        return <AdminTicketsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-notifications':
        return <AdminNotificationsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-settings':
        return <AdminSettingsPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      case 'admin-audit':
        return <AdminAuditPage onNavigate={navigate} onTabChange={handleAdminTabChange} />;
      default:
        return (
          <AdminDashboard
            onNavigate={navigate}
            requestedTab={adminRequestedTab}
            onTabChange={handleAdminTabChange}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#172033]">
      {(quotaExceeded || mapsAuthError) && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3">
          <span className="text-center">
            {quotaExceeded ? (
              <>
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
              </>
            ) : (
              <>
                Google Maps could not authorize this domain ({mapsAuthError}). Using estimated Pan-India map fallback. Check HTTP referrer restrictions, billing, and enabled APIs in Google Cloud Console.
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onDismissMapsBanner}
            aria-label="Dismiss map notice"
            className="p-1 rounded hover:bg-amber-100 text-amber-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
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

        {/* Dedicated Passenger Dashboard & Separate Respective Section Pages */}
        {currentPage === 'passenger' && (
          authUser ? (
            <PassengerDashboard
              onNavigate={navigate}
              requestedTab={passengerRequestedTab}
              onTabChange={handlePassengerTabChange}
            />
          ) : (
            <LoginPage onNavigate={navigate} />
          )
        )}
        {currentPage === 'passenger-upcoming' && (
          authUser ? <PassengerUpcomingPage onNavigate={navigate} onTabChange={handlePassengerTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'passenger-payments' && (
          authUser ? <PassengerPaymentsPage onNavigate={navigate} onTabChange={handlePassengerTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'passenger-history' && (
          authUser ? <PassengerHistoryPage onNavigate={navigate} onTabChange={handlePassengerTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'passenger-profile' && (
          authUser ? <PassengerProfilePage onNavigate={navigate} onTabChange={handlePassengerTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'passenger-support' && (
          authUser ? <PassengerSupportPage onNavigate={navigate} onTabChange={handlePassengerTabChange} /> : <LoginPage onNavigate={navigate} />
        )}

        {/* Dedicated Driver Dashboard & Separate Respective Section Pages */}
        {currentPage === 'driver' && (
          authUser ? (
            <DriverDashboard
              onNavigate={navigate}
              requestedTab={driverRequestedTab}
              onTabChange={handleDriverTabChange}
            />
          ) : (
            <LoginPage onNavigate={navigate} />
          )
        )}
        {currentPage === 'driver-earnings' && (
          authUser ? <DriverEarningsPage onNavigate={navigate} onTabChange={handleDriverTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'driver-wallet' && (
          authUser ? <DriverWalletPage onNavigate={navigate} onTabChange={handleDriverTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'driver-tripwise' && (
          authUser ? <DriverTripwisePage onNavigate={navigate} onTabChange={handleDriverTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'driver-rides' && (
          authUser ? <DriverRidesPage onNavigate={navigate} onTabChange={handleDriverTabChange} /> : <LoginPage onNavigate={navigate} />
        )}
        {currentPage === 'driver-documents' && (
          authUser ? <DriverDocumentsPage onNavigate={navigate} onTabChange={handleDriverTabChange} /> : <LoginPage onNavigate={navigate} />
        )}

        {/* Dedicated Admin Console & Separate Respective Section Pages */}
        {isAdminPage(currentPage) && (
          authUser ? (
            hasAdminAccess ? (
              renderAdminSectionPage()
            ) : (
              <UserDashboardPage onNavigate={navigate} />
            )
          ) : (
            <LoginPage onNavigate={navigate} />
          )
        )}

        {/* Separate Auth Pages */}
        {currentPage === 'login' && <LoginPage onNavigate={navigate} />}
        {currentPage === 'register' && <RegisterPage onNavigate={navigate} />}
        {currentPage === 'forgot-password' && <ForgotPasswordPage onNavigate={navigate} />}
        {currentPage === 'reset-password' && <ResetPasswordPage onNavigate={navigate} />}

        {/* Separate Account & Live Share Pages */}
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

        {/* Separate Information & Legal Pages */}
        {currentPage === 'how-it-works' && <HowItWorksPage onNavigate={navigate} />}
        {currentPage === 'safety' && <SafetyPage onNavigate={navigate} />}
        {currentPage === 'about' && <AboutPage onNavigate={navigate} />}
        {currentPage === 'contact' && <ContactPage onNavigate={navigate} />}
        {currentPage === 'terms' && <TermsPage onNavigate={navigate} />}
        {currentPage === 'privacy' && <PrivacyPage onNavigate={navigate} />}
        {currentPage === 'refund-policy' && <RefundPolicyPage onNavigate={navigate} />}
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-4 empty:hidden">
          <AdSenseUnit
            page={currentPage}
            slotId={ADSENSE_SLOTS.footer}
            format="horizontal"
            variant="dark"
          />
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-slate-400">
          <span>© {new Date().getFullYear()} RideMitra (ridemitra.live) · All prices in INR (₹).</span>
          <span>Hyderabad · Bengaluru · Mumbai · Pune · Delhi NCR · Chennai · Kolkata · Ahmedabad &amp; All India</span>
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

function MapsShellRoot({
  mapsAuthError,
  bannerDismissed,
  onDismissMapsBanner,
}: {
  mapsAuthError: string | null;
  bannerDismissed: boolean;
  onDismissMapsBanner: () => void;
}) {
  const { apiKey, mapsEnabled, quotaExceeded } = useMapsRuntime();
  const mapFallbackActive = quotaExceeded || Boolean(mapsAuthError);

  return (
    <AuthProvider>
      {apiKey ? (
        <APIProvider
          apiKey={apiKey}
          libraries={['marker']}
          language="en"
          region="IN"
        >
          <AppShell
            mapsEnabled={mapsEnabled && !mapsAuthError}
            quotaExceeded={mapFallbackActive && !bannerDismissed ? quotaExceeded : false}
            mapsAuthError={!bannerDismissed ? mapsAuthError : null}
            onDismissMapsBanner={onDismissMapsBanner}
          />
        </APIProvider>
      ) : (
        <AppShell
          mapsEnabled={false}
          quotaExceeded={!bannerDismissed ? quotaExceeded : false}
          mapsAuthError={!bannerDismissed ? mapsAuthError : null}
          onDismissMapsBanner={onDismissMapsBanner}
        />
      )}
    </AuthProvider>
  );
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [mapsAuthError, setMapsAuthError] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => {
      setQuotaExceeded(true);
      setBannerDismissed(false);
    };
    const onAuthFailure = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string }>).detail;
      setMapsAuthError(detail?.reason || 'AuthenticationFailed');
      setBannerDismissed(false);
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    window.addEventListener('gmp-auth-failure', onAuthFailure);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('gmp-auth-failure', onAuthFailure);
    };
  }, []);

  return (
    <AppErrorBoundary>
      <MapsRuntimeProvider quotaExceeded={quotaExceeded || Boolean(mapsAuthError)}>
        <MapsShellRoot
          mapsAuthError={mapsAuthError}
          bannerDismissed={bannerDismissed}
          onDismissMapsBanner={() => setBannerDismissed(true)}
        />
      </MapsRuntimeProvider>
    </AppErrorBoundary>
  );
}
