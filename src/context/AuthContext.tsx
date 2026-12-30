import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  DriverProfile,
  NotificationItem,
  UserProfile,
  Vehicle,
} from '../types/ridemitra';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface AuthUserSummary {
  id: string;
  email: string;
  created_at: string;
}

export interface AuthSessionSummary {
  user: AuthUserSummary;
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
  authConfigured: boolean;
  authMode: string;
  databaseConnected: boolean;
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
  session: AuthSessionSummary | null;
  authUser: AuthUserSummary | null;
  profile: UserProfile | null;
  roles: string[];
  adminUser: AdminUserSessionInfo | null;
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  recoveryMode: boolean;
  clearRecoveryMode: () => void;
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
    token?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AuthActionResult>;
  changePassword: (input: {
    currentPassword?: string;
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
  refreshProfile: () => Promise<{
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSessionSummary | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [adminUser, setAdminUser] = useState<AdminUserSessionInfo | null>(null);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState<boolean>(() => {
    const search = new URLSearchParams(window.location.search);
    return search.get('page') === 'reset-password' || Boolean(search.get('token'));
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [systemStatus, setSystemStatus] = useState<SystemStatus>({
    authConfigured: true,
    authMode: 'sql_custom',
    databaseConnected: true,
    mailConfigured: false,
    mailProvider: 'smtp',
    cashfreeConfigured: false,
    paymentGatewayName: 'Online Payment',
  });

  // In-memory opaque session token (HTTP-only cookie handles persistence across reloads).
  const accessTokenRef = useRef<string>('');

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
    accessTokenRef.current = '';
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
    const headers = new Headers(init.headers || {});
    if (accessTokenRef.current) {
      headers.set('Authorization', `Bearer ${accessTokenRef.current}`);
    }
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...init, headers, credentials: 'same-origin' });
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/system-status', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setSystemStatus({
          authConfigured: true,
          authMode: String(d.authMode || 'sql_custom'),
          databaseConnected: Boolean(d.databaseConnected),
          mailConfigured: Boolean(d.mailConfigured),
          mailProvider: String(d.mailProvider || 'smtp'),
          cashfreeConfigured: Boolean(d.cashfreeConfigured),
          paymentGatewayName: String(d.paymentGatewayName || 'Online Payment'),
        });
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const applyAuthenticatedPayload = useCallback(
    (data: {
      token?: string;
      user?: AuthUserSummary | null;
      profile?: UserProfile | null;
      roles?: string[];
      adminUser?: AdminUserSessionInfo | null;
      driverProfile?: DriverProfile | null;
      vehicles?: Vehicle[];
      notifications?: NotificationItem[];
    }) => {
      if (data.token) {
        accessTokenRef.current = data.token;
      }
      const nextProfile = data.profile || null;
      const nextUser: AuthUserSummary | null =
        data.user ||
        (nextProfile
          ? {
              id: nextProfile.id,
              email: nextProfile.email,
              created_at: nextProfile.createdAt || new Date().toISOString(),
            }
          : null);
      const nextRoles = Array.isArray(data.roles)
        ? data.roles.filter((r): r is string => typeof r === 'string')
        : ['passenger'];
      const nextAdmin = data.adminUser || null;

      setAuthUser(nextUser);
      setSession(nextUser ? { user: nextUser } : null);
      setProfile(nextProfile);
      setRoles(nextRoles);
      setAdminUser(nextAdmin);
      if (data.driverProfile !== undefined) setDriverProfile(data.driverProfile || null);
      if (Array.isArray(data.vehicles)) setVehicles(data.vehicles);
      if (Array.isArray(data.notifications)) setNotifications(data.notifications);

      return { profile: nextProfile, adminUser: nextAdmin, roles: nextRoles };
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    try {
      const headers: Record<string, string> = {
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (accessTokenRef.current) {
        headers.Authorization = `Bearer ${accessTokenRef.current}`;
      }
      const res = await fetch('/api/auth/me', {
        headers,
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        return applyAuthenticatedPayload(data);
      }
      if (res.status === 401 || res.status === 403) {
        const errBody = await res.json().catch(() => ({}));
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
  }, [applyAuthenticatedPayload, clearAuthState]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        await Promise.all([refreshSystemStatus(), refreshProfile()]);
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshProfile, refreshSystemStatus]);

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

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          credentials: 'same-origin',
          body: JSON.stringify({
            email: cleanEmail,
            password: input.password,
            rememberMe: Boolean(input.rememberMe),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Invalid email address or password.'),
          };
        }

        const loaded = applyAuthenticatedPayload(data);
        await refreshProfile();

        if (loaded.adminUser) {
          showToast('Signed in to Administrator Console.', 'success');
          return { ok: true, redirectTo: 'admin' };
        }
        const isDriverUser = Array.isArray(loaded.roles) && loaded.roles.includes('driver');
        showToast('Signed in successfully.', 'success');
        return { ok: true, redirectTo: isDriverUser ? 'driver' : 'passenger' };
      } catch {
        return { ok: false, error: 'Unable to reach RideMitra authentication service.' };
      }
    },
    [applyAuthenticatedPayload, refreshProfile, showToast]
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

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          credentials: 'same-origin',
          body: JSON.stringify({
            fullName: cleanName,
            email: cleanEmail,
            password: input.password,
            confirmPassword: input.confirmPassword,
            phone: input.phone?.trim() || undefined,
            city: input.city?.trim() || undefined,
            rememberMe: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Registration failed. Please check your details and try again.'),
          };
        }

        const loaded = applyAuthenticatedPayload(data);
        await refreshProfile();
        showToast('Account created and activated! Welcome to your Passenger Dashboard.', 'success');
        return {
          ok: true,
          email: cleanEmail,
          requiresEmailVerification: false,
          redirectTo: loaded.adminUser ? 'admin' : 'passenger',
        };
      } catch {
        return { ok: false, error: 'Network error during registration.' };
      }
    },
    [applyAuthenticatedPayload, refreshProfile, showToast]
  );

  const forgotPassword = useCallback(async (email: string): Promise<AuthActionResult> => {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isValidEmailFormat(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid registered email address.' };
    }

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: extractErrorMessage(data.error, 'Unable to send password reset email.'),
        };
      }
      return {
        ok: true,
        message:
          data.message ||
          `If an account exists for ${cleanEmail}, a secure password reset link has been sent to your email.`,
      };
    } catch {
      return { ok: false, error: 'Network error sending password reset request.' };
    }
  }, []);

  const resetPassword = useCallback(
    async (input: {
      token?: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<AuthActionResult> => {
      const check = validatePasswordStrengthClient(input.newPassword);
      if (!check.ok) {
        return { ok: false, error: check.error || 'Weak password.' };
      }
      if (input.newPassword !== input.confirmPassword) {
        return { ok: false, error: 'New Password and Confirm New Password do not match.' };
      }

      const urlToken =
        input.token || new URLSearchParams(window.location.search).get('token') || '';
      if (!urlToken) {
        return { ok: false, error: 'Your password reset link is missing or has expired.' };
      }

      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          credentials: 'same-origin',
          body: JSON.stringify({
            token: urlToken,
            newPassword: input.newPassword,
            confirmPassword: input.confirmPassword,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            error: extractErrorMessage(data.error, 'Unable to reset password.'),
          };
        }
        setRecoveryMode(false);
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
    async (input: {
      currentPassword?: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<AuthActionResult> => {
      const check = validatePasswordStrengthClient(input.newPassword);
      if (!check.ok) {
        return { ok: false, error: check.error || 'Weak password.' };
      }
      if (input.newPassword !== input.confirmPassword) {
        return { ok: false, error: 'New Password and Confirm New Password do not match.' };
      }

      try {
        const res = await authFetch('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: input.currentPassword || undefined,
            newPassword: input.newPassword,
            confirmPassword: input.confirmPassword,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            error: extractErrorMessage(data.error, 'Unable to update password.'),
          };
        }
        showToast('Password updated successfully.', 'success');
        return { ok: true, message: 'Password updated successfully.' };
      } catch {
        return { ok: false, error: 'Network error updating password.' };
      }
    },
    [authFetch, showToast]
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
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during sign-out
    }
    setRecoveryMode(false);
    clearAuthState();
    showToast('Signed out cleanly.', 'info');
  }, [authFetch, clearAuthState, showToast]);

  const logoutAll = useCallback(async () => {
    try {
      await authFetch('/api/auth/logout-all', { method: 'POST' });
    } catch {
      // Ignore network errors during sign-out
    }
    setRecoveryMode(false);
    clearAuthState();
    showToast('Signed out from all devices.', 'info');
  }, [authFetch, clearAuthState, showToast]);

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
        systemStatus,
        refreshSystemStatus,
        loginWithPassword,
        registerAccount,
        forgotPassword,
        resetPassword,
        changePassword,
        updateUserProfile,
        logout,
        logoutAll,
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
