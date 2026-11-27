import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { DriverProfile, NotificationItem, UserProfile, Vehicle } from '../types/ridemitra';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface RegisterCredentialInput {
  fullName: string;
  username: string;
  email: string;
  password: string;
  phone?: string;
  city?: string;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  roles?: string[];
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

export interface MobileOtpSendResult {
  ok: boolean;
  status?: number;
  mode?: 'verify' | 'sms';
  maskedPhone?: string;
  challengeToken?: string;
  error?: string;
}

interface AuthContextValue {
  profile: UserProfile | null;
  roles: string[];
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  signInWithCredentials: (identifier: string, password: string) => Promise<AuthActionResult>;
  registerWithCredentials: (input: RegisterCredentialInput) => Promise<AuthActionResult>;
  claimAdminCredentials: (input: { email: string; username?: string; password: string }) => Promise<AuthActionResult>;
  completeOAuthLogin: (token: string, user?: Record<string, any>) => Promise<AuthActionResult>;
  sendMobileOtp: (phone: string) => Promise<MobileOtpSendResult>;
  verifyMobileOtp: (input: {
    phone: string;
    otp: string;
    fullName?: string;
    challengeToken?: string;
  }) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  toasts: ToastItem[];
  showToast: (message: unknown, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function postAuthWithRetry(
  url: string,
  payload: unknown
): Promise<{ status: number; ok: boolean; data: Record<string, any> }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      let data: Record<string, any> = {};
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText);
          data = parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          data = {};
        }
      }

      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }

      return { status: res.status, ok: res.ok, data };
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request failed');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // In-memory auth token reference (never persisted to localStorage/sessionStorage)
  const tokenRef = useRef<string | null>(null);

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
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { credentials: 'same-origin', ...init, headers });
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!tokenRef.current) {
      setProfile(null);
      setRoles([]);
      setDriverProfile(null);
      setVehicles([]);
      setNotifications([]);
      return;
    }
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
    } catch (err) {
      console.error('Failed to sync user profile:', err);
    }
  }, [authFetch]);

  useEffect(() => {
    setLoading(false);
  }, []);

  const hydrateSession = useCallback(
    async (data: Record<string, any>): Promise<string[]> => {
      tokenRef.current = String(data.token);
      const initialRoles = Array.isArray(data.user?.roles)
        ? data.user.roles.filter((r: unknown): r is string => typeof r === 'string')
        : ['passenger'];
      if (data.user && typeof data.user === 'object') {
        setRoles(initialRoles);
        setProfile((prev) =>
          prev || {
            id: String(data.user.profileId || ''),
            uid: String(data.user.uid || ''),
            fullName: String(data.user.fullName || 'RideMitra User'),
            email: String(data.user.email || ''),
            phone: '',
            city: 'Hyderabad',
            state: 'Telangana',
            avatarUrl: '',
            bio: '',
            mobileVerified: false,
            emailVerified: true,
            emergencyContactName: '',
            emergencyContactPhone: '',
            isDemo: false,
          }
        );
      }
      await refreshProfile();
      return initialRoles;
    },
    [refreshProfile]
  );

  const formatAuthHttpError = useCallback(
    (endpoint: string, status: number, data: Record<string, any>, fallback: string): string => {
      const rawMsg = extractErrorMessage(data?.error ?? data, '');
      console.error(`[RideMitra Auth] ${endpoint} returned HTTP ${status}:`, data);
      if (status === 404) {
        if (!rawMsg || /page could not be found/i.test(rawMsg)) {
          return 'Backend login API could not be found (HTTP 404). If you opened a Shared App link, please re-share/republish the app so the full-stack server runs with the latest build.';
        }
        return rawMsg;
      }
      if (status >= 500) {
        return rawMsg || `Server is temporarily unavailable (HTTP ${status}). Please try again in a moment.`;
      }
      return rawMsg || fallback;
    },
    []
  );

  const signInWithCredentials = useCallback(
    async (identifier: string, password: string): Promise<AuthActionResult> => {
      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/login', {
          identifier,
          password,
        });
        if (!ok || typeof data?.token !== 'string' || !data.token) {
          const msg = formatAuthHttpError(
            '/api/auth/login',
            status,
            data,
            'Invalid username/email or password.'
          );
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        const resolvedRoles = await hydrateSession(data);
        showToast('Signed in successfully.', 'success');
        return { ok: true, roles: resolvedRoles };
      } catch (err) {
        console.error('Sign-in request failed:', err);
        const msg = 'Unable to reach the sign-in server. Please check your connection and try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, hydrateSession, showToast]
  );

  const registerWithCredentials = useCallback(
    async (input: RegisterCredentialInput): Promise<AuthActionResult> => {
      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/register', input);
        if (!ok || typeof data?.token !== 'string' || !data.token) {
          const msg = formatAuthHttpError('/api/auth/register', status, data, 'Registration failed.');
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        const resolvedRoles = await hydrateSession(data);
        showToast('Account created and credentials encrypted securely!', 'success');
        return { ok: true, roles: resolvedRoles };
      } catch (err) {
        console.error('Registration request failed:', err);
        const msg = 'Unable to reach the registration server. Please check your connection and try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, hydrateSession, showToast]
  );

  const claimAdminCredentials = useCallback(
    async (input: { email: string; username?: string; password: string }): Promise<AuthActionResult> => {
      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/admin-claim', input);
        if (!ok || typeof data?.token !== 'string' || !data.token) {
          const msg = formatAuthHttpError(
            '/api/auth/admin-claim',
            status,
            data,
            'Admin credential setup failed.'
          );
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        const resolvedRoles = await hydrateSession(data);
        showToast('Super Admin credentials configured & signed in!', 'success');
        return { ok: true, roles: resolvedRoles };
      } catch (err) {
        console.error('Admin setup request failed:', err);
        const msg = 'Unable to reach the server during admin setup. Please try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, hydrateSession, showToast]
  );

  const completeOAuthLogin = useCallback(
    async (token: string, user?: Record<string, any>): Promise<AuthActionResult> => {
      if (!token) {
        const msg = 'Missing session token from Meta sign-in.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      try {
        const resolvedRoles = await hydrateSession({ token, user });
        showToast('Signed in with Meta successfully!', 'success');
        return { ok: true, roles: resolvedRoles };
      } catch (err) {
        console.error('Meta session hydration failed:', err);
        const msg = 'Signed in with Meta, but failed to load your dashboard profile.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [hydrateSession, showToast]
  );

  const sendMobileOtp = useCallback(
    async (phone: string): Promise<MobileOtpSendResult> => {
      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/mobile/send-otp', { phone });
        if (!ok) {
          const msg = formatAuthHttpError(
            '/api/auth/mobile/send-otp',
            status,
            data,
            'Could not send SMS verification code.'
          );
          if (status !== 503) {
            showToast(msg, 'error');
          }
          return { ok: false, status, error: msg };
        }
        showToast(`OTP sent via SMS to ${String(data.maskedPhone || phone)}.`, 'success');
        return {
          ok: true,
          status,
          mode: data.mode === 'sms' ? 'sms' : 'verify',
          maskedPhone: typeof data.maskedPhone === 'string' ? data.maskedPhone : phone,
          challengeToken: typeof data.challengeToken === 'string' ? data.challengeToken : undefined,
        };
      } catch (err) {
        console.error('Send mobile OTP failed:', err);
        const msg = 'Unable to reach the SMS verification server. Please check your connection.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, showToast]
  );

  const verifyMobileOtp = useCallback(
    async (input: {
      phone: string;
      otp: string;
      fullName?: string;
      challengeToken?: string;
    }): Promise<AuthActionResult> => {
      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/mobile/verify-otp', input);
        if (!ok || typeof data?.token !== 'string' || !data.token) {
          const msg = formatAuthHttpError(
            '/api/auth/mobile/verify-otp',
            status,
            data,
            'Invalid or expired OTP code.'
          );
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        const resolvedRoles = await hydrateSession(data);
        showToast('Mobile verified! Opening your dashboard...', 'success');
        return { ok: true, roles: resolvedRoles };
      } catch (err) {
        console.error('Verify mobile OTP failed:', err);
        const msg = 'Unable to verify OTP right now. Please try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, hydrateSession, showToast]
  );

  const logout = useCallback(async () => {
    tokenRef.current = null;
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
        profile,
        roles,
        driverProfile,
        vehicles,
        notifications,
        loading,
        signInWithCredentials,
        registerWithCredentials,
        claimAdminCredentials,
        completeOAuthLogin,
        sendMobileOtp,
        verifyMobileOtp,
        logout,
        refreshProfile,
        authFetch,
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
