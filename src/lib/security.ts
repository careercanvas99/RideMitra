import crypto from 'crypto';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import type { Request, Response } from 'express';

// Ephemeral in-memory session signing secret when CREDENTIAL_ENCRYPTION_KEY is not configured
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getSessionSecret(): Buffer {
  const envKey = (process.env.CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  return EPHEMERAL_SESSION_SECRET;
}

function getFieldEncryptionKey(): Buffer {
  const envKey = (process.env.CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(`field:${envKey}`).digest();
  }
  const dbContext = `${process.env.PGHOST || 'local'}:${process.env.PGDATABASE || 'ridemitra'}:${process.env.PGUSER || 'app'}`;
  return crypto.createHash('sha256').update(`ridemitra-field-key:${dbContext}`).digest();
}

/**
 * Hashes a user or admin password using Argon2id (algorithm 2) with OWASP-recommended parameters.
 */
export async function hashPasswordArgon2id(password: string): Promise<string> {
  return argon2Hash(password, {
    algorithm: 2, // Algorithm.Argon2id
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
    outputLen: 32,
  });
}

/**
 * Verifies a plaintext password against an Argon2id hash in constant time.
 */
export async function verifyPasswordArgon2id(storedHash: string, password: string): Promise<boolean> {
  if (!storedHash || !password) return false;
  try {
    return await argon2Verify(storedHash, password);
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): { ok: boolean; error?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { ok: false, error: 'Password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one uppercase letter (A-Z).' };
  }
  if (!/[a-z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one lowercase letter (a-z).' };
  }
  if (!/\d/.test(password)) {
    return { ok: false, error: 'Password must include at least one number (0-9).' };
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return { ok: false, error: 'Password must include at least one special character (e.g. @, #, !, $).' };
  }
  if (/^\s|\s$/.test(password)) {
    return { ok: false, error: 'Password must not begin or end with spaces.' };
  }
  return { ok: true };
}

/**
 * Produces a server-peppered SHA-256 digest for storing session tokens, CSRF tokens,
 * email OTPs, and password reset tokens safely at rest.
 */
export function hashSecretToken(rawValue: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawValue)
    .digest('hex');
}

export function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return crypto.randomInt(min, max).toString();
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export const USER_SESSION_COOKIE = 'rm_session';
export const ADMIN_SESSION_COOKIE = 'rm_admin_session';

export function setAuthCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number
) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(1, Math.floor(maxAgeMs / 1000))}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  const existing = res.getHeader('Set-Cookie');
  const nextVal = parts.join('; ');
  if (!existing) {
    res.setHeader('Set-Cookie', nextVal);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, nextVal]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), nextVal]);
  }
}

export function clearAuthCookie(req: Request, res: Response, name: string) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  const existing = res.getHeader('Set-Cookie');
  const nextVal = parts.join('; ');
  if (!existing) {
    res.setHeader('Set-Cookie', nextVal);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, nextVal]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), nextVal]);
  }
}

/**
 * Encrypts sensitive usernames / email identifiers at rest using AES-256-GCM.
 */
export function encryptCredentialField(plaintext: string): string {
  const clean = (plaintext || '').trim();
  if (!clean) return '';
  const key = getFieldEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptCredentialField(ciphertext: string): string {
  if (!ciphertext || !ciphertext.startsWith('gcm:')) return ciphertext || '';
  try {
    const parts = ciphertext.split(':');
    if (parts.length !== 4) return '';
    const [, ivHex, tagHex, dataHex] = parts;
    const key = getFieldEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export interface SessionTokenPayload {
  uid: string;
  profileId: string;
  email: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlMs = 12 * 3600 * 1000): string {
  const full: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `rm_tok_${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || !token.startsWith('rm_tok_')) return null;
  const raw = token.slice('rm_tok_'.length);
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
