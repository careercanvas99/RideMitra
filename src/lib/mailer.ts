import nodemailer from 'nodemailer';
import { desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { emailGatewayConfigs } from '../db/schema.ts';

export const OFFICIAL_MAIL_DOMAIN = 'ridemitra.live';
export const OFFICIAL_ADMIN_EMAIL = 'admin@ridemitra.live';
export const OFFICIAL_INFO_EMAIL = 'info@ridemitra.live';
export const OFFICIAL_SENDER_DISPLAY = 'RideMitra <admin@ridemitra.live>';
export const OFFICIAL_SUPPORT_SENDER_DISPLAY = 'RideMitra Support <info@ridemitra.live>';

export interface MailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  fromAddress: string;
  supportFromAddress: string;
  replyTo: string;
  domain: string;
  adminEmail: string;
  infoEmail: string;
  source?: 'database' | 'env' | 'none';
}

export interface ResolvedMailConfig extends MailConfigStatus {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  supportSmtpHost: string;
  supportSmtpPort: number;
  supportSmtpSecure: boolean;
  supportSmtpUser: string;
  supportSmtpPass: string;
  resendApiKey: string;
  adminMailboxConfigured: boolean;
  supportMailboxConfigured: boolean;
  isActive: boolean;
}

export interface MailConfigPublicMeta extends MailConfigStatus {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUserMasked: string;
  supportSmtpHost: string;
  supportSmtpPort: number;
  supportSmtpSecure: boolean;
  supportSmtpUserMasked: string;
  hasSmtpPass: boolean;
  hasSupportPass: boolean;
  hasResendKey: boolean;
  adminMailboxConfigured: boolean;
  supportMailboxConfigured: boolean;
  isActive: boolean;
}

function maskMailCredential(val: string): string {
  const clean = String(val || '').trim();
  if (!clean) return '';
  const atIdx = clean.indexOf('@');
  if (atIdx > 1) {
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    return `${local.slice(0, 2)}***${domain}`;
  }
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
}

let cachedDbMailRow: typeof emailGatewayConfigs.$inferSelect | null | undefined = undefined;
let cachedDbMailAt = 0;

export function invalidateMailConfigCache(): void {
  cachedDbMailRow = undefined;
  cachedDbMailAt = 0;
}

function resolveMailConfigFromRow(
  dbRow: typeof emailGatewayConfigs.$inferSelect | null
): ResolvedMailConfig {
  const envHost = (process.env.SMTP_HOST || '').trim();
  const envPort = Number(process.env.SMTP_PORT || '465') || 465;
  const envSecure =
    process.env.SMTP_SECURE !== undefined
      ? String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || envPort === 465
      : envPort === 465;
  const envUser = (process.env.SMTP_USER || '').trim();
  const envPass = (process.env.SMTP_PASS || '').trim();

  const envSupportHost = (process.env.SUPPORT_SMTP_HOST || '').trim();
  const envSupportPort = Number(process.env.SUPPORT_SMTP_PORT || '465') || 465;
  const envSupportSecure =
    process.env.SUPPORT_SMTP_SECURE !== undefined
      ? String(process.env.SUPPORT_SMTP_SECURE || '').toLowerCase() === 'true' || envSupportPort === 465
      : envSupportPort === 465;
  const envSupportUser = (process.env.SUPPORT_SMTP_USER || '').trim();
  const envSupportPass = (process.env.SUPPORT_SMTP_PASS || '').trim();

  const envFrom = (process.env.SMTP_FROM || process.env.MAIL_FROM || '').trim();
  const envSupportFrom = (process.env.SUPPORT_FROM || '').trim();
  const envReplyTo = (process.env.MAIL_REPLY_TO || OFFICIAL_INFO_EMAIL).trim();
  const envResend = (process.env.RESEND_API_KEY || '').trim();

  const useDb = Boolean(dbRow && dbRow.isActive !== false);

  // admin@ridemitra.live (GoDaddy Email & Office default: smtpout.secureserver.net:465 SSL)
  const smtpHost = (useDb && dbRow?.smtpHost?.trim()) || envHost || 'smtpout.secureserver.net';
  const smtpPort = (useDb && dbRow?.smtpPort ? Number(dbRow.smtpPort) : envPort) || 465;
  const smtpSecure =
    useDb && typeof dbRow?.smtpSecure === 'boolean'
      ? dbRow.smtpSecure || smtpPort === 465
      : envSecure;
  const smtpUser = (useDb && dbRow?.smtpUser?.trim()) || envUser || OFFICIAL_ADMIN_EMAIL;
  const smtpPass = (useDb && dbRow?.smtpPass?.trim()) || envPass;

  // info@ridemitra.live (Google Workspace default: smtp.gmail.com:465 SSL)
  const supportSmtpHost =
    (useDb && dbRow?.supportSmtpHost?.trim()) || envSupportHost || 'smtp.gmail.com';
  const supportSmtpPort =
    (useDb && dbRow?.supportSmtpPort ? Number(dbRow.supportSmtpPort) : envSupportPort) || 465;
  const supportSmtpSecure =
    useDb && typeof dbRow?.supportSmtpSecure === 'boolean'
      ? dbRow.supportSmtpSecure || supportSmtpPort === 465
      : envSupportSecure;
  const supportSmtpUser =
    (useDb && dbRow?.supportSmtpUser?.trim()) || envSupportUser || OFFICIAL_INFO_EMAIL;
  const supportSmtpPass = (useDb && dbRow?.supportSmtpPass?.trim()) || envSupportPass;

  const resendApiKey = (useDb && dbRow?.resendApiKey?.trim()) || envResend;

  const rawFrom = (useDb && dbRow?.fromAddress?.trim()) || envFrom;
  const isValidLiveFrom =
    rawFrom.includes('@') &&
    !rawFrom.toLowerCase().includes('ridemitra.co') &&
    !rawFrom.toLowerCase().includes('ridemitra.in');
  const fromAddress = isValidLiveFrom ? rawFrom : OFFICIAL_SENDER_DISPLAY;

  const rawSupportFrom = (useDb && dbRow?.supportFromAddress?.trim()) || envSupportFrom;
  const supportFromAddress = rawSupportFrom.includes('@')
    ? rawSupportFrom
    : OFFICIAL_SUPPORT_SENDER_DISPLAY;
  const replyTo = (useDb && dbRow?.replyTo?.trim()) || envReplyTo || OFFICIAL_INFO_EMAIL;

  const adminSmtpReady = Boolean(smtpHost && smtpUser && smtpPass);
  const supportSmtpReady = Boolean(supportSmtpHost && supportSmtpUser && supportSmtpPass);

  const dbHasCreds = Boolean(
    useDb &&
      ((dbRow?.smtpHost?.trim() && dbRow?.smtpUser?.trim() && dbRow?.smtpPass?.trim()) ||
        (dbRow?.supportSmtpHost?.trim() &&
          dbRow?.supportSmtpUser?.trim() &&
          dbRow?.supportSmtpPass?.trim()) ||
        dbRow?.resendApiKey?.trim())
  );
  const envHasCreds = Boolean(
    (envHost && envUser && envPass) ||
      (envSupportUser && envSupportPass) ||
      envResend
  );
  const source: 'database' | 'env' | 'none' = dbHasCreds
    ? 'database'
    : envHasCreds
    ? 'env'
    : 'none';

  const preferredProvider =
    (useDb && dbRow?.provider) || (adminSmtpReady || supportSmtpReady ? 'smtp' : 'resend');

  if (preferredProvider === 'smtp' && (adminSmtpReady || supportSmtpReady)) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress,
      supportFromAddress,
      replyTo,
      domain: OFFICIAL_MAIL_DOMAIN,
      adminEmail: OFFICIAL_ADMIN_EMAIL,
      infoEmail: OFFICIAL_INFO_EMAIL,
      source,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      supportSmtpHost,
      supportSmtpPort,
      supportSmtpSecure,
      supportSmtpUser,
      supportSmtpPass,
      resendApiKey,
      adminMailboxConfigured: adminSmtpReady,
      supportMailboxConfigured: supportSmtpReady,
      isActive: dbRow ? dbRow.isActive !== false : true,
    };
  }

  if (resendApiKey) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress,
      supportFromAddress,
      replyTo,
      domain: OFFICIAL_MAIL_DOMAIN,
      adminEmail: OFFICIAL_ADMIN_EMAIL,
      infoEmail: OFFICIAL_INFO_EMAIL,
      source,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      supportSmtpHost,
      supportSmtpPort,
      supportSmtpSecure,
      supportSmtpUser,
      supportSmtpPass,
      resendApiKey,
      adminMailboxConfigured: true,
      supportMailboxConfigured: true,
      isActive: dbRow ? dbRow.isActive !== false : true,
    };
  }

  if (adminSmtpReady || supportSmtpReady) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress,
      supportFromAddress,
      replyTo,
      domain: OFFICIAL_MAIL_DOMAIN,
      adminEmail: OFFICIAL_ADMIN_EMAIL,
      infoEmail: OFFICIAL_INFO_EMAIL,
      source,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      supportSmtpHost,
      supportSmtpPort,
      supportSmtpSecure,
      supportSmtpUser,
      supportSmtpPass,
      resendApiKey,
      adminMailboxConfigured: adminSmtpReady,
      supportMailboxConfigured: supportSmtpReady,
      isActive: dbRow ? dbRow.isActive !== false : true,
    };
  }

  return {
    configured: false,
    provider: 'none',
    fromAddress,
    supportFromAddress,
    replyTo,
    domain: OFFICIAL_MAIL_DOMAIN,
    adminEmail: OFFICIAL_ADMIN_EMAIL,
    infoEmail: OFFICIAL_INFO_EMAIL,
    source: 'none',
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    supportSmtpHost,
    supportSmtpPort,
    supportSmtpSecure,
    supportSmtpUser,
    supportSmtpPass,
    resendApiKey,
    adminMailboxConfigured: false,
    supportMailboxConfigured: false,
    isActive: dbRow ? dbRow.isActive !== false : true,
  };
}

