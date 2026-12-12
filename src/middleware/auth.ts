import type { NextFunction, Request, Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { db } from '../db/index.ts';
import {
  driverProfiles,
  passengerProfiles,
  profiles,
  teamRoles,
  userRoles,
} from '../db/schema.ts';
import { verifySupabaseAccessToken } from '../lib/supabaseAdmin.ts';

export interface AuthUserContext {
  uid: string;
  email: string;
  profileId: string;
  fullName: string;
  role: string;
  accountStatus: string;
  phone: string;
  dateOfBirth: string;
  address: string;
  gender: string;
  city: string;
  roles: string[];
  driverProfileId: string | null;
  passengerProfileId: string | null;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: string;
  roleName: string;
  teamRoleId: string | null;
  permissions: string[];
  department: string;
  phone: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface AuthRequest extends Request {
  supabaseUser?: SupabaseUser;
  authUser?: AuthUserContext;
  adminUser?: AdminUserRecord;
}

export const DEFAULT_OWNER_ADMIN_EMAIL = 'basam.abhishek9@gmail.com';

export function getConfiguredAdminEmail(): string {
  const envAdmin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return envAdmin || DEFAULT_OWNER_ADMIN_EMAIL;
}

export function isConfiguredAdminEmail(email: string): boolean {
  const normalized = (email || '').trim().toLowerCase();
  const envAdmin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (envAdmin && normalized === envAdmin) return true;
  return normalized === DEFAULT_OWNER_ADMIN_EMAIL;
}

export function getPgErrorInfo(err: unknown): { code: string; message: string } {
  const e = err as { code?: unknown; message?: unknown; cause?: { code?: unknown; message?: unknown } } | null;
  const code = String(e?.cause?.code ?? e?.code ?? '');
  const message = String(e?.cause?.message ?? e?.message ?? '').toLowerCase();
  return { code, message };
}

export function isPgMissingColumnError(err: unknown): boolean {
  const { code, message } = getPgErrorInfo(err);
  return code === '42703' || (message.includes('column') && message.includes('does not exist'));
}

export function isPgMissingTableError(err: unknown): boolean {
  const { code, message } = getPgErrorInfo(err);
  return code === '42P01' || (message.includes('relation') && message.includes('does not exist'));
}

export function isPgTransientError(err: unknown): boolean {
  const { code, message } = getPgErrorInfo(err);
  return (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === '57P01' ||
    code === '57P03' ||
    code === '08001' ||
    code === '08003' ||
    code === '08006' ||
    (code === 'XX000' && (message.includes('max clients') || message.includes('emaxconnsession'))) ||
    message.includes('max clients reached') ||
    message.includes('emaxconnsession') ||
    message.includes('connection terminated') ||
    message.includes('econnreset') ||
    message.includes('etimedout') ||
    message.includes('socket') ||
    message.includes('timeout exceeded when trying to connect')
  );
}

export function isPgConnectivityFailure(err: unknown): boolean {
  const { code, message } = getPgErrorInfo(err);
  return (
    isPgTransientError(err) ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === '28P01' ||
    code === '3D000' ||
    message.includes('connect econnrefused') ||
    message.includes('getaddrinfo')
  );
}

export async function runDbWithTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isPgTransientError(err)) throw err;
    return await fn();
  }
}

