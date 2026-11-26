import { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  driverProfiles,
  passengerProfiles,
  profiles,
  userRoles,
} from '../db/schema.ts';
import { encryptCredentialField, verifySessionToken } from '../lib/security.ts';

export interface AuthUserContext {
  uid: string;
  email: string;
  profileId: string;
  fullName: string;
  roles: string[];
  driverProfileId: string | null;
  passengerProfileId: string | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthUserContext;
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
    roles: roleRows.map((r) => r.role),
    driverProfileId: driverProfile ? driverProfile.id : null,
    passengerProfileId: passengerProfile.id,
  };
}

export async function syncFirebaseUser(
  uid: string,
  email: string,
  displayName?: string,
  picture?: string
): Promise<AuthUserContext> {
  const normalizedEmail = email.trim().toLowerCase();
  const safeName = displayName?.trim() || normalizedEmail.split('@')[0] || 'RideMitra User';
  const encEmail = encryptCredentialField(normalizedEmail);
  const encUsername = encryptCredentialField(safeName);

  // Check if a credential-created profile already exists for this email
  const [existingByEmail] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, normalizedEmail));

  let profile: typeof profiles.$inferSelect;
  if (existingByEmail) {
    const [updated] = await db
      .update(profiles)
      .set({
        encryptedEmail: encEmail || existingByEmail.encryptedEmail,
        encryptedUsername: existingByEmail.encryptedUsername || encUsername,
        avatarUrl: existingByEmail.avatarUrl || picture || '',
        emailVerified: true,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, existingByEmail.id))
      .returning();
    profile = updated;
  } else {
    const [inserted] = await db
      .insert(profiles)
      .values({
        uid,
        email: normalizedEmail,
        encryptedEmail: encEmail,
        encryptedUsername: encUsername,
        fullName: safeName,
        avatarUrl: picture || '',
        emailVerified: true,
        isDemo: false,
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email: normalizedEmail,
          encryptedEmail: encEmail,
          updatedAt: new Date(),
        },
      })
      .returning();
    profile = inserted;
  }

  // Grant super_admin role strictly to verified owner/configured admin email
  if (isConfiguredAdminEmail(normalizedEmail)) {
    await db
      .insert(userRoles)
      .values({
        profileId: profile.id,
        role: 'super_admin',
      })
      .onConflictDoNothing();
  }

  const ctx = await loadAuthUserByProfileId(profile.id);
  return ctx!;
}

async function resolveAuthToken(token: string): Promise<AuthUserContext | null> {
  if (token.startsWith('rm_tok_')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    return loadAuthUserByProfileId(payload.profileId);
  }

  const decoded = await adminAuth.verifyIdToken(token);
  const email = decoded.email || `${decoded.uid}@ridemitra.user`;
  return syncFirebaseUser(decoded.uid, email, decoded.name, decoded.picture);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Invalid authentication token.' });
  }

  try {
    const authUser = await resolveAuthToken(token);
    if (!authUser) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }
    req.authUser = authUser;
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return next();

  try {
    const authUser = await resolveAuthToken(token);
    if (authUser) req.authUser = authUser;
  } catch {
    // Ignore invalid optional token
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
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}
