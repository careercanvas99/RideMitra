import crypto from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { paymentGatewayConfigs } from '../db/schema.ts';
import { getCashfreeCredentials, maskCredential } from './cashfree.ts';

export interface CashfreePayoutCredentials {
  clientId: string;
  secretKey: string;
  environment: 'production' | 'sandbox';
  apiVersion: string;
  baseUrl: string;
  isActive: boolean;
  configured: boolean;
  source: 'database' | 'env' | 'none';
}

function isPlaceholderValue(val: string): boolean {
  const clean = String(val || '').trim();
  if (!clean) return true;
  if (/^<.*>$/.test(clean)) return true;
  const upper = clean.toUpperCase();
  return (
    upper.includes('CASHFREE_PAYOUT') ||
    upper.includes('YOUR_CLIENT_ID') ||
    upper.includes('YOUR_SECRET') ||
    upper === 'PLACEHOLDER'
  );
}

export async function getCashfreePayoutCredentials(): Promise<CashfreePayoutCredentials> {
  let dbClientId = '';
  let dbSecret = '';
  let dbEnv = '';
  let dbApiVersion = '';
  let dbActive = true;

  try {
    const rows = await db
      .select()
      .from(paymentGatewayConfigs)
      .where(eq(paymentGatewayConfigs.provider, 'cashfree_payouts'))
      .orderBy(desc(paymentGatewayConfigs.updatedAt), desc(paymentGatewayConfigs.createdAt))
      .limit(1);

    if (rows[0]) {
      const candidateId = String(rows[0].appId || '').trim();
      const candidateSec = String(rows[0].secretKey || '').trim();
      dbClientId = isPlaceholderValue(candidateId) ? '' : candidateId;
      dbSecret = isPlaceholderValue(candidateSec) ? '' : candidateSec;
      dbEnv = String(rows[0].environment || '').trim().toLowerCase();
      dbApiVersion = String(rows[0].apiVersion || '').trim();
      dbActive = rows[0].isActive !== false;
    }
  } catch (err) {
    console.warn(
      'Cashfree Payouts DB config lookup warning:',
      err instanceof Error ? err.message : err
    );
  }

  const envClientId = (
    process.env.CASHFREE_PAYOUT_CLIENT_ID ||
    process.env.CASHFREE_PAYOUTS_CLIENT_ID ||
    ''
  ).trim();
  const envSecret = (
    process.env.CASHFREE_PAYOUT_CLIENT_SECRET ||
    process.env.CASHFREE_PAYOUTS_CLIENT_SECRET ||
    ''
  ).trim();
  const envMode = (
    process.env.CASHFREE_PAYOUT_ENV ||
    process.env.CASHFREE_ENV ||
    ''
  )
    .trim()
    .toLowerCase();

  // Env pair takes precedence over DB (same rule as PG credentials), and a
  // complete pair from one source is used — never mix env ID with DB secret.
  const cleanEnvClientId = isPlaceholderValue(envClientId) ? '' : envClientId;
  const cleanEnvSecret = isPlaceholderValue(envSecret) ? '' : envSecret;
  const useEnv = Boolean(cleanEnvClientId && cleanEnvSecret);
  const clientId = useEnv ? cleanEnvClientId : dbClientId || cleanEnvClientId;
  const secretKey = useEnv ? cleanEnvSecret : dbSecret || cleanEnvSecret;
  const rawEnv =
    (useEnv ? envMode || dbEnv : dbEnv || envMode) ||
    (secretKey.startsWith('cfsk_ma_prod_') ? 'production' : 'sandbox');
  const environment: 'production' | 'sandbox' =
    rawEnv === 'production' || rawEnv === 'prod' || rawEnv === 'live'
      ? 'production'
      : 'sandbox';
  const apiVersion = dbApiVersion || '2024-01-01';
  const baseUrl =
    environment === 'production'
      ? 'https://api.cashfree.com/payout'
      : 'https://sandbox.cashfree.com/payout';

  return {
    clientId,
    secretKey,
    environment,
    apiVersion,
    baseUrl,
    isActive: useEnv ? true : dbActive,
    configured: Boolean(clientId && secretKey && (useEnv || dbActive)),
    source: useEnv ? 'env' : dbClientId && dbSecret ? 'database' : 'none',
  };
}

