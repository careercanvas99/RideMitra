import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';

const supabaseUrl = String(
  process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
).trim();
const supabaseServiceRoleKey = String(
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ''
).trim();
const supabaseAnonKey = String(
  process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
).trim();

const hasValidUrl = Boolean(
  supabaseUrl &&
    /^https?:\/\//i.test(supabaseUrl) &&
    !supabaseUrl.includes('your-project-ref')
);

export const isSupabaseAdminConfigured = Boolean(hasValidUrl && supabaseServiceRoleKey);
export const isSupabaseServerAuthConfigured = Boolean(
  hasValidUrl && (supabaseServiceRoleKey || supabaseAnonKey)
);

export const supabaseAdmin: SupabaseClient | null = isSupabaseAdminConfigured
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null;

const supabaseTokenVerifier: SupabaseClient | null =
  supabaseAdmin ||
  (hasValidUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      })
    : null);

export async function verifySupabaseAccessToken(
  accessToken: string
): Promise<{ user: SupabaseUser | null; error: string | null }> {
  if (!supabaseTokenVerifier) {
    return {
      user: null,
      error: 'Supabase authentication is not configured on the server.',
    };
  }

  const trimmed = (accessToken || '').trim();
  if (!trimmed) {
    return { user: null, error: 'Missing authentication token.' };
  }

  try {
    const { data, error } = await supabaseTokenVerifier.auth.getUser(trimmed);
    if (error || !data?.user) {
      return { user: null, error: error?.message || 'Invalid or expired session token.' };
    }
    return { user: data.user, error: null };
  } catch (err) {
    return {
      user: null,
      error: err instanceof Error ? err.message : 'Token verification failed.',
    };
  }
}
