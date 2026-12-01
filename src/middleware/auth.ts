import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminUsers,
  driverProfiles,
  passengerProfiles,
  profiles,
  userRoles,
  userSessions,
  users,
} from '../db/schema.ts';
import {
  ADMIN_SESSION_COOKIE,
  hashSecretToken,
  parseCookies,
  timingSafeHexEqual,
  USER_SESSION_COOKIE,
  verifySessionToken,
} from '../lib/security.ts';

export interface AuthUserContext {
  uid: string;
  email: string;
  profileId: string;
  fullName: string;
  phone: string;
  dateOfBirth: string;
  address: string;
  gender: string;
  city: string;
  roles: string[];
  driverProfileId: string | null;
  passengerProfileId: string | null;
}

export interface SessionUserRecord {
  id: string;
  email: string;
  mobileNumber: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  state: string;
  city: string;
  pinCode: string;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  aadhaarStatus: string;
  verificationMethod: string;
  accountStatus: string;
  suspensionReason: string;
  profileId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface AuthRequest extends Request {
  authUser?: AuthUserContext;
  sessionUser?: SessionUserRecord;
  sessionRecord?: {
    id: string;
    csrfTokenHash: string;
    rememberMe: boolean;
    expiresAt: Date;
  };
  adminUser?: AdminUserRecord;
  adminSessionRecord?: {
    id: string;
    csrfTokenHash: string;
    expiresAt: Date;
  };
  authenticatedViaCookie?: boolean;
}

export const DEFAULT_OWNER_ADMIN_EMAIL = 'basam.abhishek9@gmail.com';

export function isConfiguredAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const envAdmin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (envAdmin && normalized === envAdmin) return true;
  return normalized === DEFAULT_OWNER_ADMIN_EMAIL;
}

export async function loadAuthUserByProfileId(profileId: string): Promise<AuthUserContext | null> {
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, profileId));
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

  const roleRows = await db
    .select()
    .from(userRoles)
    .where(eq(userRoles.profileId, profile.id));

  const [driverProfile] = await db
    .select()
    .from(driverProfiles)
    .where(eq(driverProfiles.profileId, profile.id));

  return {
    uid: profile.uid,
    email: profile.email,
    profileId: profile.id,
    fullName: profile.fullName,
    phone: profile.phone || '',
    dateOfBirth: profile.dateOfBirth || '',
    address: profile.address || '',
    gender: profile.gender || '',
    city: profile.city || 'Hyderabad',
    roles: roleRows.map((r) => r.role),
    driverProfileId: driverProfile ? driverProfile.id : null,
    passengerProfileId: passengerProfile.id,
  };
}

async function resolveCookieUserSession(req: Request) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[USER_SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = hashSecretToken(rawToken);
  const now = new Date();
  const [sess] = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.sessionTokenHash, tokenHash),
        eq(userSessions.sessionType, 'user'),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now)
      )
    )
    .limit(1);

  if (!sess || !sess.userId) return null;

  const [usr] = await db.select().from(users).where(eq(users.id, sess.userId)).limit(1);
  if (!usr) return null;

  return { sess, usr };
}

async function resolveCookieAdminSession(req: Request) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[ADMIN_SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = hashSecretToken(rawToken);
  const now = new Date();
  const [sess] = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.sessionTokenHash, tokenHash),
        eq(userSessions.sessionType, 'admin'),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now)
      )
    )
    .limit(1);

  if (!sess || !sess.adminUserId) return null;

  const [adm] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.id, sess.adminUserId))
    .limit(1);
  if (!adm || !adm.isActive) return null;

  return { sess, adm };
}

async function resolveAuthToken(token: string): Promise<AuthUserContext | null> {
  if (!token.startsWith('rm_tok_')) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  return loadAuthUserByProfileId(payload.profileId);
}

/**
 * Verifies same-origin & double-submit CSRF token for cookie-authenticated mutations.
 */
