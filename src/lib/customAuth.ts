import crypto from 'crypto';
import type { Request, Response } from 'express';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import { passwordResets, profiles, userSessions } from '../db/schema.ts';

export const SESSION_COOKIE_NAME = 'rm_session';
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // 24 hours
const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const PASSWORD_RESET_TTL_MINUTES = 30;
const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;

let schemaEnsurePromise: Promise<void> | null = null;

/**
 * Ensures custom SQL authentication columns and tables exist idempotently
 * without modifying or deleting any existing RideMitra records.
 */
export async function ensureCustomAuthSchema(): Promise<void> {
  if (schemaEnsurePromise) return schemaEnsurePromise;
  schemaEnsurePromise = (async () => {
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_hash TEXT`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        remember_me BOOLEAN NOT NULL DEFAULT FALSE,
        ip_address TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ NULL,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS user_sessions_profile_idx ON user_sessions(profile_id)`
    );
    await pool.query(
      `CREATE INDEX IF NOT EXISTS user_sessions_expires_idx ON user_sessions(expires_at)`
    );
    await pool.query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(
      `CREATE INDEX IF NOT EXISTS password_resets_profile_idx ON password_resets(profile_id)`
    );
  })().catch((err) => {
    schemaEnsurePromise = null;
    console.error('Failed to ensure custom auth schema:', err);
    throw err;
  });
  return schemaEnsurePromise;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2Hash(plainPassword, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });
}

export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  if (!plainPassword || !storedHash) return false;
  try {
    return await argon2Verify(storedHash, plainPassword);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function extractSessionTokenFromRequest(req: Request): {
  token: string;
  source: 'bearer' | 'cookie' | 'none';
} {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = (cookies[SESSION_COOKIE_NAME] || '').trim();
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return { token: '', source: 'none' };
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (req.secure) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) return false;
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  rememberMe: boolean
): void {
  const maxAgeSec = Math.floor((rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS) / 1000);
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Verifies Origin / X-Requested-With on cookie-authenticated state-changing requests.
 */
export function passesCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw) return true;

  const origin = String(req.headers.origin || '').trim();
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(originHost && requestHost && originHost === requestHost);
  } catch {
    return false;
  }
}

export async function createUserSession(
  profileId: string,
  meta: { rememberMe?: boolean; ipAddress?: string; userAgent?: string } = {}
): Promise<{ token: string; expiresAt: Date }> {
  await ensureCustomAuthSchema();
  const rememberMe = Boolean(meta.rememberMe);
  const rawToken = generateOpaqueToken();
  const tokenHash = hashOpaqueToken(rawToken);
  const expiresAt = new Date(Date.now() + (rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS));

  await db.insert(userSessions).values({
    profileId,
    tokenHash,
    rememberMe,
    ipAddress: String(meta.ipAddress || '').slice(0, 120),
    userAgent: String(meta.userAgent || '').slice(0, 400),
    expiresAt,
  });

  return { token: rawToken, expiresAt };
}

export async function resolveSessionProfile(
  rawToken: string
): Promise<{
  sessionId: string;
  profile: typeof profiles.$inferSelect;
} | null> {
  if (!rawToken) return null;
  await ensureCustomAuthSchema();
  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: userSessions.id,
      lastSeenAt: userSessions.lastSeenAt,
      profile: profiles,
    })
    .from(userSessions)
    .innerJoin(profiles, eq(userSessions.profileId, profiles.id))
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now)
      )
    )
    .limit(1);

  const match = rows[0];
  if (!match) return null;

  if (now.getTime() - new Date(match.lastSeenAt).getTime() > 5 * 60 * 1000) {
    await db
      .update(userSessions)
      .set({ lastSeenAt: now })
      .where(eq(userSessions.id, match.sessionId))
      .catch(() => {});
  }

  return { sessionId: match.sessionId, profile: match.profile };
}

export async function revokeSessionToken(rawToken: string): Promise<void> {
  if (!rawToken) return;
  await ensureCustomAuthSchema();
  const tokenHash = hashOpaqueToken(rawToken);
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.tokenHash, tokenHash), isNull(userSessions.revokedAt)));
}

export async function revokeAllUserSessions(
  profileId: string,
  exceptSessionId?: string
): Promise<void> {
  await ensureCustomAuthSchema();
  if (exceptSessionId) {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userSessions.profileId, profileId),
          isNull(userSessions.revokedAt),
          sql`${userSessions.id} <> ${exceptSessionId}::uuid`
        )
      );
  } else {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.profileId, profileId), isNull(userSessions.revokedAt)));
  }
}

export async function createPasswordResetToken(
  profileId: string
): Promise<{ token: string; expiresAt: Date }> {
  await ensureCustomAuthSchema();
  // Invalidate any previous unused reset tokens for this user
  await db
    .update(passwordResets)
    .set({ usedAt: new Date() })
    .where(and(eq(passwordResets.profileId, profileId), isNull(passwordResets.usedAt)));

  const rawToken = generateOpaqueToken();
  const tokenHash = hashOpaqueToken(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await db.insert(passwordResets).values({
    profileId,
    tokenHash,
    expiresAt,
  });

  return { token: rawToken, expiresAt };
}

export async function consumePasswordResetToken(
  rawToken: string
): Promise<{ profileId: string } | null> {
  if (!rawToken) return null;
  await ensureCustomAuthSchema();
  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();

  const [updated] = await db
    .update(passwordResets)
    .set({ usedAt: now })
    .where(
      and(
        eq(passwordResets.tokenHash, tokenHash),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now)
      )
    )
    .returning({ profileId: passwordResets.profileId });

  return updated ? { profileId: updated.profileId } : null;
}

/**
 * One-time transparent password verification for existing accounts imported before
 * custom SQL auth was enabled. Uses PostgreSQL's legacy auth table only if present
 * and immediately upgrades the password into profiles.password_hash (Argon2id).
 */
export async function verifyAndUpgradeLegacyPassword(
  profile: typeof profiles.$inferSelect,
  plainPassword: string
): Promise<boolean> {
  if (!plainPassword) return false;
  try {
    const check = await pool.query(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'auth' AND table_name = 'users'
       ) AS has_legacy`
    );
    if (!check.rows[0]?.has_legacy) return false;

    const cleanEmail = profile.email.trim().toLowerCase();
    const res = await pool.query(
      `SELECT
         id,
         banned_until,
         (encrypted_password IS NOT NULL AND extensions.crypt($1, encrypted_password) = encrypted_password) AS valid
       FROM auth.users
       WHERE lower(email) = $2
       LIMIT 1`,
      [plainPassword, cleanEmail]
    );
    const row = res.rows[0] as { id: string; banned_until: string | Date | null; valid: boolean } | undefined;
    if (!row || !row.valid) return false;
    if (row.banned_until && new Date(row.banned_until).getTime() > Date.now()) {
      return false;
    }

    const upgradedHash = await hashPassword(plainPassword);
    await db
      .update(profiles)
      .set({
        passwordHash: upgradedHash,
        emailVerified: true,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id));

    return true;
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): { ok: boolean; error?: string } {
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