export async function getResolvedMailConfig(): Promise<ResolvedMailConfig> {
  const now = Date.now();
  if (cachedDbMailRow !== undefined && now - cachedDbMailAt < 15000) {
    return resolveMailConfigFromRow(cachedDbMailRow);
  }
  try {
    const rows = await db
      .select()
      .from(emailGatewayConfigs)
      .orderBy(desc(emailGatewayConfigs.updatedAt))
      .limit(1);
    cachedDbMailRow = rows[0] || null;
    cachedDbMailAt = now;
  } catch {
    cachedDbMailRow = null;
    cachedDbMailAt = now;
  }
  return resolveMailConfigFromRow(cachedDbMailRow);
}

export async function getMailConfigPublicMeta(): Promise<MailConfigPublicMeta> {
  const cfg = await getResolvedMailConfig();
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    fromAddress: cfg.fromAddress,
    supportFromAddress: cfg.supportFromAddress,
    replyTo: cfg.replyTo,
    domain: cfg.domain,
    adminEmail: cfg.adminEmail,
    infoEmail: cfg.infoEmail,
    source: cfg.source,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    smtpSecure: cfg.smtpSecure,
    smtpUserMasked: maskMailCredential(cfg.smtpUser),
    supportSmtpHost: cfg.supportSmtpHost,
    supportSmtpPort: cfg.supportSmtpPort,
    supportSmtpSecure: cfg.supportSmtpSecure,
    supportSmtpUserMasked: maskMailCredential(cfg.supportSmtpUser),
    hasSmtpPass: Boolean(cfg.smtpPass),
    hasSupportPass: Boolean(cfg.supportSmtpPass),
    hasResendKey: Boolean(cfg.resendApiKey),
    adminMailboxConfigured: cfg.adminMailboxConfigured,
    supportMailboxConfigured: cfg.supportMailboxConfigured,
    isActive: cfg.isActive,
  };
}