export const requireCsrfProtection = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    return next();
  }

  // Only enforce cookie CSRF when request uses cookie-based session
  if (!req.authenticatedViaCookie) {
    return next();
  }

  const originHeader = req.headers.origin;
  if (originHeader) {
    try {
      const originHost = new URL(String(originHeader)).host.toLowerCase();
      const expectedHost = String(
        req.headers['x-forwarded-host'] || req.headers.host || ''
      )
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return res.status(403).json({ error: 'Cross-site request blocked (Origin mismatch).' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }

  const csrfToken = String(req.headers['x-csrf-token'] || '').trim();
  const expectedHash =
    req.sessionRecord?.csrfTokenHash || req.adminSessionRecord?.csrfTokenHash || '';

  if (!csrfToken || !expectedHash) {
    return res.status(403).json({ error: 'Missing CSRF security token. Please refresh and try again.' });
  }

  const presentedHash = hashSecretToken(csrfToken);
  if (!timingSafeHexEqual(presentedHash, expectedHash)) {
    return res.status(403).json({ error: 'Invalid CSRF security token.' });
  }

  next();
};

export const requireUserSession = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const resolved = await resolveCookieUserSession(req);
    if (!resolved) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (resolved.usr.accountStatus === 'suspended') {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'Your account has been suspended. Please contact support.',
      });
    }

    req.sessionUser = resolved.usr;
    req.sessionRecord = {
      id: resolved.sess.id,
      csrfTokenHash: resolved.sess.csrfTokenHash,
      rememberMe: resolved.sess.rememberMe,
      expiresAt: resolved.sess.expiresAt,
    };
    req.authenticatedViaCookie = true;

    if (resolved.usr.profileId) {
      const ctx = await loadAuthUserByProfileId(resolved.usr.profileId);
      if (ctx) req.authUser = ctx;
    }

    // Touch last_seen_at asynchronously without blocking request
    db.update(userSessions)
      .set({ lastSeenAt: new Date() })
      .where(eq(userSessions.id, resolved.sess.id))
      .catch(() => {});

    next();
  } catch (err) {
    console.error('Session verification error:', err);
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
};

export const requireVerifiedUser = [
  requireUserSession,
  (req: AuthRequest, res: Response, next: NextFunction) => {
    const usr = req.sessionUser;
    if (!usr) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (usr.aadhaarStatus !== 'VERIFIED') {
      return res.status(403).json({
        code: 'AADHAAR_VERIFICATION_REQUIRED',
        aadhaarStatus: usr.aadhaarStatus,
        redirectTo: 'aadhaar-verify',
        error: 'Mandatory Aadhaar verification must be completed before accessing your dashboard.',
      });
    }
    if (usr.accountStatus === 'suspended') {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'Your account has been suspended.',
      });
    }
    next();
  },
];

export const requireAdminSession = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const resolved = await resolveCookieAdminSession(req);
    if (resolved) {
      req.adminUser = {
        id: resolved.adm.id,
        email: resolved.adm.email,
        fullName: resolved.adm.fullName,
        role: resolved.adm.role,
        isActive: resolved.adm.isActive,
        lastLoginAt: resolved.adm.lastLoginAt,
        createdAt: resolved.adm.createdAt,
      };
      req.adminSessionRecord = {
        id: resolved.sess.id,
        csrfTokenHash: resolved.sess.csrfTokenHash,
        expiresAt: resolved.sess.expiresAt,
      };
      req.authenticatedViaCookie = true;
      return next();
    }

    // Backwards-compatible fallback for super_admin Bearer token sessions
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      const ctx = await resolveAuthToken(token);
      if (ctx && ctx.roles.includes('super_admin')) {
        req.authUser = ctx;
        req.adminUser = {
          id: ctx.profileId,
          email: ctx.email,
          fullName: ctx.fullName,
          role: 'super_admin',
          isActive: true,
          lastLoginAt: null,
          createdAt: new Date(),
        };
        return next();
      }
    }

    return res.status(401).json({ error: 'Administrator authentication required.' });
  } catch (err) {
    console.error('Admin session verification error:', err);
    return res.status(401).json({ error: 'Administrator session invalid or expired.' });
  }
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const authUser = await resolveAuthToken(token);
        if (authUser) {
          req.authUser = authUser;
          return next();
        }
      } catch {
        // Fall through to cookie check
      }
    }
  }

  try {
    const resolved = await resolveCookieUserSession(req);
    if (resolved && resolved.usr.profileId && resolved.usr.accountStatus !== 'suspended') {
      const authUser = await loadAuthUserByProfileId(resolved.usr.profileId);
      if (authUser) {
        req.authUser = authUser;
        req.sessionUser = resolved.usr;
        req.authenticatedViaCookie = true;
        return next();
      }
    }
  } catch (err) {
    console.error('Auth verification failed:', err);
  }

  return res.status(401).json({ error: 'Authentication required. Please sign in.' });
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const authUser = await resolveAuthToken(token);
        if (authUser) {
          req.authUser = authUser;
          return next();
        }
      } catch {
        // Ignore invalid optional token
      }
    }
  }
  try {
    const resolved = await resolveCookieUserSession(req);
    if (resolved && resolved.usr.profileId && resolved.usr.accountStatus !== 'suspended') {
      const authUser = await loadAuthUserByProfileId(resolved.usr.profileId);
      if (authUser) {
        req.authUser = authUser;
        req.sessionUser = resolved.usr;
      }
    }
  } catch {
    // Ignore optional cookie errors
  }
  next();
};

export const requireRole = (role: 'super_admin' | 'driver' | 'passenger') => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!req.authUser.roles.includes(role)) {
      return res.status(403).json({ error: `Access denied. ${role.replace('_', ' ')} permission required.` });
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
