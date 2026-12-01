import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAuth, validatePasswordStrengthClient } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';
import { AdminDashboard, AdminTab } from './AdminDashboard';

export function ComplianceAdminPage({
  onNavigate,
  requestedTab,
}: {
  onNavigate: (page: AppPage, adminTab?: AdminTab) => void;
  requestedTab?: AdminTab;
}) {
  const {
    roles,
    adminUser,
    adminBootstrapped,
    loading,
    bootstrapAdmin,
    loginAdmin,
  } = useAuth();

  const isSuperAdmin = Array.isArray(roles) && roles.includes('super_admin');

  // Auth form states (default to 'login' while loading so we never flash First-Run Setup)
  const [authTab, setAuthTab] = useState<'login' | 'bootstrap'>('login');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) {
      setAuthTab(adminBootstrapped ? 'login' : 'bootstrap');
    }
  }, [adminBootstrapped, loading]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    const res = await loginAdmin({
      email: email.trim().toLowerCase(),
      password,
    });
    setAuthSubmitting(false);
    if (!res.ok) {
      setAuthError(res.error || 'Administrator login failed.');
      return;
    }
    onNavigate('admin', requestedTab || 'dashboard');
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const pwdCheck = validatePasswordStrengthClient(password);
    if (!pwdCheck.ok) {
      setAuthError(pwdCheck.error || 'Please use a stronger administrator password.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Password and Confirm Password must match.');
      return;
    }
    setAuthSubmitting(true);
    const res = await bootstrapAdmin({
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      password,
      confirmPassword,
    });
    setAuthSubmitting(false);
    if (!res.ok) {
      setAuthError(res.error || 'Could not create initial administrator account.');
      return;
    }
    onNavigate('admin', requestedTab || 'dashboard');
  };

  // Once signed in as an admin or super_admin, render the full Admin Console with Navigation Menu Bar
  if (adminUser || isSuperAdmin) {
    return <AdminDashboard onNavigate={onNavigate} requestedTab={requestedTab} />;
  }

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-140px)] bg-white py-12 px-4 sm:px-6 flex items-center justify-center">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Loader2 className="w-7 h-7 text-blue-600 animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Checking administrator session...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Admin Login / First-Run Setup View
  return (
    <div className="min-h-[calc(100vh-140px)] bg-white py-12 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-blue-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            {authTab === 'bootstrap' ? 'Initialize Administrator Account' : 'Administrator Login'}
          </h1>
          <p className="text-sm text-slate-600">
            {authTab === 'bootstrap'
              ? 'No administrator account exists yet. Create the first super-administrator account.'
              : 'Sign in for full administrative governance, Aadhaar KYC compliance, and team role management.'}
          </p>
        </div>

        {!adminBootstrapped && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setAuthTab('bootstrap');
                setAuthError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold cursor-pointer ${
                authTab === 'bootstrap' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              First-Run Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setAuthError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold cursor-pointer ${
                authTab === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Admin Sign In
            </button>
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        {authTab === 'bootstrap' ? (
          <form onSubmit={handleBootstrapSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Administrator Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Compliance Administrator"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Administrator Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Strong Password
              </label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars, mixed case, digit, symbol"
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirm Password
              </label>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {authSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {authSubmitting ? 'Creating Administrator...' : 'Create Administrator Account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Administrator Email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  className="w-full h-11 pl-10 pr-10 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {authSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {authSubmitting ? 'Signing In...' : 'Login as Administrator'}
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-200 text-center text-xs">
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
          >
            Return to User Login
          </button>
        </div>
      </div>
    </div>
  );
}
