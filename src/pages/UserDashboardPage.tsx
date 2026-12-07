import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth, validatePasswordStrengthClient } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';
import { LocationInput } from '../components/LocationInput';

export function UserDashboardPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const {
    authUser,
    profile,
    roles,
    adminUser,
    authFetch,
    updateUserProfile,
    changePassword,
    loading: authLoading,
  } = useAuth();

  const [dashboardMeta, setDashboardMeta] = useState<{
    accountStatus: string;
    emailVerified: boolean;
    role: string;
    lastLoginAt: string | null;
    createdAt: string;
  } | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwdMessage, setPwdMessage] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!authUser) {
      onNavigate('login');
    }
  }, [authLoading, authUser, onNavigate]);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName || '');
    setPhone(profile.phone || '');
    setDateOfBirth(profile.dateOfBirth || '');
    setGender(profile.gender || '');
    setAddress(profile.address || '');
    setState(profile.state || '');
    setCity(profile.city || '');

    authFetch('/api/user/dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setDashboardMeta(d);
      })
      .catch(() => {});
  }, [authFetch, profile]);

  if (authLoading || !authUser || !profile) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-slate-600 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading your account dashboard...
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    await updateUserProfile({
      fullName: fullName.trim(),
      phone: phone.trim(),
      dateOfBirth: dateOfBirth || undefined,
      gender,
      address: address.trim(),
      state: state.trim(),
      city: city.trim(),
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
    const res = await changePassword({ newPassword, confirmPassword });
    setSavingPassword(false);
    if (!res.ok) {
      setPwdError(res.error || 'Unable to update password.');
      return;
    }
    setPwdMessage('Password updated successfully.');
    setNewPassword('');
    setConfirmPassword('');
  };

  const memberSince = dashboardMeta?.createdAt || profile.createdAt || authUser.created_at;

  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#F8FAFC] py-8 px-4 sm:px-6 pb-20">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-2xl font-bold text-[#14213D]">Account Dashboard</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              <span>{profile.email}</span>
              {memberSince && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>Member since {new Date(memberSince).toLocaleDateString('en-IN')}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('passenger')}
              className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              RideMitra Trips &amp; Bookings
            </button>
            {adminUser && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="h-10 px-4 rounded-xl bg-[#14213D] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                Open Admin Console
              </button>
            )}
          </div>
        </div>

        {/* Account Status Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Email Verification</div>
            <div
              className={`text-base font-bold inline-flex items-center gap-1.5 ${
                profile.emailVerified ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {profile.emailVerified ? 'Verified' : 'Pending Verification'}
            </div>
            <div className="text-xs text-slate-500">Authenticated via Supabase Auth</div>
          </div>

          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Account Status</div>
            <div className="text-base font-bold text-emerald-700 inline-flex items-center gap-1.5 capitalize">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              {profile.accountStatus || 'active'}
            </div>
            <div className="text-xs text-slate-500 capitalize">
              Role: {(profile.role || 'user').replace('_', ' ')} ({roles.join(', ')})
            </div>
          </div>

          <div className="border border-slate-200 rounded-2xl p-5 bg-white space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Last Sign-In</div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {dashboardMeta?.lastLoginAt
                ? new Date(dashboardMeta.lastLoginAt).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                : 'Active Session'}
            </div>
            <div className="text-xs text-slate-500">Protected by Row Level Security</div>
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
              <h2 className="text-base font-bold text-slate-900">Profile Details</h2>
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
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                <input
                  type="date"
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
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House/Flat, Street, Locality"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <LocationInput
                  compact
                  label="City"
                  placeholder="Select city in India"
                  value={city}
                  onChange={setCity}
                  onSelectLocation={(loc) => setCity(loc.city)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {savingProfile ? 'Saving Profile...' : 'Save Profile'}
            </button>
          </form>

          {/* Update Password */}
          <form
            onSubmit={handleChangePassword}
            className="lg:col-span-5 border border-slate-200 rounded-2xl p-6 bg-white space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Update Password</h2>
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
              {savingPassword ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
