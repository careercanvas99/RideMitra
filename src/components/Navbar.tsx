import { Compass, Home, PlusCircle, ShieldCheck, User } from 'lucide-react';
import { AppPage } from '../types/ridemitra';
import { useAuth } from '../context/AuthContext';
import type { AdminTab } from '../pages/AdminDashboard';

interface NavbarProps {
  currentPage: AppPage;
  currentAdminTab?: AdminTab;
  onNavigate: (page: AppPage, adminTab?: AdminTab) => void;
}

const ADMIN_NAV_LINKS: Array<{
  tab: AdminTab;
  label: string;
  permission: string;
}> = [
  { tab: 'dashboard', label: 'Overview', permission: 'dashboard' },
  { tab: 'compliance-kyc', label: 'Aadhaar & KYC', permission: 'compliance_kyc' },
  { tab: 'team-roles', label: 'Team Roles', permission: 'team_roles' },
  { tab: 'users', label: 'Users', permission: 'users' },
  { tab: 'drivers', label: 'Drivers', permission: 'drivers' },
  { tab: 'rides', label: 'Rides', permission: 'rides' },
  { tab: 'bookings', label: 'Bookings', permission: 'bookings' },
  { tab: 'passengers', label: 'Passengers', permission: 'passengers' },
  { tab: 'tripwise-payments', label: 'Tripwise Payments', permission: 'tripwise_payments' },
  { tab: 'commissions', label: 'Commissions', permission: 'commissions' },
  { tab: 'verifications', label: 'Pay Verifications', permission: 'payment_verification' },
  { tab: 'upi-settings', label: 'UPI & QR', permission: 'upi_settings' },
  { tab: 'reports', label: 'Reports', permission: 'reports' },
  { tab: 'reviews', label: 'Reviews', permission: 'reviews' },
  { tab: 'tickets', label: 'Tickets', permission: 'tickets' },
  { tab: 'notifications', label: 'Broadcasts', permission: 'notifications' },
  { tab: 'settings', label: 'Safeguards', permission: 'settings' },
  { tab: 'audit', label: 'Audit Logs', permission: 'audit' },
];

