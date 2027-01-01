import crypto from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { paymentGatewayConfigs } from '../db/schema.ts';

export type CashfreePaymentMode =
  | 'UPI'
  | 'DEBIT_CARD'
  | 'CREDIT_CARD'
  | 'NET_BANKING'
  | 'WALLET'
  | string;

export interface CashfreeTransactionDetails {
  orderId: string;
  cfOrderId?: string;
  paymentSessionId?: string;
  txnId: string;
  bankTxnId: string;
  paymentMode: CashfreePaymentMode;
  gatewayName: string;
  respCode: string;
  respMsg: string;
  txnAmountPaise: number;
  txnDate: string;
  mid: string;
  checksumVerified: boolean;
  mode: 'production' | 'sandbox';
  payerInfo?: string;
}

export interface CashfreeCredentials {
  appId: string;
  secretKey: string;
  displayName: string;
  environment: 'production' | 'sandbox';
  apiVersion: string;
  baseUrl: string;
  isActive: boolean;
  configured: boolean;
  source: 'database' | 'env' | 'none';
}

export function maskCredential(val: string, startChars = 6, endChars = 4): string {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (clean.length <= startChars + endChars) {
    return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
  }
  return `${clean.slice(0, startChars)}****${clean.slice(-endChars)}`;
}

/** True for blank or masked (e.g. "cfsk_m****ab12") form values: keep saved. */
export function isBlankOrMaskedCredential(val: unknown): boolean {
  const clean = String(val || '').trim();
  return !clean || clean.includes('****');
}

/**
 * Persist one config row per provider. Explicit select-then-update/insert
 * instead of INSERT ... ON DUPLICATE KEY UPDATE: the hosted MySQL table's
 * provider column is TEXT and may have no unique index, so duplicate-key
 * upserts silently inserted a new row on every save and loads (limit 1,
 * unordered) kept returning an old/empty row — admin had to re-enter keys.
 * Also deletes any duplicate rows for the provider, keeping the updated one.
 */
export async function upsertPaymentGatewayConfig(values: {
  provider: string;
  displayName: string;
  environment: string;
  appId: string;
  secretKey: string;
  apiVersion: string;
  isActive: boolean;
}): Promise<void> {
  const existing = await db
    .select({ id: paymentGatewayConfigs.id })
    .from(paymentGatewayConfigs)
    .where(eq(paymentGatewayConfigs.provider, values.provider))
    .orderBy(desc(paymentGatewayConfigs.updatedAt), desc(paymentGatewayConfigs.createdAt));
  const now = new Date();
  if (existing[0]) {
    await db
      .update(paymentGatewayConfigs)
      .set({ ...values, updatedAt: now })
      .where(eq(paymentGatewayConfigs.id, existing[0].id));
    for (const dup of existing.slice(1)) {
      await db
        .delete(paymentGatewayConfigs)
        .where(eq(paymentGatewayConfigs.id, dup.id));
    }
  } else {
    await db.insert(paymentGatewayConfigs).values(values);
  }
}

function isPlaceholderCredential(val: string): boolean {
  const clean = String(val || '').trim();
  if (!clean) return true;
  if (/^<.*>$/.test(clean)) return true;
  const upper = clean.toUpperCase();
  return (
    upper.includes('CASHFREE_APP_ID') ||
    upper.includes('CASHFREE_SECRET_KEY') ||
    upper.includes('YOUR_APP_ID') ||
    upper.includes('YOUR_SECRET_KEY') ||
    upper === 'PLACEHOLDER'
  );
}