export async function verifyCashfreePayoutCredentials(candidate?: {
  clientId?: string;
  secretKey?: string;
  environment?: 'production' | 'sandbox';
}): Promise<{
  ok: boolean;
  mode: 'payouts_v2' | 'pg_direct' | 'none';
  ipWhitelisted: boolean;
  matchesPgKeys: boolean;
  statusCode: number;
  errorCode: string;
  message: string;
}> {
  const saved = await getCashfreePayoutCredentials();
  const pgCreds = await getCashfreeCredentials();

  const clientId = String(candidate?.clientId ?? saved.clientId).trim() || pgCreds.appId;
  const secretKey = String(candidate?.secretKey ?? saved.secretKey).trim() || pgCreds.secretKey;
  const environment =
    candidate?.environment ??
    (saved.configured ? saved.environment : pgCreds.environment);
  const payoutBaseUrl =
    environment === 'production'
      ? 'https://api.cashfree.com/payout'
      : 'https://sandbox.cashfree.com/payout';
  const pgBaseUrl =
    environment === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

  if (!clientId || !secretKey) {
    return {
      ok: false,
      mode: 'none',
      ipWhitelisted: false,
      matchesPgKeys: false,
      statusCode: 400,
      errorCode: 'MISSING_KEYS',
      message: 'Cashfree App ID / Client ID and Secret Key are required.',
    };
  }

  const matchesPgKeys =
    Boolean(pgCreds.appId && pgCreds.secretKey) &&
    clientId === pgCreds.appId &&
    secretKey === pgCreds.secretKey;

  try {
    // 1. Check Cashfree Payouts V2 endpoint first
    const res = await fetch(`${payoutBaseUrl}/beneficiary?beneficiary_id=RM_PING_CHECK`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-version': '2024-01-01',
        'x-client-id': clientId,
        'x-client-secret': secretKey,
      },
      signal: AbortSignal.timeout(8000),
    });

    const json = (await res.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };

    const code = String(json.code || '');
    const msg = String(json.message || '');

    if (res.ok || (res.status === 404 && /beneficiary/i.test(code + ' ' + msg))) {
      return {
        ok: true,
        mode: 'payouts_v2',
        ipWhitelisted: true,
        matchesPgKeys,
        statusCode: res.status,
        errorCode: code,
        message: 'Cashfree Payouts V2 API keys verified. Automated bank/UPI disbursements are active.',
      };
    }

    if (res.status === 403 && /ip|whitelist/i.test(code + ' ' + msg)) {
      return {
        ok: true,
        mode: 'payouts_v2',
        ipWhitelisted: false,
        matchesPgKeys,
        statusCode: res.status,
        errorCode: code || 'IP_NOT_WHITELISTED',
        message:
          msg ||
          'Cashfree Payouts V2 keys are valid; whitelist your Server Outbound IP under Cashfree Payouts → Developers → IP Whitelist.',
      };
    }

    // 2. Fall back to verifying against Cashfree Payment Gateway (PG) App ID + Secret Key
    const pgRes = await fetch(`${pgBaseUrl}/orders/RM_PING_CHECK`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-version': pgCreds.apiVersion || '2025-01-01',
        'x-client-id': clientId,
        'x-client-secret': secretKey,
      },
      signal: AbortSignal.timeout(8000),
    });

    const pgJson = (await pgRes.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };

    if (pgRes.ok || pgJson.code === 'order_not_found') {
      return {
        ok: true,
        mode: 'pg_direct',
        ipWhitelisted: true,
        matchesPgKeys: true,
        statusCode: 200,
        errorCode: '',
        message:
          'Cashfree App ID & Secret Key verified in PG Direct Settlement Mode. Passenger fares settle to your merchant bank, and Driver NEFT/UPI & Admin Commission payouts work via Direct Settlement + UTR tracking.',
      };
    }

    return {
      ok: false,
      mode: 'none',
      ipWhitelisted: false,
      matchesPgKeys,
      statusCode: res.status,
      errorCode: code || pgJson.code || `HTTP_${res.status}`,
      message:
        pgJson.message ||
        msg ||
        `Cashfree rejected these credentials (HTTP ${pgRes.status}). Check App ID, Secret Key, and Environment.`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'none',
      ipWhitelisted: false,
      matchesPgKeys,
      statusCode: 502,
      errorCode: 'NETWORK_ERROR',
      message:
        err instanceof Error
          ? `Could not reach Cashfree API: ${err.message}`
          : 'Could not reach Cashfree API.',
    };
  }
}

