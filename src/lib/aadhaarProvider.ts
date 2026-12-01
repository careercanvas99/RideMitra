import crypto from 'crypto';

export type AadhaarVerificationStatus =
  | 'NOT_STARTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REJECTED'
  | 'EXPIRED';

export interface AadhaarProviderConfig {
  configured: boolean;
  providerName: string;
  baseUrl: string;
  initiatePath: string;
  clientId: string;
  clientSecret: string;
  webhookSecret: string;
}

export function getAadhaarProviderConfig(): AadhaarProviderConfig {
  const providerName = (process.env.AADHAAR_PROVIDER_NAME || '').trim();
  const baseUrl = (process.env.AADHAAR_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, '');
  const initiatePath = (process.env.AADHAAR_PROVIDER_INITIATE_PATH || '/api/okyc').trim();
  const clientId = (process.env.AADHAAR_PROVIDER_CLIENT_ID || '').trim();
  const clientSecret = (process.env.AADHAAR_PROVIDER_CLIENT_SECRET || '').trim();
  const webhookSecret = (process.env.AADHAAR_WEBHOOK_SECRET || '').trim();

  let validUrl = false;
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl);
      validUrl = parsed.protocol === 'https:';
    } catch {
      validUrl = false;
    }
  }

  return {
    configured: Boolean(validUrl && clientId && clientSecret && webhookSecret),
    providerName: providerName || 'Authorized UIDAI KUA / DigiLocker Provider',
    baseUrl,
    initiatePath: initiatePath.startsWith('/') ? initiatePath : `/${initiatePath}`,
    clientId,
    clientSecret,
    webhookSecret,
  };
}

/**
 * Initiates a verification session with a real UIDAI-compliant provider (e.g. Setu / DigiLocker / Cashfree / Protean).
 * Never simulates or fakes a successful Aadhaar verification.
 */
export async function initiateAuthorizedAadhaarSession(params: {
  transactionId: string;
  userId: string;
  fullName: string;
  callbackUrl: string;
  redirectUrl: string;
}): Promise<{
  ok: boolean;
  providerName: string;
  providerReferenceId?: string;
  redirectUrl?: string;
  error?: string;
  notConfigured?: boolean;
}> {
  const cfg = getAadhaarProviderConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      notConfigured: true,
      providerName: cfg.providerName,
      error:
        'An authorized UIDAI-compliant Aadhaar verification provider is not connected yet. Configure AADHAAR_PROVIDER_BASE_URL, AADHAAR_PROVIDER_CLIENT_ID, AADHAAR_PROVIDER_CLIENT_SECRET, and AADHAAR_WEBHOOK_SECRET, or use the Alternative Verification workflow.',
    };
  }

  try {
    const endpoint = `${cfg.baseUrl}${cfg.initiatePath}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': cfg.clientId,
        'x-client-secret': cfg.clientSecret,
      },
      body: JSON.stringify({
        transactionId: params.transactionId,
        referenceUserId: params.userId,
        fullName: params.fullName,
        callbackUrl: params.callbackUrl,
        redirectUrl: params.redirectUrl,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      requestId?: string;
      referenceId?: string;
      url?: string;
      redirectUrl?: string;
      message?: string;
      error?: string;
    };

    const providerRedirect = json.redirectUrl || json.url;
    if (!res.ok || !providerRedirect) {
      return {
        ok: false,
        providerName: cfg.providerName,
        error:
          json.message ||
          json.error ||
          'Authorized Aadhaar provider could not start verification session.',
      };
    }

    return {
      ok: true,
      providerName: cfg.providerName,
      providerReferenceId: json.referenceId || json.requestId || json.id || params.transactionId,
      redirectUrl: providerRedirect,
    };
  } catch {
    return {
      ok: false,
      providerName: cfg.providerName,
      error: 'Unable to connect to authorized Aadhaar verification provider.',
    };
  }
}

/**
 * Verifies server-to-server webhook callback authenticity using HMAC-SHA256
 * over the raw JSON payload (and optional replay timestamp check).
 */
export function verifyAadhaarCallbackSignature(params: {
  rawBody: string;
  signatureHeader?: string;
  timestampHeader?: string;
}): { ok: boolean; reason?: string } {
  const cfg = getAadhaarProviderConfig();
  if (!cfg.webhookSecret) {
    return { ok: false, reason: 'AADHAAR_WEBHOOK_SECRET is not configured.' };
  }
  const sig = (params.signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (!sig) {
    return { ok: false, reason: 'Missing callback signature header.' };
  }

  if (params.timestampHeader) {
    const tsMs = Number(params.timestampHeader) * (params.timestampHeader.length <= 10 ? 1000 : 1);
    if (Number.isNaN(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return { ok: false, reason: 'Stale webhook timestamp.' };
    }
  }

  const expectedHex = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(params.rawBody, 'utf8')
    .digest('hex');

  const expectedB64 = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(params.rawBody, 'utf8')
    .digest('base64');

  const sigBuf = Buffer.from(sig, 'utf8');
  const hexBuf = Buffer.from(expectedHex, 'utf8');
  const b64Buf = Buffer.from(expectedB64, 'utf8');

  const matchesHex = sigBuf.length === hexBuf.length && crypto.timingSafeEqual(sigBuf, hexBuf);
  const matchesB64 = sigBuf.length === b64Buf.length && crypto.timingSafeEqual(sigBuf, b64Buf);
  if (!matchesHex && !matchesB64) {
    return { ok: false, reason: 'Invalid callback HMAC signature.' };
  }
  return { ok: true };
}

/**
 * Ensures only masked last-4 format (XXXX-XXXX-1234) is ever retained.
 * Never persists a full 12-digit Aadhaar number.
 */
export function sanitizeMaskedAadhaar(input?: string): string {
  const clean = (input || '').trim();
  if (!clean) return '';
  const digitsOnly = clean.replace(/[\s-]/g, '');
  if (/^\d{4}$/.test(digitsOnly)) {
    return `XXXX-XXXX-${digitsOnly}`;
  }
  if (/^[xX*]{8}\d{4}$/.test(digitsOnly)) {
    return `XXXX-XXXX-${digitsOnly.slice(-4)}`;
  }
  // If a provider accidentally sent 12 digits, mask the first 8 immediately before storage
  if (/^\d{12}$/.test(digitsOnly)) {
    return `XXXX-XXXX-${digitsOnly.slice(-4)}`;
  }
  return '';
}
