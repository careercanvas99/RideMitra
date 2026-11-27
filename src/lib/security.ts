import crypto from 'crypto';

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
  // Stable deployment-bound key derived from Cloud SQL connection metadata when env secret is unset in preview
  const dbContext = `${process.env.PGHOST || 'local'}:${process.env.PGDATABASE || 'ridemitra'}:${process.env.PGUSER || 'app'}`;
  return crypto.createHash('sha256').update(`ridemitra-field-key:${dbContext}`).digest();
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

/**
 * Deterministic HMAC-SHA256 blind index for querying encrypted usernames/emails without plaintext storage.
 */
export function hashCredentialLookup(value: string): string {
  const normalized = (value || '').trim().toLowerCase();
  return crypto
    .createHmac('sha256', getFieldEncryptionKey())
    .update(normalized)
    .digest('hex');
}

/**
 * Per-user salted scrypt password hashing and constant-time verification.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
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

export interface OAuthStatePayload {
  redirectUri: string;
  origin: string;
  nonce: string;
  exp: number;
}

export function signOAuthState(
  payload: { redirectUri: string; origin: string },
  ttlMs = 10 * 60 * 1000
): string {
  const full: OAuthStatePayload = {
    redirectUri: payload.redirectUri,
    origin: payload.origin,
    nonce: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`oauth:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(state: string): OAuthStatePayload | null {
  if (!state || typeof state !== 'string') return null;
  const dotIdx = state.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = state.slice(0, dotIdx);
  const sig = state.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`oauth:${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    if (!parsed.exp || Date.now() > parsed.exp || !parsed.redirectUri) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface OtpChallengePayload {
  phoneE164: string;
  otpHash: string;
  nonce: string;
  exp: number;
}

const consumedOtpNonces = new Map<string, number>();
const failedOtpAttempts = new Map<string, number>();

export function signOtpChallenge(
  phoneE164: string,
  otpCode: string,
  ttlMs = 5 * 60 * 1000
): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const otpHash = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`otp:${nonce}:${phoneE164}:${otpCode}`)
    .digest('hex');

  const payload: OtpChallengePayload = {
    phoneE164,
    otpHash,
    nonce,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`otp_tok:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOtpChallenge(
  challengeToken: string,
  phoneE164: string,
  otpCode: string
): { valid: boolean; reason?: string } {
  if (!challengeToken || typeof challengeToken !== 'string') {
    return { valid: false, reason: 'OTP session expired. Please request a new code.' };
  }
  const dotIdx = challengeToken.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, reason: 'Invalid OTP session token.' };
  }
  const encoded = challengeToken.slice(0, dotIdx);
  const sig = challengeToken.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`otp_tok:${encoded}`)
    .digest('base64url');

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Invalid OTP session signature.' };
  }

  let parsed: OtpChallengePayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OtpChallengePayload;
  } catch {
    return { valid: false, reason: 'Malformed OTP session.' };
  }

  const now = Date.now();
  if (!parsed.exp || now > parsed.exp) {
    return { valid: false, reason: 'OTP has expired. Please request a new code.' };
  }
  if (parsed.phoneE164 !== phoneE164) {
    return { valid: false, reason: 'Mobile number does not match the OTP request.' };
  }
  if (consumedOtpNonces.has(parsed.nonce)) {
    return { valid: false, reason: 'This OTP has already been used. Please request a new code.' };
  }

  const attempts = failedOtpAttempts.get(parsed.nonce) || 0;
  if (attempts >= 5) {
    return { valid: false, reason: 'Too many incorrect OTP attempts. Please request a new code.' };
  }

  const candidateHash = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`otp:${parsed.nonce}:${phoneE164}:${otpCode}`)
    .digest('hex');

  const h1 = Buffer.from(candidateHash, 'utf8');
  const h2 = Buffer.from(parsed.otpHash, 'utf8');
  if (h1.length !== h2.length || !crypto.timingSafeEqual(h1, h2)) {
    failedOtpAttempts.set(parsed.nonce, attempts + 1);
    return { valid: false, reason: 'Incorrect OTP code. Please check the SMS and try again.' };
  }

  // Prune expired entries occasionally and mark nonce consumed
  if (consumedOtpNonces.size > 500) {
    for (const [k, expTs] of consumedOtpNonces.entries()) {
      if (now > expTs) consumedOtpNonces.delete(k);
    }
  }
  consumedOtpNonces.set(parsed.nonce, parsed.exp);
  failedOtpAttempts.delete(parsed.nonce);
  return { valid: true };
}


