import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useAuth, validatePasswordStrengthClient } from '../context/AuthContext';
import { AadhaarStatus, AppPage } from '../types/ridemitra';

interface ComplianceStats {
  totalRegisteredUsers: number;
  emailVerifiedUsers: number;
  aadhaarVerifiedUsers: number;
  pendingAadhaarVerification: number;
  failedVerification: number;
  suspendedUsers: number;
}

interface ComplianceUserRow {
  id: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  city: string;
  state: string;
  pinCode: string;
  emailVerified: boolean;
  aadhaarStatus: AadhaarStatus;
  verificationMethod: string;
  accountStatus: string;
  suspensionReason: string;
  createdAt: string;
  verificationRef: {
    providerName: string;
    providerTransactionId: string;
    maskedAadhaar: string;
    alternativeIdType: string;
    alternativeIdLast4: string;
    alternativeReason: string;
    consentAccepted: boolean;
    consentTimestamp: string | null;
  } | null;
}

const AADHAAR_BADGE_CLASS: Record<string, string> = {
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  NOT_STARTED: 'bg-slate-100 text-slate-700 border-slate-200',
  FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
  EXPIRED: 'bg-amber-50 text-amber-800 border-amber-200',
};

export function ComplianceAdminPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const {
    adminUser,
    adminBootstrapped,
    bootstrapAdmin,
    loginAdmin,
    logoutAdmin,
    adminFetch,
    showToast,
  } = useAuth();

  // Auth form states
  const [authTab, setAuthTab] = useState<'login' | 'bootstrap'>(
    adminBootstrapped ? 'login' : 'bootstrap'
  );
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard states
  const [stats, setStats] = useState<ComplianceStats>({
    totalRegisteredUsers: 0,
    emailVerifiedUsers: 0,
    aadhaarVerifiedUsers: 0,
    pendingAadhaarVerification: 0,
    failedVerification: 0,
    suspendedUsers: 0,
  });
  const [usersList, setUsersList] = useState<ComplianceUserRow[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [actionModal, setActionModal] = useState<{
    type: 'suspend' | 'reject_kyc';
    user: ComplianceUserRow;
    reason: string;
  } | null>(null);

  useEffect(() => {
    setAuthTab(adminBootstrapped ? 'login' : 'bootstrap');
  }, [adminBootstrapped]);

  const loadComplianceData = useCallback(async () => {
    if (!adminUser) return;
    setLoadingData(true);
    try {
      const qs = new URLSearchParams();
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);

      const [overviewRes, usersRes] = await Promise.all([
        adminFetch('/api/admin/compliance/overview'),
        adminFetch(`/api/admin/compliance/users?${qs.toString()}`),
      ]);

      if (overviewRes.ok) {
        const d = await overviewRes.json();
        if (d.stats) setStats(d.stats);
      }
      if (usersRes.ok) {
        const d = await usersRes.json();
        setUsersList(Array.isArray(d.users) ? d.users : []);
      }
    } catch {
      showToast('Unable to refresh compliance records.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [adminFetch, adminUser, searchQuery, showToast, statusFilter]);

  useEffect(() => {
    if (adminUser) {
      loadComplianceData();
    }
  }, [adminUser, loadComplianceData]);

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
    }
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
    }
  };

  const handleAccountStatusToggle = async (
    user: ComplianceUserRow,
    target: 'active' | 'suspended',
    reason = ''
  ) => {
    setBusyUserId(user.id);
    try {
      const res = await adminFetch(`/api/admin/compliance/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus: target, reason }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Unable to update user account status.', 'error');
      } else {
        showToast(
          target === 'suspended' ? 'User account suspended and sessions revoked.' : 'User account activated.',
          'success'
        );
        await loadComplianceData();
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleKycDecision = async (
    user: ComplianceUserRow,
    decision: 'VERIFIED' | 'REJECTED',
    notes = ''
  ) => {
    setBusyUserId(user.id);
    try {
      const res = await adminFetch(`/api/admin/compliance/users/${user.id}/kyc-review`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Unable to update KYC status.', 'error');
      } else {
        showToast(`Alternative KYC marked as ${decision}.`, 'success');
        await loadComplianceData();
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await adminFetch('/api/admin/compliance/users/export.csv');
      if (!res.ok) {
        showToast('Failed to export permitted user records.', 'error');
        return;
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ridemitra-permitted-users-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Exported permitted user CSV.', 'success');
    } catch {
      showToast('Unable to export CSV.', 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  // Unauthenticated Admin Login / First-Run Setup View
  if (!adminUser) {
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
                : 'Restricted compliance portal for account status & verification oversight.'}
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

  // Authenticated Compliance Admin Dashboard
  const kpiCards = [
    { label: 'Total Registered Users', value: stats.totalRegisteredUsers, accent: 'text-slate-900' },
    { label: 'Email Verified Users', value: stats.emailVerifiedUsers, accent: 'text-blue-700' },
    { label: 'Aadhaar Verified Users', value: stats.aadhaarVerifiedUsers, accent: 'text-emerald-700' },
    { label: 'Pending Aadhaar Verification', value: stats.pendingAadhaarVerification, accent: 'text-amber-700' },
    { label: 'Failed Verification', value: stats.failedVerification, accent: 'text-rose-700' },
    { label: 'Suspended Accounts', value: stats.suspendedUsers, accent: 'text-slate-700' },
  ];

  return (
    <div className="min-h-[calc(100vh-140px)] bg-white py-8 px-4 sm:px-6 pb-20">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              Compliance &amp; Identity Admin Console
            </div>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">
              User Verification &amp; Account Governance
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Signed in as <span className="font-semibold text-slate-900">{adminUser.fullName}</span> ({adminUser.email}). Full Aadhaar numbers and OTPs are never stored or exposed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={loadComplianceData}
              disabled={loadingData}
              className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exportingCsv}
              className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {exportingCsv ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Export Permitted CSV
            </button>
            <button
              type="button"
              onClick={logoutAdmin}
              className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Admin Logout
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {kpiCards.map((card) => (
            <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
              <div className="text-xs font-medium text-slate-600">{card.label}</div>
              <div className={`text-2xl font-bold tabular-nums ${card.accent}`}>{card.value}</div>
            </div>
          ))}
        </div>

        {/* Search & Status Filters */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search users by email or full name..."
              className="w-full h-10 pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="admin-status-filter" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              Filter Status:
            </label>
            <select
              id="admin-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="ALL">All Users</option>
              <option value="VERIFIED">Aadhaar / KYC Verified</option>
              <option value="PENDING">Pending Verification</option>
              <option value="NOT_STARTED">Not Started</option>
              <option value="FAILED_ANY">Failed / Rejected / Expired</option>
              <option value="SUSPENDED">Suspended Accounts</option>
            </select>
          </div>
        </div>

        {/* Users Table */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <th className="py-3.5 px-4">User</th>
                  <th className="py-3.5 px-4">Email Status</th>
                  <th className="py-3.5 px-4">Aadhaar / KYC Status</th>
                  <th className="py-3.5 px-4">Account Status</th>
                  <th className="py-3.5 px-4">Registered</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {loadingData && usersList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-500">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                      Loading compliance directory...
                    </td>
                  </tr>
                ) : usersList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-500">
                      <Users className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                      No users match the current email search or filter.
                    </td>
                  </tr>
                ) : (
                  usersList.map((u) => {
                    const isBusy = busyUserId === u.id;
                    const aadhaarBadge = AADHAAR_BADGE_CLASS[u.aadhaarStatus] || AADHAAR_BADGE_CLASS.NOT_STARTED;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{u.fullName}</div>
                          <div className="text-slate-600">{u.email}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            {u.mobileNumber} · {u.city}, {u.state}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {u.emailVerified ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Verified
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${aadhaarBadge}`}
                          >
                            {u.aadhaarStatus}
                          </span>
                          <div className="text-[11px] text-slate-500">
                            {u.verificationMethod === 'alternative_kyc'
                              ? `Alternative KYC (${u.verificationRef?.alternativeIdType || 'ID'} · ****${u.verificationRef?.alternativeIdLast4 || '----'})`
                              : u.verificationRef?.maskedAadhaar
                              ? `Ref: ${u.verificationRef.maskedAadhaar}`
                              : 'UIDAI Provider Workflow'}
                          </div>
                          {u.verificationMethod === 'alternative_kyc' && u.verificationRef?.alternativeReason && (
                            <div className="text-[11px] text-slate-600 max-w-xs">
                              Note: {u.verificationRef.alternativeReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                              u.accountStatus === 'active'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : u.accountStatus === 'suspended'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {u.accountStatus}
                          </span>
                          {u.accountStatus === 'suspended' && u.suspensionReason && (
                            <div className="text-[11px] text-rose-700 mt-1 max-w-[180px]">
                              {u.suspensionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                          {new Date(u.createdAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td className="py-3.5 px-4 text-right space-y-1.5">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {u.accountStatus === 'suspended' ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAccountStatusToggle(u, 'active')}
                                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Activate
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setActionModal({
                                    type: 'suspend',
                                    user: u,
                                    reason: '',
                                  })
                                }
                                className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                Suspend
                              </button>
                            )}

                            {u.verificationMethod === 'alternative_kyc' && u.aadhaarStatus === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleKycDecision(u, 'VERIFIED')}
                                  className="h-8 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Approve KYC
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setActionModal({
                                      type: 'reject_kyc',
                                      user: u,
                                      reason: '',
                                    })
                                  }
                                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                                >
                                  Reject KYC
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Reason Modal for Suspend / Reject KYC (avoids browser prompt/alert) */}
      {actionModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              {actionModal.type === 'suspend' ? 'Suspend User Account' : 'Reject Alternative KYC'}
            </h2>
            <p className="text-xs text-slate-600">
              Target user: <span className="font-semibold text-slate-900">{actionModal.user.fullName}</span> ({actionModal.user.email})
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Audit Reason / Compliance Note
              </label>
              <textarea
                rows={3}
                value={actionModal.reason}
                onChange={(e) =>
                  setActionModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                }
                placeholder={
                  actionModal.type === 'suspend'
                    ? 'State reason for account suspension...'
                    : 'State reason for rejecting alternative KYC...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="h-10 px-4 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const current = actionModal;
                  setActionModal(null);
                  if (current.type === 'suspend') {
                    await handleAccountStatusToggle(
                      current.user,
                      'suspended',
                      current.reason.trim() || 'Suspended by compliance administrator'
                    );
                  } else {
                    await handleKycDecision(
                      current.user,
                      'REJECTED',
                      current.reason.trim() || 'Alternative KYC documentation declined'
                    );
                  }
                }}
                className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm {actionModal.type === 'suspend' ? 'Suspension' : 'Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