export async function getCashfreePayoutPublicMeta(): Promise<{
  provider: 'cashfree_payouts';
  configured: boolean;
  pgDirectConfigured: boolean;
  payoutsMode: 'payouts_v2' | 'pg_direct' | 'none';
  environment: 'production' | 'sandbox';
  apiVersion: string;
  clientIdMasked: string;
  secretKeyMasked: string;
  isActive: boolean;
  source: 'database' | 'env' | 'none';
  matchesPgKeys: boolean;
  statusHint: string;
}> {
  const cfg = await getCashfreePayoutCredentials();
  const pgCfg = await getCashfreeCredentials();
  const matchesPgKeys =
    cfg.configured &&
    Boolean(pgCfg.appId && pgCfg.secretKey) &&
    cfg.clientId === pgCfg.appId &&
    cfg.secretKey === pgCfg.secretKey;

  const payoutsV2Configured = cfg.configured && !matchesPgKeys;
  const pgDirectConfigured = Boolean(pgCfg.configured);
  const payoutsMode: 'payouts_v2' | 'pg_direct' | 'none' = payoutsV2Configured
    ? 'payouts_v2'
    : pgDirectConfigured
    ? 'pg_direct'
    : 'none';

  const statusHint = payoutsV2Configured
    ? 'Cashfree Payouts V2 Auto-Transfer is active.'
    : pgDirectConfigured
    ? 'PG Direct Settlement Mode is active using your Cashfree App ID & Secret Key. Passenger fares settle to your merchant bank account; use 1-click Pay UPI / NEFT UTR tracking or add Cashfree Payouts V2 keys for automated bank transfers.'
    : '';

  return {
    provider: 'cashfree_payouts',
    configured: payoutsV2Configured,
    pgDirectConfigured,
    payoutsMode,
    environment: payoutsV2Configured ? cfg.environment : pgCfg.environment,
    apiVersion: cfg.apiVersion,
    clientIdMasked: maskCredential(payoutsV2Configured ? cfg.clientId : pgCfg.appId, 6, 4),
    secretKeyMasked: maskCredential(payoutsV2Configured ? cfg.secretKey : pgCfg.secretKey, 5, 4),
    isActive: payoutsV2Configured ? cfg.isActive : pgCfg.isActive,
    source: payoutsV2Configured ? cfg.source : pgCfg.source,
    matchesPgKeys: false,
    statusHint,
  };
}