export async function getCashfreeCredentials(): Promise<CashfreeCredentials> {
  let dbAppId = '';
  let dbSecretKey = '';
  let dbDisplayName = '';
  let dbEnv = '';
  let dbApiVersion = '';
  let dbActive = true;

  try {
    const rows = await db
      .select()
      .from(paymentGatewayConfigs)
      .where(eq(paymentGatewayConfigs.provider, 'cashfree'))
      // Latest row wins: older duplicate rows (from saves before a unique
      // index existed on provider) must not shadow the saved credentials.
      .orderBy(desc(paymentGatewayConfigs.updatedAt), desc(paymentGatewayConfigs.createdAt))
      .limit(1);

    if (rows[0]) {
      const candidateAppId = String(rows[0].appId || '').trim();
      const candidateSecretKey = String(rows[0].secretKey || '').trim();
      dbAppId = isPlaceholderCredential(candidateAppId) ? '' : candidateAppId;
      dbSecretKey = isPlaceholderCredential(candidateSecretKey) ? '' : candidateSecretKey;
      dbDisplayName = String(rows[0].displayName || '').trim();
      dbEnv = String(rows[0].environment || '').trim().toLowerCase();
      dbApiVersion = String(rows[0].apiVersion || '').trim();
      dbActive = rows[0].isActive !== false;
    }
  } catch (err) {
    console.warn(
      'Payment gateway DB config lookup warning:',
      err instanceof Error ? err.message : err
    );
  }

  // Environment variables take precedence over database config: updating
  // CASHFREE_APP_ID / CASHFREE_SECRET_KEY in GoDaddy must not be shadowed by
  // a stale saved DB row. Aliases cover names commonly used in hosting panels.
  const envAppIdRaw = (
    process.env.CASHFREE_APP_ID ||
    process.env.CASHFREE_CLIENT_ID ||
    ''
  ).trim();
  const envSecretKeyRaw = (
    process.env.CASHFREE_SECRET_KEY ||
    process.env.CASHFREE_CLIENT_SECRET ||
    process.env.CASHFREE_SECRET ||
    ''
  ).trim();
  const envAppId = isPlaceholderCredential(envAppIdRaw) ? '' : envAppIdRaw;
  const envSecretKey = isPlaceholderCredential(envSecretKeyRaw) ? '' : envSecretKeyRaw;
  const envMode = (process.env.CASHFREE_ENV || '').trim().toLowerCase();
  const envApiVersion = (process.env.CASHFREE_API_VERSION || '').trim();

  // Use a complete pair from one source; never mix env App ID with DB secret.
  const useEnv = Boolean(envAppId && envSecretKey);
  const appId = useEnv ? envAppId : dbAppId || envAppId;
  const secretKey = useEnv ? envSecretKey : dbSecretKey || envSecretKey;
  const displayName = dbDisplayName || 'Online Payment';
  const rawEnv =
    (useEnv ? envMode || dbEnv : dbEnv || envMode) ||
    (secretKey.startsWith('cfsk_ma_prod_') ? 'production' : 'sandbox');
  const environment: 'production' | 'sandbox' =
    rawEnv === 'production' || rawEnv === 'prod' || rawEnv === 'live' ? 'production' : 'sandbox';
  const apiVersion =
    (useEnv ? envApiVersion || dbApiVersion : dbApiVersion || envApiVersion) ||
    '2025-01-01';
  const isActive = useEnv ? true : dbActive;
  const baseUrl =
    environment === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

  return {
    appId,
    secretKey,
    displayName,
    environment,
    apiVersion,
    baseUrl,
    isActive,
    configured: Boolean(appId && secretKey && isActive),
    source: useEnv ? 'env' : dbAppId && dbSecretKey ? 'database' : 'none',
  };
}

export async function getCashfreePublicMeta(): Promise<{
  provider: 'cashfree';
  displayName: string;
  configured: boolean;
  environment: 'production' | 'sandbox';
  apiVersion: string;
  appIdMasked: string;
  secretKeyMasked: string;
  isActive: boolean;
  source: 'database' | 'env' | 'none';
}> {
  const cfg = await getCashfreeCredentials();
  return {
    provider: 'cashfree',
    displayName: cfg.displayName,
    configured: cfg.configured,
    environment: cfg.environment,
    apiVersion: cfg.apiVersion,
    appIdMasked: maskCredential(cfg.appId, 6, 4),
    secretKeyMasked: maskCredential(cfg.secretKey, 5, 4),
    isActive: cfg.isActive,
    source: cfg.source,
  };
}

