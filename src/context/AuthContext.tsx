import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { DriverProfile, NotificationItem, UserProfile, Vehicle } from '../types/ridemitra';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  roles?: string[];
  isNewUser?: boolean;
  redirectTo?: 'passenger' | 'driver' | 'admin';
  requiresRegistration?: boolean;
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

export const ALLOWED_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;
export type AllowedGender = (typeof ALLOWED_GENDERS)[number];

export interface RegistrationFieldsInput {
  fullName?: string;
  dateOfBirth?: string;
  address?: string;
  gender?: string;
  city?: string;
}

export interface RegistrationValidationResult {
  ok: boolean;
  error?: string;
  sanitized: {
    fullName: string;
    dateOfBirth: string;
    address: string;
    gender: string;
    city: string;
  };
}

export function validateRegistrationFields(
  input: RegistrationFieldsInput,
  options?: { minAge?: number; maxAge?: number }
): RegistrationValidationResult {
  const minAge = options?.minAge ?? 13;
  const maxAge = options?.maxAge ?? 110;

  const fullName = (input.fullName || '').trim().slice(0, 120);
  const dateOfBirth = (input.dateOfBirth || '').trim();
  const address = (input.address || '').trim().slice(0, 300);
  const gender = (input.gender || '').trim().toLowerCase();
  const city = (input.city || '').trim().slice(0, 80) || 'Hyderabad';

  if (fullName.length < 2) {
    return {
      ok: false,
      error: 'Please enter your full name (at least 2 characters) to register.',
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
    return {
      ok: false,
      error: 'Please enter a valid date of birth (YYYY-MM-DD).',
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
  }

  const dobDate = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(dobDate.getTime()) || dobDate.toISOString().slice(0, 10) !== dateOfBirth) {
    return {
      ok: false,
      error: 'Please enter a valid calendar date of birth.',
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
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
      error: `Date of birth must belong to a user aged between ${minAge} and ${maxAge} years.`,
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
  }

  if (!ALLOWED_GENDERS.includes(gender as AllowedGender)) {
    return {
      ok: false,
      error: 'Please select your gender to complete registration.',
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
  }

  if (address.length < 4) {
    return {
      ok: false,
      error: 'Please enter your residential address (at least 4 characters).',
      sanitized: { fullName, dateOfBirth, address, gender, city },
    };
  }

  return {
    ok: true,
    sanitized: { fullName, dateOfBirth, address, gender, city },
  };
}

export interface MobileOtpSendResult {
  ok: boolean;
  status?: number;
  mode?: 'supabase';
  maskedPhone?: string;
  isNewUser?: boolean;
  error?: string;
}

interface AuthContextValue {
  profile: UserProfile | null;
  roles: string[];
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  validateRegistrationFields: typeof validateRegistrationFields;
  sendMobileOtp: (phone: string) => Promise<MobileOtpSendResult>;
  verifyMobileOtp: (input: {
    phone: string;
    otp: string;
    isNewUser?: boolean;
    fullName?: string;
    dateOfBirth?: string;
    address?: string;
    gender?: string;
    city?: string;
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
    verifyMobileOtp?: boolean;
  }) => Promise<{ ok: boolean; error?: string; profile?: UserProfile }>;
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
            phone: String(data.user.phone || ''),
            dateOfBirth: String(data.user.dateOfBirth || ''),
            address: String(data.user.address || ''),
            gender: String(data.user.gender || ''),
            city: String(data.user.city || 'Hyderabad'),
            state: 'Telangana',
            avatarUrl: '',
            bio: '',
            mobileVerified: true,
            emailVerified: false,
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
          mode: 'supabase',
          maskedPhone: typeof data.maskedPhone === 'string' ? data.maskedPhone : phone,
          isNewUser: Boolean(data.isNewUser),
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
      isNewUser?: boolean;
      fullName?: string;
      dateOfBirth?: string;
      address?: string;
      gender?: string;
      city?: string;
    }): Promise<AuthActionResult> => {
      const cleanPhone = (input.phone || '').trim();
      const cleanOtp = (input.otp || '').trim();
      if (!cleanPhone) {
        const msg = 'Please enter a valid mobile number.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      if (!/^\d{4,8}$/.test(cleanOtp)) {
        const msg = 'Please enter the numeric OTP code sent to your mobile.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      let payload: Record<string, unknown> = {
        phone: cleanPhone,
        otp: cleanOtp,
        city: (input.city || '').trim() || 'Hyderabad',
      };

      if (input.isNewUser) {
        const regCheck = validateRegistrationFields({
          fullName: input.fullName,
          dateOfBirth: input.dateOfBirth,
          address: input.address,
          gender: input.gender,
          city: input.city,
        });
        if (!regCheck.ok) {
          const msg = regCheck.error || 'Please complete all required registration fields.';
          showToast(msg, 'error');
          return { ok: false, error: msg, requiresRegistration: true };
        }
        payload = {
          ...payload,
          ...regCheck.sanitized,
        };
      } else {
        if (input.fullName?.trim()) payload.fullName = input.fullName.trim();
        if (input.dateOfBirth?.trim()) payload.dateOfBirth = input.dateOfBirth.trim();
        if (input.address?.trim()) payload.address = input.address.trim();
        if (input.gender?.trim()) payload.gender = input.gender.trim();
      }

      try {
        const { ok, status, data } = await postAuthWithRetry('/api/auth/mobile/verify-otp', payload);
        if (!ok || typeof data?.token !== 'string' || !data.token) {
          const msg = formatAuthHttpError(
            '/api/auth/mobile/verify-otp',
            status,
            data,
            'Invalid or expired OTP code.'
          );
          showToast(msg, 'error');
          return {
            ok: false,
            error: msg,
            requiresRegistration: Boolean(data?.requiresRegistration),
          };
        }
        const resolvedRoles = await hydrateSession(data);
        const isNew = Boolean(data.isNewUser);
        const target: 'passenger' | 'driver' | 'admin' =
          data.redirectTo === 'admin' || resolvedRoles.includes('super_admin')
            ? 'admin'
            : data.redirectTo === 'driver' || resolvedRoles.includes('driver')
            ? 'driver'
            : 'passenger';
        showToast(
          isNew
            ? 'Mobile registered & verified! Redirecting to your dashboard...'
            : 'Mobile verified! Redirecting to your dashboard...',
          'success'
        );
        return { ok: true, roles: resolvedRoles, isNewUser: isNew, redirectTo: target };
      } catch (err) {
        console.error('Verify mobile OTP failed:', err);
        const msg = 'Unable to verify OTP right now. Please try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [formatAuthHttpError, hydrateSession, showToast]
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
      verifyMobileOtp?: boolean;
    }) => {
      if (
        updates.fullName !== undefined ||
        updates.dateOfBirth !== undefined ||
        updates.address !== undefined ||
        updates.gender !== undefined
      ) {
        const regCheck = validateRegistrationFields({
          fullName: updates.fullName ?? profile?.fullName ?? '',
          dateOfBirth: updates.dateOfBirth ?? profile?.dateOfBirth ?? '',
          address: updates.address ?? profile?.address ?? '',
          gender: updates.gender ?? profile?.gender ?? '',
          city: updates.city ?? profile?.city ?? 'Hyderabad',
        });
        if (!regCheck.ok) {
          const msg = regCheck.error || 'Please check your profile details.';
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
      }
      try {
        const res = await authFetch('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = extractErrorMessage(data?.error, 'Could not update profile.');
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (data?.profile) {
          setProfile(data.profile);
        }
        await refreshProfile();
        return { ok: true, profile: data?.profile };
      } catch {
        const msg = 'Network error saving profile.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [authFetch, profile, refreshProfile, showToast]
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
        validateRegistrationFields,
        sendMobileOtp,
        verifyMobileOtp,
        updateUserProfile,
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