export async function fetchCashfreePgOrderSettlement(orderId: string): Promise<{
  orderId: string;
  ok: boolean;
  orderStatus?: string;
  cfSettlementId?: string | null;
  settlementAmount?: number;
  settlementCurrency?: string;
  transferId?: string | null;
  transferTime?: string | null;
  transferUtr?: string | null;
  paymentTime?: string | null;
  error?: string;
}> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return { orderId: '', ok: false, error: 'Missing orderId' };
  }
  const pg = await getCashfreeCredentials();
  if (!pg.configured) {
    return { orderId: cleanOrderId, ok: false, error: 'Cashfree PG credentials not configured.' };
  }
  const baseUrl =
    pg.environment === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

  try {
    const res = await fetch(
      `${baseUrl}/orders/${encodeURIComponent(cleanOrderId)}/settlements`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-api-version': pg.apiVersion || '2025-01-01',
          'x-client-id': pg.appId,
          'x-client-secret': pg.secretKey,
        },
        signal: AbortSignal.timeout(7000),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      cf_settlement_id?: string | number | null;
      settlement_amount?: number;
      settlement_currency?: string;
      transfer_id?: string | null;
      transfer_time?: string | null;
      transfer_utr?: string | null;
      payment_time?: string | null;
      message?: string;
    };
    if (!res.ok) {
      return {
        orderId: cleanOrderId,
        ok: false,
        error: json.message || `HTTP ${res.status}`,
      };
    }
    return {
      orderId: cleanOrderId,
      ok: true,
      cfSettlementId: json.cf_settlement_id != null ? String(json.cf_settlement_id) : null,
      settlementAmount: Number(json.settlement_amount || 0),
      settlementCurrency: String(json.settlement_currency || 'INR'),
      transferId: json.transfer_id ?? null,
      transferTime: json.transfer_time ?? null,
      transferUtr: json.transfer_utr ?? null,
      paymentTime: json.payment_time ?? null,
    };
  } catch (err) {
    return {
      orderId: cleanOrderId,
      ok: false,
      error: err instanceof Error ? err.message : 'Settlement lookup failed',
    };
  }
}

function sanitizePhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(last10)) return last10;
  }
  return '9876543210';
}