export async function resolveProfileAdminRecord(
  profile: typeof profiles.$inferSelect
): Promise<AdminUserRecord | null> {
  if (profile.accountStatus !== 'active') return null;

  const isOwnerEmail = isConfiguredAdminEmail(profile.email) && profile.emailVerified;
  const roleLower = (profile.role || 'user').trim().toLowerCase();

  if (roleLower === 'super_admin' || roleLower === 'admin' || isOwnerEmail) {
    return {
      id: profile.id,
      email: profile.email,
      fullName: profile.fullName,
      role: 'super_admin',
      roleName: 'Super Administrator',
      teamRoleId: profile.teamRoleId || null,
      permissions: ['all'],
      department: profile.department || 'Executive Administration',
      phone: profile.phone || '',
      isActive: true,
      lastLoginAt: profile.lastLoginAt || null,
      createdAt: profile.createdAt,
    };
  }

  try {
    const roleRow = profile.teamRoleId
      ? (await db.select().from(teamRoles).where(eq(teamRoles.id, profile.teamRoleId)).limit(1))[0]
      : roleLower !== 'user' && roleLower !== 'passenger' && roleLower !== 'driver'
      ? (await db.select().from(teamRoles).where(eq(teamRoles.slug, roleLower)).limit(1))[0]
      : undefined;

    if (roleRow && roleRow.isActive) {
      const perms = Array.isArray(roleRow.permissions)
        ? roleRow.permissions.filter((p): p is string => typeof p === 'string')
        : [];
      if (perms.length > 0) {
        return {
          id: profile.id,
          email: profile.email,
          fullName: profile.fullName,
          role: roleRow.slug,
          roleName: roleRow.name,
          teamRoleId: roleRow.id,
          permissions: perms,
          department: profile.department || 'Operations',
          phone: profile.phone || '',
          isActive: true,
          lastLoginAt: profile.lastLoginAt || null,
          createdAt: profile.createdAt,
        };
      }
    }
  } catch {
    // Ignore team_roles lookup failure on unprivileged users
  }

  return null;
}

export function adminHasPermission(admin: AdminUserRecord | undefined, permission: string): boolean {
  if (!admin || !admin.isActive) return false;
  if (admin.role === 'super_admin' || admin.permissions.includes('all')) return true;
  return admin.permissions.includes(permission);
}

function inferAdminPermissionFromPath(pathStr: string): string {
  const p = pathStr.toLowerCase();
  if (p.startsWith('/api/admin/overview')) return 'dashboard';
  if (p.startsWith('/api/admin/team-roles') || p.startsWith('/api/admin/team-members')) return 'team_roles';
  if (
    p.startsWith('/api/admin/payment-settings') ||
    p.startsWith('/api/admin/gateway-config') ||
    p.startsWith('/api/admin/payout-gateway-config')
  ) {
    return 'upi_settings';
  }
  if (p.startsWith('/api/admin/settlements') || p.startsWith('/api/admin/refunds')) return 'payment_verification';
  if (
    p.startsWith('/api/admin/commission') ||
    p.startsWith('/api/admin/driver-payouts') ||
    p.startsWith('/api/admin/cashfree-settlements')
  ) {
    return 'commissions';
  }
  if (p.startsWith('/api/admin/drivers') && p.includes('/ledger')) return 'commissions';
  if (
    p.startsWith('/api/admin/drivers') ||
    p.startsWith('/api/admin/verifications') ||
    p.startsWith('/api/admin/vehicles') ||
    p.startsWith('/api/admin/vehicle-documents')
  ) {
    return 'drivers';
  }
  if (p.startsWith('/api/admin/rides')) return 'rides';
  if (p.startsWith('/api/admin/bookings') || p.startsWith('/api/admin/transactions')) return 'bookings';
  if (p.startsWith('/api/admin/users')) return 'users';
  if (p.startsWith('/api/admin/reviews')) return 'reviews';
  if (p.startsWith('/api/admin/support-tickets') || p.startsWith('/api/admin/sos')) return 'tickets';
  if (p.startsWith('/api/admin/notifications') || p.startsWith('/api/admin/email-')) return 'notifications';
  if (p.startsWith('/api/admin/audit-logs')) return 'audit';
  return 'all';
}

