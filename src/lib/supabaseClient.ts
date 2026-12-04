import { createClient, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js';

const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const REMEMBER_ME_KEY = 'rm_auth_remember_me';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    /^https?:\/\//i.test(supabaseUrl) &&
    !supabaseUrl.includes('your-project-ref')
);

export function getRememberMePreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(REMEMBER_ME_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setRememberMePreference(remember: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REMEMBER_ME_KEY, remember ? '1' : '0');
    const clearOtherStorage = remember ? window.sessionStorage : window.localStorage;
    for (let i = clearOtherStorage.length - 1; i >= 0; i--) {
      const k = clearOtherStorage.key(i);
      if (k && k.startsWith('sb-')) {
        clearOtherStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

function getActiveBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return getRememberMePreference() ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

// Dynamic storage adapter supporting Remember Me (localStorage vs sessionStorage).
// Never stores plaintext passwords; stores Supabase Auth session tokens only.
const adaptiveAuthStorage: SupportedStorage = {
  getItem: (key: string) => {
    try {
      const active = getActiveBrowserStorage();
      const val = active?.getItem(key) ?? null;
      if (val !== null) return val;
      if (typeof window !== 'undefined') {
        return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key) ?? null;
      }
      return null;
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    try {
      const active = getActiveBrowserStorage();
      active?.setItem(key, value);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  },
  removeItem: (key: string) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(key);
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore
    }
  },
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: adaptiveAuthStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;