export async function verifySmtpCredentials(params: {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const transporter = nodemailer.createTransport({
      host: params.smtpHost.trim(),
      port: params.smtpPort,
      secure: params.smtpSecure || params.smtpPort === 465,
      auth: {
        user: params.smtpUser.trim(),
        pass: params.smtpPass,
      },
      connectionTimeout: 9000,
      greetingTimeout: 9000,
      socketTimeout: 10000,
    });
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'SMTP connection verification failed.',
    };
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatIstDateTime(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  return `${d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

function formatInrFromPaise(paise: number): string {
  const rupees = Math.round((Number(paise) || 0) / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

export function getMailConfigStatus(): MailConfigStatus {
  const cfg = resolveMailConfigFromRow(cachedDbMailRow ?? null);
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    fromAddress: cfg.fromAddress,
    supportFromAddress: cfg.supportFromAddress,
    replyTo: cfg.replyTo,
    domain: cfg.domain,
    adminEmail: cfg.adminEmail,
    infoEmail: cfg.infoEmail,
    source: cfg.source,
  };
}

export interface SendMailInput {
  to: string | string[];
  cc?: string | string[];
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  mailbox?: 'admin' | 'info' | 'support';
}

/**
 * Sends a transactional email using configured SMTP or Resend credentials
 * with RideMitra's ridemitra.live sender identities (admin@ridemitra.live & info@ridemitra.live).
 * Never logs passwords, OTPs, reset tokens, or secret credentials.
 */
export async function sendTransactionalEmail(
  input: SendMailInput
): Promise<{ ok: boolean; error?: string; provider?: string; fromAddress?: string }> {
  const cfg = await getResolvedMailConfig();
  const isSupportMailbox = input.mailbox === 'info' || input.mailbox === 'support';
  const targetFrom = isSupportMailbox ? cfg.supportFromAddress : cfg.fromAddress;
  const targetReplyTo =
    input.replyTo || (isSupportMailbox ? OFFICIAL_INFO_EMAIL : cfg.replyTo || OFFICIAL_ADMIN_EMAIL);

  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'none',
      fromAddress: targetFrom,
      error:
        'Transactional email delivery is not configured yet. Connect admin@ridemitra.live & info@ridemitra.live SMTP credentials in Admin Dashboard → Notifications.',
    };
  }

  try {
    if (cfg.provider === 'smtp') {
      // Pick the requested mailbox's dedicated SMTP server (GoDaddy for admin@, Google Workspace for info@)
      // and fall back across mailboxes if only one password has been entered so far.
      const useSupportSmtp =
        (isSupportMailbox && cfg.supportMailboxConfigured) ||
        (!isSupportMailbox && !cfg.adminMailboxConfigured && cfg.supportMailboxConfigured);

      const authHost = useSupportSmtp ? cfg.supportSmtpHost : cfg.smtpHost;
      const authPort = useSupportSmtp ? cfg.supportSmtpPort : cfg.smtpPort;
      const authSecure = useSupportSmtp ? cfg.supportSmtpSecure : cfg.smtpSecure;
      const authUser = useSupportSmtp ? cfg.supportSmtpUser : cfg.smtpUser;
      const authPass = useSupportSmtp ? cfg.supportSmtpPass : cfg.smtpPass;
      const authenticatedFrom = useSupportSmtp ? cfg.supportFromAddress : cfg.fromAddress;

      const transporter = nodemailer.createTransport({
        host: authHost,
        port: authPort,
        secure: authSecure || authPort === 465,
        auth: {
          user: authUser,
          pass: authPass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 12000,
      });

      try {
        await transporter.sendMail({
          from: targetFrom,
          replyTo: targetReplyTo,
          to: input.to,
          ...(input.cc ? { cc: input.cc } : {}),
          subject: input.subject,
          text: input.text,
          html: input.html,
        });
        return { ok: true, provider: 'smtp', fromAddress: targetFrom };
      } catch (sendErr) {
        // Fallback if SMTP server enforces From address matching the authenticated login
        if (targetFrom !== authenticatedFrom) {
          await transporter.sendMail({
            from: authenticatedFrom,
            replyTo: targetReplyTo,
            to: input.to,
            ...(input.cc ? { cc: input.cc } : {}),
            subject: input.subject,
            text: input.text,
            html: input.html,
          });
          return { ok: true, provider: 'smtp', fromAddress: authenticatedFrom };
        }
        throw sendErr;
      }
    }

    // Resend REST API
    const recipients = Array.isArray(input.to) ? input.to : [input.to];
    const ccList = input.cc ? (Array.isArray(input.cc) ? input.cc : [input.cc]) : undefined;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.resendApiKey}`,
      },
      body: JSON.stringify({
        from: targetFrom,
        reply_to: targetReplyTo,
        to: recipients,
        ...(ccList && ccList.length > 0 ? { cc: ccList } : {}),
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('Resend email delivery failed:', res.status, errBody.slice(0, 200));
      return {
        ok: false,
        provider: 'resend',
        fromAddress: targetFrom,
        error: 'Email delivery provider rejected the message. Check sender DNS/SPF/DKIM verification for ridemitra.live.',
      };
    }
    return { ok: true, provider: 'resend', fromAddress: targetFrom };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error('Transactional email transport failure:', msg);
    return {
      ok: false,
      provider: cfg.provider,
      fromAddress: targetFrom,
      error: `Unable to deliver email: ${msg}`,
    };
  }
}

function wrapEmailLayout(
  title: string,
  bodyHtml: string,
  senderEmail: string = OFFICIAL_ADMIN_EMAIL
): string {
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px;">
      <div style="border-bottom: 2px solid #14213D; padding-bottom: 14px; margin-bottom: 18px;">
        <div style="font-size: 20px; font-weight: 800; color: #14213D;">RideMitra</div>
        <div style="font-size: 12px; color: #20A66A; font-weight: 600;">Pan-India Shared Mobility · ridemitra.live</div>
      </div>
      <h2 style="margin: 0 0 12px; color: #14213D; font-size: 18px;">${escapeHtml(title)}</h2>
      ${bodyHtml}
      <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
        Sent from <strong>${escapeHtml(senderEmail)}</strong> · <a href="https://ridemitra.live" style="color: #14213D; text-decoration: none;">ridemitra.live</a><br/>
        Technical Support: ${OFFICIAL_INFO_EMAIL} · Admin Desk: ${OFFICIAL_ADMIN_EMAIL}
      </div>
    </div>
  `;
}

export function buildPasswordResetEmailContent(params: {
  fullName: string;
  resetUrl: string;
  expiryMinutes: number;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.fullName);
  const safeUrl = escapeHtml(params.resetUrl);
  const subject = 'Reset your password — RideMitra (ridemitra.live)';
  const text = [
    `Hello ${params.fullName},`,
    '',
    'We received a request to reset your RideMitra account password.',
    `Use this secure single-use link (expires in ${params.expiryMinutes} minutes):`,
    params.resetUrl,
    '',
    `If you did not request a password reset, please contact ${OFFICIAL_ADMIN_EMAIL}.`,
  ].join('\n');

  const html = wrapEmailLayout(
    'Password Reset Request',
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6;">Click the button below to create a new strong password. This link expires in ${params.expiryMinutes} minutes and can only be used once.</p>
      <p style="margin: 20px 0;">
        <a href="${safeUrl}" style="display: inline-block; padding: 12px 20px; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; border-radius: 8px;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #64748b;">If you did not request a password reset, ignore this email and your password will remain unchanged.</p>
    `
  );
  return { subject, text, html };
}