export async function syncOrCreateProfileForSupabaseUser(
  supaUser: SupabaseUser
): Promise<typeof profiles.$inferSelect> {
  const supaId = supaUser.id;
  const email = (supaUser.email || '').trim().toLowerCase();
  const emailVerified = Boolean(supaUser.email_confirmed_at);
  const metaFullName = String(supaUser.user_metadata?.full_name || '').trim();
  const fallbackName = email ? email.split('@')[0] : 'RideMitra User';
  const fullName = metaFullName.length >= 2 ? metaFullName.slice(0, 120) : fallbackName;
  const metaCity = String(supaUser.user_metadata?.city || '').trim() || 'Hyderabad';
  const metaPhone = String(supaUser.user_metadata?.phone || '').trim();

  // 1. Lookup by primary UUID (auth.users.id) or uid
  let [existing] = await db
    .select()
    .from(profiles)
    .where(sql`${profiles.id} = ${supaId}::uuid OR ${profiles.uid} = ${supaId} OR ${profiles.uid} = ${'supabase-' + supaId}`)
    .limit(1);

  // 2. Fallback lookup by email if a legacy profile existed before Supabase migration
  if (!existing && email) {
    [existing] = await db
      .select()
      .from(profiles)
      .where(sql`lower(${profiles.email}) = ${email}`)
      .limit(1);
  }

  const isOwnerAdmin = Boolean(email && isConfiguredAdminEmail(email) && emailVerified);

  if (existing) {
    const nextUpdates: Partial<typeof profiles.$inferInsert> = {};
    if (email && existing.email.toLowerCase() !== email) nextUpdates.email = email;
    if (emailVerified && !existing.emailVerified) nextUpdates.emailVerified = true;
    if (metaFullName.length >= 2 && existing.fullName !== metaFullName && existing.fullName === fallbackName) {
      nextUpdates.fullName = metaFullName.slice(0, 120);
    }
    if (isOwnerAdmin && existing.role !== 'super_admin') {
      nextUpdates.role = 'super_admin';
    }
    if (Object.keys(nextUpdates).length > 0) {
      nextUpdates.updatedAt = new Date();
      const [updated] = await db
        .update(profiles)
        .set(nextUpdates)
        .where(eq(profiles.id, existing.id))
        .returning();
      return updated || existing;
    }
    return existing;
  }

  // Create fresh profile row linked to Supabase Auth user UUID.
  // Never trust client metadata for `role` — assign 'user' (or trusted owner admin email only).
  const initialRole = isOwnerAdmin ? 'super_admin' : 'user';
  const [created] = await db
    .insert(profiles)
    .values({
      id: supaId,
      uid: supaId,
      email: email || `${supaId}@users.local`,
      fullName,
      role: initialRole,
      accountStatus: 'active',
      phone: metaPhone,
      city: metaCity,
      emailVerified,
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email: email || `${supaId}@users.local`,
        emailVerified,
        updatedAt: new Date(),
      },
    })
    .returning();

  return created;
}

export async function loadAuthUserByProfileId(profileId: string): Promise<AuthUserContext | null> {
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
  if (!profile) return null;

  const [passengerProfile] = await db
    .insert(passengerProfiles)
    .values({
      profileId: profile.id,
      preferredCity: profile.city || 'Hyderabad',
      isDemo: false,
    })
    .onConflictDoUpdate({
      target: passengerProfiles.profileId,
      set: { updatedAt: new Date() },
    })
    .returning();

  await db
    .insert(userRoles)
    .values({
      profileId: profile.id,
      role: 'passenger',
    })
    .onConflictDoNothing();

  if (
    profile.role === 'super_admin' ||
    profile.role === 'admin' ||
    (isConfiguredAdminEmail(profile.email) && profile.emailVerified)
  ) {
    await db
      .insert(userRoles)
      .values({
        profileId: profile.id,
        role: 'super_admin',
      })
      .onConflictDoNothing();
  }

  const roleRows = await db
    .select()
    .from(userRoles)
    .where(eq(userRoles.profileId, profile.id));

  const [driverProfile] = await db
    .select()
    .from(driverProfiles)
    .where(eq(driverProfiles.profileId, profile.id))
    .limit(1);

  const mergedRoles = Array.from(
    new Set([
      ...roleRows.map((r) => r.role),
      ...(profile.role && profile.role !== 'user' ? [profile.role] : []),
    ])
  );

  return {
    uid: profile.uid,
    email: profile.email,
    profileId: profile.id,
    fullName: profile.fullName,
    role: profile.role,
    accountStatus: profile.accountStatus,
    phone: profile.phone || '',
    dateOfBirth: profile.dateOfBirth || '',
    address: profile.address || '',
    gender: profile.gender || '',
    city: profile.city || 'Hyderabad',
    roles: mergedRoles,
    driverProfileId: driverProfile ? driverProfile.id : null,
    passengerProfileId: passengerProfile.id,
  };
}