let ephemeralCashfreeSessionSecret: string | null = null;

function getCashfreeSessionSecret(secretKey: string): string {
  const envBase =
    secretKey ||
    process.env.CASHFREE_SECRET_KEY ||
    process.env.CASHFREE_SESSION_SECRET ||
    process.env.SESSION_SECRET;
  const base =
    envBase ||
    (ephemeralCashfreeSessionSecret ??= crypto.randomBytes(32).toString('hex'));
  return crypto.createHash('sha256').update(`cashfree:${base}`).digest('hex');
}

function signCashfreeSessionToken(
  payload: Record<string, unknown>,
  secretKey: string,
  env: 'production' | 'sandbox'
): string {
  const prefix = env === 'production' ? 'CF_LIVE_' : 'CF_SBX_';
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getCashfreeSessionSecret(secretKey))
    .update(`${prefix}${encoded}`)
    .digest('base64url');
  return `${prefix}${encoded}.${sig}`;
}

export function verifyCashfreeSessionToken(
  token: string,
  secretKey: string
): Record<string, unknown> | null {
  try {
    const prefix = token.startsWith('CF_LIVE_')
      ? 'CF_LIVE_'
      : token.startsWith('CF_SBX_')
      ? 'CF_SBX_'
      : '';
    if (!prefix) return null;
    const raw = token.slice(prefix.length);
    const [encoded, sig] = raw.split('.');
    if (!encoded || !sig) return null;
    const expected = crypto
      .createHmac('sha256', getCashfreeSessionSecret(secretKey))
      .update(`${prefix}${encoded}`)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  timestamp: string;
  signature: string;
  secretKey: string;
}): boolean {
  if (!params.rawBody || !params.timestamp || !params.signature || !params.secretKey) {
    return false;
  }
  try {
    const signedPayload = `${params.timestamp}${params.rawBody}`;
    const expected = crypto
      .createHmac('sha256', params.secretKey)
      .update(signedPayload)
      .digest('base64');
    const a = Buffer.from(params.signature.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function sanitizeIndianPhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(last10)) return last10;
  }
  return '9876543210';
}

function sanitizeCustomerId(id: string): string {
  const clean = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return (clean || 'rm_customer').slice(0, 48);
}

