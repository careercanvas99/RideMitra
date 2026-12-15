import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import {
  isValidEmailFormat,
  useAuth,
  validatePasswordStrengthClient,
} from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';

export function RegisterPage({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const { authUser, profile, adminUser, registerAccount, supabaseConfigured } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verificationSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (authUser && profile) {
      onNavigate(adminUser ? 'admin' : 'passenger');
    }
  }, [adminUser, authUser, onNavigate, profile]);

  const pwdValidation = validatePasswordStrengthClient(password);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Full Name must contain at least 2 characters.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmailFormat(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (!pwdValidation.ok) {
      setErrorMsg(pwdValidation.error || 'Please choose a stronger password.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password must match.');
      return;
    }
    if (!acceptTerms) {
      setErrorMsg('Please accept the Terms and Conditions and Privacy Policy to continue.');
      return;
    }

    setSubmitting(true);
    const res = await registerAccount({
      fullName: fullName.trim(),
      email: cleanEmail,
      password,
      confirmPassword,
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Registration failed.');
      return;
    }

    if (res.redirectTo === 'login') {
      onNavigate('login');
      return;
    }

    onNavigate(res.redirectTo === 'admin' ? 'admin' : 'passenger');
  };

  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#F8FAFC] py-10 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
        <div className="space-y-2 text-center">
          <div className="w-44 h-12 mx-auto overflow-hidden rounded-lg bg-white flex items-center justify-center">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_8vvvwg8vvvwg8vvv_15bf78bf.png"
              alt="RideMitra — Share Your Ride. Share Your Journey."
              className="w-full h-full object-contain object-center"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#14213D]">Create your account</h1>
          <p className="text-sm text-slate-600">
            Sign up with any valid email address — instant activation with no admin approval required.
          </p>
        </div>

        {!supabaseConfigured && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            Supabase environment variables (<code className="font-mono">VITE_SUPABASE_URL</code>,{' '}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>) are required for registration.
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {verificationSentTo ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center space-y-3.5">
            <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
            <h2 className="text-base font-bold text-emerald-950">Verify your email address</h2>
            <p className="text-sm text-emerald-900 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-semibold">{verificationSentTo}</span>. Open your inbox and click
              the link to activate your account, then sign in.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              Continue to Login
            </button>
          </div>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reg-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Full Name <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  minLength={2}
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email Address <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars, mixed case, number, symbol"
                  className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1.5 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {password && !pwdValidation.ok && (
                <p className="mt-1 text-xs text-rose-600">{pwdValidation.error}</p>
              )}
            </div>

            <div>
              <label htmlFor="reg-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirm Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1.5 cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {confirmPassword && confirmPassword !== password && (
                <p className="mt-1 text-xs text-rose-600">Passwords do not match.</p>
              )}
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                required
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>
                I agree to RideMitra&apos;s{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('terms')}
                  className="text-blue-600 underline font-semibold cursor-pointer"
                >
                  Terms
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="text-blue-600 underline font-semibold cursor-pointer"
                >
                  Privacy Policy
                </button>
                .
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating Account...
                </>
              ) : (
                'Create Account'
              )}
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
          <span>Already have an account?</span>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
