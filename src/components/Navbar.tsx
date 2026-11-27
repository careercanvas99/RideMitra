import { Compass, Home, PlusCircle, ShieldCheck, User } from 'lucide-react';
import { AppPage } from '../types/ridemitra';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
}

export function Navbar({ currentPage, onNavigate }: NavbarProps) {
  const { profile, roles } = useAuth();
  const safeRoles = Array.isArray(roles) ? roles : [];
  const isAdmin = safeRoles.includes('super_admin');
  const isDriver = safeRoles.includes('driver');

  return (
    <>
      {/* Desktop & Tablet 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Logo */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="RideMitra Home"
            className="shrink-0 flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#20A66A] rounded-lg overflow-hidden h-12 w-44 sm:w-48 bg-white"
          >
            <img
              src="/assets/aistudio/Gemini_Generated_Image_u2okrnu2okrnu2ok_9c4a15cb.png"
              alt="RideMitra — Share Journeys, Save Costs, Go Green"
              className="w-full h-full object-cover object-center scale-[1.28] mix-blend-multiply"
            />
          </button>

          {/* Zone 2: 4-5 concise single-line text links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#172033]">
            <button
              type="button"
              onClick={() => onNavigate('find')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                currentPage === 'find'
                  ? 'border-[#20A66A] text-[#14213D] font-semibold'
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
                  ? 'border-[#20A66A] text-[#14213D] font-semibold'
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
                  ? 'border-[#20A66A] text-[#14213D] font-semibold'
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
                  ? 'border-[#20A66A] text-[#14213D] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-[#14213D]'
              }`}
            >
              Safety
            </button>
            {profile && (
              <button
                type="button"
                onClick={() => onNavigate(isAdmin ? 'admin' : isDriver ? 'driver' : 'passenger')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  currentPage === 'passenger' || currentPage === 'driver' || currentPage === 'admin'
                    ? 'border-[#20A66A] text-[#14213D] font-semibold'
                    : 'border-transparent text-slate-600 hover:text-[#14213D]'
                }`}
              >
                {isAdmin ? 'Admin Console' : isDriver ? 'Driver Hub' : 'My Trips'}
              </button>
            )}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {profile ? (
              <button
                type="button"
                onClick={() => onNavigate('passenger')}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#14213D] rounded-xl hover:bg-[#1e2f54] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
              >
                {(profile.fullName || profile.email || 'Account').split(' ')[0]} · Account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#14213D] rounded-xl hover:bg-[#1e2f54] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
              >
                Sign In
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
            currentPage === 'home' ? 'text-[#20A66A]' : 'text-slate-600'
          }`}
        >
          <Home className="w-5 h-5" />
          <span className="mt-0.5">Home</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('find')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            currentPage === 'find' ? 'text-[#20A66A]' : 'text-slate-600'
          }`}
        >
          <Compass className="w-5 h-5" />
          <span className="mt-0.5">Find</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('offer')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            currentPage === 'offer' ? 'text-[#20A66A]' : 'text-slate-600'
          }`}
        >
          <PlusCircle className="w-5 h-5" />
          <span className="mt-0.5">Offer</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate(profile ? (isAdmin ? 'admin' : 'passenger') : 'login')}
          className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
            ['passenger', 'driver', 'admin', 'login'].includes(currentPage)
              ? 'text-[#20A66A]'
              : 'text-slate-600'
          }`}
        >
          {isAdmin ? <ShieldCheck className="w-5 h-5" /> : <User className="w-5 h-5" />}
          <span className="mt-0.5">{profile ? (isAdmin ? 'Admin' : 'Trips') : 'Sign In'}</span>
        </button>
      </nav>
    </>
  );
}
