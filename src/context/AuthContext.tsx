import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AuthUserAccount,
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

export interface AuthActionResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  email?: string;
  message?: string;
  mailConfigured?: boolean;
  aadhaarStatus?: string;
  redirectTo?: 'dashboard' | 'aadhaar-verify' | 'passenger' | 'driver' | 'admin';
}

export interface SystemStatus {
  mailConfigured: boolean;
  mailProvider: string;
  aadhaarProviderConfigured: boolean;
  aadhaarProviderName: string;
  adminBootstrapped: boolean;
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

export const ALLOWED_GENDERS = ['', 'male', 'female', 'other', 'prefer_not_to_say'] as const;

export interface RegistrationFieldsInput {
  fullName?: string;
  dateOfBirth?: string;
  address?: string;
  gender?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  mobileNumber?: string;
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

export function validateRegistrationFields(
  input: RegistrationFieldsInput,
  options?: { minAge?: number; maxAge?: number }
) {
  const minAge = options?.minAge ?? 18;
  const maxAge = options?.maxAge ?? 110;

  const fullName = (input.fullName || '').trim().slice(0, 120);
  const dateOfBirth = (input.dateOfBirth || '').trim();
  const address = (input.address || '').trim().slice(0, 300);
  const gender = (input.gender || '').trim().toLowerCase();
  const city = (input.city || '').trim().slice(0, 80);
  const state = (input.state || '').trim().slice(0, 80);
  const pinCode = (input.pinCode || '').trim();
  const mobileNumber = (input.mobileNumber || '').trim();

  if (fullName.length < 2) {
    return { ok: false, error: 'Full Name must contain at least 2 characters.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
    return { ok: false, error: 'Please select a valid Date of Birth (YYYY-MM-DD).' };
  }
  const dobDate = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(dobDate.getTime()) || dobDate.toISOString().slice(0, 10) !== dateOfBirth) {
    return { ok: false, error: 'Please enter a valid calendar Date of Birth.' };
  }
  const now = new Date();
  let age = now.getUTCFullYear() - dobDate.getUTCFullYear();
  const m = now.getUTCMonth() - dobDate.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dobDate.getUTCDate())) {
    age -= 1;
  }
  if (dobDate > now || age < minAge || age > maxAge) {
    return {
      ok: false,
      error: `Users must be aged between ${minAge} and ${maxAge} years to register.`,
    };
  }
  if (address.length < 5) {
    return { ok: false, error: 'Please enter your complete residential Address.' };
  }
  if (state && state.length < 2) {
    return { ok: false, error: 'Please enter your State.' };
  }
  if (city && city.length < 2) {
    return { ok: false, error: 'Please enter your City.' };
  }
  if (pinCode && !/^\d{6}$/.test(pinCode)) {
    return { ok: false, error: 'PIN Code must be a valid 6-digit postal code.' };
  }
  if (mobileNumber) {
    const digits = mobileNumber.replace(/[^\d]/g, '');
    if (!(/^[6-9]\d{9}$/.test(digits) || /^91[6-9]\d{9}$/.test(digits) || /^\+[1-9]\d{8,14}$/.test(mobileNumber))) {
      return { ok: false, error: 'Please enter a valid 10-digit Indian mobile number.' };
    }
  }
  return { ok: true };
}

interface AuthContextValue {
  // Verified user account (cookie-backed) + RideMitra profile
  userAccount: AuthUserAccount | null;
  profile: UserProfile | null;
  roles: string[];
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  systemStatus: SystemStatus;
  refreshSystemStatus: () => Promise<void>;
  refreshSession: () => Promise<AuthUserAccount | null>;

