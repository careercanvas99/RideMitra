import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-signature, x-webhook-timestamp',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireEdgeUser(req: Request, supabaseAdmin: SupabaseClient) {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { user: null, error: 'Missing Authorization Bearer token.' };
  }
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) {
    return { user: null, error: 'Invalid or expired Supabase session.' };
  }
  return { user: data.user, error: null };
}

export async function isEdgeAdmin(supabaseAdmin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from('profiles')
    .select('role, team_role_id, account_status')
    .or(`id.eq.${userId},uid.eq.${userId}`)
    .maybeSingle();
  if (!data || data.account_status !== 'active') return false;
  return data.role === 'admin' || data.role === 'super_admin' || Boolean(data.team_role_id);
}

export interface EdgeCashfreeConfig {
  appId: string;
  secretKey: string;
  environment: 'production' | 'sandbox';
  apiVersion: string;
  baseUrl: string;
}

export async function getEdgeCashfreeConfig(supabaseAdmin: SupabaseClient): Promise<EdgeCashfreeConfig> {
  let appId = (Deno.env.get('CASHFREE_APP_ID') || '').trim();
  let secretKey = (Deno.env.get('CASHFREE_SECRET_KEY') || '').trim();
  let envRaw = (Deno.env.get('CASHFREE_ENV') || '').trim().toLowerCase();
  let apiVersion = (Deno.env.get('CASHFREE_API_VERSION') || '2023-08-01').trim();

  if (!appId || !secretKey) {
    const { data } = await supabaseAdmin
      .from('payment_gateway_configs')
      .select('app_id, secret_key, environment, api_version, is_active')
      .eq('provider', 'cashfree')
      .eq('is_active', true)
      .maybeSingle();
    if (data) {
      appId = appId || String(data.app_id || '').trim();
      secretKey = secretKey || String(data.secret_key || '').trim();
      envRaw = envRaw || String(data.environment || '').trim().toLowerCase();
      apiVersion = String(data.api_version || apiVersion).trim();
    }
  }

  if (!appId || !secretKey) {
    throw new Error('Cashfree Payment Gateway credentials are not configured.');
  }

  const environment: 'production' | 'sandbox' =
    envRaw === 'sandbox' || envRaw === 'test'
      ? 'sandbox'
      : secretKey.startsWith('cfsk_ma_prod_') || envRaw === 'production'
      ? 'production'
      : 'sandbox';

  return {
    appId,
    secretKey,
    environment,
    apiVersion,
    baseUrl: environment === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg',
  };
}

export function sanitizeIndianPhone(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(last10)) return last10;
  }
  return '9876543210';
}

export async function verifyCashfreeWebhookHmac(params: {
  rawBody: string;
  timestamp: string;
  signature: string;
  secretKey: string;
}): Promise<boolean> {
  if (!params.rawBody || !params.timestamp || !params.signature || !params.secretKey) {
    return false;
  }
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(params.secretKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign(
      'HMAC',
      key,
      enc.encode(`${params.timestamp}${params.rawBody}`)
    );
    const bytes = new Uint8Array(sigBuf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    const expectedB64 = btoa(bin);
    const provided = params.signature.trim();
    if (expectedB64.length !== provided.length) return false;
    let diff = 0;
    for (let i = 0; i < expectedB64.length; i++) {
      diff |= expectedB64.charCodeAt(i) ^ provided.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export async function verifyCashfreeOrderServerSide(
  cfg: EdgeCashfreeConfig,
  orderId: string,
  expectedAmountInr: number
) {
  const headers = {
    'x-client-id': cfg.appId,
    'x-client-secret': cfg.secretKey,
    'x-api-version': cfg.apiVersion,
    Accept: 'application/json',
  };

  const orderRes = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers,
  });
  const orderJson = await orderRes.json().catch(() => ({}));
  if (!orderRes.ok) {
    return {
      verified: false,
      failed: false,
      status: `HTTP_${orderRes.status}`,
      message: orderJson?.message || 'Unable to verify order with Cashfree.',
      gatewayPaymentId: '',
      gatewayTransactionId: '',
      paymentMode: 'UPI',
      paidAmount: 0,
    };
  }

  const paymentsRes = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
    method: 'GET',
    headers,
  });
  const paymentsList = (await paymentsRes.json().catch(() => [])) as Array<Record<string, unknown>>;
  const successPay = Array.isArray(paymentsList)
    ? paymentsList.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS')
    : undefined;
  const latestPay = Array.isArray(paymentsList) ? paymentsList[0] : undefined;

  const orderStatus = String(orderJson.order_status || '').toUpperCase();
  const paidAmount = Number(successPay?.payment_amount || orderJson.order_amount || 0);

  if ((orderStatus === 'PAID' || Boolean(successPay)) && paidAmount + 0.01 >= expectedAmountInr) {
    return {
      verified: true,
      failed: false,
      status: 'PAID',
      message: String(successPay?.payment_message || 'Payment verified via Cashfree PG'),
      gatewayPaymentId: String(successPay?.cf_payment_id || orderJson.cf_order_id || orderId),
      gatewayTransactionId: String(
        successPay?.bank_reference || successPay?.cf_payment_id || orderJson.cf_order_id || orderId
      ),
      paymentMode: String(successPay?.payment_group || 'UPI').toUpperCase(),
      paidAmount,
    };
  }

  // Fallback check on Cashfree Hosted Link
  const linkRes = await fetch(`${cfg.baseUrl}/links/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers,
  });
  if (linkRes.ok) {
    const linkJson = await linkRes.json().catch(() => ({}));
    const linkPaid = Number(linkJson?.link_amount_paid || 0);
    if (String(linkJson?.link_status || '').toUpperCase() === 'PAID' && linkPaid + 0.01 >= expectedAmountInr) {
      return {
        verified: true,
        failed: false,
        status: 'PAID',
        message: 'Payment verified via Cashfree Hosted Link',
        gatewayPaymentId: `CF_LINK_${String(linkJson?.cf_link_id || orderId)}`,
        gatewayTransactionId: `CF_LINK_${String(linkJson?.cf_link_id || orderId)}`,
        paymentMode: 'UPI',
        paidAmount: linkPaid,
      };
    }
  }

  const latestStatus = String(latestPay?.payment_status || orderStatus || 'ACTIVE').toUpperCase();
  const isTerminalFail = ['FAILED', 'USER_DROPPED', 'VOID', 'EXPIRED', 'TERMINATED'].includes(
    latestStatus
  );

  return {
    verified: false,
    failed: isTerminalFail,
    status: latestStatus,
    message: String(
      latestPay?.payment_message || `Cashfree order status is ${latestStatus}. Complete payment to confirm.`
    ),
    gatewayPaymentId: latestPay?.cf_payment_id ? String(latestPay.cf_payment_id) : '',
    gatewayTransactionId: String(latestPay?.bank_reference || ''),
    paymentMode: String(latestPay?.payment_group || 'UPI').toUpperCase(),
    paidAmount,
  };
}
