import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  DriverProfile,
  NotificationItem,
  UserProfile,
  Vehicle,
} from '../types/ridemitra';
import {
  getRememberMePreference,
  isSupabaseConfigured,
  setRememberMePreference,
  supabase,
} from '../lib/supabaseClient';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface AuthActionResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  email?: string;
  message?: string;
  requiresEmailVerification?: boolean;
  redirectTo?: 'dashboard' | 'passenger' | 'driver' | 'admin' | 'login';
}

export interface SystemStatus {
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  mailConfigured: boolean;
  mailProvider: string;
  cashfreeConfigured: boolean;
  paymentGatewayName: string;
}

export interface AdminUserSessionInfo {
  id: string;
  email: string;
  fullName: string;
  role: string;
  roleName?: string;
  teamRoleId?: string | null;
  permissions?: string[];
  department?: string;
  phone?: string;
}

export function extractErrorMessage(value: unknown, fallback = 'Something went wrong.'): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (obj.error !== undefined && obj.error !== value) {
      const nested = extractErrorMessage(obj.error, '');
      if (nested) return nested;
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim();
    }
    if (typeof obj.detail === 'string' && obj.detail.trim()) {
      return obj.detail.trim();
    }
    try {
      const serialized = JSON.stringify(value);
      return serialized && serialized !== '{}' ? serialized : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function isValidEmailFormat(email: string): boolean {
  const cleaned = (email || '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

export function validatePasswordStrengthClient(password: string): { ok: boolean; error?: string } {
  if (!password || password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one lowercase letter.' };
  }
  if (!/\d/.test(password)) {
    return { ok: false, error: 'Password must include at least one number.' };
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return { ok: false, error: 'Password must include at least one special character.' };
  }
  return { ok: true };
}

interface AuthContextValue {
  session: Session | null;
  authUser: SupabaseAuthUser | null;
  profile: UserProfile | null;
  roles: string[];
  adminUser: AdminUserSessionInfo | null;
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  recoveryMode: boolean;
  clearRecoveryMode: () => void;
  supabaseConfigured: boolean;
  systemStatus: SystemStatus;
  refreshSystemStatus: () => Promise<void>;

  loginWithPassword: (input: {
    email: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<AuthActionResult>;
  registerAccount: (input: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    phone?: string;
    city?: string;
  }) => Promise<AuthActionResult>;
  forgotPassword: (email: string) => Promise<AuthActionResult>;
  resetPassword: (input: {
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AuthActionResult>;
  changePassword: (input: {
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AuthActionResult>;
  updateUserProfile: (updates: {
    fullName?: string;
    phone?: string;
    dateOfBirth?: string;
    address?: string;
    gender?: string;
    city?: string;
    state?: string;
    bio?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
  }) => Promise<{ ok: boolean; error?: string; profile?: UserProfile }>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshProfile: (explicitToken?: string) => Promise<{
    profile: UserProfile | null;
    adminUser: AdminUserSessionInfo | null;
    roles: string[];
    errorStatus?: number;
    errorMessage?: string;
  }>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;

  toasts: ToastItem[];
  showToast: (message: unknown, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapSupabaseAuthError(err: { message?: string; status?: number } | null): string {
  const msg = (err?.message || '').toLowerCase();
  if (!msg) return 'Authentication failed. Please try again.';
  if (msg.includes('invalid login credentials') || msg.includes('invalid_credentials')) {
    return 'Invalid email address or password.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Unable to sign in right now. Please try again.';
  }
  if (msg.includes('user already registered') || msg.includes('already been registered')) {
    return 'An account with this email address is already registered.';
  }
  if (msg.includes('password should be at least')) {
    return 'Password does not meet security requirements (minimum 8 characters).';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Too many authentication attempts. Please wait a moment and try again.';
  }
  if (msg.includes('user is banned') || msg.includes('banned')) {
    return 'Your account has been suspended or deactivated. Please contact support.';
  }
  return err?.message || 'Authentication failed. Please try again.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authUser, setAuthUser] = useState<SupabaseAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [adminUser, setAdminUser] = useState<AdminUserSessionInfo | null>(null);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState<boolean>(() => {
    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return (
      search.get('page') === 'reset-password' ||
      search.get('type') === 'recovery' ||
      hash.get('type') === 'recovery'
    );
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [systemStatus, setSystemStatus] = useState<SystemStatus>({
    supabaseConfigured: isSupabaseConfigured,
    supabaseAdminConfigured: false,
    mailConfigured: false,
    mailProvider: 'supabase',
    cashfreeConfigured: false,
    paymentGatewayName: 'Online Payment',
  });

  const sessionRef = useRef<Session | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: unknown, type: 'success' | 'error' | 'info' = 'info') => {
      const safeMessage = extractErrorMessage(message, 'Notification');
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message: safeMessage }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast]
  );

  const clearAuthState = useCallback(() => {
    sessionRef.current = null;
    setSession(null);
    setAuthUser(null);
    setProfile(null);
    setRoles([]);
    setAdminUser(null);
    setDriverProfile(null);
    setVehicles([]);
    setNotifications([]);
  }, []);

  const authFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    let token = sessionRef.current?.access_token || '';
    if (!token && supabase) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token || '';
      if (data.session) {
        sessionRef.current = data.session;
      }
    }

    const headers = new Headers(init.headers || {});
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...init, headers });
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/system-status', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setSystemStatus({
          supabaseConfigured: Boolean(d.supabaseConfigured) && isSupabaseConfigured,
          supabaseAdminConfigured: Boolean(d.supabaseAdminConfigured),
          mailConfigured: Boolean(d.mailConfigured),
          mailProvider: String(d.mailProvider || 'supabase'),
          cashfreeConfigured: Boolean(d.cashfreeConfigured),
          paymentGatewayName: String(d.paymentGatewayName || 'Online Payment'),
        });
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const refreshProfile = useCallback(
    async (explicitToken?: string) => {
      const activeToken = explicitToken || sessionRef.current?.access_token || '';
      if (!activeToken) {
        setProfile(null);
        setRoles([]);
        setAdminUser(null);
        setDriverProfile(null);
        setVehicles([]);
        setNotifications([]);
        return { profile: null, adminUser: null, roles: [] as string[] };
      }

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${activeToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        };
        const res = await fetch('/api/auth/me', { headers, cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          const nextProfile = (data?.profile as UserProfile) || null;
          const nextAdmin = (data?.adminUser as AdminUserSessionInfo) || null;
          const nextRoles = Array.isArray(data?.roles)
            ? data.roles.filter((r: unknown): r is string => typeof r === 'string')
            : ['passenger'];
          setProfile(nextProfile);
          setRoles(nextRoles);
          setAdminUser(nextAdmin);
          setDriverProfile(data?.driverProfile || null);
          setVehicles(Array.isArray(data?.vehicles) ? data.vehicles : []);
          setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
          return { profile: nextProfile, adminUser: nextAdmin, roles: nextRoles };
        }

        if (res.status === 401 || res.status === 403) {
          const errBody = await res.json().catch(() => ({}));
          if (supabase) {
            await supabase.auth.signOut().catch(() => {});
          }
          clearAuthState();
          return {
            profile: null,
            adminUser: null,
            roles: [] as string[],
            errorStatus: res.status,
            errorMessage: extractErrorMessage(errBody.error, 'Session invalid or account suspended.'),
          };
        }
      } catch {
        // Transient error
      }
      return { profile: null, adminUser: null, roles: [] as string[] };
    },
    [clearAuthState]
  );

  useEffect(() => {
    let active = true;
    refreshSystemStatus();

    if (!supabase) {
      setLoading(false);
      return;
    }
    const client = supabase;

    const initSession = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');
        const typeParam = params.get('type');
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        if (typeParam === 'recovery' || hashParams.get('type') === 'recovery') {
          if (active) setRecoveryMode(true);
        }
        if (code) {
          await client.auth.exchangeCodeForSession(code).catch(() => {});
        }

        const { data } = await client.auth.getSession();
        if (!active) return;
        const sess = data.session || null;
        sessionRef.current = sess;
        setSession(sess);
        setAuthUser(sess?.user || null);
        if (sess?.access_token) {
          await refreshProfile(sess.access_token);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    initSession();

    const { data: sub } = client.auth.onAuthStateChange(async (event, nextSession) => {
      if (!active) return;
      sessionRef.current = nextSession;
      setSession(nextSession);
      setAuthUser(nextSession?.user || null);

      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
      }
      if (event === 'SIGNED_OUT' || !nextSession) {
        clearAuthState();
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        await refreshProfile(nextSession.access_token);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [clearAuthState, refreshProfile, refreshSystemStatus]);

  const loginWithPassword = useCallback(
    async (input: {
      email: string;
      password: string;
      rememberMe: boolean;
    }): Promise<AuthActionResult> => {
      const cleanEmail = (input.email || '').trim().toLowerCase();
      if (!isValidEmailFormat(cleanEmail)) {
        return { ok: false, error: 'Please enter a valid email address.' };
      }
      if (!input.password) {
        return { ok: false, error: 'Please enter your password.' };
      }
      if (!supabase) {
        return {
          ok: false,
          error: 'Supabase authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }

      try {
        setRememberMePreference(Boolean(input.rememberMe));
        let { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: input.password,
        });

        // Automatically activate unconfirmed accounts once password is verified on the server
        if (error && (error.message || '').toLowerCase().includes('email not confirmed')) {
          const activateRes = await fetch('/api/auth/activate-unconfirmed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmail, password: input.password }),
          }).catch(() => null);

          if (activateRes?.ok) {
            const retried = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password: input.password,
            });
            data = retried.data;
            error = retried.error;
          } else if (activateRes && activateRes.status === 401) {
            return { ok: false, error: 'Invalid email address or password.' };
          } else if (activateRes && activateRes.status === 403) {
            const bodyErr = await activateRes.json().catch(() => ({}));
            return {
              ok: false,
              error: extractErrorMessage(
                bodyErr.error,
                'Your account has been suspended or deactivated. Please contact support.'
              ),
            };
          }
        }

        if (error || !data.session || !data.user) {
          return {
            ok: false,
            error: mapSupabaseAuthError(error),
          };
        }

        sessionRef.current = data.session;
        setSession(data.session);
        setAuthUser(data.user);

        // Sync login timestamp & verify account status server-side
        const syncRes = await fetch('/api/auth/sync-profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${data.session.access_token}`,
          },
          body: JSON.stringify({ recordLogin: true }),
        });

        if (!syncRes.ok) {
          const syncErr = await syncRes.json().catch(() => ({}));
          if (syncRes.status === 403) {
            await supabase.auth.signOut().catch(() => {});
            clearAuthState();
            return {
              ok: false,
              status: 403,
              error: extractErrorMessage(
                syncErr.error,
                'Your account has been suspended or deactivated. Please contact support.'
              ),
            };
          }
        }

        const loaded = await refreshProfile(data.session.access_token);
        if (loaded.errorStatus === 403) {
          return {
            ok: false,
            status: 403,
            error: loaded.errorMessage || 'Your account has been suspended.',
          };
        }

        if (loaded.adminUser) {
          showToast('Signed in to Administrator Console.', 'success');
          return { ok: true, redirectTo: 'admin' };
        }
        const isDriverUser = Array.isArray(loaded.roles) && loaded.roles.includes('driver');
        showToast('Signed in successfully.', 'success');
        return { ok: true, redirectTo: isDriverUser ? 'driver' : 'passenger' };
      } catch {
        return { ok: false, error: 'Unable to reach Supabase authentication service.' };
      }
    },
    [clearAuthState, refreshProfile, showToast]
  );

  const registerAccount = useCallback(
    async (input: {
      fullName: string;
      email: string;
      password: string;
      confirmPassword: string;
      phone?: string;
      city?: string;
    }): Promise<AuthActionResult> => {
      const cleanName = (input.fullName || '').trim();
      const cleanEmail = (input.email || '').trim().toLowerCase();
      if (cleanName.length < 2) {
        return { ok: false, error: 'Full Name must contain at least 2 characters.' };
      }
      if (!isValidEmailFormat(cleanEmail)) {
        return { ok: false, error: 'Please enter a valid email address.' };
      }
      const pwdCheck = validatePasswordStrengthClient(input.password);
      if (!pwdCheck.ok) {
        return { ok: false, error: pwdCheck.error || 'Please use a stronger password.' };
      }
      if (input.password !== input.confirmPassword) {
        return { ok: false, error: 'Password and Confirm Password must match.' };
      }
      if (!supabase) {
        return {
          ok: false,
          error: 'Supabase authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }

      try {
        setRememberMePreference(getRememberMePreference());

        // Prefer immediate server-confirmed registration so passengers are active right away
        const regRes = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: cleanName,
            email: cleanEmail,
            password: input.password,
            confirmPassword: input.confirmPassword,
            phone: input.phone?.trim() || undefined,
            city: input.city?.trim() || undefined,
          }),
        }).catch(() => null);

        if (regRes && (regRes.ok || regRes.status === 400 || regRes.status === 409)) {
          const regJson = await regRes.json().catch(() => ({}));
          if (!regRes.ok) {
            return {
              ok: false,
              error: extractErrorMessage(regJson.error, 'Registration failed. Please check your details and try again.'),
            };
          }

          const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: input.password,
          });
          if (loginErr || !loginData.session || !loginData.user) {
            return {
              ok: false,
              error: mapSupabaseAuthError(loginErr),
            };
          }

          sessionRef.current = loginData.session;
          setSession(loginData.session);
          setAuthUser(loginData.user);
          const loaded = await refreshProfile(loginData.session.access_token);
          showToast('Account created and activated! Welcome to your Passenger Dashboard.', 'success');
          return {
            ok: true,
            email: cleanEmail,
            requiresEmailVerification: false,
            redirectTo: loaded.adminUser ? 'admin' : 'passenger',
          };
        }

        // Fallback if server admin key is absent
        const redirectUrl = `${window.location.origin}/?page=login`;
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: input.password,
          options: {
            emailRedirectTo: redirectUrl,
            data: {
              full_name: cleanName,
              ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
              ...(input.city?.trim() ? { city: input.city.trim() } : {}),
            },
          },
        });

        if (error) {
          return {
            ok: false,
            error: mapSupabaseAuthError(error),
          };
        }

        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return {
            ok: false,
            error: 'An account with this email address is already registered. Please sign in instead.',
          };
        }

        let activeSession = data.session;
        let activeUser = data.user;
        if (!activeSession) {
          await fetch('/api/auth/activate-unconfirmed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmail, password: input.password }),
          }).catch(() => {});
          const retried = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: input.password,
          });
          activeSession = retried.data.session;
          activeUser = retried.data.user;
        }

        if (activeSession) {
          sessionRef.current = activeSession;
          setSession(activeSession);
          setAuthUser(activeUser);
          await fetch('/api/auth/sync-profile', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeSession.access_token}`,
            },
            body: JSON.stringify({
              fullName: cleanName,
              phone: input.phone?.trim() || undefined,
              city: input.city?.trim() || undefined,
              recordLogin: true,
            }),
          }).catch(() => {});
          const loaded = await refreshProfile(activeSession.access_token);
          showToast('Account created and activated! Welcome to your Passenger Dashboard.', 'success');
          return {
            ok: true,
            email: cleanEmail,
            requiresEmailVerification: false,
            redirectTo: loaded.adminUser ? 'admin' : 'passenger',
          };
        }

        showToast('Account created! You can now sign in.', 'success');
        return {
          ok: true,
          email: cleanEmail,
          requiresEmailVerification: false,
          redirectTo: 'login',
        };
      } catch {
        return { ok: false, error: 'Network error during registration.' };
      }
    },
    [refreshProfile, showToast]
  );

  const forgotPassword = useCallback(async (email: string): Promise<AuthActionResult> => {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isValidEmailFormat(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid registered email address.' };
    }
    if (!supabase) {
      return {
        ok: false,
        error: 'Supabase authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
      };
    }

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/?page=reset-password`,
      });
      if (error) {
        return { ok: false, error: mapSupabaseAuthError(error) };
      }
      return {
        ok: true,
        message: `If an account exists for ${cleanEmail}, a secure password reset link has been sent to your email.`,
      };
    } catch {
      return { ok: false, error: 'Network error sending password reset request.' };
    }
  }, []);

  const resetPassword = useCallback(
    async (input: { newPassword: string; confirmPassword: string }): Promise<AuthActionResult> => {
      const check = validatePasswordStrengthClient(input.newPassword);
      if (!check.ok) {
        return { ok: false, error: check.error || 'Weak password.' };
      }
      if (input.newPassword !== input.confirmPassword) {
        return { ok: false, error: 'New Password and Confirm New Password do not match.' };
      }
      if (!supabase) {
        return { ok: false, error: 'Supabase authentication is not configured.' };
      }

      try {
        const { error } = await supabase.auth.updateUser({ password: input.newPassword });
        if (error) {
          return { ok: false, error: mapSupabaseAuthError(error) };
        }
        setRecoveryMode(false);
        await supabase.auth.signOut().catch(() => {});
        clearAuthState();
        showToast('Password reset successful. Please sign in with your new password.', 'success');
        return {
          ok: true,
          message: 'Your password has been updated. Please sign in with your new password.',
        };
      } catch {
        return { ok: false, error: 'Network error updating password.' };
      }
    },
    [clearAuthState, showToast]
  );

  const changePassword = useCallback(
    async (input: { newPassword: string; confirmPassword: string }): Promise<AuthActionResult> => {
      const check = validatePasswordStrengthClient(input.newPassword);
      if (!check.ok) {
        return { ok: false, error: check.error || 'Weak password.' };
      }
      if (input.newPassword !== input.confirmPassword) {
        return { ok: false, error: 'New Password and Confirm New Password do not match.' };
      }
      if (!supabase) {
        return { ok: false, error: 'Supabase authentication is not configured.' };
      }

      try {
        const { error } = await supabase.auth.updateUser({ password: input.newPassword });
        if (error) {
          return { ok: false, error: mapSupabaseAuthError(error) };
        }
        showToast('Password updated successfully.', 'success');
        return { ok: true, message: 'Password updated successfully.' };
      } catch {
        return { ok: false, error: 'Network error updating password.' };
      }
    },
    [showToast]
  );

  const updateUserProfile = useCallback(
    async (updates: {
      fullName?: string;
      phone?: string;
      dateOfBirth?: string;
      address?: string;
      gender?: string;
      city?: string;
      state?: string;
      bio?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
    }) => {
      try {
        const res = await authFetch('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = extractErrorMessage(data.error, 'Could not update profile.');
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (data.profile) setProfile(data.profile);
        await refreshProfile();
        showToast('Profile saved successfully.', 'success');
        return { ok: true, profile: data.profile as UserProfile };
      } catch {
        const msg = 'Network error saving profile.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [authFetch, refreshProfile, showToast]
  );

  const logout = useCallback(async () => {
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ignore network errors during sign-out
    }
    setRecoveryMode(false);
    clearAuthState();
    showToast('Signed out cleanly.', 'info');
  }, [clearAuthState, showToast]);

  return (
    <AuthContext.Provider
      value={{
        session,
        authUser,
        profile,
        roles,
        adminUser,
        driverProfile,
        vehicles,
        notifications,
        loading,
        recoveryMode,
        clearRecoveryMode: () => setRecoveryMode(false),
        supabaseConfigured: isSupabaseConfigured,
        systemStatus,
        refreshSystemStatus,
        loginWithPassword,
        registerAccount,
        forgotPassword,
        resetPassword,
        changePassword,
        updateUserProfile,
        logout,
        logoutAll: logout,
        refreshProfile,
        authFetch,
        adminFetch: authFetch,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
