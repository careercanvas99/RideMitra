import { Compass, Home, LogOut, PlusCircle, ShieldCheck, User } from 'lucide-react';
import { AppPage } from '../types/ridemitra';
import { useAuth } from '../context/AuthContext';
import type { AdminTab } from '../pages/AdminDashboard';

interface NavbarProps {
  currentPage: AppPage;
  currentAdminTab?: AdminTab;
  onNavigate: (page: AppPage, adminTab?: AdminTab) => void;
}

export function Navbar({ currentPage, currentAdminTab, onNavigate }: NavbarProps) {
  const { userAccount, profile, roles, adminUser, logoutAll } = useAuth();
  const safeRoles = Array.isArray(roles) ? roles : [];
  const isAdmin = safeRoles.includes('super_admin') || Boolean(adminUser);
  const isDriver = safeRoles.includes('driver');
  const isSignedIn = Boolean(userAccount || profile);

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

          {/* Zone 3: Primary Action + Logout */}
          <div className="flex items-center gap-2 shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => onNavigate('admin', currentAdminTab || 'dashboard')}
                className="px-3.5 py-2 text-sm font-semibold text-white bg-[#14213D] hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] inline-flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="hidden sm:inline">{displayName} · </span>
                <span>{adminUser?.roleName || 'Admin'}</span>
              </button>
            ) : isSignedIn ? (
              <button
                type="button"
                onClick={() => onNavigate(accountTarget)}
                className="px-3.5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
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

            {(isSignedIn || isAdmin) && (
              <button
                type="button"
                onClick={async () => {
                  await logoutAll();
                  onNavigate('home');
                }}
                aria-label="Logout"
                className="px-3 py-2 text-xs sm:text-sm font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] inline-flex items-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout</span>
              </button>
            )}
          </div>
        </div>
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