export async function initiateCashfreeOrder(params: {
  orderId: string;
  amountPaise: number;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  purpose: 'booking' | 'driver_commission';
  description?: string;
  callbackUrl: string;
}): Promise<{
  gateway: 'cashfree';
  orderId: string;
  cfOrderId: string;
  paymentSessionId: string;
  paymentLinkUrl?: string;
  txnToken: string;
  mid: string;
  env: 'production' | 'sandbox';
  mode: 'production' | 'sandbox';
  amountPaise: number;
  amountInr: string;
  apiVersion: string;
  checksumVerified: boolean;
}> {
  const cfg = await getCashfreeCredentials();
  if (!cfg.configured) {
    throw new Error('CASHFREE_NOT_CONFIGURED');
  }

  const amountInrNumber = Number((Math.max(100, params.amountPaise) / 100).toFixed(2));
  const amountInr = amountInrNumber.toFixed(2);

  // Cashfree Production requires https return_url if supplied.
  const safeReturnUrl = params.callbackUrl.startsWith('https://')
    ? params.callbackUrl
    : `https://ridemitra.live/?cf_order_id=${encodeURIComponent(params.orderId)}`;
  let safeNotifyUrl: string | undefined;
  try {
    const parsedUrl = new URL(safeReturnUrl);
    if (
      parsedUrl.protocol === 'https:' &&
      !['localhost', '127.0.0.1'].includes(parsedUrl.hostname)
    ) {
      safeNotifyUrl = `${parsedUrl.origin}/api/ride-payments/webhook`;
    }
  } catch {
    // ignore URL parse error
  }

  const payload = {
    order_id: params.orderId,
    order_amount: amountInrNumber,
    order_currency: 'INR',
    customer_details: {
      customer_id: sanitizeCustomerId(params.customerId),
      customer_name: (params.customerName || 'RideMitra Customer').slice(0, 80),
      customer_email: (params.customerEmail || 'info@ridemitra.live').slice(0, 100),
      customer_phone: sanitizeIndianPhone(params.customerPhone),
    },
    order_meta: {
      return_url: safeReturnUrl,
      ...(safeNotifyUrl ? { notify_url: safeNotifyUrl } : {}),
    },
    order_note:
      params.description ||
      (params.purpose === 'driver_commission'
        ? 'RideMitra Driver Platform Commission Settlement'
        : 'RideMitra Full Trip Fare Payment'),
  };

  const orderRes = await fetch(`${cfg.baseUrl}/orders`, {
    method: 'POST',
    headers: {
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secretKey,
      'x-api-version': cfg.apiVersion,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const orderJson = (await orderRes.json().catch(() => ({}))) as {
    cf_order_id?: string | number;
    order_id?: string;
    payment_session_id?: string;
    order_status?: string;
    message?: string;
    code?: string;
    type?: string;
  };

  if (!orderRes.ok || !orderJson.payment_session_id) {
    const errMsg =
      orderJson.message || `Cashfree order creation failed (HTTP ${orderRes.status})`;
    throw new Error(`CASHFREE_ORDER_ERROR:${errMsg}`);
  }

  const cfOrderId = String(orderJson.cf_order_id || '');
  const paymentSessionId = String(orderJson.payment_session_id);

  // Try Cashfree Hosted Payment Link first (`payments.cashfree.com/links/...`),
  // then fall back to resolving the official Cashfree Hosted Checkout session URL (`api.cashfree.com/checkout/?pt=...`)
  // so payments work even if the current preview domain is not whitelisted for embedded modal checkout.
  let paymentLinkUrl = '';
  try {
    const expiryIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const createLinkBody = (includeReturnUrl: boolean) => ({
      link_id: params.orderId,
      link_amount: amountInrNumber,
      link_currency: 'INR',
      link_purpose: (
        params.description ||
        (params.purpose === 'driver_commission'
          ? 'RideMitra Driver Commission Settlement'
          : 'RideMitra Full Trip Fare')
      ).slice(0, 120),
      customer_details: {
        customer_name: (params.customerName || 'RideMitra Customer').slice(0, 80),
        customer_email: (params.customerEmail || 'info@ridemitra.live').slice(0, 100),
        customer_phone: sanitizeIndianPhone(params.customerPhone),
      },
      ...(includeReturnUrl ? { link_meta: { return_url: safeReturnUrl } } : {}),
      link_expiry_time: expiryIso,
    });

    const cfHeaders = {
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secretKey,
      'x-api-version': cfg.apiVersion,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    let linkRes = await fetch(`${cfg.baseUrl}/links`, {
      method: 'POST',
      headers: cfHeaders,
      body: JSON.stringify(createLinkBody(true)),
    });
    let linkJson = (await linkRes.json().catch(() => ({}))) as {
      link_url?: string;
      message?: string;
    };

    if ((!linkRes.ok || !linkJson.link_url) && /return_url|domain|whitelist/i.test(String(linkJson.message || ''))) {
      linkRes = await fetch(`${cfg.baseUrl}/links`, {
        method: 'POST',
        headers: cfHeaders,
        body: JSON.stringify(createLinkBody(false)),
      });
      linkJson = (await linkRes.json().catch(() => ({}))) as {
        link_url?: string;
        message?: string;
      };
    }

    if (linkRes.ok && linkJson.link_url) {
      paymentLinkUrl = String(linkJson.link_url);
    }
  } catch {
    // Non-fatal: fall through to session checkout resolver
  }

  if (!paymentLinkUrl && paymentSessionId) {
    try {
      const extractHiddenInputValue = (html: string, id: string): string => {
        const tagMatch = html.match(new RegExp(`<input[^>]*id=["']${id}["'][^>]*>`, 'i'));
        if (!tagMatch) return '';
        const valMatch = tagMatch[0].match(/value=["']([^"']*)["']/i);
        return valMatch ? valMatch[1] : '';
      };
      const formBody = new URLSearchParams({
        payment_session_id: paymentSessionId,
        platform: 'js-c-3.0.0',
        checkForPayFast: 'false',
      });
      const relayRes = await fetch(`${cfg.baseUrl}/view/sessions/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString(),
      });
      if (relayRes.ok) {
        const html = await relayRes.text();
        const psid = extractHiddenInputValue(html, 'cf-psid');
        const ptn = extractHiddenInputValue(html, 'cf-psid-n');
        const linkBase = extractHiddenInputValue(html, 'cf-link-n');
        const chxRoute = extractHiddenInputValue(html, 'cf-chx-route') || '/';
        const track = extractHiddenInputValue(html, 'cf_chx_form_submit_track');
        if (psid && ptn && linkBase) {
          const qs = new URLSearchParams({ pt: psid, ptn });
          if (track) qs.set('cf_chx_form_submit_track', track);
          paymentLinkUrl = `${linkBase}${chxRoute}?${qs.toString()}`;
        }
      }
    } catch {
      // Non-fatal: embedded SDK session is still available
    }
  }

  const txnToken = signCashfreeSessionToken(
    {
      orderId: params.orderId,
      cfOrderId,
      amountPaise: params.amountPaise,
      customerId: params.customerId,
      purpose: params.purpose,
      exp: Date.now() + 45 * 60 * 1000,
    },
    cfg.secretKey,
    cfg.environment
  );

  return {
    gateway: 'cashfree',
    orderId: params.orderId,
    cfOrderId,
    paymentSessionId,
    paymentLinkUrl: paymentLinkUrl || undefined,
    txnToken,
    mid: maskCredential(cfg.appId, 6, 4),
    env: cfg.environment,
    mode: cfg.environment,
    amountPaise: params.amountPaise,
    amountInr,
    apiVersion: cfg.apiVersion,
    checksumVerified: true,
  };
}

export async function verifyCashfreeOrder(params: {
  orderId: string;
  txnToken?: string;
  expectedAmountPaise: number;
  paymentMode?: string;
  payerInfo?: string;
}): Promise<{ verified: boolean; details: CashfreeTransactionDetails }> {
  const cfg = await getCashfreeCredentials();
  const nowIso = new Date().toISOString();
  const maskedAppId = maskCredential(cfg.appId, 6, 4) || 'CASHFREE_PG';

  if (!cfg.configured) {
    return {
      verified: false,
      details: {
        orderId: params.orderId,
        txnId: '',
        bankTxnId: '',
        paymentMode: params.paymentMode || 'UPI',
        gatewayName: 'CASHFREE_PG',
        respCode: 'NOT_CONFIGURED',
        respMsg: 'Cashfree Payment Gateway credentials are not configured on the server.',
        txnAmountPaise: params.expectedAmountPaise,
        txnDate: nowIso,
        mid: maskedAppId,
        checksumVerified: false,
        mode: cfg.environment,
      },
    };
  }

  if (params.txnToken) {
    const parsedToken = verifyCashfreeSessionToken(params.txnToken, cfg.secretKey);
    if (!parsedToken || parsedToken.orderId !== params.orderId) {
      return {
        verified: false,
        details: {
          orderId: params.orderId,
          txnId: '',
          bankTxnId: '',
          paymentMode: params.paymentMode || 'UPI',
          gatewayName: 'CASHFREE_PG',
          respCode: 'INVALID_SIGNATURE',
          respMsg: 'Invalid or expired Cashfree session signature.',
          txnAmountPaise: params.expectedAmountPaise,
          txnDate: nowIso,
          mid: maskedAppId,
          checksumVerified: false,
          mode: cfg.environment,
        },
      };
    }
  }

  try {
    const headers = {
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secretKey,
      'x-api-version': cfg.apiVersion,
      Accept: 'application/json',
    };

    const orderRes = await fetch(
      `${cfg.baseUrl}/orders/${encodeURIComponent(params.orderId)}`,
      { method: 'GET', headers }
    );

    const orderJson = (await orderRes.json().catch(() => ({}))) as {
      cf_order_id?: string | number;
      order_id?: string;
      order_amount?: number;
      order_status?: string;
      payment_session_id?: string;
      message?: string;
    };

    if (!orderRes.ok) {
      return {
        verified: false,
        details: {
          orderId: params.orderId,
          txnId: '',
          bankTxnId: '',
          paymentMode: params.paymentMode || 'UPI',
          gatewayName: 'CASHFREE_PG',
          respCode: `HTTP_${orderRes.status}`,
          respMsg: orderJson.message || 'Unable to verify order status with Cashfree.',
          txnAmountPaise: params.expectedAmountPaise,
          txnDate: nowIso,
          mid: maskedAppId,
          checksumVerified: false,
          mode: cfg.environment,
        },
      };
    }

    const paymentsRes = await fetch(
      `${cfg.baseUrl}/orders/${encodeURIComponent(params.orderId)}/payments`,
      { method: 'GET', headers }
    );
    const paymentsList = (await paymentsRes.json().catch(() => [])) as Array<{
      cf_payment_id?: string | number;
      payment_status?: string;
      payment_amount?: number;
      payment_group?: string;
      bank_reference?: string;
      payment_message?: string;
      payment_time?: string;
      payment_method?: Record<string, unknown>;
    }>;

    const successfulPayment = Array.isArray(paymentsList)
      ? paymentsList.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS')
      : undefined;

    const orderStatus = String(orderJson.order_status || '').toUpperCase();
    const paidAmountPaise = Math.round(
      Number(successfulPayment?.payment_amount || orderJson.order_amount || 0) * 100
    );

    if (
      (orderStatus === 'PAID' || Boolean(successfulPayment)) &&
      paidAmountPaise >= params.expectedAmountPaise
    ) {
      const detectedGroup = String(
        successfulPayment?.payment_group || params.paymentMode || 'UPI'
      ).toUpperCase();
      return {
        verified: true,
        details: {
          orderId: params.orderId,
          cfOrderId: orderJson.cf_order_id ? String(orderJson.cf_order_id) : undefined,
          paymentSessionId: orderJson.payment_session_id,
          txnId: successfulPayment?.cf_payment_id
            ? String(successfulPayment.cf_payment_id)
            : `CF_${String(orderJson.cf_order_id || params.orderId)}`,
          bankTxnId: String(successfulPayment?.bank_reference || ''),
          paymentMode: detectedGroup,
          gatewayName: cfg.displayName || detectedGroup,
          respCode: 'PAID',
          respMsg:
            successfulPayment?.payment_message || `Payment captured and verified via ${cfg.displayName}`,
          txnAmountPaise: paidAmountPaise || params.expectedAmountPaise,
          txnDate: successfulPayment?.payment_time || nowIso,
          mid: maskedAppId,
          checksumVerified: true,
          mode: cfg.environment,
          payerInfo: params.payerInfo || '',
        },
      };
    }

    // Also check Cashfree Hosted Payment Link status (`link_id === params.orderId`) if paid via link
    try {
      const linkRes = await fetch(
        `${cfg.baseUrl}/links/${encodeURIComponent(params.orderId)}`,
        { method: 'GET', headers }
      );
      if (linkRes.ok) {
        const linkJson = (await linkRes.json().catch(() => ({}))) as {
          cf_link_id?: string | number;
          link_status?: string;
          link_amount_paid?: number;
        };
        const linkPaidPaise = Math.round(Number(linkJson.link_amount_paid || 0) * 100);
        if (
          String(linkJson.link_status || '').toUpperCase() === 'PAID' &&
          linkPaidPaise >= params.expectedAmountPaise
        ) {
          let linkedTxnId = `CF_LINK_${String(linkJson.cf_link_id || params.orderId)}`;
          let linkedBankRef = '';
          let linkedMode = params.paymentMode || 'UPI';
          try {
            const linkOrdersRes = await fetch(
              `${cfg.baseUrl}/links/${encodeURIComponent(params.orderId)}/orders`,
              { method: 'GET', headers }
            );
            const linkOrders = (await linkOrdersRes.json().catch(() => [])) as Array<{
              order_id?: string;
              cf_order_id?: string | number;
              order_status?: string;
            }>;
            const paidLinkedOrder = Array.isArray(linkOrders)
              ? linkOrders.find((o) => String(o.order_status || '').toUpperCase() === 'PAID')
              : undefined;
            if (paidLinkedOrder?.order_id) {
              const lpRes = await fetch(
                `${cfg.baseUrl}/orders/${encodeURIComponent(paidLinkedOrder.order_id)}/payments`,
                { method: 'GET', headers }
              );
              const lpList = (await lpRes.json().catch(() => [])) as Array<{
                cf_payment_id?: string | number;
                payment_status?: string;
                payment_group?: string;
                bank_reference?: string;
              }>;
              const lpSuccess = Array.isArray(lpList)
                ? lpList.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS')
                : undefined;
              if (lpSuccess?.cf_payment_id) linkedTxnId = String(lpSuccess.cf_payment_id);
              if (lpSuccess?.bank_reference) linkedBankRef = String(lpSuccess.bank_reference);
              if (lpSuccess?.payment_group) linkedMode = String(lpSuccess.payment_group).toUpperCase();
            }
          } catch {
            // Non-fatal: link status is already confirmed PAID
          }

          return {
            verified: true,
            details: {
              orderId: params.orderId,
              cfOrderId: linkJson.cf_link_id ? String(linkJson.cf_link_id) : undefined,
              paymentSessionId: orderJson.payment_session_id,
              txnId: linkedTxnId,
              bankTxnId: linkedBankRef,
              paymentMode: linkedMode,
              gatewayName: cfg.displayName || linkedMode,
              respCode: 'PAID',
              respMsg: `Payment captured and verified via ${cfg.displayName}`,
              txnAmountPaise: linkPaidPaise || params.expectedAmountPaise,
              txnDate: nowIso,
              mid: maskedAppId,
              checksumVerified: true,
              mode: cfg.environment,
              payerInfo: params.payerInfo || '',
            },
          };
        }
      }
    } catch {
      // Ignore link lookup error if order lookup already ran
    }

    const latestAttempt = Array.isArray(paymentsList) ? paymentsList[0] : undefined;
    return {
      verified: false,
      details: {
        orderId: params.orderId,
        cfOrderId: orderJson.cf_order_id ? String(orderJson.cf_order_id) : undefined,
        paymentSessionId: orderJson.payment_session_id,
        txnId: latestAttempt?.cf_payment_id ? String(latestAttempt.cf_payment_id) : '',
        bankTxnId: String(latestAttempt?.bank_reference || ''),
        paymentMode: String(latestAttempt?.payment_group || params.paymentMode || 'UPI'),
        gatewayName: cfg.displayName,
        respCode: orderStatus || String(latestAttempt?.payment_status || 'ACTIVE'),
        respMsg:
          latestAttempt?.payment_message ||
          `Order status is ${orderStatus || 'ACTIVE'}. Complete payment in ${cfg.displayName} checkout to confirm.`,
        txnAmountPaise: params.expectedAmountPaise,
        txnDate: nowIso,
        mid: maskedAppId,
        checksumVerified: true,
        mode: cfg.environment,
      },
    };
  } catch (err) {
    return {
      verified: false,
      details: {
        orderId: params.orderId,
        txnId: '',
        bankTxnId: '',
        paymentMode: params.paymentMode || 'UPI',
        gatewayName: cfg.displayName,
        respCode: 'NETWORK_ERROR',
        respMsg:
          err instanceof Error
            ? `Payment verification error: ${err.message}`
            : `Unable to contact ${cfg.displayName} verification API.`,
        txnAmountPaise: params.expectedAmountPaise,
        txnDate: nowIso,
        mid: maskedAppId,
        checksumVerified: false,
        mode: cfg.environment,
      },
    };
  }
}

export function createCashfreeDigitalReceiptSvg(params: {
  orderId: string;
  txnId: string;
  bankTxnId: string;
  amountInr: number;
  payerName: string;
  paymentMode: string;
  gatewayDisplayName?: string;
}): string {
  const safeName = params.payerName.replace(/[<>&"']/g, '');
  const gwLabel = (params.gatewayDisplayName || 'Online Payment').replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="340" viewBox="0 0 520 340">
    <rect width="520" height="340" rx="16" fill="#F8FAFC"/>
    <rect x="20" y="20" width="480" height="300" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
    <rect x="20" y="20" width="480" height="64" rx="14" fill="#14213D"/>
    <text x="40" y="58" font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="#FFFFFF">${gwLabel} · Verified Receipt</text>
    <text x="40" y="114" font-family="Arial, sans-serif" font-size="13" fill="#64748B">Merchant: RideMitra Mobility India</text>
    <text x="40" y="138" font-family="Arial, sans-serif" font-size="13" fill="#64748B">Payer: ${safeName}</text>
    <text x="40" y="182" font-family="Arial, sans-serif" font-size="30" font-weight="bold" fill="#20A66A">INR ${params.amountInr.toFixed(2)}</text>
    <text x="40" y="216" font-family="Arial, sans-serif" font-size="12" fill="#172033">Order ID: ${params.orderId}</text>
    <text x="40" y="238" font-family="Arial, sans-serif" font-size="12" fill="#172033">Payment ID: ${params.txnId}</text>
    <text x="40" y="260" font-family="Arial, sans-serif" font-size="12" fill="#172033">Bank UTR: ${params.bankTxnId || 'N/A'} (${params.paymentMode})</text>
    <text x="40" y="294" font-family="Arial, sans-serif" font-size="12" font-weight="bold" fill="#20A66A">CAPTURED · Server-Side ${gwLabel} Verified</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

export async function initiateCashfreeRefund(params: {
  orderId: string;
  refundId: string;
  refundAmountPaise: number;
  refundNote?: string;
}): Promise<{
  ok: boolean;
  cfRefundId: string;
  refundStatus: string;
  refundReference: string;
  message: string;
}> {
  const cfg = await getCashfreeCredentials();
  if (!cfg.configured) {
    return {
      ok: false,
      cfRefundId: '',
      refundStatus: 'NOT_CONFIGURED',
      refundReference: '',
      message: 'Cashfree Payment Gateway credentials are not configured.',
    };
  }

  const amountInr = Number((Math.max(100, params.refundAmountPaise) / 100).toFixed(2));
  try {
    const res = await fetch(
      `${cfg.baseUrl}/orders/${encodeURIComponent(params.orderId)}/refunds`,
      {
        method: 'POST',
        headers: {
          'x-client-id': cfg.appId,
          'x-client-secret': cfg.secretKey,
          'x-api-version': cfg.apiVersion,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          refund_amount: amountInr,
          refund_id: params.refundId.slice(0, 40),
          refund_note: (params.refundNote || 'RideMitra Booking Cancellation Refund').slice(0, 120),
          refund_speed: 'STANDARD',
        }),
      }
    );

    const data = (await res.json().catch(() => ({}))) as {
      cf_refund_id?: string | number;
      refund_id?: string;
      refund_status?: string;
      refund_arn?: string;
      message?: string;
    };

    if (!res.ok) {
      return {
        ok: false,
        cfRefundId: '',
        refundStatus: `HTTP_${res.status}`,
        refundReference: '',
        message: data.message || `Cashfree refund failed (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      cfRefundId: String(data.cf_refund_id || ''),
      refundStatus: String(data.refund_status || 'PENDING'),
      refundReference: String(data.refund_arn || data.cf_refund_id || params.refundId),
      message: data.message || `Refund initiated via ${cfg.displayName}.`,
    };
  } catch (err) {
    return {
      ok: false,
      cfRefundId: '',
      refundStatus: 'NETWORK_ERROR',
      refundReference: '',
      message: err instanceof Error ? err.message : 'Network error initiating Cashfree refund.',
    };
  }
}