  // Auth workflows
  loginWithPassword: (input: {
    email: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<AuthActionResult>;
  registerAccount: (input: {
    fullName: string;
    email: string;
    mobileNumber: string;
    password: string;
    confirmPassword: string;
    dateOfBirth: string;
    gender: string;
    address: string;
    state: string;
    city: string;
    pinCode: string;
    acceptTerms: boolean;
    acceptPrivacy: boolean;
  }) => Promise<AuthActionResult>;
  forgotPassword: (email: string) => Promise<AuthActionResult>;
  resetPassword: (input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AuthActionResult>;

  // Aadhaar Verification
  initiateAadhaarVerification: (consentAccepted: boolean) => Promise<{
    ok: boolean;
    redirectUrl?: string;
    transactionId?: string;
    notConfigured?: boolean;
    error?: string;
  }>;
  submitAlternativeVerification: (input: {
    consentAccepted: boolean;
    idType: string;
    idLast4: string;
    reason: string;
  }) => Promise<AuthActionResult>;

  // Verified User Profile & Password
  updateVerifiedProfile: (updates: {
    fullName?: string;
    mobileNumber?: string;
    dateOfBirth?: string;
    gender?: string;
    address?: string;
    state?: string;
    city?: string;
    pinCode?: string;
  }) => Promise<{ ok: boolean; error?: string; user?: AuthUserAccount }>;
  changePassword: (input: {
    currentPassword: string;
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
    emergencyContactName?: string;
    emergencyContactPhone?: string;
  }) => Promise<{ ok: boolean; error?: string; profile?: UserProfile }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;

  // Separate Admin Session
  adminUser: AdminUserSessionInfo | null;
  adminBootstrapped: boolean;
  refreshAdminAuth: () => Promise<AdminUserSessionInfo | null>;
  bootstrapAdmin: (input: {
    email: string;
    fullName: string;
    password: string;
    confirmPassword: string;
  }) => Promise<AuthActionResult>;
  loginAdmin: (input: { email: string; password: string }) => Promise<AuthActionResult>;
  logoutAdmin: () => Promise<void>;
  logoutAll: () => Promise<void>;
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;

  validateRegistrationFields: typeof validateRegistrationFields;
  toasts: ToastItem[];
  showToast: (message: unknown, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function parseJsonSafe(res: Response): Promise<Record<string, any>> {
  const rawText = await res.text();
  if (!rawText) return {};
  try {
    const parsed = JSON.parse(rawText);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [userAccount, setUserAccount] = useState<AuthUserAccount | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [systemStatus, setSystemStatus] = useState<SystemStatus>({
    mailConfigured: false,
    mailProvider: 'none',
    aadhaarProviderConfigured: false,
    aadhaarProviderName: 'Authorized UIDAI KUA / DigiLocker Provider',
    adminBootstrapped: false,
  });

  const [adminUser, setAdminUser] = useState<AdminUserSessionInfo | null>(null);
  const [adminBootstrapped, setAdminBootstrapped] = useState(false);

  // In-memory CSRF & optional RideMitra Bearer token (never persisted to localStorage)
  const tokenRef = useRef<string | null>(null);
  const csrfTokenRef = useRef<string | null>(null);
  const adminCsrfRef = useRef<string | null>(null);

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

  const authFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers || {});
    const isAdminUrl = url.startsWith('/api/admin') || url.includes('role=admin');
    if (tokenRef.current && !isAdminUrl) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    } else if (tokenRef.current && !adminCsrfRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    const csrfToUse = isAdminUrl
      ? adminCsrfRef.current || csrfTokenRef.current
      : csrfTokenRef.current || adminCsrfRef.current;
    if (csrfToUse) {
      headers.set('X-CSRF-Token', csrfToUse);
    }
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { credentials: 'same-origin', ...init, headers });
  }, []);

  const adminFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers || {});
    if (adminCsrfRef.current) {
      headers.set('X-CSRF-Token', adminCsrfRef.current);
    }
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { credentials: 'same-origin', ...init, headers });
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/system-status', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setSystemStatus({
          mailConfigured: Boolean(d.mailConfigured),
          mailProvider: String(d.mailProvider || 'none'),
          aadhaarProviderConfigured: Boolean(d.aadhaarProviderConfigured),
          aadhaarProviderName: String(d.aadhaarProviderName || 'Authorized UIDAI Provider'),
          adminBootstrapped: Boolean(d.adminBootstrapped),
        });
        setAdminBootstrapped(Boolean(d.adminBootstrapped));
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        if (data?.profile && typeof data.profile === 'object') {
          setProfile(data.profile);
        }
        setRoles(
          Array.isArray(data?.roles)
            ? data.roles.filter((r: unknown): r is string => typeof r === 'string')
            : ['passenger']
        );
        setDriverProfile(data?.driverProfile || null);
        setVehicles(Array.isArray(data?.vehicles) ? data.vehicles : []);
        setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      } else if (res.status === 401) {
        tokenRef.current = null;
        setProfile(null);
        setRoles([]);
        setDriverProfile(null);
        setVehicles([]);
        setNotifications([]);
      }
    } catch {
      // Ignore
    }
  }, [authFetch]);

  const refreshSession = useCallback(async (): Promise<AuthUserAccount | null> => {
    try {
      const res = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.authenticated && data.user) {
        setUserAccount(data.user);
        if (typeof data.csrfToken === 'string') csrfTokenRef.current = data.csrfToken;
        if (typeof data.bearerToken === 'string' && data.bearerToken) {
          tokenRef.current = data.bearerToken;
        }
        if (data.user.aadhaarStatus === 'VERIFIED') {
          await refreshProfile();
        }
        return data.user as AuthUserAccount;
      }
      setUserAccount(null);
      csrfTokenRef.current = null;
      tokenRef.current = null;
      setProfile(null);
      setRoles([]);
      return null;
    } catch {
      return null;
    }
  }, [refreshProfile]);

  const refreshAdminAuth = useCallback(async (): Promise<AdminUserSessionInfo | null> => {
    try {
      const res = await fetch('/api/admin/auth/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const d = await res.json();
      setAdminBootstrapped(Boolean(d.bootstrapped));
      if (d.authenticated && d.adminUser) {
        setAdminUser(d.adminUser);
        if (typeof d.csrfToken === 'string') adminCsrfRef.current = d.csrfToken;
        await refreshProfile();
        return d.adminUser as AdminUserSessionInfo;
      }
      setAdminUser(null);
      adminCsrfRef.current = null;
      return null;
    } catch {
      return null;
    }
  }, [refreshProfile]);

  useEffect(() => {
    Promise.all([refreshSystemStatus(), refreshSession(), refreshAdminAuth()]).finally(() =>
      setLoading(false)
    );
  }, [refreshAdminAuth, refreshSession, refreshSystemStatus]);

  const loginWithPassword = useCallback(
    async (input: { email: string; password: string; rememberMe: boolean }): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            code: typeof data.code === 'string' ? data.code : undefined,
            email: typeof data.email === 'string' ? data.email : input.email,
            error: extractErrorMessage(
              data.error,
              res.status >= 500
                ? 'Authentication service is temporarily unavailable. Please try again.'
                : 'Sign-in failed. Please verify your email and password.'
            ),
            redirectTo: data.redirectTo,
          };
        }

        if (typeof data.csrfToken === 'string') csrfTokenRef.current = data.csrfToken;
        if (typeof data.token === 'string' && data.token) tokenRef.current = data.token;
        if (data.user) setUserAccount(data.user);

        if (typeof data.adminCsrfToken === 'string') adminCsrfRef.current = data.adminCsrfToken;
        if (data.adminUser) {
          setAdminUser(data.adminUser);
          setAdminBootstrapped(true);
        }

        if (data.redirectTo === 'admin' && data.adminUser) {
          await refreshProfile();
          showToast('Signed in to Administrator Console.', 'success');
          return {
            ok: true,
            status: res.status,
            redirectTo: 'admin',
          };
        }

        if (data.verified) {
          await refreshProfile();
          showToast('Signed in successfully.', 'success');
          return {
            ok: true,
            status: res.status,
            aadhaarStatus: data.aadhaarStatus,
            redirectTo: data.adminUser ? 'admin' : 'dashboard',
          };
        }

        showToast('Please complete Aadhaar verification to activate your account.', 'info');
        return {
          ok: true,
          status: res.status,
          aadhaarStatus: data.aadhaarStatus,
          redirectTo: 'aadhaar-verify',
        };
      } catch {
        return { ok: false, error: 'Unable to reach the authentication server.' };
      }
    },
    [refreshProfile, showToast]
  );

  const registerAccount = useCallback(
    async (input: {
      fullName: string;
      email: string;
      mobileNumber: string;
      password: string;
      confirmPassword: string;
      dateOfBirth: string;
      gender: string;
      address: string;
      state: string;
      city: string;
      pinCode: string;
      acceptTerms: boolean;
      acceptPrivacy: boolean;
    }): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            mailConfigured: data.mailConfigured,
            error: extractErrorMessage(data.error, 'Registration failed.'),
          };
        }
        if (typeof data.csrfToken === 'string') csrfTokenRef.current = data.csrfToken;
        if (data.user) setUserAccount(data.user);
        showToast('Account created! Complete Aadhaar verification to activate your account.', 'success');
        return {
          ok: true,
          status: res.status,
          email: data.email || input.email,
          message: data.message,
          aadhaarStatus: data.aadhaarStatus,
          redirectTo: 'aadhaar-verify',
        };
      } catch {
        return { ok: false, error: 'Network error during registration.' };
      }
    },
    [showToast]
  );

  const forgotPassword = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            mailConfigured: data.mailConfigured,
            error: extractErrorMessage(data.error, 'Unable to send reset link.'),
          };
        }
        return { ok: true, message: data.message };
      } catch {
        return { ok: false, error: 'Network error sending password reset request.' };
      }
    },
    []
  );

  const resetPassword = useCallback(
    async (input: {
      token: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Password reset failed.'),
          };
        }
        showToast('Password updated. Please sign in with your new password.', 'success');
        return { ok: true, message: data.message };
      } catch {
        return { ok: false, error: 'Network error resetting password.' };
      }
    },
    [showToast]
  );

  const initiateAadhaarVerification = useCallback(
    async (consentAccepted: boolean) => {
      try {
        const res = await authFetch('/api/aadhaar/initiate', {
          method: 'POST',
          body: JSON.stringify({ consentAccepted }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            notConfigured: data.code === 'AADHAAR_PROVIDER_NOT_CONFIGURED',
            error: extractErrorMessage(data.error, 'Unable to start Aadhaar verification.'),
          };
        }
        await refreshSession();
        return {
          ok: true,
          redirectUrl: data.redirectUrl,
          transactionId: data.transactionId,
        };
      } catch {
        return { ok: false, error: 'Network error starting Aadhaar verification.' };
      }
    },
    [authFetch, refreshSession]
  );

  const submitAlternativeVerification = useCallback(
    async (input: {
      consentAccepted: boolean;
      idType: string;
      idLast4: string;
      reason: string;
    }): Promise<AuthActionResult> => {
      try {
        const res = await authFetch('/api/aadhaar/alternative', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Unable to submit alternative verification.'),
          };
        }
        await refreshSession();
        showToast('Alternative KYC submitted for administrator review.', 'success');
        return { ok: true, status: res.status, aadhaarStatus: data.status, message: data.message };
      } catch {
        return { ok: false, error: 'Network error submitting alternative verification.' };
      }
    },
    [authFetch, refreshSession, showToast]
  );

  const updateVerifiedProfile = useCallback(
    async (updates: {
      fullName?: string;
      mobileNumber?: string;
      dateOfBirth?: string;
      gender?: string;
      address?: string;
      state?: string;
      city?: string;
      pinCode?: string;
    }) => {
      try {
        const res = await authFetch('/api/user/profile', {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          const msg = extractErrorMessage(data.error, 'Could not update profile.');
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (data.user) setUserAccount(data.user);
        await refreshProfile();
        showToast('Profile updated successfully.', 'success');
        return { ok: true, user: data.user as AuthUserAccount };
      } catch {
        return { ok: false, error: 'Network error updating profile.' };
      }
    },
    [authFetch, refreshProfile, showToast]
  );

  const changePassword = useCallback(
    async (input: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<AuthActionResult> => {
      try {
        const res = await authFetch('/api/user/change-password', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Could not change password.'),
          };
        }
        showToast('Password changed successfully.', 'success');
        return { ok: true, message: data.message };
      } catch {
        return { ok: false, error: 'Network error changing password.' };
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
      emergencyContactName?: string;
      emergencyContactPhone?: string;
    }) => {
      try {
        const res = await authFetch('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          const msg = extractErrorMessage(data.error, 'Could not update profile.');
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (data.profile) setProfile(data.profile);
        await refreshProfile();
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
    const userHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
    if (csrfTokenRef.current) userHeaders['X-CSRF-Token'] = csrfTokenRef.current;

    const tasks: Promise<unknown>[] = [
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: userHeaders,
      }),
    ];

    // If the active RideMitra profile came from an admin session (without a separate user login),
    // also terminate the admin session so Sign Out actually signs the user out everywhere.
    if (!userAccount && (adminUser || roles.includes('super_admin'))) {
      const admHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (adminCsrfRef.current) admHeaders['X-CSRF-Token'] = adminCsrfRef.current;
      tasks.push(
        fetch('/api/admin/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: admHeaders,
        })
      );
      adminCsrfRef.current = null;
      setAdminUser(null);
    }

    try {
      await Promise.allSettled(tasks);
    } catch {
      // Ignore network errors during sign-out
    }

    tokenRef.current = null;
    csrfTokenRef.current = null;
    setUserAccount(null);
    setProfile(null);
    setRoles([]);
    setDriverProfile(null);
    setVehicles([]);
    setNotifications([]);
    showToast('Signed out cleanly.', 'info');
  }, [adminUser, roles, showToast, userAccount]);

  const bootstrapAdmin = useCallback(
    async (input: {
      email: string;
      fullName: string;
      password: string;
      confirmPassword: string;
    }): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/admin/auth/bootstrap', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(data.error, 'Could not create administrator account.'),
          };
        }
        setAdminBootstrapped(true);
        setAdminUser(data.adminUser);
        if (typeof data.csrfToken === 'string') adminCsrfRef.current = data.csrfToken;
        await refreshProfile();
        showToast('Administrator account created and signed in.', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error creating administrator.' };
      }
    },
    [refreshProfile, showToast]
  );

  const loginAdmin = useCallback(
    async (input: { email: string; password: string }): Promise<AuthActionResult> => {
      try {
        const res = await fetch('/api/admin/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: extractErrorMessage(
              data.error,
              res.status >= 500
                ? 'Administrator authentication service is temporarily unavailable. Please try again.'
                : 'Invalid administrator credentials.'
            ),
          };
        }
        setAdminBootstrapped(true);
        setAdminUser(data.adminUser);
        if (typeof data.csrfToken === 'string') adminCsrfRef.current = data.csrfToken;
        await refreshProfile();
        showToast('Signed in to Administrator Console.', 'success');
        return { ok: true, redirectTo: 'admin' };
      } catch {
        return { ok: false, error: 'Network error signing in.' };
      }
    },
    [refreshProfile, showToast]
  );

  const logoutAdmin = useCallback(async () => {
    const admHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
    if (adminCsrfRef.current) admHeaders['X-CSRF-Token'] = adminCsrfRef.current;
    try {
      await fetch('/api/admin/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: admHeaders,
      });
    } catch {
      // Ignore
    }
    adminCsrfRef.current = null;
    setAdminUser(null);

    if (userAccount || tokenRef.current) {
      await refreshProfile();
    } else {
      setProfile(null);
      setRoles([]);
      setDriverProfile(null);
      setVehicles([]);
      setNotifications([]);
    }
    showToast('Administrator signed out.', 'info');
  }, [refreshProfile, showToast, userAccount]);

  const logoutAll = useCallback(async () => {
    const userHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
    if (csrfTokenRef.current) userHeaders['X-CSRF-Token'] = csrfTokenRef.current;
    const admHeaders: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
    if (adminCsrfRef.current) admHeaders['X-CSRF-Token'] = adminCsrfRef.current;

    try {
      await Promise.allSettled([
        fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: userHeaders,
        }),
        fetch('/api/admin/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: admHeaders,
        }),
      ]);
    } catch {
      // Ignore
    }

    tokenRef.current = null;
    csrfTokenRef.current = null;
    adminCsrfRef.current = null;
    setUserAccount(null);
    setAdminUser(null);
    setProfile(null);
    setRoles([]);
    setDriverProfile(null);
    setVehicles([]);
    setNotifications([]);
    showToast('Signed out cleanly.', 'info');
  }, [showToast]);

  return (
    <AuthContext.Provider
      value={{
        userAccount,
        profile,
        roles,
        driverProfile,
        vehicles,
        notifications,
        loading,
        systemStatus,
        refreshSystemStatus,
        refreshSession,
        loginWithPassword,
        registerAccount,
        forgotPassword,
        resetPassword,
        initiateAadhaarVerification,
        submitAlternativeVerification,
        updateVerifiedProfile,
        changePassword,
        updateUserProfile,
        logout,
        refreshProfile,
        authFetch,
        adminUser,
        adminBootstrapped,
        refreshAdminAuth,
        bootstrapAdmin,
        loginAdmin,
        logoutAdmin,
        logoutAll,
        adminFetch,
        validateRegistrationFields,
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