async function resolveBearerSupabaseUser(token: string): Promise<{
  supaUser: SupabaseUser;
  profile: typeof profiles.$inferSelect;
  authUser: AuthUserContext;
  adminUser: AdminUserRecord | null;
} | { error: string; status: number }> {
  const { user: supaUser, error } = await verifySupabaseAccessToken(token);
  if (!supaUser) {
    return { error: error || 'Authentication required. Please sign in.', status: 401 };
  }

  const bannedUntilRaw = (supaUser as unknown as { banned_until?: string | null }).banned_until;
  if (bannedUntilRaw && new Date(bannedUntilRaw).getTime() > Date.now()) {
    return {
      error: 'Your account has been suspended. Please contact support.',
      status: 403,
    };
  }

  const profile = await runDbWithTransientRetry(() => syncOrCreateProfileForSupabaseUser(supaUser));
  if (profile.accountStatus === 'suspended' || profile.accountStatus === 'deactivated') {
    return {
      error:
        profile.accountStatus === 'suspended'
          ? 'Your account has been suspended by an administrator.'
          : 'Your account has been deactivated. Please contact support.',
      status: 403,
    };
  }

  const authUser = await loadAuthUserByProfileId(profile.id);
  if (!authUser) {
    return { error: 'User profile could not be loaded.', status: 401 };
  }

  const adminUser = await resolveProfileAdminRecord(profile);
  return { supaUser, profile, authUser, adminUser };
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice('Bearer '.length).trim();
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  try {
    const resolved = await resolveBearerSupabaseUser(token);
    if ('error' in resolved) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    req.supabaseUser = resolved.supaUser;
    req.authUser = resolved.authUser;
    if (resolved.adminUser) {
      req.adminUser = resolved.adminUser;
    }
    next();
  } catch (err) {
    console.error('Supabase auth verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) return next();

  try {
    const resolved = await resolveBearerSupabaseUser(token);
    if (!('error' in resolved)) {
      req.supabaseUser = resolved.supaUser;
      req.authUser = resolved.authUser;
      if (resolved.adminUser) {
        req.adminUser = resolved.adminUser;
      }
    }
  } catch {
    // Ignore optional auth failures
  }
  next();
};

export const requireAdminSession = [
  requireAuth,
  (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.adminUser || !req.adminUser.isActive) {
      return res.status(403).json({
        error: 'Administrator privileges required. Normal users cannot access admin resources.',
      });
    }
    next();
  },
];

export const requireAdminPermission = (permission: string) => [
  requireAuth,
  (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.adminUser || !req.adminUser.isActive) {
      return res.status(403).json({
        error: 'Administrator privileges required.',
      });
    }
    if (!adminHasPermission(req.adminUser, permission)) {
      return res.status(403).json({
        error: `Access denied. Your team role (${req.adminUser.roleName}) does not include the "${permission}" permission.`,
      });
    }
    next();
  },
];

export const requireRole = (role: 'super_admin' | 'driver' | 'passenger') => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (role === 'super_admin') {
      if (!req.adminUser || !req.adminUser.isActive) {
        return res.status(403).json({
          error: 'Access denied. Administrator permissions required.',
        });
      }
      const neededPerm = inferAdminPermissionFromPath(req.originalUrl || req.path || '');
      if (!adminHasPermission(req.adminUser, neededPerm)) {
        return res.status(403).json({
          error: `Access denied. Your team role (${req.adminUser.roleName}) lacks permission for this module.`,
        });
      }
      return next();
    }
    if (!req.authUser.roles.includes(role)) {
      return res.status(403).json({
        error: `Access denied. ${role.replace('_', ' ')} permission required.`,
      });
    }
    next();
  };
};

// Sliding window in-memory rate limiter for write/sensitive routes
const rateBuckets = new Map<string, number[]>();

export function rateLimit(maxRequests = 60, windowMs = 60000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl || req.path}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (hits.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}
