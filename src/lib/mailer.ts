import nodemailer from 'nodemailer';

export interface MailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  fromAddress: string;
}

export function getMailConfigStatus(): MailConfigStatus {
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpFrom = (process.env.SMTP_FROM || smtpUser || '').trim();

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress: smtpFrom || 'no-reply@ridemitra.in',
    };
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const resendFrom = (process.env.MAIL_FROM || process.env.SMTP_FROM || '').trim();
  if (resendKey && resendFrom) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress: resendFrom,
    };
  }

  return {
    configured: false,
    provider: 'none',
    fromAddress: '',
  };
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends a transactional email using configured SMTP or Resend credentials.
 * Never logs OTPs, reset tokens, or secret credentials.
 */
export async function sendTransactionalEmail(
  input: SendMailInput
): Promise<{ ok: boolean; error?: string }> {
  const cfg = getMailConfigStatus();
  if (!cfg.configured) {
    return {
      ok: false,
      error:
        'Transactional email delivery is not configured yet. Configure SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY/MAIL_FROM in Secrets.',
    };
  }

  try {
    if (cfg.provider === 'smtp') {
      const port = Number(process.env.SMTP_PORT || '587');
      const secure =
        String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;

      const transporter = nodemailer.createTransport({
        host: (process.env.SMTP_HOST || '').trim(),
        port,
        secure,
        auth: {
          user: (process.env.SMTP_USER || '').trim(),
          pass: (process.env.SMTP_PASS || '').trim(),
        },
      });

      await transporter.sendMail({
        from: cfg.fromAddress,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
      return { ok: true };
    }

    // Resend REST API
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: cfg.fromAddress,
        to: [input.to],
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
        error: 'Email delivery provider rejected the message. Check sender verification settings.',
      };
    }
    return { ok: true };
  } catch (err) {
    console.error('Transactional email transport failure:', err instanceof Error ? err.message : 'Unknown error');
    return {
      ok: false,
      error: 'Unable to deliver email right now. Please check your mail server configuration.',
    };
  }
}

export function buildPasswordResetEmailContent(params: {
  fullName: string;
  resetUrl: string;
  expiryMinutes: number;
}): { subject: string; text: string; html: string } {
  const safeName = params.fullName.replace(/[<>]/g, '');
  const subject = 'Reset your password — RideMitra Security';
  const text = [
    `Hello ${safeName},`,
    '',
    'We received a request to reset your account password.',
    `Use this secure single-use link (expires in ${params.expiryMinutes} minutes):`,
    params.resetUrl,
    '',
    'If you did not request a password reset, please secure your account or contact support.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #1d4ed8;">Password Reset Request</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6;">Click the button below to create a new strong password. This link expires in ${params.expiryMinutes} minutes and can only be used once.</p>
      <p style="margin: 20px 0;">
        <a href="${params.resetUrl}" style="display: inline-block; padding: 12px 20px; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; border-radius: 8px;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #64748b;">If you did not request a password reset, ignore this email and your password will remain unchanged.</p>
    </div>
  `;
  return { subject, text, html };
}

export function buildPasswordChangedEmailContent(params: {
  fullName: string;
  timestampIso: string;
}): { subject: string; text: string; html: string } {
  const safeName = params.fullName.replace(/[<>]/g, '');
  const subject = 'Security Notice: Your password was changed';
  const text = [
    `Hello ${safeName},`,
    '',
    `Your account password was successfully updated on ${params.timestampIso}.`,
    'If you did not perform this change, contact support immediately.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #1d4ed8;">Password Updated</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hello ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.6;">Your account password was changed on <strong>${params.timestampIso}</strong>. All previous active sessions were revoked.</p>
      <p style="font-size: 12px; color: #64748b;">If you did not authorize this update, contact support immediately.</p>
    </div>
  `;
  return { subject, text, html };
}
