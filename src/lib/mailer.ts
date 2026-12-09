import nodemailer from 'nodemailer';

export const OFFICIAL_MAIL_DOMAIN = 'ridemitra.live';
export const OFFICIAL_ADMIN_EMAIL = 'admin@ridemitra.live';
export const OFFICIAL_SENDER_DISPLAY = 'RideMitra <admin@ridemitra.live>';

export interface MailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  fromAddress: string;
  replyTo: string;
  domain: string;
  adminEmail: string;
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
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const configuredFrom = (process.env.SMTP_FROM || process.env.MAIL_FROM || '').trim();
  const isValidLiveFrom =
    configuredFrom.includes('@') &&
    !configuredFrom.toLowerCase().includes('ridemitra.co') &&
    !configuredFrom.toLowerCase().includes('ridemitra.in');
  const fromAddress = isValidLiveFrom ? configuredFrom : OFFICIAL_SENDER_DISPLAY;
  const replyTo = (process.env.MAIL_REPLY_TO || OFFICIAL_ADMIN_EMAIL).trim();
  const adminEmail = OFFICIAL_ADMIN_EMAIL;

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      fromAddress,
      replyTo,
      domain: OFFICIAL_MAIL_DOMAIN,
      adminEmail,
    };
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress,
      replyTo,
      domain: OFFICIAL_MAIL_DOMAIN,
      adminEmail,
    };
  }

  return {
    configured: false,
    provider: 'none',
    fromAddress,
    replyTo,
    domain: OFFICIAL_MAIL_DOMAIN,
    adminEmail,
  };
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

/**
 * Sends a transactional email using configured SMTP or Resend credentials
 * with RideMitra's verified ridemitra.live / admin@ridemitra.live sender identity.
 * Never logs OTPs, reset tokens, or secret credentials.
 */
export async function sendTransactionalEmail(
  input: SendMailInput
): Promise<{ ok: boolean; error?: string; provider?: string; fromAddress?: string }> {
  const cfg = getMailConfigStatus();
  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'none',
      fromAddress: cfg.fromAddress,
      error:
        'Transactional email delivery is not configured yet. Set SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY in Secrets (sender: admin@ridemitra.live).',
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
        replyTo: input.replyTo || cfg.replyTo,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
      return { ok: true, provider: 'smtp', fromAddress: cfg.fromAddress };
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
        reply_to: input.replyTo || cfg.replyTo,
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
        provider: 'resend',
        fromAddress: cfg.fromAddress,
        error: 'Email delivery provider rejected the message. Check sender DNS/SPF/DKIM verification for ridemitra.live.',
      };
    }
    return { ok: true, provider: 'resend', fromAddress: cfg.fromAddress };
  } catch (err) {
    console.error('Transactional email transport failure:', err instanceof Error ? err.message : 'Unknown error');
    return {
      ok: false,
      provider: cfg.provider,
      fromAddress: cfg.fromAddress,
      error: 'Unable to deliver email right now. Please check your mail server configuration.',
    };
  }
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px;">
      <div style="border-bottom: 2px solid #14213D; padding-bottom: 14px; margin-bottom: 18px;">
        <div style="font-size: 20px; font-weight: 800; color: #14213D;">RideMitra</div>
        <div style="font-size: 12px; color: #20A66A; font-weight: 600;">Pan-India Shared Mobility · ridemitra.live</div>
      </div>
      <h2 style="margin: 0 0 12px; color: #14213D; font-size: 18px;">${escapeHtml(title)}</h2>
      ${bodyHtml}
      <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
        Sent from <strong>${OFFICIAL_ADMIN_EMAIL}</strong> · <a href="https://ridemitra.live" style="color: #14213D; text-decoration: none;">ridemitra.live</a><br/>
        Need help? Reply to ${OFFICIAL_ADMIN_EMAIL}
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