export async function sendCashfreePayoutTransfer(params: {
  transferId: string;
  amountPaise: number;
  transferMode: 'neft' | 'upi';
  beneficiarySeed: string;
  beneficiaryName: string;
  beneficiaryEmail?: string;
  beneficiaryPhone?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  vpa?: string;
  remarks?: string;
}): Promise<{
  ok: boolean;
  cfTransferId: string;
  transferId: string;
  status: string;
  statusDescription: string;
  utr: string;
  transferMode: 'neft' | 'upi';
  errorCode?: string;
  errorMessage?: string;
}> {
  const cfg = await getCashfreePayoutCredentials();
  const pgCfg = await getCashfreeCredentials();
  if (!cfg.configured) {
    return {
      ok: false,
      cfTransferId: '',
      transferId: params.transferId,
      status: 'NOT_CONFIGURED',
      statusDescription: 'Cashfree Payouts V2 API keys are not configured.',
      utr: '',
      transferMode: params.transferMode,
      errorCode: 'PAYOUT_NOT_CONFIGURED',
      errorMessage: 'Cashfree Payouts V2 API keys are not configured.',
    };
  }

  if (
    Boolean(pgCfg.appId && pgCfg.secretKey) &&
    cfg.clientId === pgCfg.appId &&
    cfg.secretKey === pgCfg.secretKey
  ) {
    return {
      ok: false,
      cfTransferId: '',
      transferId: params.transferId,
      status: 'PG_DIRECT_MODE',
      statusDescription: 'PG Direct Settlement Mode is active.',
      utr: '',
      transferMode: params.transferMode,
      errorCode: 'PG_DIRECT_MODE',
      errorMessage:
        'PG Direct Settlement Mode is active with your App ID & Secret Key. Record direct Bank/UPI UTR or activate Cashfree Payouts V2 for automated disbursement.',
    };
  }

  const amountInr = Number((Math.max(100, params.amountPaise) / 100).toFixed(2));
  const cleanTransferId = params.transferId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const instrumentKey =
    params.transferMode === 'neft'
      ? `${params.bankAccountNumber || ''}:${(params.bankIfsc || '').toUpperCase()}`
      : (params.vpa || '').toLowerCase();
  const beneHash = crypto
    .createHash('sha256')
    .update(`${params.beneficiarySeed}:${params.transferMode}:${instrumentKey}`)
    .digest('hex')
    .slice(0, 18)
    .toUpperCase();
  const beneficiaryId = `RM_BENE_${beneHash}`;

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'x-api-version': cfg.apiVersion || '2024-01-01',
    'x-client-id': cfg.clientId,
    'x-client-secret': cfg.secretKey,
  };

  const instrumentDetails =
    params.transferMode === 'neft'
      ? {
          bank_account_number: String(params.bankAccountNumber || '').trim(),
          bank_ifsc: String(params.bankIfsc || '').trim().toUpperCase(),
        }
      : {
          vpa: String(params.vpa || '').trim(),
        };

  try {
    // Step 1: Ensure beneficiary exists in Cashfree Payouts V2
    const beneRes = await fetch(`${cfg.baseUrl}/beneficiary`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        beneficiary_id: beneficiaryId,
        beneficiary_name: (params.beneficiaryName || 'RideMitra Recipient')
          .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
          .trim()
          .slice(0, 80),
        beneficiary_instrument_details: instrumentDetails,
        beneficiary_contact_details: {
          beneficiary_email: (params.beneficiaryEmail || 'payouts@ridemitra.live').slice(0, 100),
          beneficiary_phone: sanitizePhone(params.beneficiaryPhone),
          beneficiary_country_code: '+91',
        },
      }),
    });

    const beneJson = (await beneRes.json().catch(() => ({}))) as {
      beneficiary_id?: string;
      code?: string;
      message?: string;
      type?: string;
    };

    const isAlreadyExists =
      beneRes.status === 409 ||
      /already\s*exists|duplicate/i.test(String(beneJson.code || '') + ' ' + String(beneJson.message || ''));

    if (!beneRes.ok && !isAlreadyExists) {
      const rawMsg =
        beneJson.message || `Cashfree rejected beneficiary details (HTTP ${beneRes.status}).`;
      return {
        ok: false,
        cfTransferId: '',
        transferId: cleanTransferId,
        status: 'BENEFICIARY_ERROR',
        statusDescription: rawMsg,
        utr: '',
        transferMode: params.transferMode,
        errorCode: beneJson.code || `HTTP_${beneRes.status}`,
        errorMessage: rawMsg,
      };
    }

    // Step 2: Execute Standard Transfer V2
    const txRes = await fetch(`${cfg.baseUrl}/transfers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        transfer_id: cleanTransferId,
        transfer_amount: amountInr,
        transfer_mode: params.transferMode,
        beneficiary_details: {
          beneficiary_id: beneficiaryId,
        },
        ...(params.remarks ? { transfer_remarks: params.remarks.slice(0, 70) } : {}),
      }),
    });

    const txJson = (await txRes.json().catch(() => ({}))) as {
      transfer_id?: string;
      cf_transfer_id?: string | number;
      status?: string;
      status_code?: string;
      status_description?: string;
      transfer_utr?: string;
      utr?: string;
      code?: string;
      message?: string;
    };

    if (!txRes.ok) {
      return {
        ok: false,
        cfTransferId: '',
        transferId: cleanTransferId,
        status: 'FAILED',
        statusDescription: txJson.message || `Cashfree Transfer API error (HTTP ${txRes.status})`,
        utr: '',
        transferMode: params.transferMode,
        errorCode: txJson.code || `HTTP_${txRes.status}`,
        errorMessage:
          txJson.message ||
          `Cashfree Payouts rejected transfer (HTTP ${txRes.status}). Check Cashfree Payouts wallet balance and IP whitelist.`,
      };
    }

    const cfTransferId = String(txJson.cf_transfer_id || '');
    const status = String(txJson.status || txJson.status_code || 'RECEIVED').toUpperCase();
    const utr = String(txJson.transfer_utr || txJson.utr || '');

    return {
      ok: true,
      cfTransferId,
      transferId: String(txJson.transfer_id || cleanTransferId),
      status,
      statusDescription:
        txJson.status_description || 'Transfer submitted to Cashfree Payouts successfully.',
      utr,
      transferMode: params.transferMode,
    };
  } catch (err) {
    return {
      ok: false,
      cfTransferId: '',
      transferId: cleanTransferId,
      status: 'NETWORK_ERROR',
      statusDescription:
        err instanceof Error ? err.message : 'Unable to reach Cashfree Payouts API.',
      utr: '',
      transferMode: params.transferMode,
      errorCode: 'NETWORK_ERROR',
      errorMessage:
        err instanceof Error
          ? `Cashfree Payouts network error: ${err.message}`
          : 'Unable to reach Cashfree Payouts API.',
    };
  }
}