export function Navbar({ currentPage, currentAdminTab, onNavigate }: NavbarProps) {
  const { userAccount, profile, roles, adminUser } = useAuth();
  const safeRoles = Array.isArray(roles) ? roles : [];
  const isAdmin = safeRoles.includes('super_admin') || Boolean(adminUser);
  const isFullAdmin =
    safeRoles.includes('super_admin') ||
    adminUser?.role === 'super_admin' ||
    Boolean(adminUser?.permissions?.includes('all'));
  const isDriver = safeRoles.includes('driver');
  const isSignedIn = Boolean(userAccount || profile);

  const hasAdminPerm = (perm: string) => {
    if (!isAdmin) return false;
    if (isFullAdmin) return true;
    return Boolean(adminUser?.permissions?.includes(perm));
  };

  const visibleAdminNavLinks = ADMIN_NAV_LINKS.filter((item) => hasAdminPerm(item.permission));

  const accountTarget: AppPage = userAccount
    ? userAccount.aadhaarStatus !== 'VERIFIED'
      ? 'aadhaar-verify'
      : 'dashboard'
    : profile
    ? 'passenger'
    : 'login';

  const displayName = (
    adminUser?.fullName ||
    userAccount?.fullName ||
    profile?.fullName ||
    adminUser?.email ||
    userAccount?.email ||
    profile?.email ||
    'Account'
  ).split(' ')[0];

  return (
    <>
      {/* Desktop & Tablet 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Logo */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="RideMitra Home"
            className="shrink-0 flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 rounded-lg overflow-hidden h-12 w-44 sm:w-48 bg-white"
          >
            <img
              src="/assets/aistudio/Gemini_Generated_Image_u2okrnu2okrnu2ok_9c4a15cb.png"
              alt="RideMitra — Share Journeys, Save Costs, Go Green"
              className="w-full h-full object-cover object-center scale-[1.28] mix-blend-multiply"
            />
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-[#172033]">
            <button
              type="button"
              onClick={() => onNavigate('find')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                currentPage === 'find'
                  ? 'border-blue-600 text-[#14213D] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-[#14213D]'
              }`}
            >
              Find a Ride
            </button>
            <button
              type="button"
              onClick={() => onNavigate('offer')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                currentPage === 'offer'
                  ? 'border-blue-600 text-[#14213D] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-[#14213D]'
              }`}
            >
              Offer a Ride
            </button>
            <button
              type="button"
              onClick={() => onNavigate('how-it-works')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                currentPage === 'how-it-works'
                  ? 'border-blue-600 text-[#14213D] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-[#14213D]'
              }`}
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => onNavigate('safety')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                currentPage === 'safety'
                  ? 'border-blue-600 text-[#14213D] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-[#14213D]'
              }`}
            >
              Safety
            </button>
            {(isSignedIn || isAdmin) && (
              <button
                type="button"
                onClick={() => onNavigate(isDriver ? 'driver' : isSignedIn ? accountTarget : 'dashboard')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  ['dashboard', 'aadhaar-verify', 'passenger', 'driver'].includes(currentPage)
                    ? 'border-blue-600 text-[#14213D] font-semibold'
                    : 'border-transparent text-slate-600 hover:text-[#14213D]'
                }`}
              >
                {userAccount && userAccount.aadhaarStatus !== 'VERIFIED'
                  ? 'Verify Aadhaar'
                  : isDriver
                  ? 'Driver Hub'
                  : 'User Dashboard'}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('admin', currentAdminTab || 'dashboard')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  currentPage === 'admin' || currentPage === 'admin-login'
                    ? 'border-blue-600 text-blue-700 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-[#14213D]'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                Admin Console
              </button>
            )}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => onNavigate('admin', currentAdminTab || 'dashboard')}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#14213D] hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] inline-flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                {displayName} · {adminUser?.roleName || 'Admin'}
              </button>
            ) : isSignedIn ? (
              <button
                type="button"
                onClick={() => onNavigate(accountTarget)}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
              >
                {userAccount && userAccount.aadhaarStatus !== 'VERIFIED'
                  ? `${displayName} · Verify ID`
                  : `${displayName} · Dashboard`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Admin All-Requirements Navigation Menu Bar (visible across entire app when signed in as Admin) */}
        {isAdmin && (
          <nav
            aria-label="Admin Requirements Navigation"
            className="bg-slate-900 text-slate-200 border-t border-slate-800"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 h-11 flex items-center gap-1.5 overflow-x-auto text-xs">
              <span className="shrink-0 font-semibold text-emerald-400 pr-2 border-r border-slate-700 mr-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin Menu
              </span>
              {visibleAdminNavLinks.map((item) => {
                const isActive =
                  (currentPage === 'admin' || currentPage === 'admin-login') &&
                  (currentAdminTab || 'dashboard') === item.tab;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => onNavigate('admin', item.tab)}
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              <span className="shrink-0 h-4 w-px bg-slate-700 mx-1" />
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  currentPage === 'dashboard'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                User Profile
              </button>
              <button
                type="button"
                onClick={() => onNavigate('passenger')}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  currentPage === 'passenger'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                Passenger View
              </button>
              <button
                type="button"
                onClick={() => onNavigate('driver')}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  currentPage === 'driver'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                Driver View
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Mobile Bottom Tab Bar (under 15% mobile sticky height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 h-14"
      >
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            currentPage === 'home' ? 'text-blue-600' : 'text-slate-600'
          }`}
        >
          <Home className="w-5 h-5" />
          <span className="mt-0.5">Home</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('find')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            currentPage === 'find' ? 'text-blue-600' : 'text-slate-600'
          }`}
        >
          <Compass className="w-5 h-5" />
          <span className="mt-0.5">Find</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('offer')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            currentPage === 'offer' ? 'text-blue-600' : 'text-slate-600'
          }`}
        >
          <PlusCircle className="w-5 h-5" />
          <span className="mt-0.5">Offer</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate(isAdmin ? 'admin' : isSignedIn ? accountTarget : 'login')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            ['dashboard', 'aadhaar-verify', 'passenger', 'driver', 'admin', 'admin-login', 'login', 'register'].includes(currentPage)
              ? 'text-blue-600'
              : 'text-slate-600'
          }`}
        >
          {isAdmin ? <ShieldCheck className="w-5 h-5" /> : <User className="w-5 h-5" />}
          <span className="mt-0.5">
            {isAdmin
              ? 'Admin'
              : isSignedIn
              ? userAccount && userAccount.aadhaarStatus !== 'VERIFIED'
                ? 'Verify ID'
                : 'Account'
              : 'Sign In'}
          </span>
        </button>
      </nav>
    </>
  );
}
