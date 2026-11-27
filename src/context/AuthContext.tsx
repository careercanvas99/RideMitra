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

interface AuthContextValue {
  profile: UserProfile | null;
  roles: string[];
  driverProfile: DriverProfile | null;
  vehicles: Vehicle[];
  notifications: NotificationItem[];
  loading: boolean;
  signInWithCredentials: (identifier: string, password: string) => Promise<boolean>;
  registerWithCredentials: (input: RegisterCredentialInput) => Promise<boolean>;
  claimAdminCredentials: (input: { email: string; username?: string; password: string }) => Promise<boolean>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  toasts: ToastItem[];
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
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
    return fetch(url, { ...init, headers });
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
        setProfile(data.profile || null);
        setRoles(data.roles || []);
        setDriverProfile(data.driverProfile || null);
        setVehicles(data.vehicles || []);
        setNotifications(data.notifications || []);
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

  const signInWithCredentials = useCallback(
    async (identifier: string, password: string): Promise<boolean> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Invalid credentials.', 'error');
          return false;
        }
        tokenRef.current = data.token;
        await refreshProfile();
        showToast('Signed in successfully.', 'success');
        return true;
      } catch {
        showToast('Network error during sign-in.', 'error');
        return false;
      }
    },
    [refreshProfile, showToast]
  );

  const registerWithCredentials = useCallback(
    async (input: RegisterCredentialInput): Promise<boolean> => {
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Registration failed.', 'error');
          return false;
        }
        tokenRef.current = data.token;
        await refreshProfile();
        showToast('Account created and credentials encrypted securely!', 'success');
        return true;
      } catch {
        showToast('Network error during registration.', 'error');
        return false;
      }
    },
    [refreshProfile, showToast]
  );

  const claimAdminCredentials = useCallback(
    async (input: { email: string; username?: string; password: string }): Promise<boolean> => {
      try {
        const res = await fetch('/api/auth/admin-claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Admin credential setup failed.', 'error');
          return false;
        }
        tokenRef.current = data.token;
        await refreshProfile();
        showToast('Super Admin credentials configured & signed in!', 'success');
        return true;
      } catch {
        showToast('Network error during admin setup.', 'error');
        return false;
      }
    },
    [refreshProfile, showToast]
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