export function buildPasswordChangedEmailContent(params: {
  fullName: string;
  timestampIso: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.fullName);
  const safeTime = escapeHtml(formatIstDateTime(params.timestampIso));
  const subject = 'Security Notice: Your RideMitra password was changed';
  const text = [
    `Hello ${params.fullName},`,
    '',
    `Your RideMitra account password was successfully updated on ${formatIstDateTime(params.timestampIso)}.`,
    `If you did not perform this change, contact ${OFFICIAL_ADMIN_EMAIL} immediately.`,
  ].join('\n');

  const html = wrapEmailLayout(
    'Password Updated',
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6;">Your account password was changed on <strong>${safeTime}</strong>. All previous active sessions were revoked.</p>
      <p style="font-size: 12px; color: #64748b;">If you did not authorize this update, contact ${OFFICIAL_ADMIN_EMAIL} immediately.</p>
    `
  );
  return { subject, text, html };
}

export function buildWelcomeUserEmailContent(params: {
  fullName: string;
  email: string;
  city: string;
  state: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.fullName);
  const subject = 'Welcome to RideMitra (ridemitra.live) — Complete Aadhaar Verification';
  const text = [
    `Hello ${params.fullName},`,
    '',
    'Welcome to RideMitra — India\'s Pan-India shared mobility network (ridemitra.live).',
    `Account Email: ${params.email}`,
    `Location: ${params.city}, ${params.state}`,
    '',
    'Next step: Complete your Aadhaar / KYC verification in your account to start finding or offering rides across India.',
    `Support: ${OFFICIAL_ADMIN_EMAIL}`,
  ].join('\n');

  const html = wrapEmailLayout(
    'Welcome to RideMitra!',
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6;">Your RideMitra account has been created for <strong>${escapeHtml(params.city)}, ${escapeHtml(params.state)}</strong>.</p>
      <p style="font-size: 14px; line-height: 1.6;">Complete your mandatory identity verification to unlock booking seats and offering shared rides across all Indian states and corridors.</p>
    `
  );
  return { subject, text, html };
}

