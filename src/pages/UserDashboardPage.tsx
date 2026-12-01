import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth, validatePasswordStrengthClient } from '../context/AuthContext';
import { RegistrationStepper } from '../components/RegistrationStepper';
import { AppPage } from '../types/ridemitra';

export function UserDashboardPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const {
    userAccount,
    authFetch,
    updateVerifiedProfile,
    changePassword,
    logout,
    loading: authLoading,
  } = useAuth();

  const [dashboardMeta, setDashboardMeta] = useState<{
    verificationSummary: {
      status: string;
      method: string;
      providerName: string;
      maskedAadhaar: string;
      verifiedAt: string | null;
    } | null;
    activeSessionsCount: number;
  } | null>(null);

  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwdMessage, setPwdMessage] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!userAccount) {
      onNavigate('login');
      return;
    }
    if (userAccount.aadhaarStatus !== 'VERIFIED') {
      onNavigate('aadhaar-verify');
    }
  }, [authLoading, onNavigate, userAccount]);

  useEffect(() => {
    if (!userAccount || userAccount.aadhaarStatus !== 'VERIFIED') return;
    setFullName(userAccount.fullName);
    setMobileNumber(userAccount.mobileNumber);
    setDateOfBirth(userAccount.dateOfBirth);
    setGender(userAccount.gender);
    setAddress(userAccount.address);
    setState(userAccount.state);
    setCity(userAccount.city);
    setPinCode(userAccount.pinCode);

    authFetch('/api/user/dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setDashboardMeta(d);
      })
      .catch(() => {});
  }, [authFetch, userAccount]);

  if (authLoading || !userAccount || userAccount.aadhaarStatus !== 'VERIFIED') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-slate-600 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        Verifying session and Aadhaar compliance...
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    await updateVerifiedProfile({
      fullName: fullName.trim(),
      mobileNumber: mobileNumber.trim(),
      dateOfBirth,
      gender,
      address: address.trim(),
      state: state.trim(),
      city: city.trim(),
      pinCode: pinCode.trim(),
    });
    setSavingProfile(false);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdMessage(null);
    const check = validatePasswordStrengthClient(newPassword);
    if (!check.ok) {
      setPwdError(check.error || 'Weak password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    const res = await changePassword({ currentPassword, newPassword, confirmPassword });
    setSavingPassword(false);
    if (!res.ok) {
      setPwdError(res.error || 'Unable to change password.');
      return;
    }
    setPwdMessage('Password updated successfully.');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="min-h-[calc(100vh-140px)] bg-white py-8 px-4 sm:px-6 pb-20">
      <div className="max-w-5xl mx-auto space-y-6">
        <RegistrationStepper currentStep={3} />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">User Account Dashboard</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              <span>{userAccount.email}</span>
              <span aria-hidden="true"> · </span>
              <span>Member since {new Date(userAccount.createdAt).toLocaleDateString('en-IN')}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('passenger')}
              className="h-10 px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              RideMitra Trips & Bookings
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                onNavigate('login');
              }}
              className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>

        {/* Account & Verification Status Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Email Verification Status</div>
            <div className="text-base font-bold text-emerald-700 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Verified
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {userAccount.emailVerifiedAt
                ? new Date(userAccount.emailVerifiedAt).toLocaleDateString('en-IN')
                : 'Confirmed'}
            </div>
          </div>

          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Aadhaar Verification Status</div>
            <div className="text-base font-bold text-emerald-700 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              {userAccount.aadhaarStatus}
            </div>
            <div className="text-xs text-slate-500">
              {dashboardMeta?.verificationSummary?.maskedAadhaar
                ? `Ref: ${dashboardMeta.verificationSummary.maskedAadhaar}`
                : userAccount.verificationMethod === 'alternative_kyc'
                ? 'Approved via Alternative KYC'
                : 'UIDAI Provider Verified'}
            </div>
          </div>

          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Account Created</div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {new Date(userAccount.createdAt).toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              Account Status: {userAccount.accountStatus} · Active Sessions:{' '}
              {dashboardMeta?.activeSessionsCount ?? 1}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Update Profile */}
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 border border-slate-200 rounded-2xl p-6 bg-white space-y-4"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <UserCheck className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900">User Profile</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Prefer not to specify</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Code</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {savingProfile ? 'Saving Profile...' : 'Update Profile'}
            </button>
          </form>

          {/* Change Password */}
          <form
            onSubmit={handleChangePassword}
            className="lg:col-span-5 border border-slate-200 rounded-2xl p-6 bg-white space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Change Password</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPasswords ? 'Hide' : 'Show'}
              </button>
            </div>

            {pwdError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {pwdError}
              </div>
            )}
            {pwdMessage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                {pwdMessage}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars, mixed case, digit, symbol"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm New Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {savingPassword ? 'Updating Password...' : 'Change Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
