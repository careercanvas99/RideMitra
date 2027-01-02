import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  driverProfiles,
  passengerProfiles,
  profiles,
  teamRoles,
  userRoles,
} from '../db/schema.ts';
import {
  extractSessionTokenFromRequest,
  passesCsrfCheck,
  resolveSessionProfile,
} from '../lib/customAuth.ts';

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
  sessionId?: string;
  sessionToken?: string;
  authUser?: AuthUserContext;
  adminUser?: AdminUserRecord;
}

/**
 * Strips sensitive authentication fields (such as passwordHash) before sending
 * a profile object in any API response.
 */
export function sanitizePublicProfile<T extends { passwordHash?: unknown }>(
  profile: T
): Omit<T, 'passwordHash'> {
  const { passwordHash: _omit, ...safe } = profile;
  return safe;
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

export async function loadAuthUserByProfileId(profileId: string): Promise<AuthUserContext | null> {
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
  if (!profile) return null;

  // Perf: this runs on EVERY authenticated request, so read first and
  // only write when a row is actually missing (previously an upsert +
  // role inserts on every request, serialising on the DB pool).
  let [passengerProfile] = await db
    .select()
    .from(passengerProfiles)
    .where(eq(passengerProfiles.profileId, profile.id))
    .limit(1);
  if (!passengerProfile) {
    [passengerProfile] = await db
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
  }

  let roleRows = await db
    .select()
    .from(userRoles)
    .where(eq(userRoles.profileId, profile.id));
  const existingRoles = new Set(roleRows.map((r) => r.role));
  const rolesToAdd: string[] = [];
  if (!existingRoles.has('passenger')) rolesToAdd.push('passenger');
  if (
    (profile.role === 'super_admin' ||
      profile.role === 'admin' ||
      (isConfiguredAdminEmail(profile.email) && profile.emailVerified)) &&
    !existingRoles.has('super_admin')
  ) {
    rolesToAdd.push('super_admin');
  }
  for (const role of rolesToAdd) {
    await db
      .insert(userRoles)
      .values({ profileId: profile.id, role })
      .onConflictDoNothing();
  }
  if (rolesToAdd.length > 0) {
    roleRows = await db
      .select()
      .from(userRoles)
      .where(eq(userRoles.profileId, profile.id));
  }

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

async function resolveAuthenticatedSession(rawToken: string): Promise<{
  sessionId: string;
  profile: typeof profiles.$inferSelect;
  authUser: AuthUserContext;
  adminUser: AdminUserRecord | null;
} | { error: string; status: number }> {
  const resolved = await runDbWithTransientRetry(() => resolveSessionProfile(rawToken));
  if (!resolved) {
    return { error: 'Invalid or expired session. Please sign in again.', status: 401 };
  }

  const { sessionId, profile } = resolved;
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
  return { sessionId, profile, authUser, adminUser };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const { token, source } = extractSessionTokenFromRequest(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  if (source === 'cookie' && !passesCsrfCheck(req)) {
    return res.status(403).json({ error: 'Cross-site request blocked. Please refresh and try again.' });
  }

  try {
    const resolved = await resolveAuthenticatedSession(token);
    if ('error' in resolved) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    req.sessionId = resolved.sessionId;
    req.sessionToken = token;
    req.authUser = resolved.authUser;
    if (resolved.adminUser) {
      req.adminUser = resolved.adminUser;
    }
    next();
  } catch (err) {
    console.error('Session verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const { token } = extractSessionTokenFromRequest(req);
  if (!token) return next();

  try {
    const resolved = await resolveAuthenticatedSession(token);
    if (!('error' in resolved)) {
      req.sessionId = resolved.sessionId;
      req.sessionToken = token;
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
let lastRateBucketCleanup = 0;

export function rateLimit(maxRequests = 60, windowMs = 60000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl || req.path}`;
    const now = Date.now();
    // Opportunistic cleanup so the bucket map cannot grow unboundedly.
    if (now - lastRateBucketCleanup > 5 * 60 * 1000) {
      lastRateBucketCleanup = now;
      for (const [k, hits] of rateBuckets) {
        if (hits.every((ts) => now - ts >= 10 * 60 * 1000)) rateBuckets.delete(k);
      }
    }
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