export function buildOfferRideDriverEmailContent(params: {
  driverName: string;
  rideId: string;
  originCity: string;
  originAddress: string;
  destinationCity: string;
  destinationAddress: string;
  departureTime: Date | string;
  estimatedArrivalTime: Date | string;
  distanceKm: number;
  durationMinutes: number;
  vehicleLabel: string;
  availableSeats: number;
  pricePerSeatPaise: number;
  instantBook: boolean;
  stops?: string[];
  instructions?: string;
}): { subject: string; text: string; html: string } {
  const depIst = formatIstDateTime(params.departureTime);
  const arrIst = formatIstDateTime(params.estimatedArrivalTime);
  const fare = formatInrFromPaise(params.pricePerSeatPaise);
  const stopsText = params.stops && params.stops.length > 0 ? params.stops.join(' → ') : 'Direct route';

  const subject = `Ride Published: ${params.originCity} → ${params.destinationCity} (${fare}/seat) — RideMitra`;
  const text = [
    `Hello ${params.driverName},`,
    '',
    'Your shared ride is now live on RideMitra (ridemitra.live)!',
    `Ride ID: ${params.rideId}`,
    `Route: ${params.originCity} → ${params.destinationCity}`,
    `Pickup Point: ${params.originAddress}`,
    `Drop-off Point: ${params.destinationAddress}`,
    `Via Stops: ${stopsText}`,
    `Departure: ${depIst}`,
    `Estimated Arrival: ${arrIst}`,
    `Distance / Duration: ${params.distanceKm} km (~${Math.floor(params.durationMinutes / 60)}h ${params.durationMinutes % 60}m)`,
    `Vehicle: ${params.vehicleLabel}`,
    `Seats Offered: ${params.availableSeats} seat(s) @ ${fare} per seat`,
    `Booking Mode: ${params.instantBook ? 'Instant Book Enabled' : 'Manual Driver Approval'}`,
    params.instructions ? `Notes: ${params.instructions}` : '',
    '',
    `Manage your trip anytime in Driver Hub on ridemitra.live. Contact ${OFFICIAL_ADMIN_EMAIL} for support.`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `Offer Ride Confirmed: ${params.originCity} → ${params.destinationCity}`,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.driverName)},</p>
      <p style="font-size: 14px; line-height: 1.6;">Your ride offer has been published and is now visible to verified riders across India.</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 38%;">Ride ID</td><td style="padding: 8px 12px; font-weight: 600; font-family: monospace;">${escapeHtml(params.rideId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Route</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.originCity)} → ${escapeHtml(params.destinationCity)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Pickup Point</td><td style="padding: 8px 12px;">${escapeHtml(params.originAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Drop-off Point</td><td style="padding: 8px 12px;">${escapeHtml(params.destinationAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Via Stops</td><td style="padding: 8px 12px;">${escapeHtml(stopsText)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Departure</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(depIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Est. Arrival</td><td style="padding: 8px 12px;">${escapeHtml(arrIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Distance</td><td style="padding: 8px 12px;">${params.distanceKm} km</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Vehicle</td><td style="padding: 8px 12px;">${escapeHtml(params.vehicleLabel)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Seats &amp; Fare</td><td style="padding: 8px 12px; font-weight: 700; color: #20A66A;">${params.availableSeats} seat(s) · ${escapeHtml(fare)} / seat</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Approval Mode</td><td style="padding: 8px 12px;">${params.instantBook ? 'Instant Book' : 'Manual Approval'}</td></tr>
      </table>
      ${
        params.instructions
          ? `<p style="font-size: 13px; color: #475569; background: #f1f5f9; padding: 10px 12px; border-radius: 8px;"><strong>Driver Instructions:</strong> ${escapeHtml(params.instructions)}</p>`
          : ''
      }
    `
  );
  return { subject, text, html };
}

export function buildRiderTripDetailsEmailContent(params: {
  riderName: string;
  statusTitle: string;
  bookingId: string;
  bookingStatus: string;
  originCity: string;
  destinationCity: string;
  pickupStop: string;
  dropoffStop: string;
  originAddress: string;
  destinationAddress: string;
  departureTime: Date | string;
  estimatedArrivalTime: Date | string;
  seatsBooked: number;
  totalPayablePaise: number;
  paymentRef?: string;
  txnId?: string;
  driverName: string;
  driverPhone?: string;
  vehicleLabel: string;
  vehiclePlate?: string;
  instructions?: string;
  gatewayDisplayName?: string;
}): { subject: string; text: string; html: string } {
  const gwName = params.gatewayDisplayName || 'Online Payment';
  const depIst = formatIstDateTime(params.departureTime);
  const arrIst = formatIstDateTime(params.estimatedArrivalTime);
  const amount = formatInrFromPaise(params.totalPayablePaise);
  const isConfirmed =
    params.bookingStatus === 'confirmed' || params.bookingStatus === 'completed';

  const subject = `${params.statusTitle}: ${params.originCity} → ${params.destinationCity} — RideMitra`;
  const text = [
    `Hello ${params.riderName},`,
    '',
    `Trip Update: ${params.statusTitle}`,
    `Booking ID: ${params.bookingId}`,
    `Status: ${params.bookingStatus.toUpperCase()}`,
    `Route: ${params.originCity} → ${params.destinationCity}`,
    `Pickup: ${params.pickupStop} (${params.originAddress})`,
    `Drop-off: ${params.dropoffStop} (${params.destinationAddress})`,
    `Departure: ${depIst}`,
    `Est. Arrival: ${arrIst}`,
    `Seats Booked: ${params.seatsBooked}`,
    `Total Amount: ${amount} (INR) — Pay via ${gwName} only after trip completion`,
    params.paymentRef ? `Order Reference ID: ${params.paymentRef}` : '',
    params.txnId ? `Payment Reference ID: ${params.txnId}` : '',
    `Driver: ${params.driverName}`,
    isConfirmed && params.driverPhone ? `Driver Mobile (Unlocked): ${params.driverPhone}` : '',
    `Vehicle: ${params.vehicleLabel}${isConfirmed && params.vehiclePlate ? ` (${params.vehiclePlate})` : ''}`,
    params.instructions ? `Trip Notes: ${params.instructions}` : '',
    '',
    `View full trip details in your Passenger Hub on ridemitra.live. Support: ${OFFICIAL_ADMIN_EMAIL}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `${params.statusTitle}: ${params.originCity} → ${params.destinationCity}`,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.riderName)},</p>
      <p style="font-size: 14px; line-height: 1.6;">Here are your complete RideMitra trip details:</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 38%;">Booking ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 600;">${escapeHtml(params.bookingId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Booking Status</td><td style="padding: 8px 12px; font-weight: 700; color: #20A66A;">${escapeHtml(params.bookingStatus.toUpperCase())}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Route</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.originCity)} → ${escapeHtml(params.destinationCity)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Pickup Stop</td><td style="padding: 8px 12px;">${escapeHtml(params.pickupStop)} — ${escapeHtml(params.originAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Drop-off Stop</td><td style="padding: 8px 12px;">${escapeHtml(params.dropoffStop)} — ${escapeHtml(params.destinationAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Departure</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(depIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Est. Arrival</td><td style="padding: 8px 12px;">${escapeHtml(arrIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Seats &amp; Total</td><td style="padding: 8px 12px; font-weight: 700;">${params.seatsBooked} seat(s) · ${escapeHtml(amount)}</td></tr>
        ${
          params.paymentRef
            ? `<tr><td style="padding: 8px 12px; color: #64748b;">Order Reference ID</td><td style="padding: 8px 12px; font-family: monospace;">${escapeHtml(params.paymentRef)}</td></tr>`
            : ''
        }
        ${
          params.txnId
            ? `<tr><td style="padding: 8px 12px; color: #64748b;">Payment Reference ID</td><td style="padding: 8px 12px; font-family: monospace;">${escapeHtml(params.txnId)}</td></tr>`
            : ''
        }
        <tr><td style="padding: 8px 12px; color: #64748b;">Driver</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(params.driverName)}</td></tr>
        ${
          isConfirmed && params.driverPhone
            ? `<tr><td style="padding: 8px 12px; color: #64748b;">Driver Mobile</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.driverPhone)}</td></tr>`
            : ''
        }
        <tr><td style="padding: 8px 12px; color: #64748b;">Vehicle</td><td style="padding: 8px 12px;">${escapeHtml(params.vehicleLabel)}${isConfirmed && params.vehiclePlate ? ` · <strong>${escapeHtml(params.vehiclePlate)}</strong>` : ''}</td></tr>
      </table>
      ${
        params.instructions
          ? `<p style="font-size: 13px; color: #475569; background: #f1f5f9; padding: 10px 12px; border-radius: 8px;"><strong>Driver Instructions:</strong> ${escapeHtml(params.instructions)}</p>`
          : ''
      }
    `
  );
  return { subject, text, html };
}

export function buildDriverBookingAlertEmailContent(params: {
  driverName: string;
  eventTitle: string;
  bookingId: string;
  riderName: string;
  originCity: string;
  destinationCity: string;
  pickupStop: string;
  dropoffStop: string;
  departureTime: Date | string;
  seatsBooked: number;
  driverNetPaise: number;
  adminCommissionPaise: number;
  remainingSeats: number;
}): { subject: string; text: string; html: string } {
  const depIst = formatIstDateTime(params.departureTime);
  const net = formatInrFromPaise(params.driverNetPaise);
  const comm = formatInrFromPaise(params.adminCommissionPaise);
  const subject = `${params.eventTitle}: ${params.originCity} → ${params.destinationCity} — RideMitra`;
  const text = [
    `Hello ${params.driverName},`,
    '',
    params.eventTitle,
    `Booking ID: ${params.bookingId}`,
    `Rider: ${params.riderName}`,
    `Route: ${params.originCity} → ${params.destinationCity}`,
    `Pickup / Drop-off: ${params.pickupStop} → ${params.dropoffStop}`,
    `Departure: ${depIst}`,
    `Seats: ${params.seatsBooked} · Remaining Seats: ${params.remainingSeats}`,
    `Driver Net Share (90%): ${net} · Platform Fee (10%): ${comm}`,
    '',
    `Open Driver Hub on ridemitra.live to view full passenger manifest.`,
  ].join('\n');

  const html = wrapEmailLayout(
    params.eventTitle,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.driverName)},</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 38%;">Booking ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 600;">${escapeHtml(params.bookingId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Rider</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(params.riderName)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Route</td><td style="padding: 8px 12px; font-weight: 700;">${escapeHtml(params.originCity)} → ${escapeHtml(params.destinationCity)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Stops</td><td style="padding: 8px 12px;">${escapeHtml(params.pickupStop)} → ${escapeHtml(params.dropoffStop)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Departure</td><td style="padding: 8px 12px;">${escapeHtml(depIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Seats Booked</td><td style="padding: 8px 12px;">${params.seatsBooked} (${params.remainingSeats} left)</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Your Net Earnings</td><td style="padding: 8px 12px; font-weight: 700; color: #20A66A;">${escapeHtml(net)} (Fee: ${escapeHtml(comm)})</td></tr>
      </table>
    `
  );
  return { subject, text, html };
}

export function buildBroadcastAnnouncementEmailContent(params: {
  recipientName: string;
  title: string;
  body: string;
}): { subject: string; text: string; html: string } {
  const subject = `${params.title} — RideMitra Update (ridemitra.live)`;
  const text = [
    `Hello ${params.recipientName || 'RideMitra Member'},`,
    '',
    params.title,
    '',
    params.body,
    '',
    `Official Admin Update from ${OFFICIAL_ADMIN_EMAIL} · https://ridemitra.live`,
  ].join('\n');

  const formattedBody = escapeHtml(params.body).replace(/\n/g, '<br/>');
  const html = wrapEmailLayout(
    params.title,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.recipientName || 'RideMitra Member')},</p>
      <div style="font-size: 14px; line-height: 1.65; color: #1e293b; background: #f8fafc; border-left: 4px solid #20A66A; padding: 14px 16px; border-radius: 6px; margin: 14px 0;">
        ${formattedBody}
      </div>
    `
  );
  return { subject, text, html };
}

export function buildSupportTicketAlertEmail(params: {
  ticketId: string;
  sourceLabel: string;
  senderName: string;
  senderEmail: string;
  category: string;
  priority: string;
  subject: string;
  description: string;
  rideId?: string | null;
  bookingId?: string | null;
}): { subject: string; text: string; html: string } {
  const shortId = params.ticketId.slice(0, 8).toUpperCase();
  const subject = `[Support #${shortId}] (${params.category.toUpperCase()}) ${params.subject} — RideMitra`;
  const text = [
    `New RideMitra ${params.sourceLabel}`,
    `Ticket ID: ${params.ticketId}`,
    `From: ${params.senderName} <${params.senderEmail}>`,
    `Category: ${params.category} · Priority: ${params.priority}`,
    params.rideId ? `Ride ID: ${params.rideId}` : '',
    params.bookingId ? `Booking ID: ${params.bookingId}` : '',
    `Subject: ${params.subject}`,
    '',
    'Message / Issue Details:',
    params.description,
    '',
    `Reply directly to ${params.senderEmail} or resolve in Admin Dashboard → Support Tickets on ridemitra.live.`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `New Support Ticket #${shortId}`,
    `
      <p style="font-size: 14px; line-height: 1.6;">A new <strong>${escapeHtml(params.sourceLabel)}</strong> was submitted on ridemitra.live.</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 14px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 34%;">Ticket ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 700;">${escapeHtml(params.ticketId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Submitted By</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(params.senderName)} (${escapeHtml(params.senderEmail)})</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Category / Priority</td><td style="padding: 8px 12px; text-transform: capitalize;">${escapeHtml(params.category)} · <strong>${escapeHtml(params.priority)}</strong></td></tr>
        ${params.rideId ? `<tr><td style="padding: 8px 12px; color: #64748b;">Ride ID</td><td style="padding: 8px 12px; font-family: monospace;">${escapeHtml(params.rideId)}</td></tr>` : ''}
        ${params.bookingId ? `<tr><td style="padding: 8px 12px; color: #64748b;">Booking ID</td><td style="padding: 8px 12px; font-family: monospace;">${escapeHtml(params.bookingId)}</td></tr>` : ''}
        <tr><td style="padding: 8px 12px; color: #64748b;">Subject</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.subject)}</td></tr>
      </table>
      <div style="font-size: 13px; line-height: 1.6; color: #1e293b; background: #f8fafc; border-left: 4px solid #14213D; padding: 12px 14px; border-radius: 6px; margin: 12px 0;">
        ${escapeHtml(params.description).replace(/\n/g, '<br/>')}
      </div>
      <p style="font-size: 12px; color: #475569;">Hit Reply to respond directly to ${escapeHtml(params.senderEmail)}, or update status &amp; send resolution notes in <strong>Admin Console → Support Tickets</strong>.</p>
    `,
    OFFICIAL_INFO_EMAIL
  );
  return { subject, text, html };
}

export function buildSupportTicketConfirmationEmail(params: {
  recipientName: string;
  ticketId: string;
  category: string;
  subject: string;
  description: string;
}): { subject: string; text: string; html: string } {
  const shortId = params.ticketId.slice(0, 8).toUpperCase();
  const subject = `We received your support request [#${shortId}] — RideMitra Support`;
  const text = [
    `Hello ${params.recipientName || 'RideMitra Member'},`,
    '',
    `Thank you for contacting RideMitra Technical Support (${OFFICIAL_INFO_EMAIL}).`,
    `Ticket Reference: ${params.ticketId}`,
    `Category: ${params.category}`,
    `Subject: ${params.subject}`,
    '',
    'Your message:',
    params.description,
    '',
    `Our technical & safety desk (${OFFICIAL_INFO_EMAIL} / ${OFFICIAL_ADMIN_EMAIL}) is reviewing your issue and will reply with a resolution shortly.`,
  ].join('\n');

  const html = wrapEmailLayout(
    `Support Request Received (#${shortId})`,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.recipientName || 'RideMitra Member')},</p>
      <p style="font-size: 14px; line-height: 1.6;">We have logged your request with the RideMitra Technical Support Desk. Our team will review and respond promptly.</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 14px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 34%;">Ticket Reference</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 700;">${escapeHtml(params.ticketId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Category</td><td style="padding: 8px 12px; text-transform: capitalize;">${escapeHtml(params.category)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Subject</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.subject)}</td></tr>
      </table>
      <div style="font-size: 13px; line-height: 1.6; color: #334155; background: #f8fafc; border-left: 4px solid #20A66A; padding: 12px 14px; border-radius: 6px;">
        ${escapeHtml(params.description).replace(/\n/g, '<br/>')}
      </div>
      <p style="font-size: 12px; color: #64748b; margin-top: 14px;">Need to add details? Reply directly to <strong>${OFFICIAL_INFO_EMAIL}</strong>.</p>
    `,
    OFFICIAL_INFO_EMAIL
  );
  return { subject, text, html };
}

export function buildSupportTicketResolutionEmail(params: {
  recipientName: string;
  ticketId: string;
  subject: string;
  category: string;
  status: string;
  adminNotes: string;
}): { subject: string; text: string; html: string } {
  const shortId = params.ticketId.slice(0, 8).toUpperCase();
  const statusLabel = params.status.replace(/_/g, ' ').toUpperCase();
  const isResolved = params.status === 'resolved' || params.status === 'closed';
  const subject = `[Ticket #${shortId} ${isResolved ? 'Resolved' : 'Update'}] ${params.subject} — RideMitra Support`;
  const notesText =
    params.adminNotes?.trim() ||
    (isResolved
      ? 'Your technical support ticket has been marked resolved by the RideMitra support team.'
      : 'Your support ticket status has been updated by the RideMitra support team.');

  const text = [
    `Hello ${params.recipientName || 'RideMitra Member'},`,
    '',
    `Your RideMitra support ticket has been updated.`,
    `Ticket ID: ${params.ticketId}`,
    `Subject: ${params.subject}`,
    `Category: ${params.category}`,
    `Current Status: ${statusLabel}`,
    '',
    'Support Resolution / Notes:',
    notesText,
    '',
    `If you need further assistance, reply directly to ${OFFICIAL_INFO_EMAIL} or ${OFFICIAL_ADMIN_EMAIL}.`,
  ].join('\n');

  const html = wrapEmailLayout(
    `Support Ticket Update (#${shortId})`,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.recipientName || 'RideMitra Member')},</p>
      <p style="font-size: 14px; line-height: 1.6;">Our support desk has updated your ticket on <strong>ridemitra.live</strong>:</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 14px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 34%;">Ticket ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 700;">${escapeHtml(params.ticketId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Subject</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.subject)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Status</td><td style="padding: 8px 12px; font-weight: 700; color: ${isResolved ? '#20A66A' : '#14213D'};">${escapeHtml(statusLabel)}</td></tr>
      </table>
      <div style="font-size: 14px; line-height: 1.65; color: #1e293b; background: #f0fdf4; border-left: 4px solid #20A66A; padding: 14px 16px; border-radius: 6px; margin: 14px 0;">
        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #166534; margin-bottom: 6px;">Resolution Notes</div>
        ${escapeHtml(notesText).replace(/\n/g, '<br/>')}
      </div>
      <p style="font-size: 12px; color: #64748b;">Still need help? Reply to this email (<strong>${OFFICIAL_INFO_EMAIL}</strong>) or message us via your RideMitra Support tab.</p>
    `,
    OFFICIAL_INFO_EMAIL
  );
  return { subject, text, html };
}

export function buildAdminTripCreatedEmailContent(params: {
  rideId: string;
  driverName: string;
  driverEmail: string;
  driverPhone?: string;
  originCity: string;
  originAddress: string;
  destinationCity: string;
  destinationAddress: string;
  departureTime: Date | string;
  estimatedArrivalTime: Date | string;
  distanceKm: number;
  durationMinutes: number;
  vehicleLabel: string;
  availableSeats: number;
  pricePerSeatPaise: number;
  instantBook: boolean;
  createdCount?: number;
  stops?: string[];
  instructions?: string;
}): { subject: string; text: string; html: string } {
  const depIst = formatIstDateTime(params.departureTime);
  const arrIst = formatIstDateTime(params.estimatedArrivalTime);
  const fare = formatInrFromPaise(params.pricePerSeatPaise);
  const stopsText = params.stops && params.stops.length > 0 ? params.stops.join(' → ') : 'Direct route';
  const countNote = params.createdCount && params.createdCount > 1 ? ` (${params.createdCount} scheduled occurrences)` : '';

  const subject = `[New Trip Created] ${params.originCity} → ${params.destinationCity} by ${params.driverName} — RideMitra Admin`;
  const text = [
    `RideMitra Admin Alert: New Trip Published${countNote}`,
    `Ride ID: ${params.rideId}`,
    `Driver: ${params.driverName} (${params.driverEmail}${params.driverPhone ? ` · ${params.driverPhone}` : ''})`,
    `Vehicle: ${params.vehicleLabel}`,
    `Route: ${params.originCity} → ${params.destinationCity}`,
    `Pickup Point: ${params.originAddress}`,
    `Drop-off Point: ${params.destinationAddress}`,
    `Via Stops: ${stopsText}`,
    `Departure: ${depIst}`,
    `Est. Arrival: ${arrIst}`,
    `Distance / Duration: ${params.distanceKm} km (~${Math.floor(params.durationMinutes / 60)}h ${params.durationMinutes % 60}m)`,
    `Seats & Fare: ${params.availableSeats} seat(s) @ ${fare} / seat`,
    `Booking Mode: ${params.instantBook ? 'Instant Book' : 'Manual Driver Approval'}`,
    params.instructions ? `Notes: ${params.instructions}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `New Trip Created: ${params.originCity} → ${params.destinationCity}`,
    `
      <p style="font-size: 14px; line-height: 1.6;">A driver just published a new shared ride on <strong>ridemitra.live</strong>${escapeHtml(countNote)}.</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 36%;">Ride ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 600;">${escapeHtml(params.rideId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Driver</td><td style="padding: 8px 12px; font-weight: 700;">${escapeHtml(params.driverName)} (${escapeHtml(params.driverEmail)}${params.driverPhone ? ` · ${escapeHtml(params.driverPhone)}` : ''})</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Vehicle</td><td style="padding: 8px 12px;">${escapeHtml(params.vehicleLabel)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Route</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.originCity)} → ${escapeHtml(params.destinationCity)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Pickup</td><td style="padding: 8px 12px;">${escapeHtml(params.originAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Drop-off</td><td style="padding: 8px 12px;">${escapeHtml(params.destinationAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Via Stops</td><td style="padding: 8px 12px;">${escapeHtml(stopsText)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Departure</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(depIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Est. Arrival</td><td style="padding: 8px 12px;">${escapeHtml(arrIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Seats &amp; Fare</td><td style="padding: 8px 12px; font-weight: 700; color: #20A66A;">${params.availableSeats} seat(s) · ${escapeHtml(fare)} / seat</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Booking Mode</td><td style="padding: 8px 12px;">${params.instantBook ? 'Instant Book' : 'Manual Approval'}</td></tr>
      </table>
      ${
        params.instructions
          ? `<p style="font-size: 13px; color: #475569; background: #f1f5f9; padding: 10px 12px; border-radius: 8px;"><strong>Driver Notes:</strong> ${escapeHtml(params.instructions)}</p>`
          : ''
      }
    `,
    OFFICIAL_ADMIN_EMAIL
  );
  return { subject, text, html };
}

export function buildTripUpdateEmailContent(params: {
  recipientName: string;
  recipientRole: 'driver' | 'admin';
  updateTitle: string;
  rideId: string;
  rideStatus: string;
  originCity: string;
  destinationCity: string;
  originAddress: string;
  destinationAddress: string;
  departureTime: Date | string;
  estimatedArrivalTime: Date | string;
  vehicleLabel: string;
  driverName: string;
  driverPhone?: string;
  availableSeats: number;
  totalSeats: number;
  pricePerSeatPaise: number;
  confirmedBookingsCount?: number;
  instructions?: string;
  extraNote?: string;
}): { subject: string; text: string; html: string } {
  const depIst = formatIstDateTime(params.departureTime);
  const arrIst = formatIstDateTime(params.estimatedArrivalTime);
  const fare = formatInrFromPaise(params.pricePerSeatPaise);
  const statusUpper = String(params.rideStatus || 'scheduled').toUpperCase();
  const isAdminView = params.recipientRole === 'admin';
  const subject = `${isAdminView ? '[Admin Trip Update] ' : ''}${params.updateTitle}: ${params.originCity} → ${params.destinationCity} — RideMitra`;

  const text = [
    `Hello ${params.recipientName},`,
    '',
    `${params.updateTitle}`,
    `Ride ID: ${params.rideId}`,
    `Trip Status: ${statusUpper}`,
    `Route: ${params.originCity} → ${params.destinationCity}`,
    `Pickup: ${params.originAddress}`,
    `Drop-off: ${params.destinationAddress}`,
    `Departure: ${depIst}`,
    `Est. Arrival: ${arrIst}`,
    `Driver: ${params.driverName}${params.driverPhone ? ` (${params.driverPhone})` : ''}`,
    `Vehicle: ${params.vehicleLabel}`,
    `Seats Remaining: ${params.availableSeats} / ${params.totalSeats} · Fare: ${fare}/seat`,
    typeof params.confirmedBookingsCount === 'number'
      ? `Active/Confirmed Bookings: ${params.confirmedBookingsCount}`
      : '',
    params.extraNote ? `Update Note: ${params.extraNote}` : '',
    params.instructions ? `Trip Notes: ${params.instructions}` : '',
    '',
    `View full trip details on https://ridemitra.live.`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = wrapEmailLayout(
    `${params.updateTitle}: ${params.originCity} → ${params.destinationCity}`,
    `
      <p style="font-size: 14px; line-height: 1.6;">Hello ${escapeHtml(params.recipientName)},</p>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(params.extraNote || 'Here are the updated details for your RideMitra trip:')}</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0; background: #f8fafc; border-radius: 10px;">
        <tr><td style="padding: 8px 12px; color: #64748b; width: 38%;">Ride ID</td><td style="padding: 8px 12px; font-family: monospace; font-weight: 600;">${escapeHtml(params.rideId)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Trip Status</td><td style="padding: 8px 12px; font-weight: 700; color: #20A66A;">${escapeHtml(statusUpper)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Route</td><td style="padding: 8px 12px; font-weight: 700; color: #14213D;">${escapeHtml(params.originCity)} → ${escapeHtml(params.destinationCity)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Pickup</td><td style="padding: 8px 12px;">${escapeHtml(params.originAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Drop-off</td><td style="padding: 8px 12px;">${escapeHtml(params.destinationAddress)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Departure</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(depIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Est. Arrival</td><td style="padding: 8px 12px;">${escapeHtml(arrIst)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Driver</td><td style="padding: 8px 12px;">${escapeHtml(params.driverName)}${params.driverPhone ? ` · ${escapeHtml(params.driverPhone)}` : ''}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Vehicle</td><td style="padding: 8px 12px;">${escapeHtml(params.vehicleLabel)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Seats &amp; Fare</td><td style="padding: 8px 12px; font-weight: 700;">${params.availableSeats}/${params.totalSeats} seats left · ${escapeHtml(fare)}/seat</td></tr>
        ${
          typeof params.confirmedBookingsCount === 'number'
            ? `<tr><td style="padding: 8px 12px; color: #64748b;">Booked Riders</td><td style="padding: 8px 12px;">${params.confirmedBookingsCount} booking(s)</td></tr>`
            : ''
        }
      </table>
      ${
        params.instructions
          ? `<p style="font-size: 13px; color: #475569; background: #f1f5f9; padding: 10px 12px; border-radius: 8px;"><strong>Trip Notes:</strong> ${escapeHtml(params.instructions)}</p>`
          : ''
      }
    `,
    OFFICIAL_ADMIN_EMAIL
  );
  return { subject, text, html };
}


