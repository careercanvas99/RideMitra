import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  aadhaarVerifications,
  adminUsers,
  auditLogs,
  bookingPassengers,
  bookings,
  commissionSettings,
  commissionSettlements,
  driverPayouts,
  driverProfiles,
  messages,
  notifications,
  passengerProfiles,
  passwordResetTokens,
  payments,
  platformPaymentSettings,
  profiles,
  refunds,
  reviews,
  rideSeats,
  rideStops,
  rides,
  supportTickets,
  teamRoles,
  tripCommissions,
  userCredentials,
  userRoles,
  userSessions,
  users,
  vehicleDocuments,
  vehicles,
} from './src/db/schema.ts';
import { ensureSeedData, generatePlatformUpiQr } from './src/db/seed.ts';
import {
  adminHasPermission,
  DEFAULT_OWNER_ADMIN_EMAIL,
  getConfiguredAdminEmail,
  isConfiguredAdminEmail,
  loadAuthUserByProfileId,
  optionalAuth,
  rateLimit,
  requireAdminPermission,
  requireAdminSession,
  requireAuth,
  requireCsrfProtection,
  requireRole,
  requireUserSession,
  requireVerifiedUser,
  resolveAdminPermissionsAndRole,
} from './src/middleware/auth.ts';
import type { AuthRequest, SessionUserRecord } from './src/middleware/auth.ts';
import {
  calculateTripCommission,
  DEFAULT_PLATFORM_COMMISSION_RULE,
  DRIVER_RESTRICTION_MESSAGE,
  DRIVER_VERIFICATION_MESSAGE,
  DRIVER_WARNING_MESSAGE,
} from './src/lib/commission.ts';
import type { CommissionRuleInput, CommissionType } from './src/lib/commission.ts';
import { findCityCoordinates, haversineDistanceKm } from './src/lib/indianCities.ts';
import {
  ADMIN_SESSION_COOKIE,
  clearAuthCookie,
  encryptCredentialField,
  generateRandomToken,
  hashPasswordArgon2id,
  hashSecretToken,
  setAuthCookie,
  signSessionToken,
  USER_SESSION_COOKIE,
  validatePasswordStrength,
  verifyPasswordArgon2id,
} from './src/lib/security.ts';
import {
  buildBroadcastAnnouncementEmailContent,
  buildDriverBookingAlertEmailContent,
  buildOfferRideDriverEmailContent,
  buildPasswordChangedEmailContent,
  buildPasswordResetEmailContent,
  buildRiderTripDetailsEmailContent,
  buildWelcomeUserEmailContent,
  getMailConfigStatus,
  OFFICIAL_ADMIN_EMAIL,
  OFFICIAL_MAIL_DOMAIN,
  sendTransactionalEmail,
} from './src/lib/mailer.ts';
import {
  getAadhaarProviderConfig,
  initiateAuthorizedAadhaarSession,
  sanitizeMaskedAadhaar,
  verifyAadhaarCallbackSignature,
} from './src/lib/aadhaarProvider.ts';
import {
  createPayuDigitalReceiptSvg,
  getPayuConfig,
  initiatePayuOrder,
  verifyPayuOrder,
} from './src/lib/payu.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function sendBookingLifecycleEmails(params: {
  bookingId: string;
  riderTitle: string;
  driverTitle?: string;
  paymentRef?: string;
  txnId?: string;
}) {
  try {
    if (!getMailConfigStatus().configured) return;
    const [b] = await db.select().from(bookings).where(eq(bookings.id, params.bookingId)).limit(1);
    if (!b) return;
    const [ride] = await db.select().from(rides).where(eq(rides.id, b.rideId)).limit(1);
    if (!ride) return;
    const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, ride.vehicleId)).limit(1);
    const [drv] = await db
      .select()
      .from(driverProfiles)
      .where(eq(driverProfiles.id, ride.driverProfileId))
      .limit(1);
    const [drvProf] = drv
      ? await db.select().from(profiles).where(eq(profiles.id, drv.profileId)).limit(1)
      : [undefined];
    const [pax] = await db
      .select()
      .from(passengerProfiles)
      .where(eq(passengerProfiles.id, b.passengerProfileId))
      .limit(1);
    const [paxProf] = pax
      ? await db.select().from(profiles).where(eq(profiles.id, pax.profileId)).limit(1)
      : [undefined];
    const [payRow] = await db
      .select()
      .from(payments)
      .where(eq(payments.bookingId, b.id))
      .limit(1);

    const vehicleLabel = veh
      ? `${veh.makeModel}${veh.color ? ` (${veh.color})` : ''}`
      : 'Verified Car';

    if (paxProf?.email) {
      const riderMail = buildRiderTripDetailsEmailContent({
        riderName: paxProf.fullName || 'Rider',
        statusTitle: params.riderTitle,
        bookingId: b.id,
        bookingStatus: b.bookingStatus,
        originCity: ride.originCity,
        destinationCity: ride.destinationCity,
        pickupStop: b.pickupStop || ride.originCity,
        dropoffStop: b.dropoffStop || ride.destinationCity,
        originAddress: ride.originAddress,
        destinationAddress: ride.destinationAddress,
        departureTime: ride.departureTime,
        estimatedArrivalTime: ride.estimatedArrivalTime,
        seatsBooked: b.seatsBooked,
        totalPayablePaise: b.totalPayablePaise,
        paymentRef: params.paymentRef || payRow?.paymentRef || undefined,
        txnId: params.txnId || payRow?.utrReference || undefined,
        driverName: drvProf?.fullName || 'RideMitra Driver',
        driverPhone: drvProf?.phone || undefined,
        vehicleLabel,
        vehiclePlate: veh?.registrationNumber || undefined,
        instructions: ride.instructions || undefined,
      });
      await sendTransactionalEmail({ to: paxProf.email, ...riderMail }).catch(() => {});
    }

    if (params.driverTitle && drvProf?.email) {
      const driverMail = buildDriverBookingAlertEmailContent({
        driverName: drvProf.fullName || 'Driver',
        eventTitle: params.driverTitle,
        bookingId: b.id,
        riderName: paxProf?.fullName || 'Rider',
        originCity: ride.originCity,
        destinationCity: ride.destinationCity,
        pickupStop: b.pickupStop || ride.originCity,
        dropoffStop: b.dropoffStop || ride.destinationCity,
        departureTime: ride.departureTime,
        seatsBooked: b.seatsBooked,
        driverNetPaise: b.driverNetPaise,
        adminCommissionPaise: b.adminCommissionPaise,
        remainingSeats: ride.availableSeats,
      });
      await sendTransactionalEmail({ to: drvProf.email, ...driverMail }).catch(() => {});
    }
  } catch (err) {
    console.error('Trip lifecycle email dispatch warning:', err instanceof Error ? err.message : 'Unknown error');
  }
}

async function getActiveGlobalCommissionRule(txOrDb: DbTransaction | typeof db = db): Promise<CommissionRuleInput> {
  const [def] = await txOrDb
    .select()
    .from(commissionSettings)
    .where(and(eq(commissionSettings.isDefault, true), eq(commissionSettings.isActive, true)))
    .orderBy(desc(commissionSettings.effectiveFrom))
    .limit(1);

  if (!def) {
    return { ...DEFAULT_PLATFORM_COMMISSION_RULE };
  }

  return {
    commissionType: def.commissionType as CommissionType,
    fixedAmountPaise: def.fixedAmountPaise,
    percentageBps: def.percentageBps,
    minCommissionPaise: def.minCommissionPaise,
    maxCommissionPaise: def.maxCommissionPaise,
    appliedSource: 'global_default',
    commissionSettingId: def.id,
  };
}

async function resolveRuleForRide(
  ride: {
    commissionOverrideType: string | null;
    commissionOverrideValue: number | null;
  },
  txOrDb: DbTransaction | typeof db = db
): Promise<CommissionRuleInput> {
  if (ride.commissionOverrideType && ride.commissionOverrideValue !== null) {
    return {
      commissionType: ride.commissionOverrideType as CommissionType,
      fixedAmountPaise:
        ride.commissionOverrideType === 'fixed' ? ride.commissionOverrideValue : 0,
      percentageBps:
        ride.commissionOverrideType === 'percentage' ? ride.commissionOverrideValue : 0,
      minCommissionPaise: 0,
      maxCommissionPaise: 0,
      appliedSource: 'ride_override',
      commissionSettingId: null,
    };
  }
  return getActiveGlobalCommissionRule(txOrDb);
}

/**
 * Authoritative PostgreSQL wallet & restriction calculator for a driver.
 * Enforces the 2-unpaid-completed-rides restriction and payment verification hold.
 */
async function recalculateDriverCommissionWallet(
  tx: DbTransaction,
  driverProfileId: string,
  options?: { clearManualAdminSuspension?: boolean }
) {
  const [drv] = await tx
    .select()
    .from(driverProfiles)
    .where(eq(driverProfiles.id, driverProfileId));
  if (!drv) return null;

  const comms = await tx
    .select()
    .from(tripCommissions)
    .where(eq(tripCommissions.driverProfileId, driverProfileId));

  const activeComms = comms.filter((c) => c.status !== 'reversed');
  const unpaidComms = activeComms.filter((c) =>
    ['pending', 'payment_verification', 'rejected'].includes(c.status)
  );
  const paidComms = activeComms.filter((c) => c.status === 'paid');

  const unpaidRideIds = new Set(unpaidComms.map((c) => c.rideId));
  const unpaidCompletedRidesCount = unpaidRideIds.size;
  const pendingCommissionPaise = unpaidComms.reduce((sum, c) => sum + c.adminCommissionPaise, 0);
  const paidCommissionPaise = paidComms.reduce((sum, c) => sum + c.adminCommissionPaise, 0);

  const pendingSettlements = await tx
    .select()
    .from(commissionSettlements)
    .where(
      and(
        eq(commissionSettlements.driverProfileId, driverProfileId),
        eq(commissionSettlements.status, 'payment_verification')
      )
    );

  const isManualSuspended =
    !options?.clearManualAdminSuspension &&
    drv.accountStatus === 'temporarily_restricted' &&
    drv.restrictionReason.startsWith('Admin suspended:');

  let accountStatus: 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification' = 'active';
  let restrictionReason = '';

  if (isManualSuspended) {
    accountStatus = 'temporarily_restricted';
    restrictionReason = drv.restrictionReason;
  } else if (pendingSettlements.length > 0) {
    accountStatus = 'payment_verification';
    restrictionReason = DRIVER_VERIFICATION_MESSAGE;
  } else if (unpaidCompletedRidesCount >= 2) {
    accountStatus = 'temporarily_restricted';
    restrictionReason = DRIVER_RESTRICTION_MESSAGE;
  } else if (unpaidCompletedRidesCount === 1) {
    accountStatus = 'payment_pending';
    restrictionReason = '';
  } else {
    accountStatus = 'active';
    restrictionReason = '';
  }

  const [updated] = await tx
    .update(driverProfiles)
    .set({
      accountStatus,
      unpaidCompletedRidesCount,
      pendingCommissionPaise,
      paidCommissionPaise,
      restrictionReason,
      updatedAt: new Date(),
    })
    .where(eq(driverProfiles.id, driverProfileId))
    .returning();

  return updated;
}

async function assertDriverEligibleForNewBookings(
  tx: DbTransaction,
  driverProfileId: string
): Promise<void> {
  await tx.execute(sql`SELECT id FROM driver_profiles WHERE id = ${driverProfileId} FOR UPDATE`);
  const drv = await recalculateDriverCommissionWallet(tx, driverProfileId);
  if (!drv) {
    throw new Error('DRIVER_NOT_FOUND');
  }
  if (drv.accountStatus === 'payment_verification') {
    throw new Error('DRIVER_PAYMENT_VERIFICATION_HOLD');
  }
  if (drv.accountStatus === 'temporarily_restricted' || drv.unpaidCompletedRidesCount >= 2) {
    throw new Error('DRIVER_COMMISSION_RESTRICTED');
  }
}

async function writeAuditLog(
  params: {
    userId?: string | null;
    adminUserId?: string | null;
    actorProfileId?: string | null;
    actorEmail?: string;
    actorRole?: string;
    action: string;
    entityType: string;
    entityId: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
    isDemo?: boolean;
  },
  txOrDb: DbTransaction | typeof db = db
) {
  await txOrDb.insert(auditLogs).values({
    userId: params.userId || null,
    adminUserId: params.adminUserId || null,
    actorProfileId: params.actorProfileId || null,
    actorEmail: params.actorEmail || 'system',
    actorRole: params.actorRole || 'system',
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    details: params.details || {},
    ipAddress: params.ipAddress || '',
    isDemo: Boolean(params.isDemo),
  });
}

async function getOrInitPlatformPaymentSettings() {
  const [existing] = await db.select().from(platformPaymentSettings).limit(1);
  if (existing) return existing;
  const upiId = 'ridemitra.settlements@upi';
  const accountHolderName = 'RideMitra Mobility India';
  const qrCodeDataUrl = await generatePlatformUpiQr(
    upiId,
    accountHolderName,
    undefined,
    'RideMitra Driver Commission Settlement'
  );
  const [created] = await db
    .insert(platformPaymentSettings)
    .values({
      upiId,
      accountHolderName,
      bankName: 'HDFC Bank (Hyderabad Jubilee Hills)',
      bankAccountNumber: '50200084910234',
      bankIfsc: 'HDFC0000512',
      paymentInstructions:
        'Pay your pending commission via any UPI app to the UPI ID or QR above, then submit the UTR reference and payment screenshot for admin verification.',
      qrCodeDataUrl,
    })
    .returning();
  return created;
}

export async function createExpressApp(options?: {
  includeFrontendMiddleware?: boolean;
}): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers (preserve iframe embed compatibility; no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    next();
  });

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Ensure platform settings & default commission rules are initialized lazily on API traffic
  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureSeedData();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', async (_req, res) => {
    let dbConnected = false;
    try {
      await db.execute(sql`SELECT 1`);
      dbConnected = true;
    } catch {
      dbConnected = false;
    }
    res.json({
      ok: true,
      dbConnected,
      service: 'RideMitra API',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/public', async (_req, res) => {
    try {
      const globalRule = await getActiveGlobalCommissionRule();
      const paySettings = await getOrInitPlatformPaymentSettings();
      const payuCfg = getPayuConfig();
      res.json({
        paymentModel: 'payu_pg_only',
        paymentGateway: 'payu',
        payuConfigured: payuCfg.liveConfigured,
        payuEnv: payuCfg.env,
        payuMerchantId: payuCfg.liveConfigured
          ? payuCfg.merchantId || 'PAYU_OAUTH_CLIENT'
          : 'RM_PAYU_SANDBOX',
        googleMapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
        defaultCommission: globalRule,
        platformUpiId: paySettings.upiId,
      });
    } catch (err) {
      console.error('Failed to load public config:', err);
      res.status(500).json({ error: 'Failed to load configuration' });
    }
  });

  // =========================================================================
  // SECURE EMAIL-AS-USERNAME AUTH, REGISTRATION & MANDATORY AADHAAR SYSTEM
  // =========================================================================

  function normalizeEmailAddress(raw: string): string | null {
    const cleaned = (raw || '').trim().toLowerCase();
    if (!cleaned || cleaned.length > 160) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) return null;
    return cleaned;
  }

  function normalizeIndianMobile(raw: string): string | null {
    const digits = (raw || '').replace(/[^\d]/g, '');
    if (/^[6-9]\d{9}$/.test(digits)) {
      return `+91${digits}`;
    }
    if (/^91[6-9]\d{9}$/.test(digits)) {
      return `+${digits}`;
    }
    if (/^\+[1-9]\d{8,14}$/.test((raw || '').trim())) {
      return (raw || '').trim();
    }
    return null;
  }

  const ALLOWED_GENDERS = new Set(['', 'male', 'female', 'other', 'prefer_not_to_say']);

  function validateDobAndAge(rawDob: string): { ok: boolean; error?: string; cleanDob: string } {
    const cleanDob = (rawDob || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
      return { ok: false, error: 'Please select a valid date of birth (YYYY-MM-DD).', cleanDob };
    }
    const dobDate = new Date(`${cleanDob}T00:00:00Z`);
    if (Number.isNaN(dobDate.getTime()) || dobDate.toISOString().slice(0, 10) !== cleanDob) {
      return { ok: false, error: 'Please enter a valid calendar date of birth.', cleanDob };
    }
    const now = new Date();
    let age = now.getUTCFullYear() - dobDate.getUTCFullYear();
    const m = now.getUTCMonth() - dobDate.getUTCMonth();
    if (m < 0 || (m === 0 && now.getUTCDate() < dobDate.getUTCDate())) {
      age -= 1;
    }
    if (dobDate > now || age < 18 || age > 110) {
      return {
        ok: false,
        error: 'Users must be between 18 and 110 years of age to register and verify identity.',
        cleanDob,
      };
    }
    return { ok: true, cleanDob };
  }

  function getAppOrigin(req: express.Request): string {
    const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envOrigin && /^https?:\/\//i.test(envOrigin)) return envOrigin;
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000')
      .split(',')[0]
      .trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    return `${proto}://${host}`;
  }

  function serializeSafeUser(u: typeof users.$inferSelect | SessionUserRecord) {
    return {
      id: u.id,
      email: u.email,
      mobileNumber: u.mobileNumber,
      fullName: u.fullName,
      dateOfBirth: u.dateOfBirth,
      gender: u.gender,
      address: u.address,
      state: u.state,
      city: u.city,
      pinCode: u.pinCode,
      emailVerified: u.emailVerified,
      emailVerifiedAt: u.emailVerifiedAt ? u.emailVerifiedAt.toISOString() : null,
      aadhaarStatus: u.aadhaarStatus,
      verificationMethod: u.verificationMethod,
      accountStatus: u.accountStatus,
      profileId: u.profileId,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
    };
  }

  async function createUserCookieSession(params: {
    req: express.Request;
    res: express.Response;
    user: typeof users.$inferSelect;
    rememberMe: boolean;
  }) {
    const rawSessionToken = generateRandomToken(32);
    const rawCsrfToken = generateRandomToken(24);
    const ttlMs = params.rememberMe ? 30 * 24 * 3600 * 1000 : 12 * 3600 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);

    await db.insert(userSessions).values({
      userId: params.user.id,
      sessionType: 'user',
      sessionTokenHash: hashSecretToken(rawSessionToken),
      csrfTokenHash: hashSecretToken(rawCsrfToken),
      rememberMe: params.rememberMe,
      ipAddress: params.req.ip || '',
      userAgent: String(params.req.headers['user-agent'] || '').slice(0, 250),
      expiresAt,
    });

    setAuthCookie(params.req, params.res, USER_SESSION_COOKIE, rawSessionToken, ttlMs);

    const bearerToken = params.user.profileId
      ? signSessionToken({
          uid: `usr-${params.user.id}`,
          profileId: params.user.profileId,
          email: params.user.email,
        })
      : '';

    return { csrfToken: rawCsrfToken, bearerToken, expiresAt };
  }

  async function ensureEnvAdminUserIfConfigured() {
    const targetEmail = normalizeEmailAddress(getConfiguredAdminEmail());
    if (!targetEmail) return;
    const envPass = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();

    const [existingAdm] = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.email, targetEmail))
      .limit(1);

    const [existingUsr] = await db
      .select()
      .from(users)
      .where(eq(users.email, targetEmail))
      .limit(1);

    if (envPass) {
      let matchesExistingAdm = false;
      if (existingAdm) {
        matchesExistingAdm = await verifyPasswordArgon2id(existingAdm.passwordHash, envPass);
      }
      const nextHash = matchesExistingAdm && existingAdm ? existingAdm.passwordHash : await hashPasswordArgon2id(envPass);

      if (!existingAdm) {
        await db
          .insert(adminUsers)
          .values({
            email: targetEmail,
            fullName: existingUsr?.fullName || 'Abhishek Basam',
            passwordHash: nextHash,
            role: 'super_admin',
            department: 'Executive Administration',
            isActive: true,
          })
          .onConflictDoNothing();
      } else if (!matchesExistingAdm || !existingAdm.isActive || existingAdm.role !== 'super_admin') {
        await db
          .update(adminUsers)
          .set({
            passwordHash: nextHash,
            role: 'super_admin',
            isActive: true,
            failedLoginAttempts: 0,
            lockedUntil: null,
            updatedAt: new Date(),
          })
          .where(eq(adminUsers.id, existingAdm.id));
      }

      if (existingUsr) {
        const matchesUsr = await verifyPasswordArgon2id(existingUsr.passwordHash, envPass);
        if (!matchesUsr || existingUsr.aadhaarStatus !== 'VERIFIED' || existingUsr.accountStatus !== 'active') {
          await db
            .update(users)
            .set({
              passwordHash: nextHash,
              aadhaarStatus: 'VERIFIED',
              accountStatus: 'active',
              emailVerified: true,
              emailVerifiedAt: existingUsr.emailVerifiedAt || new Date(),
              failedLoginAttempts: 0,
              lockedUntil: null,
              updatedAt: new Date(),
            })
            .where(eq(users.id, existingUsr.id));
        }
        if (existingUsr.profileId) {
          await db
            .insert(userRoles)
            .values({ profileId: existingUsr.profileId, role: 'super_admin' })
            .onConflictDoNothing();
        }
      }
      return;
    }

    // Even when ADMIN_INITIAL_PASSWORD is not injected in env, ensure owner user account syncs super_admin & adminUsers
    if (existingUsr) {
      if (existingUsr.profileId) {
        await db
          .insert(userRoles)
          .values({ profileId: existingUsr.profileId, role: 'super_admin' })
          .onConflictDoNothing();
      }
      if (!existingAdm) {
        await db
          .insert(adminUsers)
          .values({
            email: targetEmail,
            fullName: existingUsr.fullName || 'Abhishek Basam',
            passwordHash: existingUsr.passwordHash,
            role: 'super_admin',
            department: 'Executive Administration',
            isActive: true,
          })
          .onConflictDoNothing();
      }
    }
  }

  // Public system readiness status (booleans & non-secret labels only)
  app.get('/api/auth/system-status', async (_req, res) => {
    try {
      await ensureEnvAdminUserIfConfigured();
      const mail = getMailConfigStatus();
      const aadhaar = getAadhaarProviderConfig();
      const [admCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminUsers);
      res.json({
        mailConfigured: mail.configured,
        mailProvider: mail.provider,
        mailDomain: mail.domain,
        mailFrom: mail.adminEmail,
        aadhaarProviderConfigured: aadhaar.configured,
        aadhaarProviderName: aadhaar.providerName,
        adminBootstrapped: (admCountRow?.count || 0) > 0,
      });
    } catch (err) {
      console.error('Error checking auth system status:', err);
      res.status(500).json({ error: 'Unable to check system configuration.' });
    }
  });

  // Restore active cookie session on page reload + rotate/provide CSRF token
  app.get('/api/auth/session', async (req: AuthRequest, res) => {
    try {
      await optionalAuth(req, res, async () => {
        // Check cookie user session explicitly so unverified/pending-Aadhaar users also restore cleanly
        const cookieHeader = req.headers.cookie;
        if (!cookieHeader) {
          return res.json({ authenticated: false, user: null, adminUser: null });
        }
        const rawUserCookie = cookieHeader
          .split(';')
          .map((p) => p.trim())
          .find((p) => p.startsWith(`${USER_SESSION_COOKIE}=`))
          ?.slice(`${USER_SESSION_COOKIE}=`.length);

        let safeUser: ReturnType<typeof serializeSafeUser> | null = null;
        let csrfToken: string | null = null;
        let authUser: Awaited<ReturnType<typeof loadAuthUserByProfileId>> | null = null;

        if (rawUserCookie) {
          let decodedCookie = rawUserCookie;
          try {
            decodedCookie = decodeURIComponent(rawUserCookie);
          } catch {
            decodedCookie = rawUserCookie;
          }
          const [sess] = await db
            .select()
            .from(userSessions)
            .where(
              and(
                eq(userSessions.sessionTokenHash, hashSecretToken(decodedCookie)),
                eq(userSessions.sessionType, 'user'),
                sql`${userSessions.revokedAt} IS NULL`,
                sql`${userSessions.expiresAt} > now()`
              )
            )
            .limit(1);

          if (sess?.userId) {
            const [usr] = await db.select().from(users).where(eq(users.id, sess.userId)).limit(1);
            if (usr && usr.accountStatus !== 'suspended') {
              safeUser = serializeSafeUser(usr);
              const rotatedCsrf = generateRandomToken(24);
              await db
                .update(userSessions)
                .set({ csrfTokenHash: hashSecretToken(rotatedCsrf), lastSeenAt: new Date() })
                .where(eq(userSessions.id, sess.id));
              csrfToken = rotatedCsrf;
              if (usr.profileId) {
                authUser = await loadAuthUserByProfileId(usr.profileId);
              }
            }
          }
        }

        res.json({
          authenticated: Boolean(safeUser),
          user: safeUser,
          csrfToken,
          authUser,
          bearerToken:
            safeUser?.profileId && safeUser.aadhaarStatus === 'VERIFIED'
              ? signSessionToken({
                  uid: `usr-${safeUser.id}`,
                  profileId: safeUser.profileId,
                  email: safeUser.email,
                })
              : null,
        });
      });
    } catch (err) {
      console.error('Error reading session:', err);
      res.status(500).json({ error: 'Unable to check session.' });
    }
  });

  // Step 1: Register User (Argon2id + Create Account -> Redirect to Aadhaar Verification)
  app.post('/api/auth/register', rateLimit(8, 60000), async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = String(body.fullName || '').trim().slice(0, 120);
      const cleanEmail = normalizeEmailAddress(String(body.email || ''));
      const cleanMobile = normalizeIndianMobile(String(body.mobileNumber || ''));
      const password = String(body.password || '');
      const confirmPassword = String(body.confirmPassword || '');
      const gender = String(body.gender || '').trim().toLowerCase();
      const address = String(body.address || '').trim().slice(0, 300);
      const state = String(body.state || '').trim().slice(0, 80);
      const city = String(body.city || '').trim().slice(0, 80);
      const pinCode = String(body.pinCode || '').trim();
      const acceptTerms = Boolean(body.acceptTerms);
      const acceptPrivacy = Boolean(body.acceptPrivacy);

      if (fullName.length < 2) {
        return res.status(400).json({ error: 'Full Name must contain at least 2 characters.' });
      }
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid Email Address.' });
      }
      if (!cleanMobile) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (or E.164 format).' });
      }
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and Confirm Password do not match.' });
      }
      const dobCheck = validateDobAndAge(String(body.dateOfBirth || ''));
      if (!dobCheck.ok) {
        return res.status(400).json({ error: dobCheck.error });
      }
      if (!ALLOWED_GENDERS.has(gender)) {
        return res.status(400).json({ error: 'Invalid gender selection.' });
      }
      if (address.length < 5) {
        return res.status(400).json({ error: 'Please enter your complete residential address.' });
      }
      if (state.length < 2 || city.length < 2) {
        return res.status(400).json({ error: 'State and City are required.' });
      }
      if (!/^\d{6}$/.test(pinCode)) {
        return res.status(400).json({ error: 'Please enter a valid 6-digit PIN Code.' });
      }
      if (!acceptTerms || !acceptPrivacy) {
        return res.status(400).json({
          error: 'You must accept both Terms and Conditions and Privacy Policy to register.',
        });
      }

      // Check duplicate email or mobile
      const [existingEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      if (existingEmail) {
        return res.status(409).json({
          error: 'An account with this email address is already registered. Please sign in instead.',
        });
      }

      const [existingMobile] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.mobileNumber, cleanMobile))
        .limit(1);
      if (existingMobile) {
        return res.status(409).json({
          error: 'This mobile number is already registered with another account.',
        });
      }

      const passwordHash = await hashPasswordArgon2id(password);
      const encEmail = encryptCredentialField(cleanEmail);
      const now = new Date();

      const createdUser = await db.transaction(async (tx) => {
        const tempUid = `usr-${crypto.randomUUID()}`;
        const [profileRow] = await tx
          .insert(profiles)
          .values({
            uid: tempUid,
            fullName,
            email: cleanEmail,
            encryptedEmail: encEmail,
            encryptedUsername: encEmail,
            phone: cleanMobile,
            dateOfBirth: dobCheck.cleanDob,
            address,
            gender,
            city,
            state,
            mobileVerified: false,
            emailVerified: true,
            isDemo: false,
          })
          .returning();

        const isOwnerAdmin = isConfiguredAdminEmail(cleanEmail);
        const [usr] = await tx
          .insert(users)
          .values({
            email: cleanEmail,
            mobileNumber: cleanMobile,
            passwordHash,
            fullName,
            dateOfBirth: dobCheck.cleanDob,
            gender,
            address,
            state,
            city,
            pinCode,
            termsAcceptedAt: now,
            privacyAcceptedAt: now,
            emailVerified: true,
            emailVerifiedAt: now,
            aadhaarStatus: isOwnerAdmin ? 'VERIFIED' : 'NOT_STARTED',
            verificationMethod: 'aadhaar_provider',
            accountStatus: isOwnerAdmin ? 'active' : 'pending_verification',
            profileId: profileRow.id,
          })
          .returning();

        await tx
          .update(profiles)
          .set({ uid: `usr-${usr.id}` })
          .where(eq(profiles.id, profileRow.id));

        await tx
          .insert(passengerProfiles)
          .values({ profileId: profileRow.id, preferredCity: city })
          .onConflictDoNothing();

        await tx
          .insert(userRoles)
          .values({ profileId: profileRow.id, role: 'passenger' })
          .onConflictDoNothing();

        if (isOwnerAdmin) {
          await tx
            .insert(userRoles)
            .values({ profileId: profileRow.id, role: 'super_admin' })
            .onConflictDoNothing();
          await tx
            .insert(adminUsers)
            .values({
              email: cleanEmail,
              fullName,
              passwordHash,
              role: 'super_admin',
              department: 'Executive Administration',
              phone: cleanMobile,
              isActive: true,
            })
            .onConflictDoNothing();
        }

        await tx.insert(aadhaarVerifications).values({
          userId: usr.id,
          providerName: getAadhaarProviderConfig().providerName,
          providerTransactionId: `init_${crypto.randomUUID()}`,
          status: 'NOT_STARTED',
          consentAccepted: false,
        });

        await writeAuditLog(
          {
            userId: usr.id,
            actorProfileId: profileRow.id,
            actorEmail: cleanEmail,
            actorRole: 'user',
            action: 'USER_REGISTERED_PENDING_AADHAAR',
            entityType: 'users',
            entityId: usr.id,
            details: { city, state },
            ipAddress: req.ip || '',
          },
          tx
        );

        return usr;
      });

      const session = await createUserCookieSession({
        req,
        res,
        user: createdUser,
        rememberMe: false,
      });

      if (getMailConfigStatus().configured) {
        const welcome = buildWelcomeUserEmailContent({
          fullName: createdUser.fullName,
          email: cleanEmail,
          city: createdUser.city,
          state: createdUser.state,
        });
        void sendTransactionalEmail({ to: cleanEmail, ...welcome }).catch(() => {});
      }

      res.status(201).json({
        ok: true,
        email: cleanEmail,
        aadhaarStatus: createdUser.aadhaarStatus,
        redirectTo: 'aadhaar-verify',
        user: serializeSafeUser(createdUser),
        csrfToken: session.csrfToken,
        message: 'Account created! Complete mandatory Aadhaar verification to activate your account.',
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Unable to complete registration right now.' });
    }
  });

  async function safeWriteLoginAudit(params: Parameters<typeof writeAuditLog>[0]) {
    try {
      await writeAuditLog(params);
    } catch (auditErr) {
      console.warn('Login audit log warning:', auditErr instanceof Error ? auditErr.message : auditErr);
    }
  }

  async function runDbWithTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      const code = String(err?.code || '');
      const isTransient =
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === '57P01' ||
        msg.includes('connection terminated') ||
        msg.includes('econnreset') ||
        msg.includes('socket');
      if (!isTransient) throw err;
      return await fn();
    }
  }

  // Login (Email ID as username + Argon2id password + Remember Me + Mandatory Aadhaar gate + Admin/Team Staff support)
  app.post('/api/auth/login', rateLimit(20, 60000), async (req, res) => {
    try {
      const { email, password, rememberMe } = (req.body || {}) as {
        email?: string;
        password?: string;
        rememberMe?: boolean;
      };

      const cleanEmail = normalizeEmailAddress(email || '');
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (!password || typeof password !== 'string') {
        return res.status(400).json({ error: 'Please enter your password.' });
      }

      try {
        await ensureEnvAdminUserIfConfigured();
      } catch (envAdmErr) {
        console.warn('ensureEnvAdminUserIfConfigured warning:', envAdmErr instanceof Error ? envAdmErr.message : envAdmErr);
      }

      const [usr, adm] = await runDbWithTransientRetry(async () => {
        const [u] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
        const [a] = await db.select().from(adminUsers).where(eq(adminUsers.email, cleanEmail)).limit(1);
        return [u, a] as const;
      });

      if (!usr && !adm) {
        return res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          error: 'Your account is not registered. Please create a new account.',
        });
      }

      // Admin-only account (e.g., team role staff or admin without a regular user row)
      if (!usr && adm) {
        if (!adm.isActive) {
          return res.status(403).json({ error: 'This administrator account has been deactivated.' });
        }
        const okAdmin = await verifyPasswordArgon2id(adm.passwordHash, password);
        if (adm.lockedUntil && adm.lockedUntil > new Date() && !(isConfiguredAdminEmail(cleanEmail) && okAdmin)) {
          return res.status(423).json({
            error: 'Administrator account temporarily locked due to repeated failed sign-in attempts.',
          });
        }
        if (!okAdmin) {
          const nextAttempts = adm.failedLoginAttempts + 1;
          await db
            .update(adminUsers)
            .set({
              failedLoginAttempts: nextAttempts,
              lockedUntil: nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
            })
            .where(eq(adminUsers.id, adm.id));
          await safeWriteLoginAudit({
            adminUserId: adm.id,
            actorEmail: adm.email,
            actorRole: adm.role,
            action: 'ADMIN_LOGIN_FAILED',
            entityType: 'admin_users',
            entityId: adm.id,
            ipAddress: req.ip || '',
          });
          return res.status(401).json({
            error: 'Invalid email or password. Please check your credentials and try again.',
          });
        }

        await db
          .update(adminUsers)
          .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
          .where(eq(adminUsers.id, adm.id));

        const rawAdminSession = generateRandomToken(32);
        const rawAdminCsrf = generateRandomToken(24);
        const ttlMs = 8 * 3600 * 1000;
        await db.insert(userSessions).values({
          adminUserId: adm.id,
          sessionType: 'admin',
          sessionTokenHash: hashSecretToken(rawAdminSession),
          csrfTokenHash: hashSecretToken(rawAdminCsrf),
          rememberMe: false,
          ipAddress: req.ip || '',
          userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
          expiresAt: new Date(Date.now() + ttlMs),
        });
        setAuthCookie(req, res, ADMIN_SESSION_COOKIE, rawAdminSession, ttlMs);

        await safeWriteLoginAudit({
          adminUserId: adm.id,
          actorEmail: adm.email,
          actorRole: adm.role,
          action: 'ADMIN_LOGIN_SUCCESS',
          entityType: 'admin_users',
          entityId: adm.id,
          ipAddress: req.ip || '',
        });

        const { roleName, permissions } = await resolveAdminPermissionsAndRole(adm);
        return res.json({
          ok: true,
          authenticated: true,
          verified: true,
          redirectTo: 'admin',
          adminUser: {
            id: adm.id,
            email: adm.email,
            fullName: adm.fullName,
            role: adm.role,
            roleName,
            teamRoleId: adm.teamRoleId || null,
            permissions,
            department: adm.department || 'Platform Administration',
            phone: adm.phone || '',
          },
          adminCsrfToken: rawAdminCsrf,
        });
      }

      if (!usr) {
        return res.status(404).json({
          code: 'ACCOUNT_NOT_FOUND',
          error: 'Your account is not registered. Please create a new account.',
        });
      }

      const isOwnerLogin = isConfiguredAdminEmail(cleanEmail);
      const validPassword = await verifyPasswordArgon2id(usr.passwordHash, password);

      if (usr.lockedUntil && usr.lockedUntil > new Date() && !(isOwnerLogin && validPassword)) {
        const minsLeft = Math.max(1, Math.ceil((usr.lockedUntil.getTime() - Date.now()) / 60000));
        return res.status(423).json({
          error: `Too many failed login attempts. Try again in ${minsLeft} minute(s) or reset your password.`,
        });
      }

      if (usr.accountStatus === 'suspended' && !isOwnerLogin) {
        return res.status(403).json({
          code: 'ACCOUNT_SUSPENDED',
          error: 'This account has been suspended. Please contact support.',
        });
      }

      if (!validPassword) {
        // Fallback: if an active admin account shares this email and the password matches adminUsers.passwordHash, allow admin session sign-in
        if (
          adm &&
          adm.isActive &&
          ((!adm.lockedUntil || adm.lockedUntil <= new Date()) || isOwnerLogin)
        ) {
          const validAdmPwd = await verifyPasswordArgon2id(adm.passwordHash, password);
          if (validAdmPwd) {
            await db
              .update(adminUsers)
              .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
              .where(eq(adminUsers.id, adm.id));
            if (isOwnerLogin) {
              await db
                .update(users)
                .set({
                  passwordHash: adm.passwordHash,
                  aadhaarStatus: 'VERIFIED',
                  accountStatus: 'active',
                  emailVerified: true,
                  failedLoginAttempts: 0,
                  lockedUntil: null,
                  updatedAt: new Date(),
                })
                .where(eq(users.id, usr.id));
            }
            const rawAdminSession = generateRandomToken(32);
            const rawAdminCsrf = generateRandomToken(24);
            const ttlMs = 8 * 3600 * 1000;
            await db.insert(userSessions).values({
              adminUserId: adm.id,
              sessionType: 'admin',
              sessionTokenHash: hashSecretToken(rawAdminSession),
              csrfTokenHash: hashSecretToken(rawAdminCsrf),
              rememberMe: false,
              ipAddress: req.ip || '',
              userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
              expiresAt: new Date(Date.now() + ttlMs),
            });
            setAuthCookie(req, res, ADMIN_SESSION_COOKIE, rawAdminSession, ttlMs);
            const { roleName, permissions } = await resolveAdminPermissionsAndRole(adm);
            await safeWriteLoginAudit({
              adminUserId: adm.id,
              actorEmail: adm.email,
              actorRole: adm.role,
              action: 'ADMIN_LOGIN_SUCCESS',
              entityType: 'admin_users',
              entityId: adm.id,
              ipAddress: req.ip || '',
            });
            return res.json({
              ok: true,
              authenticated: true,
              verified: true,
              redirectTo: 'admin',
              adminUser: {
                id: adm.id,
                email: adm.email,
                fullName: adm.fullName,
                role: adm.role,
                roleName,
                teamRoleId: adm.teamRoleId || null,
                permissions,
                department: adm.department || 'Platform Administration',
                phone: adm.phone || '',
              },
              adminCsrfToken: rawAdminCsrf,
            });
          }
        }

        const nextAttempts = usr.failedLoginAttempts + 1;
        const shouldLock = nextAttempts >= 5;
        await db
          .update(users)
          .set({
            failedLoginAttempts: nextAttempts,
            lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
          })
          .where(eq(users.id, usr.id));

        await safeWriteLoginAudit({
          userId: usr.id,
          actorEmail: cleanEmail,
          actorRole: 'user',
          action: shouldLock ? 'USER_LOGIN_LOCKED' : 'USER_LOGIN_FAILED',
          entityType: 'users',
          entityId: usr.id,
          ipAddress: req.ip || '',
        });

        return res.status(401).json({
          error: shouldLock
            ? 'Too many incorrect password attempts. Your account is temporarily locked for 15 minutes.'
            : 'Invalid email or password. Please check your credentials and try again.',
        });
      }

      // Reset failed attempt counter (and ensure configured owner email stays verified/active + super_admin)
      const [updatedUser] = await runDbWithTransientRetry(() =>
        db
          .update(users)
          .set({
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: new Date(),
            ...(isOwnerLogin
              ? {
                  aadhaarStatus: 'VERIFIED',
                  accountStatus: 'active',
                  emailVerified: true,
                  emailVerifiedAt: usr.emailVerifiedAt || new Date(),
                }
              : {}),
          })
          .where(eq(users.id, usr.id))
          .returning()
      );

      if (isOwnerLogin && updatedUser.profileId) {
        try {
          await db
            .insert(userRoles)
            .values({ profileId: updatedUser.profileId, role: 'super_admin' })
            .onConflictDoNothing();
        } catch (roleSyncErr) {
          console.warn('Owner role sync warning:', roleSyncErr instanceof Error ? roleSyncErr.message : roleSyncErr);
        }
      }

      const session = await createUserCookieSession({
        req,
        res,
        user: updatedUser,
        rememberMe: Boolean(rememberMe),
      });

      const verified = updatedUser.aadhaarStatus === 'VERIFIED';
      let authUser: Awaited<ReturnType<typeof loadAuthUserByProfileId>> = null;
      if (verified && updatedUser.profileId) {
        try {
          authUser = await loadAuthUserByProfileId(updatedUser.profileId);
        } catch (profileErr) {
          console.warn('Login profile load warning:', profileErr instanceof Error ? profileErr.message : profileErr);
        }
      }

      // If this user has an active adminUsers account (or is the configured owner email), issue admin session cookie
      let signedInAdmin: {
        id: string;
        email: string;
        fullName: string;
        role: string;
        roleName: string;
        teamRoleId: string | null;
        permissions: string[];
        department: string;
        phone: string;
      } | null = null;
      let adminCsrfToken: string | null = null;

      let effectiveAdm = adm;
      if (!effectiveAdm && isOwnerLogin) {
        try {
          const [createdAdm] = await db
            .insert(adminUsers)
            .values({
              email: cleanEmail,
              fullName: updatedUser.fullName || 'Abhishek Basam',
              passwordHash: updatedUser.passwordHash,
              role: 'super_admin',
              department: 'Executive Administration',
              phone: updatedUser.mobileNumber || '',
              isActive: true,
            })
            .onConflictDoNothing()
            .returning();
          effectiveAdm = createdAdm || (await db.select().from(adminUsers).where(eq(adminUsers.email, cleanEmail)).limit(1))[0];
        } catch (admCreateErr) {
          console.warn('Owner adminUsers auto-provision warning:', admCreateErr instanceof Error ? admCreateErr.message : admCreateErr);
        }
      }

      if (
        effectiveAdm &&
        (isOwnerLogin || (effectiveAdm.isActive && (!effectiveAdm.lockedUntil || effectiveAdm.lockedUntil <= new Date())))
      ) {
        const matchesAdminPwd = isOwnerLogin
          ? true
          : await verifyPasswordArgon2id(effectiveAdm.passwordHash, password);
        if (matchesAdminPwd) {
          try {
            await db
              .update(adminUsers)
              .set({
                failedLoginAttempts: 0,
                lockedUntil: null,
                lastLoginAt: new Date(),
                ...(isOwnerLogin
                  ? {
                      role: 'super_admin',
                      isActive: true,
                      passwordHash: updatedUser.passwordHash,
                    }
                  : {}),
              })
              .where(eq(adminUsers.id, effectiveAdm.id));
            const rawAdminSession = generateRandomToken(32);
            const rawAdminCsrf = generateRandomToken(24);
            const admTtlMs = 8 * 3600 * 1000;
            await db.insert(userSessions).values({
              adminUserId: effectiveAdm.id,
              sessionType: 'admin',
              sessionTokenHash: hashSecretToken(rawAdminSession),
              csrfTokenHash: hashSecretToken(rawAdminCsrf),
              rememberMe: false,
              ipAddress: req.ip || '',
              userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
              expiresAt: new Date(Date.now() + admTtlMs),
            });
            setAuthCookie(req, res, ADMIN_SESSION_COOKIE, rawAdminSession, admTtlMs);
            const { roleName, permissions } = await resolveAdminPermissionsAndRole(
              isOwnerLogin ? { ...effectiveAdm, role: 'super_admin', isActive: true } : effectiveAdm
            );
            signedInAdmin = {
              id: effectiveAdm.id,
              email: effectiveAdm.email,
              fullName: effectiveAdm.fullName,
              role: isOwnerLogin ? 'super_admin' : effectiveAdm.role,
              roleName,
              teamRoleId: effectiveAdm.teamRoleId || null,
              permissions,
              department: effectiveAdm.department || 'Platform Administration',
              phone: effectiveAdm.phone || '',
            };
            adminCsrfToken = rawAdminCsrf;
          } catch (admSessErr) {
            console.warn('Dual admin session warning:', admSessErr instanceof Error ? admSessErr.message : admSessErr);
          }
        }
      }

      await safeWriteLoginAudit({
        userId: updatedUser.id,
        actorProfileId: updatedUser.profileId,
        actorEmail: updatedUser.email,
        actorRole: signedInAdmin ? signedInAdmin.role : 'user',
        action: verified ? 'USER_LOGIN_SUCCESS' : 'USER_LOGIN_AADHAAR_PENDING',
        entityType: 'users',
        entityId: updatedUser.id,
        details: { aadhaarStatus: updatedUser.aadhaarStatus, adminSessionIssued: Boolean(signedInAdmin) },
        ipAddress: req.ip || '',
      });

      res.json({
        ok: true,
        authenticated: true,
        verified,
        aadhaarStatus: updatedUser.aadhaarStatus,
        redirectTo: signedInAdmin ? 'admin' : verified ? 'dashboard' : 'aadhaar-verify',
        user: serializeSafeUser(updatedUser),
        csrfToken: session.csrfToken,
        token: verified ? session.bearerToken : null,
        authUser,
        adminUser: signedInAdmin,
        adminCsrfToken,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  app.post('/api/auth/logout', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const cookies = (req.headers.cookie || '')
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${USER_SESSION_COOKIE}=`));
      if (cookies) {
        const raw = decodeURIComponent(cookies.slice(`${USER_SESSION_COOKIE}=`.length));
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.sessionTokenHash, hashSecretToken(raw)));
      }
      clearAuthCookie(req, res, USER_SESSION_COOKIE);
      res.json({ ok: true });
    } catch {
      clearAuthCookie(req, res, USER_SESSION_COOKIE);
      res.json({ ok: true });
    }
  });

  // Forgot Password & Single-Use Reset Token
  app.post('/api/auth/forgot-password', rateLimit(5, 60000), async (req, res) => {
    try {
      const cleanEmail = normalizeEmailAddress(String((req.body || {}).email || ''));
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const mailStatus = getMailConfigStatus();
      if (!mailStatus.configured) {
        return res.status(503).json({
          mailConfigured: false,
          error:
            'Transactional email delivery is not configured yet. Set SMTP_HOST, SMTP_USER, SMTP_PASS (or RESEND_API_KEY) in Secrets.',
        });
      }

      const [usr] = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (usr && usr.accountStatus !== 'suspended') {
        const rawToken = generateRandomToken(32);
        const expiryMinutes = 30;
        const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

        await db.insert(passwordResetTokens).values({
          userId: usr.id,
          tokenHash: hashSecretToken(rawToken),
          expiresAt,
          requestedIp: req.ip || '',
        });

        const resetUrl = `${getAppOrigin(req)}/?reset_token=${encodeURIComponent(rawToken)}`;
        const content = buildPasswordResetEmailContent({
          fullName: usr.fullName,
          resetUrl,
          expiryMinutes,
        });
        await sendTransactionalEmail({ to: usr.email, ...content });

        await writeAuditLog({
          userId: usr.id,
          actorEmail: usr.email,
          actorRole: 'user',
          action: 'PASSWORD_RESET_REQUESTED',
          entityType: 'users',
          entityId: usr.id,
          ipAddress: req.ip || '',
        });
      }

      // Always return non-enumerating success response for security
      res.json({
        ok: true,
        message:
          'If an account exists for that email address, a secure time-limited password reset link has been sent.',
      });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'Unable to process password reset request.' });
    }
  });

  app.post('/api/auth/reset-password', rateLimit(10, 60000), async (req, res) => {
    try {
      const { token, newPassword, confirmPassword } = (req.body || {}) as {
        token?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      const rawToken = (token || '').trim();
      if (!rawToken) {
        return res.status(400).json({ error: 'Password reset token is required.' });
      }
      const pwdCheck = validatePasswordStrength(newPassword || '');
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New password and confirmation do not match.' });
      }

      const tokenHash = hashSecretToken(rawToken);
      const [resetRow] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);

      if (!resetRow || resetRow.usedAt || resetRow.expiresAt < new Date()) {
        return res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
      }

      const newHash = await hashPasswordArgon2id(newPassword!);
      const updatedUser = await db.transaction(async (tx) => {
        const now = new Date();
        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(eq(passwordResetTokens.id, resetRow.id));

        const [usr] = await tx
          .update(users)
          .set({
            passwordHash: newHash,
            failedLoginAttempts: 0,
            lockedUntil: null,
            updatedAt: now,
          })
          .where(eq(users.id, resetRow.userId))
          .returning();

        // Revoke all existing sessions for security
        await tx
          .update(userSessions)
          .set({ revokedAt: now })
          .where(eq(userSessions.userId, usr.id));

        await writeAuditLog(
          {
            userId: usr.id,
            actorEmail: usr.email,
            actorRole: 'user',
            action: 'PASSWORD_RESET_COMPLETED',
            entityType: 'users',
            entityId: usr.id,
            ipAddress: req.ip || '',
          },
          tx
        );

        return usr;
      });

      // Notify user by email
      if (getMailConfigStatus().configured) {
        const notice = buildPasswordChangedEmailContent({
          fullName: updatedUser.fullName,
          timestampIso: new Date().toISOString(),
        });
        await sendTransactionalEmail({ to: updatedUser.email, ...notice }).catch(() => {});
      }

      res.json({ ok: true, message: 'Password updated successfully. You may now sign in with your new password.' });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Failed to reset password.' });
    }
  });

  // =========================================================================
  // STEP 3: MANDATORY AADHAAR VERIFICATION (UIDAI PROVIDER + ALTERNATIVE KYC)
  // =========================================================================

  app.get('/api/aadhaar/status', requireUserSession, async (req: AuthRequest, res) => {
    try {
      const usr = req.sessionUser!;
      const providerCfg = getAadhaarProviderConfig();
      const [latest] = await db
        .select()
        .from(aadhaarVerifications)
        .where(eq(aadhaarVerifications.userId, usr.id))
        .orderBy(desc(aadhaarVerifications.createdAt))
        .limit(1);

      res.json({
        fullName: usr.fullName,
        email: usr.email,
        aadhaarStatus: usr.aadhaarStatus,
        verificationMethod: usr.verificationMethod,
        providerConfigured: providerCfg.configured,
        providerName: providerCfg.providerName,
        verificationRecord: latest
          ? {
              id: latest.id,
              providerName: latest.providerName,
              providerTransactionId: latest.providerTransactionId,
              verificationMethod: latest.verificationMethod,
              status: latest.status,
              consentAccepted: latest.consentAccepted,
              consentTimestamp: latest.consentTimestamp,
              maskedAadhaar: latest.maskedAadhaar,
              alternativeIdType: latest.alternativeIdType,
              alternativeIdLast4: latest.alternativeIdLast4,
              failureReason: latest.failureReason,
              verifiedAt: latest.verifiedAt,
              updatedAt: latest.updatedAt,
            }
          : null,
      });
    } catch (err) {
      console.error('Error loading Aadhaar verification status:', err);
      res.status(500).json({ error: 'Unable to load Aadhaar verification status.' });
    }
  });

  app.post(
    '/api/aadhaar/initiate',
    requireUserSession,
    requireCsrfProtection,
    rateLimit(6, 60000),
    async (req: AuthRequest, res) => {
      try {
        const usr = req.sessionUser!;

        const { consentAccepted } = (req.body || {}) as { consentAccepted?: boolean };
        if (!consentAccepted) {
          return res.status(400).json({
            error: 'Explicit user consent is legally required before starting Aadhaar verification.',
          });
        }

        const transactionId = `rm_aad_${crypto.randomUUID()}`;
        const origin = getAppOrigin(req);
        const sessionRes = await initiateAuthorizedAadhaarSession({
          transactionId,
          userId: usr.id,
          fullName: usr.fullName,
          callbackUrl: `${origin}/api/aadhaar/callback`,
          redirectUrl: `${origin}/api/aadhaar/redirect-callback?tx=${encodeURIComponent(transactionId)}`,
        });

        if (!sessionRes.ok) {
          return res.status(sessionRes.notConfigured ? 503 : 502).json({
            code: sessionRes.notConfigured ? 'AADHAAR_PROVIDER_NOT_CONFIGURED' : 'AADHAAR_PROVIDER_ERROR',
            providerConfigured: !sessionRes.notConfigured,
            error: sessionRes.error,
          });
        }

        const now = new Date();
        await db.transaction(async (tx) => {
          await tx.insert(aadhaarVerifications).values({
            userId: usr.id,
            providerName: sessionRes.providerName,
            providerTransactionId: transactionId,
            providerReferenceId: sessionRes.providerReferenceId || transactionId,
            verificationMethod: 'aadhaar_provider',
            status: 'PENDING',
            consentAccepted: true,
            consentTimestamp: now,
            expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
          });

          await tx
            .update(users)
            .set({
              aadhaarStatus: 'PENDING',
              verificationMethod: 'aadhaar_provider',
              updatedAt: now,
            })
            .where(eq(users.id, usr.id));

          await writeAuditLog(
            {
              userId: usr.id,
              actorEmail: usr.email,
              actorRole: 'user',
              action: 'AADHAAR_VERIFICATION_INITIATED',
              entityType: 'aadhaar_verifications',
              entityId: transactionId,
              details: { providerName: sessionRes.providerName },
              ipAddress: req.ip || '',
            },
            tx
          );
        });

        res.json({
          ok: true,
          transactionId,
          status: 'PENDING',
          redirectUrl: sessionRes.redirectUrl,
        });
      } catch (err) {
        console.error('Aadhaar initiate error:', err);
        res.status(500).json({ error: 'Unable to initiate Aadhaar verification.' });
      }
    }
  );

  // Server-to-server callback from authorized UIDAI-compliant provider
  app.post('/api/aadhaar/callback', async (req, res) => {
    try {
      const rawBody =
        (req as express.Request & { rawBody?: string }).rawBody ||
        JSON.stringify(req.body || {});
      const signatureHeader = String(
        req.headers['x-aadhaar-signature'] ||
          req.headers['x-webhook-signature'] ||
          req.headers['x-signature'] ||
          ''
      );
      const timestampHeader = String(req.headers['x-webhook-timestamp'] || '');

      const sigCheck = verifyAadhaarCallbackSignature({
        rawBody,
        signatureHeader,
        timestampHeader: timestampHeader || undefined,
      });

      if (!sigCheck.ok) {
        return res.status(401).json({ error: sigCheck.reason || 'Invalid callback signature.' });
      }

      const payload = (req.body || {}) as {
        transactionId?: string;
        providerReferenceId?: string;
        status?: string;
        maskedAadhaar?: string;
        last4?: string;
        failureReason?: string;
      };

      const txId = (payload.transactionId || '').trim();
      const rawStatus = (payload.status || '').trim().toUpperCase();
      const allowedStatuses = new Set(['PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED']);
      if (!txId || !allowedStatuses.has(rawStatus)) {
        return res.status(400).json({ error: 'Invalid Aadhaar callback payload.' });
      }

      const [record] = await db
        .select()
        .from(aadhaarVerifications)
        .where(eq(aadhaarVerifications.providerTransactionId, txId))
        .limit(1);

      if (!record) {
        return res.status(404).json({ error: 'Verification transaction not found.' });
      }

      const safeMasked = sanitizeMaskedAadhaar(payload.maskedAadhaar || payload.last4 || '');
      const now = new Date();

      await db.transaction(async (tx) => {
        await tx
          .update(aadhaarVerifications)
          .set({
            status: rawStatus,
            providerReferenceId: (payload.providerReferenceId || record.providerReferenceId).slice(0, 120),
            maskedAadhaar: safeMasked || record.maskedAadhaar,
            failureReason:
              rawStatus === 'VERIFIED' ? '' : String(payload.failureReason || '').slice(0, 240),
            verifiedAt: rawStatus === 'VERIFIED' ? now : record.verifiedAt,
            updatedAt: now,
          })
          .where(eq(aadhaarVerifications.id, record.id));

        await tx
          .update(users)
          .set({
            aadhaarStatus: rawStatus,
            accountStatus: rawStatus === 'VERIFIED' ? 'active' : 'pending_verification',
            updatedAt: now,
          })
          .where(eq(users.id, record.userId));

        await writeAuditLog(
          {
            userId: record.userId,
            actorEmail: 'aadhaar-provider-webhook',
            actorRole: 'system',
            action: `AADHAAR_CALLBACK_${rawStatus}`,
            entityType: 'aadhaar_verifications',
            entityId: record.id,
            details: { transactionId: txId, status: rawStatus },
            ipAddress: req.ip || '',
          },
          tx
        );
      });

      res.json({ ok: true, status: rawStatus });
    } catch (err) {
      console.error('Aadhaar webhook callback error:', err);
      res.status(500).json({ error: 'Callback processing failed.' });
    }
  });

  app.get('/api/aadhaar/redirect-callback', (req, res) => {
    const tx = encodeURIComponent(String(req.query.tx || ''));
    res.redirect(`/?page=aadhaar-verify&tx=${tx}`);
  });

  // Alternative KYC submission when Aadhaar verification is unavailable or legally inappropriate
  app.post(
    '/api/aadhaar/alternative',
    requireUserSession,
    requireCsrfProtection,
    rateLimit(5, 60000),
    async (req: AuthRequest, res) => {
      try {
        const usr = req.sessionUser!;

        const { consentAccepted, idType, idLast4, reason } = (req.body || {}) as {
          consentAccepted?: boolean;
          idType?: string;
          idLast4?: string;
          reason?: string;
        };

        if (!consentAccepted) {
          return res.status(400).json({ error: 'Explicit verification consent is required.' });
        }
        const allowedAltTypes = new Set(['driving_licence', 'passport', 'voter_id', 'pan_card']);
        const cleanType = (idType || '').trim().toLowerCase();
        if (!allowedAltTypes.has(cleanType)) {
          return res.status(400).json({ error: 'Please select a valid alternative government ID type.' });
        }
        const cleanLast4 = (idLast4 || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{4}$/.test(cleanLast4)) {
          return res.status(400).json({
            error: 'Enter only the last 4 alphanumeric characters of your alternative ID (never the full ID number).',
          });
        }
        const cleanReason = (reason || '').trim().slice(0, 240);
        if (cleanReason.length < 5) {
          return res.status(400).json({ error: 'Please briefly state why you are requesting alternative verification.' });
        }

        const now = new Date();
        const txId = `alt_kyc_${crypto.randomUUID()}`;
        await db.transaction(async (tx) => {
          await tx.insert(aadhaarVerifications).values({
            userId: usr.id,
            providerName: 'Compliance Alternative KYC',
            providerTransactionId: txId,
            verificationMethod: 'alternative_kyc',
            status: 'PENDING',
            consentAccepted: true,
            consentTimestamp: now,
            alternativeIdType: cleanType,
            alternativeIdLast4: cleanLast4,
            alternativeReason: cleanReason,
          });

          await tx
            .update(users)
            .set({
              aadhaarStatus: 'PENDING',
              verificationMethod: 'alternative_kyc',
              updatedAt: now,
            })
            .where(eq(users.id, usr.id));

          await writeAuditLog(
            {
              userId: usr.id,
              actorEmail: usr.email,
              actorRole: 'user',
              action: 'ALTERNATIVE_KYC_SUBMITTED',
              entityType: 'aadhaar_verifications',
              entityId: txId,
              details: { idType: cleanType },
              ipAddress: req.ip || '',
            },
            tx
          );
        });

        res.status(201).json({
          ok: true,
          status: 'PENDING',
          message:
            'Alternative verification request submitted. An administrator will review and approve your verification status.',
        });
      } catch (err) {
        console.error('Alternative KYC error:', err);
        res.status(500).json({ error: 'Unable to submit alternative verification request.' });
      }
    }
  );

  // =========================================================================
  // PROTECTED USER DASHBOARD (REQUIRES AUTH + EMAIL VERIFIED + AADHAAR VERIFIED)
  // =========================================================================

  app.get('/api/user/dashboard', ...requireVerifiedUser, async (req: AuthRequest, res) => {
    try {
      const usr = req.sessionUser!;
      const [latestAadhaar] = await db
        .select()
        .from(aadhaarVerifications)
        .where(eq(aadhaarVerifications.userId, usr.id))
        .orderBy(desc(aadhaarVerifications.createdAt))
        .limit(1);

      const activeSessions = await db
        .select({ id: userSessions.id })
        .from(userSessions)
        .where(
          and(
            eq(userSessions.userId, usr.id),
            sql`${userSessions.revokedAt} IS NULL`,
            sql`${userSessions.expiresAt} > now()`
          )
        );

      res.json({
        user: serializeSafeUser(usr),
        verificationSummary: latestAadhaar
          ? {
              status: latestAadhaar.status,
              method: latestAadhaar.verificationMethod,
              providerName: latestAadhaar.providerName,
              maskedAadhaar: latestAadhaar.maskedAadhaar,
              alternativeIdType: latestAadhaar.alternativeIdType,
              verifiedAt: latestAadhaar.verifiedAt,
            }
          : null,
        activeSessionsCount: activeSessions.length,
      });
    } catch (err) {
      console.error('User dashboard load error:', err);
      res.status(500).json({ error: 'Unable to load dashboard.' });
    }
  });

  app.patch(
    '/api/user/profile',
    ...requireVerifiedUser,
    requireCsrfProtection,
    rateLimit(20, 60000),
    async (req: AuthRequest, res) => {
      try {
        const usr = req.sessionUser!;
        const body = (req.body || {}) as Record<string, unknown>;
        const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };

        if (typeof body.fullName === 'string') {
          const cleanName = body.fullName.trim().slice(0, 120);
          if (cleanName.length < 2) {
            return res.status(400).json({ error: 'Full Name must be at least 2 characters.' });
          }
          updates.fullName = cleanName;
        }
        if (typeof body.mobileNumber === 'string') {
          const cleanMobile = normalizeIndianMobile(body.mobileNumber);
          if (!cleanMobile) {
            return res.status(400).json({ error: 'Please enter a valid mobile number.' });
          }
          if (cleanMobile !== usr.mobileNumber) {
            const [dup] = await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.mobileNumber, cleanMobile))
              .limit(1);
            if (dup) {
              return res.status(409).json({ error: 'That mobile number is already registered.' });
            }
          }
          updates.mobileNumber = cleanMobile;
        }
        if (typeof body.dateOfBirth === 'string') {
          const dob = validateDobAndAge(body.dateOfBirth);
          if (!dob.ok) return res.status(400).json({ error: dob.error });
          updates.dateOfBirth = dob.cleanDob;
        }
        if (typeof body.gender === 'string') {
          const g = body.gender.trim().toLowerCase();
          if (!ALLOWED_GENDERS.has(g)) return res.status(400).json({ error: 'Invalid gender value.' });
          updates.gender = g;
        }
        if (typeof body.address === 'string') {
          const addr = body.address.trim().slice(0, 300);
          if (addr.length < 5) return res.status(400).json({ error: 'Address must be at least 5 characters.' });
          updates.address = addr;
        }
        if (typeof body.state === 'string') {
          const st = body.state.trim().slice(0, 80);
          if (st.length < 2) return res.status(400).json({ error: 'State is required.' });
          updates.state = st;
        }
        if (typeof body.city === 'string') {
          const ct = body.city.trim().slice(0, 80);
          if (ct.length < 2) return res.status(400).json({ error: 'City is required.' });
          updates.city = ct;
        }
        if (typeof body.pinCode === 'string') {
          const pin = body.pinCode.trim();
          if (!/^\d{6}$/.test(pin)) return res.status(400).json({ error: 'PIN Code must be 6 digits.' });
          updates.pinCode = pin;
        }

        const updatedUser = await db.transaction(async (tx) => {
          const [u] = await tx
            .update(users)
            .set(updates)
            .where(eq(users.id, usr.id))
            .returning();

          if (u.profileId) {
            await tx
              .update(profiles)
              .set({
                fullName: u.fullName,
                phone: u.mobileNumber,
                dateOfBirth: u.dateOfBirth,
                gender: u.gender,
                address: u.address,
                state: u.state,
                city: u.city,
                updatedAt: new Date(),
              })
              .where(eq(profiles.id, u.profileId));
          }

          await writeAuditLog(
            {
              userId: u.id,
              actorProfileId: u.profileId,
              actorEmail: u.email,
              actorRole: 'user',
              action: 'USER_PROFILE_UPDATED',
              entityType: 'users',
              entityId: u.id,
              ipAddress: req.ip || '',
            },
            tx
          );

          return u;
        });

        res.json({ ok: true, user: serializeSafeUser(updatedUser) });
      } catch (err) {
        console.error('User profile update error:', err);
        res.status(500).json({ error: 'Failed to update profile.' });
      }
    }
  );

  app.post(
    '/api/user/change-password',
    ...requireVerifiedUser,
    requireCsrfProtection,
    rateLimit(6, 60000),
    async (req: AuthRequest, res) => {
      try {
        const usr = req.sessionUser!;
        const { currentPassword, newPassword, confirmPassword } = (req.body || {}) as {
          currentPassword?: string;
          newPassword?: string;
          confirmPassword?: string;
        };

        if (!currentPassword) {
          return res.status(400).json({ error: 'Current password is required.' });
        }
        const pwdCheck = validatePasswordStrength(newPassword || '');
        if (!pwdCheck.ok) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        if (newPassword !== confirmPassword) {
          return res.status(400).json({ error: 'New password and confirmation do not match.' });
        }
        if (currentPassword === newPassword) {
          return res.status(400).json({ error: 'New password must be different from your current password.' });
        }

        const [fullUser] = await db.select().from(users).where(eq(users.id, usr.id)).limit(1);
        if (!fullUser || !(await verifyPasswordArgon2id(fullUser.passwordHash, currentPassword))) {
          return res.status(401).json({ error: 'Current password is incorrect.' });
        }

        const newHash = await hashPasswordArgon2id(newPassword!);
        await db.transaction(async (tx) => {
          const now = new Date();
          await tx
            .update(users)
            .set({ passwordHash: newHash, updatedAt: now })
            .where(eq(users.id, fullUser.id));

          // Revoke other active sessions while keeping the current session alive
          if (req.sessionRecord?.id) {
            await tx
              .update(userSessions)
              .set({ revokedAt: now })
              .where(
                and(
                  eq(userSessions.userId, fullUser.id),
                  sql`${userSessions.id} <> ${req.sessionRecord.id}`
                )
              );
          }

          await writeAuditLog(
            {
              userId: fullUser.id,
              actorEmail: fullUser.email,
              actorRole: 'user',
              action: 'USER_PASSWORD_CHANGED',
              entityType: 'users',
              entityId: fullUser.id,
              ipAddress: req.ip || '',
            },
            tx
          );
        });

        if (getMailConfigStatus().configured) {
          const notice = buildPasswordChangedEmailContent({
            fullName: fullUser.fullName,
            timestampIso: new Date().toISOString(),
          });
          await sendTransactionalEmail({ to: fullUser.email, ...notice }).catch(() => {});
        }

        res.json({ ok: true, message: 'Password updated successfully.' });
      } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ error: 'Failed to change password.' });
      }
    }
  );

  // =========================================================================
  // SEPARATE ADMINISTRATOR AUTHENTICATION & COMPLIANCE DASHBOARD APIs
  // =========================================================================

  app.get('/api/admin/auth/status', async (req: AuthRequest, res) => {
    try {
      await ensureEnvAdminUserIfConfigured();
      const [admCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminUsers);
      const bootstrapped = (admCountRow?.count || 0) > 0;

      // Check existing admin cookie session
      const cookies = (req.headers.cookie || '')
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${ADMIN_SESSION_COOKIE}=`));

      let activeAdmin: {
        id: string;
        email: string;
        fullName: string;
        role: string;
        roleName: string;
        teamRoleId: string | null;
        permissions: string[];
        department: string;
        phone: string;
      } | null = null;
      let csrfToken: string | null = null;

      if (cookies) {
        const raw = decodeURIComponent(cookies.slice(`${ADMIN_SESSION_COOKIE}=`.length));
        const [sess] = await db
          .select()
          .from(userSessions)
          .where(
            and(
              eq(userSessions.sessionTokenHash, hashSecretToken(raw)),
              eq(userSessions.sessionType, 'admin'),
              sql`${userSessions.revokedAt} IS NULL`,
              sql`${userSessions.expiresAt} > now()`
            )
          )
          .limit(1);
        if (sess?.adminUserId) {
          const [adm] = await db
            .select()
            .from(adminUsers)
            .where(eq(adminUsers.id, sess.adminUserId))
            .limit(1);
          if (adm && adm.isActive) {
            const { roleName, permissions } = await resolveAdminPermissionsAndRole(adm);
            activeAdmin = {
              id: adm.id,
              email: adm.email,
              fullName: adm.fullName,
              role: adm.role,
              roleName,
              teamRoleId: adm.teamRoleId || null,
              permissions,
              department: adm.department || 'Platform Administration',
              phone: adm.phone || '',
            };
            const rotatedCsrf = generateRandomToken(24);
            await db
              .update(userSessions)
              .set({ csrfTokenHash: hashSecretToken(rotatedCsrf), lastSeenAt: new Date() })
              .where(eq(userSessions.id, sess.id));
            csrfToken = rotatedCsrf;
          }
        }
      }

      res.json({
        bootstrapped,
        authenticated: Boolean(activeAdmin),
        adminUser: activeAdmin,
        csrfToken,
      });
    } catch (err) {
      console.error('Admin auth status error:', err);
      res.status(500).json({ error: 'Unable to check administrator auth status.' });
    }
  });

  // One-time first-run Admin account claim when no admin exists and ADMIN_INITIAL_PASSWORD is unset
  app.post('/api/admin/auth/bootstrap', rateLimit(5, 60000), async (req, res) => {
    try {
      await ensureEnvAdminUserIfConfigured();
      if ((process.env.ADMIN_INITIAL_PASSWORD || '').trim()) {
        return res.status(403).json({
          error: 'Administrator credentials are already configured via environment secrets.',
        });
      }

      const { email, fullName, password, confirmPassword } = (req.body || {}) as {
        email?: string;
        fullName?: string;
        password?: string;
        confirmPassword?: string;
      };
      const cleanEmail = normalizeEmailAddress(email || '');
      const cleanName = (fullName || '').trim().slice(0, 120);
      if (!cleanEmail || cleanName.length < 2) {
        return res.status(400).json({ error: 'Valid administrator email and full name are required.' });
      }
      const pwdCheck = validatePasswordStrength(password || '');
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and confirmation do not match.' });
      }

      const passwordHash = await hashPasswordArgon2id(password!);
      const created = await db.transaction(async (tx) => {
        await tx.execute(sql`LOCK TABLE admin_users IN EXCLUSIVE MODE`);
        const [cnt] = await tx.select({ count: sql<number>`count(*)::int` }).from(adminUsers);
        if ((cnt?.count || 0) > 0) {
          throw new Error('ADMIN_ALREADY_BOOTSTRAPPED');
        }
        const [adm] = await tx
          .insert(adminUsers)
          .values({
            email: cleanEmail,
            fullName: cleanName,
            passwordHash,
            role: 'super_admin',
            isActive: true,
          })
          .returning();

        await writeAuditLog(
          {
            adminUserId: adm.id,
            actorEmail: adm.email,
            actorRole: adm.role,
            action: 'ADMIN_ACCOUNT_BOOTSTRAPPED',
            entityType: 'admin_users',
            entityId: adm.id,
            ipAddress: req.ip || '',
          },
          tx
        );

        return adm;
      });

      const rawSession = generateRandomToken(32);
      const rawCsrf = generateRandomToken(24);
      const ttlMs = 8 * 3600 * 1000;
      await db.insert(userSessions).values({
        adminUserId: created.id,
        sessionType: 'admin',
        sessionTokenHash: hashSecretToken(rawSession),
        csrfTokenHash: hashSecretToken(rawCsrf),
        rememberMe: false,
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
        expiresAt: new Date(Date.now() + ttlMs),
      });
      setAuthCookie(req, res, ADMIN_SESSION_COOKIE, rawSession, ttlMs);

      res.status(201).json({
        ok: true,
        adminUser: {
          id: created.id,
          email: created.email,
          fullName: created.fullName,
          role: created.role,
          roleName: 'Super Administrator',
          teamRoleId: created.teamRoleId || null,
          permissions: ['all'],
          department: created.department || 'Executive Administration',
          phone: created.phone || '',
        },
        csrfToken: rawCsrf,
      });
    } catch (err: any) {
      if (err?.message === 'ADMIN_ALREADY_BOOTSTRAPPED') {
        return res.status(409).json({ error: 'Administrator account already exists. Please sign in.' });
      }
      console.error('Admin bootstrap error:', err);
      res.status(500).json({ error: 'Failed to create initial administrator account.' });
    }
  });

  app.post('/api/admin/auth/login', rateLimit(20, 60000), async (req, res) => {
    try {
      try {
        await ensureEnvAdminUserIfConfigured();
      } catch (envAdmErr) {
        console.warn('ensureEnvAdminUserIfConfigured warning:', envAdmErr instanceof Error ? envAdmErr.message : envAdmErr);
      }

      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      const cleanEmail = normalizeEmailAddress(email || '');
      if (!cleanEmail || !password) {
        return res.status(400).json({ error: 'Administrator email and password are required.' });
      }

      let [adm] = await runDbWithTransientRetry(() =>
        db.select().from(adminUsers).where(eq(adminUsers.email, cleanEmail)).limit(1)
      );

      const isOwnerLogin = isConfiguredAdminEmail(cleanEmail);
      if (!adm && isOwnerLogin) {
        const [usr] = await runDbWithTransientRetry(() =>
          db.select().from(users).where(eq(users.email, cleanEmail)).limit(1)
        );
        if (usr && (await verifyPasswordArgon2id(usr.passwordHash, password))) {
          const [provisioned] = await db
            .insert(adminUsers)
            .values({
              email: cleanEmail,
              fullName: usr.fullName || 'Abhishek Basam',
              passwordHash: usr.passwordHash,
              role: 'super_admin',
              department: 'Executive Administration',
              phone: usr.mobileNumber || '',
              isActive: true,
            })
            .onConflictDoNothing()
            .returning();
          adm = provisioned || (await db.select().from(adminUsers).where(eq(adminUsers.email, cleanEmail)).limit(1))[0];
        }
      }

      if (!adm || (!adm.isActive && !isOwnerLogin)) {
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }

      const ok = await verifyPasswordArgon2id(adm.passwordHash, password);
      if (adm.lockedUntil && adm.lockedUntil > new Date() && !(isOwnerLogin && ok)) {
        return res.status(423).json({
          error: 'Administrator account temporarily locked due to repeated failed sign-in attempts.',
        });
      }

      if (!ok) {
        const nextAttempts = adm.failedLoginAttempts + 1;
        await db
          .update(adminUsers)
          .set({
            failedLoginAttempts: nextAttempts,
            lockedUntil: nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
          })
          .where(eq(adminUsers.id, adm.id));
        await safeWriteLoginAudit({
          adminUserId: adm.id,
          actorEmail: adm.email,
          actorRole: adm.role,
          action: 'ADMIN_LOGIN_FAILED',
          entityType: 'admin_users',
          entityId: adm.id,
          ipAddress: req.ip || '',
        });
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }

      await runDbWithTransientRetry(() =>
        db
          .update(adminUsers)
          .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
          .where(eq(adminUsers.id, adm.id))
      );

      const rawSession = generateRandomToken(32);
      const rawCsrf = generateRandomToken(24);
      const ttlMs = 8 * 3600 * 1000;
      await runDbWithTransientRetry(() =>
        db.insert(userSessions).values({
          adminUserId: adm.id,
          sessionType: 'admin',
          sessionTokenHash: hashSecretToken(rawSession),
          csrfTokenHash: hashSecretToken(rawCsrf),
          rememberMe: false,
          ipAddress: req.ip || '',
          userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
          expiresAt: new Date(Date.now() + ttlMs),
        })
      );
      setAuthCookie(req, res, ADMIN_SESSION_COOKIE, rawSession, ttlMs);

      await safeWriteLoginAudit({
        adminUserId: adm.id,
        actorEmail: adm.email,
        actorRole: adm.role,
        action: 'ADMIN_LOGIN_SUCCESS',
        entityType: 'admin_users',
        entityId: adm.id,
        ipAddress: req.ip || '',
      });

      const { roleName, permissions } = await resolveAdminPermissionsAndRole(adm);

      res.json({
        ok: true,
        adminUser: {
          id: adm.id,
          email: adm.email,
          fullName: adm.fullName,
          role: adm.role,
          roleName,
          teamRoleId: adm.teamRoleId || null,
          permissions,
          department: adm.department || 'Platform Administration',
          phone: adm.phone || '',
        },
        csrfToken: rawCsrf,
      });
    } catch (err) {
      console.error('Admin login error:', err);
      res.status(500).json({ error: 'Administrator sign-in failed.' });
    }
  });

  app.post('/api/admin/auth/logout', async (req, res) => {
    try {
      const cookies = (req.headers.cookie || '')
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${ADMIN_SESSION_COOKIE}=`));
      if (cookies) {
        const raw = decodeURIComponent(cookies.slice(`${ADMIN_SESSION_COOKIE}=`.length));
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.sessionTokenHash, hashSecretToken(raw)));
      }
      clearAuthCookie(req, res, ADMIN_SESSION_COOKIE);
      res.json({ ok: true });
    } catch {
      clearAuthCookie(req, res, ADMIN_SESSION_COOKIE);
      res.json({ ok: true });
    }
  });

  // =========================================================================
  // TEAM ROLES & STAFF ACCESS MANAGEMENT APIs (RBAC)
  // =========================================================================

  const ADMIN_PERMISSION_CATALOG = [
    { key: 'dashboard', label: 'Overview & Analytics', group: 'Overview' },
    { key: 'compliance_kyc', label: 'User & Aadhaar KYC Compliance', group: 'Compliance & Access' },
    { key: 'team_roles', label: 'Team Roles & Admin Members', group: 'Compliance & Access' },
    { key: 'drivers', label: 'Drivers & Document Verification', group: 'Operations' },
    { key: 'rides', label: 'Ride Management', group: 'Operations' },
    { key: 'bookings', label: 'Bookings & PayU Payments', group: 'Operations' },
    { key: 'passengers', label: 'Passengers Directory', group: 'Operations' },
    { key: 'tripwise_payments', label: 'Tripwise Payments Ledger', group: 'Finance' },
    { key: 'payment_verification', label: 'Driver Payment Verification', group: 'Finance' },
    { key: 'commissions', label: 'Commission Rules & Wallets', group: 'Finance' },
    { key: 'upi_settings', label: 'Platform UPI & QR Settings', group: 'Finance' },
    { key: 'reports', label: 'Revenue Reports & Exports', group: 'Finance' },
    { key: 'users', label: 'Users & Profiles CRUD', group: 'Community & Security' },
    { key: 'reviews', label: 'Reviews Moderation', group: 'Community & Security' },
    { key: 'tickets', label: 'Support Tickets', group: 'Community & Security' },
    { key: 'notifications', label: 'Broadcast Notifications', group: 'Community & Security' },
    { key: 'settings', label: 'System Safeguards', group: 'Community & Security' },
    { key: 'audit', label: 'Security & Audit Logs', group: 'Community & Security' },
  ] as const;

  const VALID_PERMISSION_KEYS = new Set<string>([
    'all',
    ...ADMIN_PERMISSION_CATALOG.map((p) => p.key),
  ]);

  function slugifyTeamRole(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
  }

  app.get('/api/admin/team-roles', ...requireAdminPermission('team_roles'), async (_req: AuthRequest, res) => {
    try {
      const rolesList = await db.select().from(teamRoles).orderBy(desc(teamRoles.isSystem), teamRoles.name);
      const membersList = await db.select().from(adminUsers).orderBy(adminUsers.createdAt);

      const memberCountByRole = new Map<string, number>();
      for (const m of membersList) {
        const key = m.teamRoleId || m.role;
        memberCountByRole.set(key, (memberCountByRole.get(key) || 0) + 1);
      }

      res.json({
        permissionCatalog: ADMIN_PERMISSION_CATALOG,
        roles: rolesList.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          permissions: Array.isArray(r.permissions) ? r.permissions : [],
          isSystem: r.isSystem,
          isActive: r.isActive,
          memberCount: (memberCountByRole.get(r.id) || 0) + (memberCountByRole.get(r.slug) || 0),
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
        members: membersList.map((m) => ({
          id: m.id,
          email: m.email,
          fullName: m.fullName,
          role: m.role,
          teamRoleId: m.teamRoleId,
          department: m.department,
          phone: m.phone,
          isActive: m.isActive,
          lastLoginAt: m.lastLoginAt ? m.lastLoginAt.toISOString() : null,
          createdAt: m.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Load team roles error:', err);
      res.status(500).json({ error: 'Unable to load team roles and members.' });
    }
  });

  app.post('/api/admin/team-roles', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        permissions?: string[];
        isActive?: boolean;
      };
      const cleanName = String(body.name || '').trim().slice(0, 80);
      const cleanDesc = String(body.description || '').trim().slice(0, 300);
      const rawPerms = Array.isArray(body.permissions) ? body.permissions : [];
      const cleanPerms = Array.from(
        new Set(
          rawPerms
            .map((p) => String(p).trim())
            .filter((p) => VALID_PERMISSION_KEYS.has(p) && p !== 'all')
        )
      );

      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Role Name must contain at least 2 characters.' });
      }
      if (cleanPerms.length === 0) {
        return res.status(400).json({ error: 'Select at least one permission module for this team role.' });
      }

      const slug = slugifyTeamRole(cleanName);
      if (!slug || slug === 'super_admin') {
        return res.status(400).json({ error: 'Please choose a different custom team role name.' });
      }

      const [existing] = await db
        .select({ id: teamRoles.id })
        .from(teamRoles)
        .where(or(eq(teamRoles.slug, slug), ilike(teamRoles.name, cleanName)))
        .limit(1);
      if (existing) {
        return res.status(409).json({ error: 'A team role with this name already exists.' });
      }

      const [created] = await db
        .insert(teamRoles)
        .values({
          name: cleanName,
          slug,
          description: cleanDesc,
          permissions: cleanPerms,
          isSystem: false,
          isActive: body.isActive !== false,
          createdByAdminId: req.adminUser?.id || null,
        })
        .returning();

      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_CREATED_TEAM_ROLE',
        entityType: 'team_roles',
        entityId: created.id,
        details: { name: created.name, slug: created.slug, permissions: cleanPerms },
        ipAddress: req.ip || '',
      });

      res.status(201).json({ ok: true, role: created });
    } catch (err) {
      console.error('Create team role error:', err);
      res.status(500).json({ error: 'Unable to create team role.' });
    }
  });

  app.patch('/api/admin/team-roles/:id', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const roleId = req.params.id;
      const [existing] = await db.select().from(teamRoles).where(eq(teamRoles.id, roleId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team role not found.' });
      }
      if (existing.isSystem || existing.slug === 'super_admin') {
        return res.status(403).json({ error: 'The system Super Administrator role cannot be modified.' });
      }

      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        permissions?: string[];
        isActive?: boolean;
      };
      const updates: Partial<typeof teamRoles.$inferInsert> = { updatedAt: new Date() };
      if (typeof body.name === 'string') {
        const cleanName = body.name.trim().slice(0, 80);
        if (cleanName.length < 2) {
          return res.status(400).json({ error: 'Role Name must be at least 2 characters.' });
        }
        updates.name = cleanName;
      }
      if (typeof body.description === 'string') {
        updates.description = body.description.trim().slice(0, 300);
      }
      if (Array.isArray(body.permissions)) {
        const cleanPerms = Array.from(
          new Set(
            body.permissions
              .map((p) => String(p).trim())
              .filter((p) => VALID_PERMISSION_KEYS.has(p) && p !== 'all')
          )
        );
        if (cleanPerms.length === 0) {
          return res.status(400).json({ error: 'At least one module permission is required.' });
        }
        updates.permissions = cleanPerms;
      }
      if (typeof body.isActive === 'boolean') {
        updates.isActive = body.isActive;
      }

      const [updated] = await db
        .update(teamRoles)
        .set(updates)
        .where(eq(teamRoles.id, roleId))
        .returning();

      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_UPDATED_TEAM_ROLE',
        entityType: 'team_roles',
        entityId: roleId,
        details: { name: updated.name, permissions: updated.permissions, isActive: updated.isActive },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, role: updated });
    } catch (err) {
      console.error('Update team role error:', err);
      res.status(500).json({ error: 'Unable to update team role.' });
    }
  });

  app.delete('/api/admin/team-roles/:id', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const roleId = req.params.id;
      const [existing] = await db.select().from(teamRoles).where(eq(teamRoles.id, roleId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team role not found.' });
      }
      if (existing.isSystem || existing.slug === 'super_admin') {
        return res.status(403).json({ error: 'System Super Administrator role cannot be deleted.' });
      }

      const [assignedMember] = await db
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(or(eq(adminUsers.teamRoleId, roleId), eq(adminUsers.role, existing.slug)))
        .limit(1);
      if (assignedMember) {
        return res.status(409).json({
          error: 'Cannot delete a team role while team members are assigned to it. Reassign them first.',
        });
      }

      await db.delete(teamRoles).where(eq(teamRoles.id, roleId));
      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_DELETED_TEAM_ROLE',
        entityType: 'team_roles',
        entityId: roleId,
        details: { name: existing.name, slug: existing.slug },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete team role error:', err);
      res.status(500).json({ error: 'Unable to delete team role.' });
    }
  });

  app.post('/api/admin/team-members', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as {
        fullName?: string;
        email?: string;
        phone?: string;
        department?: string;
        teamRoleId?: string;
        password?: string;
      };
      const cleanName = String(body.fullName || '').trim().slice(0, 120);
      const cleanEmail = normalizeEmailAddress(String(body.email || ''));
      const cleanPhone = String(body.phone || '').trim().slice(0, 30);
      const cleanDept = String(body.department || 'Operations').trim().slice(0, 80);
      const teamRoleId = String(body.teamRoleId || '').trim();
      const password = String(body.password || '');

      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Team member Full Name is required.' });
      }
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Valid work Email Address is required.' });
      }
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error });
      }
      const [roleRow] = await db.select().from(teamRoles).where(eq(teamRoles.id, teamRoleId)).limit(1);
      if (!roleRow || !roleRow.isActive) {
        return res.status(400).json({ error: 'Please select an active Team Role.' });
      }
      if (roleRow.slug === 'super_admin' && req.adminUser?.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only a Super Administrator can assign the Super Administrator role.' });
      }

      const [existing] = await db
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.email, cleanEmail))
        .limit(1);
      if (existing) {
        return res.status(409).json({ error: 'A team member with this email already exists.' });
      }

      const passwordHash = await hashPasswordArgon2id(password);
      const [created] = await db
        .insert(adminUsers)
        .values({
          email: cleanEmail,
          fullName: cleanName,
          phone: cleanPhone,
          department: cleanDept || 'Operations',
          role: roleRow.slug,
          teamRoleId: roleRow.id,
          passwordHash,
          isActive: true,
        })
        .returning();

      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_CREATED_TEAM_MEMBER',
        entityType: 'admin_users',
        entityId: created.id,
        details: { email: created.email, role: roleRow.slug },
        ipAddress: req.ip || '',
      });

      res.status(201).json({
        ok: true,
        member: {
          id: created.id,
          email: created.email,
          fullName: created.fullName,
          role: created.role,
          teamRoleId: created.teamRoleId,
          department: created.department,
          phone: created.phone,
          isActive: created.isActive,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Create team member error:', err);
      res.status(500).json({ error: 'Unable to create team member.' });
    }
  });

  app.patch('/api/admin/team-members/:id', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const memberId = req.params.id;
      const [existing] = await db.select().from(adminUsers).where(eq(adminUsers.id, memberId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team member not found.' });
      }
      if (isConfiguredAdminEmail(existing.email) && req.body?.isActive === false) {
        return res.status(403).json({ error: 'Primary platform owner account cannot be deactivated.' });
      }
      if (existing.id === req.adminUser?.id && req.body?.isActive === false) {
        return res.status(400).json({ error: 'You cannot deactivate your own active session.' });
      }

      const body = (req.body || {}) as {
        fullName?: string;
        phone?: string;
        department?: string;
        teamRoleId?: string;
        isActive?: boolean;
        newPassword?: string;
      };
      const updates: Partial<typeof adminUsers.$inferInsert> = { updatedAt: new Date() };
      if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
        updates.fullName = body.fullName.trim().slice(0, 120);
      }
      if (typeof body.phone === 'string') {
        updates.phone = body.phone.trim().slice(0, 30);
      }
      if (typeof body.department === 'string' && body.department.trim()) {
        updates.department = body.department.trim().slice(0, 80);
      }
      if (typeof body.teamRoleId === 'string' && body.teamRoleId.trim()) {
        const [roleRow] = await db
          .select()
          .from(teamRoles)
          .where(eq(teamRoles.id, body.teamRoleId.trim()))
          .limit(1);
        if (!roleRow) {
          return res.status(400).json({ error: 'Selected team role does not exist.' });
        }
        if (isConfiguredAdminEmail(existing.email) && roleRow.slug !== 'super_admin') {
          return res.status(403).json({ error: 'Primary platform owner must retain Super Administrator role.' });
        }
        updates.teamRoleId = roleRow.id;
        updates.role = roleRow.slug;
      }
      if (typeof body.isActive === 'boolean') {
        updates.isActive = body.isActive;
      }
      if (typeof body.newPassword === 'string' && body.newPassword.trim()) {
        const pwdCheck = validatePasswordStrength(body.newPassword);
        if (!pwdCheck.ok) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        updates.passwordHash = await hashPasswordArgon2id(body.newPassword);
      }

      const [updated] = await db
        .update(adminUsers)
        .set(updates)
        .where(eq(adminUsers.id, memberId))
        .returning();

      if (updates.isActive === false || updates.passwordHash) {
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.adminUserId, memberId));
      }

      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_UPDATED_TEAM_MEMBER',
        entityType: 'admin_users',
        entityId: memberId,
        details: { email: updated.email, role: updated.role, isActive: updated.isActive },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Update team member error:', err);
      res.status(500).json({ error: 'Unable to update team member.' });
    }
  });

  app.delete('/api/admin/team-members/:id', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const memberId = req.params.id;
      const [existing] = await db.select().from(adminUsers).where(eq(adminUsers.id, memberId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team member not found.' });
      }
      if (isConfiguredAdminEmail(existing.email) || existing.id === req.adminUser?.id) {
        return res.status(403).json({ error: 'Cannot delete the primary platform owner or your active account.' });
      }

      await db.delete(adminUsers).where(eq(adminUsers.id, memberId));
      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_DELETED_TEAM_MEMBER',
        entityType: 'admin_users',
        entityId: memberId,
        details: { email: existing.email },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete team member error:', err);
      res.status(500).json({ error: 'Unable to delete team member.' });
    }
  });

  app.get('/api/admin/compliance/overview', ...requireAdminPermission('compliance_kyc'), async (_req: AuthRequest, res) => {
    try {
      const [stats] = await db
        .select({
          totalRegisteredUsers: sql<number>`count(*)::int`,
          emailVerifiedUsers: sql<number>`count(*) FILTER (WHERE ${users.emailVerified} = true)::int`,
          aadhaarVerifiedUsers: sql<number>`count(*) FILTER (WHERE ${users.aadhaarStatus} = 'VERIFIED')::int`,
          pendingAadhaarVerification: sql<number>`count(*) FILTER (WHERE ${users.aadhaarStatus} IN ('NOT_STARTED', 'PENDING'))::int`,
          failedVerification: sql<number>`count(*) FILTER (WHERE ${users.aadhaarStatus} IN ('FAILED', 'REJECTED', 'EXPIRED'))::int`,
          suspendedUsers: sql<number>`count(*) FILTER (WHERE ${users.accountStatus} = 'suspended')::int`,
        })
        .from(users);

      res.json({
        stats: stats || {
          totalRegisteredUsers: 0,
          emailVerifiedUsers: 0,
          aadhaarVerifiedUsers: 0,
          pendingAadhaarVerification: 0,
          failedVerification: 0,
          suspendedUsers: 0,
        },
      });
    } catch (err) {
      console.error('Admin compliance overview error:', err);
      res.status(500).json({ error: 'Unable to load compliance metrics.' });
    }
  });

  app.get('/api/admin/compliance/users', ...requireAdminPermission('compliance_kyc'), async (req: AuthRequest, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || 'all').trim().toUpperCase();

      const rows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(300);
      const verifRows = await db
        .select()
        .from(aadhaarVerifications)
        .orderBy(desc(aadhaarVerifications.createdAt));

      const latestByUser = new Map<string, typeof aadhaarVerifications.$inferSelect>();
      for (const v of verifRows) {
        if (!latestByUser.has(v.userId)) {
          latestByUser.set(v.userId, v);
        }
      }

      const filtered = rows
        .filter((u) => {
          if (q && !u.email.toLowerCase().includes(q) && !u.fullName.toLowerCase().includes(q)) {
            return false;
          }
          if (status !== 'ALL') {
            if (status === 'SUSPENDED') return u.accountStatus === 'suspended';
            if (status === 'ACTIVE') return u.accountStatus === 'active';
            if (status === 'FAILED_ANY') {
              return ['FAILED', 'REJECTED', 'EXPIRED'].includes(u.aadhaarStatus);
            }
            return u.aadhaarStatus === status;
          }
          return true;
        })
        .map((u) => {
          const latest = latestByUser.get(u.id);
          // Strictly omit password hashes, OTPs, and full Aadhaar numbers
          return {
            id: u.id,
            fullName: u.fullName,
            email: u.email,
            mobileNumber: u.mobileNumber,
            city: u.city,
            state: u.state,
            pinCode: u.pinCode,
            emailVerified: u.emailVerified,
            aadhaarStatus: u.aadhaarStatus,
            verificationMethod: u.verificationMethod,
            accountStatus: u.accountStatus,
            suspensionReason: u.suspensionReason,
            createdAt: u.createdAt.toISOString(),
            verificationRef: latest
              ? {
                  providerName: latest.providerName,
                  providerTransactionId: latest.providerTransactionId,
                  maskedAadhaar: latest.maskedAadhaar,
                  alternativeIdType: latest.alternativeIdType,
                  alternativeIdLast4: latest.alternativeIdLast4,
                  alternativeReason: latest.alternativeReason,
                  consentAccepted: latest.consentAccepted,
                  consentTimestamp: latest.consentTimestamp,
                }
              : null,
          };
        });

      res.json({ users: filtered });
    } catch (err) {
      console.error('Admin compliance users error:', err);
      res.status(500).json({ error: 'Unable to load users list.' });
    }
  });

  app.patch(
    '/api/admin/compliance/users/:id/status',
    ...requireAdminPermission('compliance_kyc'),
    async (req: AuthRequest, res) => {
      try {
        const userId = req.params.id;
        const { accountStatus, reason } = (req.body || {}) as {
          accountStatus?: 'active' | 'suspended';
          reason?: string;
        };
        if (accountStatus !== 'active' && accountStatus !== 'suspended') {
          return res.status(400).json({ error: 'Invalid target account status.' });
        }

        const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!existing) {
          return res.status(404).json({ error: 'User not found.' });
        }

        const targetStatus =
          accountStatus === 'suspended'
            ? 'suspended'
            : existing.aadhaarStatus === 'VERIFIED'
            ? 'active'
            : 'pending_verification';

        await db.transaction(async (tx) => {
          await tx
            .update(users)
            .set({
              accountStatus: targetStatus,
              suspensionReason:
                accountStatus === 'suspended' ? String(reason || 'Admin suspended').slice(0, 200) : '',
              updatedAt: new Date(),
            })
            .where(eq(users.id, userId));

          if (accountStatus === 'suspended') {
            await tx
              .update(userSessions)
              .set({ revokedAt: new Date() })
              .where(eq(userSessions.userId, userId));
          }

          await writeAuditLog(
            {
              userId,
              adminUserId: req.adminUser?.id,
              actorEmail: req.adminUser?.email || 'admin',
              actorRole: 'admin',
              action: accountStatus === 'suspended' ? 'ADMIN_SUSPENDED_USER' : 'ADMIN_ACTIVATED_USER',
              entityType: 'users',
              entityId: userId,
              details: { reason: reason || '', resultingStatus: targetStatus },
              ipAddress: req.ip || '',
            },
            tx
          );
        });

        res.json({ ok: true, accountStatus: targetStatus });
      } catch (err) {
        console.error('Admin user status update error:', err);
        res.status(500).json({ error: 'Unable to update user status.' });
      }
    }
  );

  app.post(
    '/api/admin/compliance/users/:id/kyc-review',
    ...requireAdminPermission('compliance_kyc'),
    async (req: AuthRequest, res) => {
      try {
        const userId = req.params.id;
        const { decision, notes } = (req.body || {}) as {
          decision?: 'VERIFIED' | 'REJECTED';
          notes?: string;
        };
        if (decision !== 'VERIFIED' && decision !== 'REJECTED') {
          return res.status(400).json({ error: 'Decision must be VERIFIED or REJECTED.' });
        }

        const [latest] = await db
          .select()
          .from(aadhaarVerifications)
          .where(eq(aadhaarVerifications.userId, userId))
          .orderBy(desc(aadhaarVerifications.createdAt))
          .limit(1);

        if (!latest || latest.verificationMethod !== 'alternative_kyc') {
          return res.status(400).json({
            error: 'No pending Alternative KYC submission found for this user.',
          });
        }

        const now = new Date();
        await db.transaction(async (tx) => {
          await tx
            .update(aadhaarVerifications)
            .set({
              status: decision,
              failureReason: decision === 'REJECTED' ? String(notes || 'Rejected by compliance admin').slice(0, 200) : '',
              reviewedByAdminId: req.adminUser?.id || null,
              verifiedAt: decision === 'VERIFIED' ? now : null,
              updatedAt: now,
            })
            .where(eq(aadhaarVerifications.id, latest.id));

          await tx
            .update(users)
            .set({
              aadhaarStatus: decision,
              accountStatus: decision === 'VERIFIED' ? 'active' : 'pending_verification',
              updatedAt: now,
            })
            .where(eq(users.id, userId));

          await writeAuditLog(
            {
              userId,
              adminUserId: req.adminUser?.id,
              actorEmail: req.adminUser?.email || 'admin',
              actorRole: 'admin',
              action: `ADMIN_ALT_KYC_${decision}`,
              entityType: 'aadhaar_verifications',
              entityId: latest.id,
              details: { notes: notes || '' },
              ipAddress: req.ip || '',
            },
            tx
          );
        });

        res.json({ ok: true, aadhaarStatus: decision });
      } catch (err) {
        console.error('Admin KYC review error:', err);
        res.status(500).json({ error: 'Unable to review alternative KYC.' });
      }
    }
  );

  app.get('/api/admin/compliance/users/export.csv', ...requireAdminPermission('compliance_kyc'), async (req: AuthRequest, res) => {
    try {
      const rows = await db.select().from(users).orderBy(desc(users.createdAt));
      const headers = [
        'User ID',
        'Full Name',
        'Email',
        'Mobile Number',
        'City',
        'State',
        'PIN Code',
        'Email Verified',
        'Identity Status',
        'Verification Method',
        'Account Status',
        'Created At',
      ];
      const csvLines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((u) =>
          [
            u.id,
            u.fullName,
            u.email,
            u.mobileNumber,
            u.city,
            u.state,
            u.pinCode,
            u.emailVerified ? 'Yes' : 'No',
            u.aadhaarStatus,
            u.verificationMethod,
            u.accountStatus,
            u.createdAt.toISOString(),
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];

      await writeAuditLog({
        adminUserId: req.adminUser?.id,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: 'admin',
        action: 'ADMIN_EXPORTED_PERMITTED_USERS_CSV',
        entityType: 'users',
        entityId: 'export',
        details: { count: rows.length },
        ipAddress: req.ip || '',
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ridemitra-permitted-users.csv"');
      res.send(csvLines.join('\r\n'));
    } catch (err) {
      console.error('Admin CSV export error:', err);
      res.status(500).json({ error: 'Failed to export CSV.' });
    }
  });

  // Auth & Profile (RideMitra context endpoint)
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const [profile] = await db.select().from(profiles).where(eq(profiles.id, ctx.profileId));
      const [driverProfile] = ctx.driverProfileId
        ? await db.select().from(driverProfiles).where(eq(driverProfiles.id, ctx.driverProfileId))
        : [null];
      const [passengerProfile] = ctx.passengerProfileId
        ? await db.select().from(passengerProfiles).where(eq(passengerProfiles.id, ctx.passengerProfileId))
        : [null];
      const driverVehicles = driverProfile
        ? await db.select().from(vehicles).where(eq(vehicles.driverProfileId, driverProfile.id))
        : [];
      const userNotifications = await db
        .select()
        .from(notifications)
        .where(eq(notifications.profileId, ctx.profileId))
        .orderBy(desc(notifications.createdAt))
        .limit(20);

      res.json({
        profile,
        roles: ctx.roles,
        driverProfile,
        passengerProfile,
        vehicles: driverVehicles,
        notifications: userNotifications,
      });
    } catch (err) {
      console.error('Error loading /api/auth/me:', err);
      res.status(500).json({ error: 'Failed to load user profile' });
    }
  });

  app.patch('/api/profile', requireAuth, rateLimit(30, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const {
        fullName,
        phone,
        dateOfBirth,
        address,
        gender,
        city,
        state,
        bio,
        emergencyContactName,
        emergencyContactPhone,
      } = req.body as Record<string, unknown>;

      const updates: Partial<typeof profiles.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (typeof fullName === 'string') {
        const cleanedName = fullName.trim();
        if (cleanedName.length < 2) {
          return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        }
        updates.fullName = cleanedName.slice(0, 120);
      }
      if (typeof phone === 'string') {
        const cleaned = phone.trim();
        if (cleaned && !/^[+\d\s-]{8,18}$/.test(cleaned)) {
          return res.status(400).json({ error: 'Please enter a valid contact phone number.' });
        }
        updates.phone = cleaned;
      }
      if (typeof dateOfBirth === 'string' && dateOfBirth.trim()) {
        const dobCheck = validateDobAndAge(dateOfBirth);
        if (!dobCheck.ok) {
          return res.status(400).json({ error: dobCheck.error });
        }
        updates.dateOfBirth = dobCheck.cleanDob;
      }
      if (typeof address === 'string') {
        const cleanedAddr = address.trim();
        if (cleanedAddr && cleanedAddr.length < 4) {
          return res.status(400).json({ error: 'Address must be at least 4 characters.' });
        }
        updates.address = cleanedAddr.slice(0, 300);
      }
      if (typeof gender === 'string') {
        const g = gender.trim().toLowerCase();
        if (!ALLOWED_GENDERS.has(g)) {
          return res.status(400).json({ error: 'Invalid gender selection.' });
        }
        updates.gender = g;
      }
      if (typeof city === 'string' && city.trim()) updates.city = city.trim().slice(0, 80);
      if (typeof state === 'string' && state.trim()) updates.state = state.trim().slice(0, 80);
      if (typeof bio === 'string') updates.bio = bio.trim().slice(0, 400);
      if (typeof emergencyContactName === 'string') {
        updates.emergencyContactName = emergencyContactName.trim().slice(0, 100);
      }
      if (typeof emergencyContactPhone === 'string') {
        updates.emergencyContactPhone = emergencyContactPhone.trim().slice(0, 20);
      }

      const [updated] = await db
        .update(profiles)
        .set(updates)
        .where(eq(profiles.id, ctx.profileId))
        .returning();

      res.json({ profile: updated });
    } catch (err) {
      console.error('Profile update failed:', err);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.profileId, req.authUser!.profileId));
      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to mark notifications read:', err);
      res.status(500).json({ error: 'Failed to update notifications' });
    }
  });

  // =========================================================================
  // PUBLIC RIDE DISCOVERY
  // =========================================================================

  app.get('/api/rides', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const dateStr = String(req.query.date || '').trim();
      const seatsNeeded = Math.max(1, Number(req.query.seats || 1));
      const vehicleType = String(req.query.vehicleType || '').trim().toLowerCase();
      const maxPriceInr = Number(req.query.maxPriceInr || 0);
      const departureWindow = String(req.query.departureWindow || '').trim().toLowerCase();
      const includeAllStatuses = req.query.allStatuses === 'true';

      const conditions = [];
      if (!includeAllStatuses) {
        conditions.push(or(eq(rides.status, 'scheduled'), eq(rides.status, 'active')));
        // Hide rides from temporarily restricted or payment-verification-held drivers
        conditions.push(
          or(
            eq(driverProfiles.accountStatus, 'active'),
            eq(driverProfiles.accountStatus, 'payment_pending')
          )
        );
      }
      if (from) conditions.push(ilike(rides.originCity, `%${from}%`));
      if (to) conditions.push(ilike(rides.destinationCity, `%${to}%`));
      if (seatsNeeded > 0) conditions.push(gte(rides.availableSeats, seatsNeeded));
      if (maxPriceInr > 0) conditions.push(lte(rides.pricePerSeatPaise, Math.round(maxPriceInr * 100)));
      if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        const start = new Date(`${dateStr}T00:00:00.000Z`);
        const end = new Date(`${dateStr}T23:59:59.999Z`);
        conditions.push(gte(rides.departureTime, start));
        conditions.push(lte(rides.departureTime, end));
      }

      const rawRides = await db
        .select({
          ride: rides,
          driver: driverProfiles,
          driverUser: {
            id: profiles.id,
            fullName: profiles.fullName,
            avatarUrl: profiles.avatarUrl,
            city: profiles.city,
            mobileVerified: profiles.mobileVerified,
            emailVerified: profiles.emailVerified,
            isDemo: profiles.isDemo,
          },
          vehicle: {
            id: vehicles.id,
            makeModel: vehicles.makeModel,
            vehicleType: vehicles.vehicleType,
            color: vehicles.color,
            acAvailable: vehicles.acAvailable,
            verificationStatus: vehicles.verificationStatus,
            photoUrl: vehicles.photoUrl,
          },
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(rides.departureTime);

      const globalRule = await getActiveGlobalCommissionRule();

      const filtered = rawRides.filter((row) => {
        if (vehicleType && vehicleType !== 'all' && row.vehicle.vehicleType.toLowerCase() !== vehicleType) {
          return false;
        }
        if (departureWindow && departureWindow !== 'all') {
          const hr = new Date(row.ride.departureTime).getHours();
          if (departureWindow === 'morning' && (hr < 5 || hr >= 12)) return false;
          if (departureWindow === 'afternoon' && (hr < 12 || hr >= 17)) return false;
          if (departureWindow === 'evening' && (hr < 17 || hr >= 21)) return false;
          if (departureWindow === 'night' && hr >= 5 && hr < 21) return false;
        }
        return true;
      });

      const rideIds = filtered.map((r) => r.ride.id);
      const stopsMap: Record<string, Array<typeof rideStops.$inferSelect>> = {};
      if (rideIds.length > 0) {
        const allStops = await db.select().from(rideStops).where(inArray(rideStops.rideId, rideIds));
        for (const st of allStops) {
          if (!stopsMap[st.rideId]) stopsMap[st.rideId] = [];
          stopsMap[st.rideId].push(st);
        }
      }

      const enriched = filtered.map((row) => {
        const rule =
          row.ride.commissionOverrideType && row.ride.commissionOverrideValue !== null
            ? {
                commissionType: row.ride.commissionOverrideType as CommissionType,
                fixedAmountPaise:
                  row.ride.commissionOverrideType === 'fixed'
                    ? row.ride.commissionOverrideValue
                    : 0,
                percentageBps:
                  row.ride.commissionOverrideType === 'percentage'
                    ? row.ride.commissionOverrideValue
                    : 0,
                minCommissionPaise: 0,
                maxCommissionPaise: 0,
                appliedSource: 'ride_override' as const,
              }
            : globalRule;

        const sampleCalc = calculateTripCommission(row.ride.pricePerSeatPaise, rule);

        return {
          ...row.ride,
          driver: {
            id: row.driver.id,
            profileId: row.driverUser.id,
            fullName: row.driverUser.fullName,
            avatarUrl: row.driverUser.avatarUrl,
            city: row.driverUser.city,
            licenseVerified: row.driver.licenseStatus === 'verified',
            mobileVerified: row.driverUser.mobileVerified,
            ratingAvg: row.driver.ratingAvg,
            ratingCount: row.driver.ratingCount,
            totalTrips: row.driver.totalTrips,
            accountStatus: row.driver.accountStatus,
            isDemo: row.driverUser.isDemo,
          },
          vehicle: row.vehicle,
          stops: (stopsMap[row.ride.id] || []).sort((a, b) => a.stopOrder - b.stopOrder),
          pricingPreview: sampleCalc,
        };
      });

      res.json({ rides: enriched });
    } catch (err) {
      console.error('Ride search failed:', err);
      res.status(500).json({ error: 'Failed to search rides' });
    }
  });

  app.get('/api/rides/:id', async (req, res) => {
    try {
      const rideId = req.params.id;
      const [row] = await db
        .select({
          ride: rides,
          driver: driverProfiles,
          driverUser: {
            id: profiles.id,
            fullName: profiles.fullName,
            avatarUrl: profiles.avatarUrl,
            city: profiles.city,
            bio: profiles.bio,
            mobileVerified: profiles.mobileVerified,
            emailVerified: profiles.emailVerified,
            isDemo: profiles.isDemo,
          },
          vehicle: {
            id: vehicles.id,
            makeModel: vehicles.makeModel,
            vehicleType: vehicles.vehicleType,
            color: vehicles.color,
            acAvailable: vehicles.acAvailable,
            seatCapacity: vehicles.seatCapacity,
            verificationStatus: vehicles.verificationStatus,
            photoUrl: vehicles.photoUrl,
          },
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(eq(rides.id, rideId));

      if (!row) {
        return res.status(404).json({ error: 'Ride not found' });
      }

      const stops = await db.select().from(rideStops).where(eq(rideStops.rideId, rideId));
      const seats = await db.select().from(rideSeats).where(eq(rideSeats.rideId, rideId));
      const driverReviews = await db
        .select({
          id: reviews.id,
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
          reviewerName: profiles.fullName,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.reviewerProfileId, profiles.id))
        .where(eq(reviews.revieweeProfileId, row.driverUser.id))
        .orderBy(desc(reviews.createdAt))
        .limit(10);

      const rule = await resolveRuleForRide(row.ride);

      res.json({
        ride: {
          ...row.ride,
          driver: {
            id: row.driver.id,
            profileId: row.driverUser.id,
            fullName: row.driverUser.fullName,
            avatarUrl: row.driverUser.avatarUrl,
            city: row.driverUser.city,
            bio: row.driverUser.bio,
            licenseVerified: row.driver.licenseStatus === 'verified',
            mobileVerified: row.driverUser.mobileVerified,
            ratingAvg: row.driver.ratingAvg,
            ratingCount: row.driver.ratingCount,
            totalTrips: row.driver.totalTrips,
            accountStatus: row.driver.accountStatus,
            isDemo: row.driverUser.isDemo,
          },
          vehicle: row.vehicle,
          stops: stops.sort((a, b) => a.stopOrder - b.stopOrder),
          seats: seats.sort((a, b) => a.seatNumber - b.seatNumber),
          reviews: driverReviews,
          commissionRule: rule,
        },
      });
    } catch (err) {
      console.error('Ride detail fetch failed:', err);
      res.status(500).json({ error: 'Failed to load ride details' });
    }
  });

  // =========================================================================
  // DRIVER ONBOARDING, DASHBOARD, COMMISSION WALLET & UPI SETTLEMENT
  // =========================================================================

  app.post('/api/driver/register', requireAuth, rateLimit(20, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const {
        fullName,
        phone,
        licenseNumber,
        aadhaarLast4,
        registrationNumber,
        makeModel,
        vehicleType,
        color,
        seatCapacity,
        acAvailable,
        instantBookDefault,
      } = req.body as Record<string, unknown>;

      if (typeof licenseNumber !== 'string' || licenseNumber.trim().length < 6) {
        return res.status(400).json({ error: 'Valid driving licence number is required.' });
      }
      if (typeof registrationNumber !== 'string' || registrationNumber.trim().length < 5) {
        return res.status(400).json({ error: 'Valid vehicle registration number (e.g., TS 09 AB 1234) is required.' });
      }
      if (typeof makeModel !== 'string' || makeModel.trim().length < 2) {
        return res.status(400).json({ error: 'Vehicle model is required.' });
      }

      const seats = Math.max(1, Math.min(7, Number(seatCapacity || 4)));
      const cleanReg = registrationNumber.trim().toUpperCase();

      const result = await db.transaction(async (tx) => {
        if (typeof fullName === 'string' && fullName.trim().length >= 2) {
          await tx
            .update(profiles)
            .set({
              fullName: fullName.trim(),
              phone: typeof phone === 'string' ? phone.trim() : undefined,
              updatedAt: new Date(),
            })
            .where(eq(profiles.id, ctx.profileId));
        }

        await tx
          .insert(userRoles)
          .values({ profileId: ctx.profileId, role: 'driver' })
          .onConflictDoNothing();

        const [dp] = await tx
          .insert(driverProfiles)
          .values({
            profileId: ctx.profileId,
            licenseNumber: licenseNumber.trim().toUpperCase(),
            licenseStatus: 'pending',
            aadhaarLast4: typeof aadhaarLast4 === 'string' ? aadhaarLast4.trim().slice(0, 4) : '',
            instantBookDefault: Boolean(instantBookDefault),
            accountStatus: 'active',
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: driverProfiles.profileId,
            set: {
              licenseNumber: licenseNumber.trim().toUpperCase(),
              aadhaarLast4: typeof aadhaarLast4 === 'string' ? aadhaarLast4.trim().slice(0, 4) : '',
              instantBookDefault: Boolean(instantBookDefault),
              updatedAt: new Date(),
            },
          })
          .returning();

        const [veh] = await tx
          .insert(vehicles)
          .values({
            driverProfileId: dp.id,
            registrationNumber: cleanReg,
            makeModel: makeModel.trim(),
            vehicleType: typeof vehicleType === 'string' ? vehicleType.toLowerCase() : 'sedan',
            color: typeof color === 'string' && color.trim() ? color.trim() : 'Pearl White',
            seatCapacity: seats,
            acAvailable: acAvailable !== false,
            photoUrl: '/src/assets/images/safety_verified_car_1795674179064.jpg',
            verificationStatus: 'pending',
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: vehicles.registrationNumber,
            set: {
              makeModel: makeModel.trim(),
              vehicleType: typeof vehicleType === 'string' ? vehicleType.toLowerCase() : 'sedan',
              seatCapacity: seats,
              updatedAt: new Date(),
            },
          })
          .returning();

        await tx.insert(vehicleDocuments).values([
          {
            vehicleId: veh.id,
            docType: 'driving_license',
            docNumber: licenseNumber.trim().toUpperCase(),
            verificationStatus: 'pending',
          },
          {
            vehicleId: veh.id,
            docType: 'rc_book',
            docNumber: cleanReg,
            verificationStatus: 'pending',
          },
        ]);

        return { driverProfile: dp, vehicle: veh };
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: 'DRIVER_REGISTERED',
        entityType: 'driver_profiles',
        entityId: result.driverProfile.id,
        details: { registrationNumber: cleanReg, makeModel },
      });

      res.status(201).json(result);
    } catch (err) {
      console.error('Driver registration error:', err);
      res.status(500).json({ error: 'Failed to register driver profile' });
    }
  });

  app.get('/api/driver/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.json({
          registered: false,
          driverProfile: null,
          vehicles: [],
          rides: [],
          bookingRequests: [],
          payouts: [],
          summary: {
            totalEarnedPaise: 0,
            totalCommissionPaise: 0,
            pendingCommissionPaise: 0,
            paidCommissionPaise: 0,
            unpaidCompletedRidesCount: 0,
            completedTrips: 0,
            accountStatus: 'active',
          },
        });
      }

      const dp = await db.transaction((tx) =>
        recalculateDriverCommissionWallet(tx, ctx.driverProfileId!)
      );
      const driverVehicles = await db
        .select()
        .from(vehicles)
        .where(eq(vehicles.driverProfileId, ctx.driverProfileId));
      const myRides = await db
        .select()
        .from(rides)
        .where(eq(rides.driverProfileId, ctx.driverProfileId))
        .orderBy(desc(rides.departureTime));

      const myRideIds = myRides.map((r) => r.id);
      const bookingRequests =
        myRideIds.length > 0
          ? await db
              .select({
                booking: bookings,
                ride: {
                  id: rides.id,
                  originCity: rides.originCity,
                  destinationCity: rides.destinationCity,
                  departureTime: rides.departureTime,
                  status: rides.status,
                },
                passengerName: profiles.fullName,
                passengerPhone: profiles.phone,
                passengerCity: profiles.city,
              })
              .from(bookings)
              .innerJoin(rides, eq(bookings.rideId, rides.id))
              .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
              .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
              .where(eq(rides.driverProfileId, ctx.driverProfileId))
              .orderBy(desc(bookings.createdAt))
          : [];

      const safeBookingRequests = bookingRequests.map((br) => ({
        ...br.booking,
        ride: br.ride,
        passengerName: br.passengerName,
        passengerCity: br.passengerCity,
        passengerPhone:
          br.booking.bookingStatus === 'confirmed' || br.booking.bookingStatus === 'completed'
            ? br.passengerPhone
            : 'Shared upon confirmation',
      }));

      const payouts = await db
        .select()
        .from(driverPayouts)
        .where(eq(driverPayouts.driverProfileId, ctx.driverProfileId))
        .orderBy(desc(driverPayouts.createdAt));

      const comms = await db
        .select()
        .from(tripCommissions)
        .where(eq(tripCommissions.driverProfileId, ctx.driverProfileId));

      const activeComms = comms.filter((c) => c.status !== 'reversed');
      const totalEarnedPaise = activeComms.reduce((acc, c) => acc + c.driverNetPaise, 0);
      const totalCommissionPaise = activeComms.reduce((acc, c) => acc + c.adminCommissionPaise, 0);

      res.json({
        registered: true,
        driverProfile: dp,
        vehicles: driverVehicles,
        rides: myRides,
        bookingRequests: safeBookingRequests,
        payouts,
        summary: {
          totalEarnedPaise,
          totalCommissionPaise,
          pendingCommissionPaise: dp?.pendingCommissionPaise || 0,
          paidCommissionPaise: dp?.paidCommissionPaise || 0,
          unpaidCompletedRidesCount: dp?.unpaidCompletedRidesCount || 0,
          completedTrips: myRides.filter((r) => r.status === 'completed').length,
          accountStatus: dp?.accountStatus || 'active',
        },
      });
    } catch (err) {
      console.error('Driver dashboard error:', err);
      res.status(500).json({ error: 'Failed to load driver dashboard' });
    }
  });

  app.get('/api/driver/wallet', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(403).json({ error: 'Driver profile required to view commission wallet.' });
      }

      const dp = await db.transaction((tx) =>
        recalculateDriverCommissionWallet(tx, ctx.driverProfileId!)
      );
      if (!dp) {
        return res.status(404).json({ error: 'Driver profile not found.' });
      }

      const commRows = await db
        .select({
          commission: tripCommissions,
          rideOrigin: rides.originCity,
          rideDest: rides.destinationCity,
          rideDeparture: rides.departureTime,
          bookingStatus: bookings.bookingStatus,
          bookingPaymentStatus: bookings.paymentStatus,
          passengerName: profiles.fullName,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(bookings, eq(tripCommissions.bookingId, bookings.id))
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .where(eq(tripCommissions.driverProfileId, ctx.driverProfileId))
        .orderBy(desc(tripCommissions.createdAt));

      const settlementRows = await db
        .select()
        .from(commissionSettlements)
        .where(eq(commissionSettlements.driverProfileId, ctx.driverProfileId))
        .orderBy(desc(commissionSettlements.createdAt));

      const platformPay = await getOrInitPlatformPaymentSettings();
      const pendingInr = Math.round((dp.pendingCommissionPaise || 0) / 100);
      const dynamicQrDataUrl =
        pendingInr > 0
          ? await generatePlatformUpiQr(
              platformPay.upiId,
              platformPay.accountHolderName,
              pendingInr,
              `RideMitra Commission (${dp.unpaidCompletedRidesCount} rides)`
            )
          : platformPay.qrCodeDataUrl;

      const activeComms = commRows.filter((c) => c.commission.status !== 'reversed');
      const completedRideIds = new Set(activeComms.map((c) => c.commission.rideId));
      const totalTripValuePaise = activeComms.reduce(
        (s, c) => s + c.commission.commissionableAmountPaise,
        0
      );
      const totalDriverEarningsPaise = activeComms.reduce(
        (s, c) => s + c.commission.driverNetPaise,
        0
      );
      const totalCommissionGeneratedPaise = activeComms.reduce(
        (s, c) => s + c.commission.adminCommissionPaise,
        0
      );

      res.json({
        wallet: {
          accountStatus: dp.accountStatus,
          restrictionReason: dp.restrictionReason,
          unpaidCompletedRidesCount: dp.unpaidCompletedRidesCount,
          maxAllowedUnpaidRides: 2,
          totalCompletedRides: completedRideIds.size,
          totalTripValuePaise,
          totalDriverEarningsPaise,
          totalCommissionGeneratedPaise,
          commissionAlreadyPaidPaise: dp.paidCommissionPaise,
          pendingCommissionPaise: dp.pendingCommissionPaise,
          lastPaymentVerifiedAt: dp.lastPaymentVerifiedAt,
          alertMessage:
            dp.accountStatus === 'temporarily_restricted'
              ? dp.restrictionReason || DRIVER_RESTRICTION_MESSAGE
              : dp.accountStatus === 'payment_verification'
              ? DRIVER_VERIFICATION_MESSAGE
              : dp.unpaidCompletedRidesCount === 1
              ? DRIVER_WARNING_MESSAGE
              : '',
        },
        platformPaymentSettings: {
          ...platformPay,
          dynamicQrDataUrl,
        },
        transactions: commRows.map((r) => ({
          ...r.commission,
          originCity: r.rideOrigin,
          destinationCity: r.rideDest,
          departureTime: r.rideDeparture,
          bookingStatus: r.bookingStatus,
          bookingPaymentStatus: r.bookingPaymentStatus,
          passengerName: r.passengerName,
        })),
        settlements: settlementRows,
      });
    } catch (err) {
      console.error('Driver wallet error:', err);
      res.status(500).json({ error: 'Failed to load commission wallet' });
    }
  });

  app.get('/api/driver/wallet/export.csv', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(403).json({ error: 'Driver profile required.' });
      }

      const commRows = await db
        .select({
          commission: tripCommissions,
          rideOrigin: rides.originCity,
          rideDest: rides.destinationCity,
          bookingPaymentStatus: bookings.paymentStatus,
          passengerName: profiles.fullName,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(bookings, eq(tripCommissions.bookingId, bookings.id))
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .where(eq(tripCommissions.driverProfileId, ctx.driverProfileId))
        .orderBy(desc(tripCommissions.createdAt));

      const headers = [
        'Commission ID',
        'Ride ID',
        'Corridor',
        'Passenger',
        'Trip Amount (INR)',
        'Driver Earnings 90% (INR)',
        'Platform Commission 10% (INR)',
        'Passenger Payment Method',
        'Passenger Payment Status',
        'Commission Status',
        'UTR Reference',
        'Date',
      ];
      const lines = [headers.map(escapeCsvCell).join(',')];
      for (const r of commRows) {
        const c = r.commission;
        lines.push(
          [
            c.id,
            c.rideId,
            `${r.rideOrigin} -> ${r.rideDest}`,
            r.passengerName,
            (c.commissionableAmountPaise / 100).toFixed(2),
            (c.driverNetPaise / 100).toFixed(2),
            (c.adminCommissionPaise / 100).toFixed(2),
            c.paymentMethod.toUpperCase(),
            r.bookingPaymentStatus,
            c.status,
            c.paymentReference || '',
            new Date(c.createdAt).toISOString(),
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ridemitra-driver-commission-statement.csv"');
      res.send(`\uFEFF${lines.join('\n')}`);
    } catch (err) {
      console.error('Driver CSV export failed:', err);
      res.status(500).json({ error: 'Failed to export commission statement' });
    }
  });

  app.post('/api/driver/settlements', requireAuth, rateLimit(15, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(403).json({ error: 'Driver profile required.' });
      }

      const { utrNumber, screenshotDataUrl } = req.body as {
        utrNumber?: string;
        screenshotDataUrl?: string;
      };

      const cleanUtr = (utrNumber || '').trim().toUpperCase();
      if (!/^[A-Z0-9-]{6,40}$/.test(cleanUtr)) {
        return res.status(400).json({
          error: 'Please enter a valid UPI UTR / Transaction Reference (6–40 alphanumeric characters).',
        });
      }

      if (
        typeof screenshotDataUrl !== 'string' ||
        !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(screenshotDataUrl)
      ) {
        return res.status(400).json({
          error: 'Please upload a valid payment screenshot image (PNG, JPG, or WebP).',
        });
      }

      const base64Body = screenshotDataUrl.split(',')[1] || '';
      const approxBytes = Math.floor((base64Body.length * 3) / 4);
      if (approxBytes < 100 || approxBytes > 2 * 1024 * 1024) {
        return res.status(400).json({
          error: 'Screenshot file size must be between 100 bytes and 2 MB.',
        });
      }

      const result = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM driver_profiles WHERE id = ${ctx.driverProfileId} FOR UPDATE`
        );

        const existingPending = await tx
          .select()
          .from(commissionSettlements)
          .where(
            and(
              eq(commissionSettlements.driverProfileId, ctx.driverProfileId!),
              eq(commissionSettlements.status, 'payment_verification')
            )
          );
        if (existingPending.length > 0) {
          throw new Error('SETTLEMENT_ALREADY_PENDING');
        }

        const existingUtr = await tx
          .select()
          .from(commissionSettlements)
          .where(eq(commissionSettlements.utrNumber, cleanUtr));
        if (existingUtr.some((s) => s.status !== 'rejected')) {
          throw new Error('DUPLICATE_UTR');
        }

        const unpaidComms = await tx
          .select()
          .from(tripCommissions)
          .where(
            and(
              eq(tripCommissions.driverProfileId, ctx.driverProfileId!),
              inArray(tripCommissions.status, ['pending', 'rejected'])
            )
          );

        if (unpaidComms.length === 0) {
          throw new Error('NO_PENDING_COMMISSION');
        }

        const amountPaise = unpaidComms.reduce((s, c) => s + c.adminCommissionPaise, 0);
        if (amountPaise <= 0) {
          throw new Error('NO_PENDING_COMMISSION');
        }

        const rideCount = new Set(unpaidComms.map((c) => c.rideId)).size;
        const commIds = unpaidComms.map((c) => c.id);

        const [settlement] = await tx
          .insert(commissionSettlements)
          .values({
            driverProfileId: ctx.driverProfileId!,
            amountPaise,
            utrNumber: cleanUtr,
            screenshotDataUrl,
            commissionIdsJson: commIds,
            rideCount,
            status: 'payment_verification',
            isDemo: false,
          })
          .returning();

        await tx
          .update(tripCommissions)
          .set({
            status: 'payment_verification',
            settlementId: settlement.id,
            paymentReference: cleanUtr,
            updatedAt: new Date(),
          })
          .where(inArray(tripCommissions.id, commIds));

        // Account stays paused under payment_verification until manual Admin verification
        const updatedDriver = await recalculateDriverCommissionWallet(tx, ctx.driverProfileId!);

        await tx.insert(notifications).values({
          profileId: ctx.profileId,
          title: 'Commission Payment Submitted for Verification',
          body: `UTR ${cleanUtr} for ₹${(amountPaise / 100).toFixed(0)} received. Your account is under Admin review and will be restored once verified.`,
          category: 'payment',
          link: '/driver',
        });

        await writeAuditLog(
          {
            actorProfileId: ctx.profileId,
            actorEmail: ctx.email,
            actorRole: 'driver',
            action: 'DRIVER_COMMISSION_PROOF_SUBMITTED',
            entityType: 'commission_settlements',
            entityId: settlement.id,
            details: { utrNumber: cleanUtr, amountPaise, rideCount },
          },
          tx
        );

        return { settlement, driverProfile: updatedDriver };
      });

      res.status(201).json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SETTLEMENT_ALREADY_PENDING') {
        return res.status(409).json({
          error: 'A commission settlement is already awaiting admin verification. Duplicate submission blocked.',
        });
      }
      if (msg === 'DUPLICATE_UTR') {
        return res.status(409).json({
          error: 'This UTR / UPI transaction reference has already been used.',
        });
      }
      if (msg === 'NO_PENDING_COMMISSION') {
        return res.status(400).json({ error: 'You have no pending commission dues to settle.' });
      }
      console.error('Submit settlement error:', err);
      res.status(500).json({ error: 'Failed to submit commission payment proof' });
    }
  });

  // =========================================================================
  // PUBLISH & COMPLETE / CANCEL RIDES
  // =========================================================================

  app.post('/api/rides', requireAuth, rateLimit(20, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(403).json({ error: 'Please complete Driver Registration before offering a ride.' });
      }

      const {
        vehicleId,
        originCity,
        originAddress,
        originLat,
        originLng,
        destinationCity,
        destinationAddress,
        destinationLat,
        destinationLng,
        departureTime,
        availableSeats,
        pricePerSeatInr,
        distanceKm,
        durationMinutes,
        routePolyline,
        stops,
        luggageAllowance,
        musicPreference,
        smokingAllowed,
        petsAllowed,
        womenOnly,
        instantBook,
        instructions,
      } = req.body as Record<string, unknown>;

      if (typeof originCity !== 'string' || !originCity.trim() || typeof destinationCity !== 'string' || !destinationCity.trim()) {
        return res.status(400).json({ error: 'Origin and destination locations are required.' });
      }

      const [veh] = await db
        .select()
        .from(vehicles)
        .where(
          typeof vehicleId === 'string' && vehicleId
            ? and(eq(vehicles.id, vehicleId), eq(vehicles.driverProfileId, ctx.driverProfileId))
            : eq(vehicles.driverProfileId, ctx.driverProfileId)
        );

      if (!veh) {
        return res.status(400).json({ error: 'No registered vehicle found for your driver profile.' });
      }

      const origFallback = findCityCoordinates(originCity);
      const destFallback = findCityCoordinates(destinationCity);
      const oLat = typeof originLat === 'number' && originLat !== 0 ? originLat : origFallback.lat;
      const oLng = typeof originLng === 'number' && originLng !== 0 ? originLng : origFallback.lng;
      const dLat = typeof destinationLat === 'number' && destinationLat !== 0 ? destinationLat : destFallback.lat;
      const dLng = typeof destinationLng === 'number' && destinationLng !== 0 ? destinationLng : destFallback.lng;

      const calcDist =
        typeof distanceKm === 'number' && distanceKm > 0
          ? Math.round(distanceKm)
          : haversineDistanceKm(oLat, oLng, dLat, dLng);
      const calcMins =
        typeof durationMinutes === 'number' && durationMinutes > 0
          ? Math.round(durationMinutes)
          : Math.max(30, Math.round((calcDist / 65) * 60));

      const seats = Math.max(1, Math.min(veh.seatCapacity, Number(availableSeats || 3)));
      const pricePaise = Math.max(5000, Math.round(Number(pricePerSeatInr || 500) * 100));
      const depDate = departureTime ? new Date(String(departureTime)) : new Date(Date.now() + 3600000);
      if (Number.isNaN(depDate.getTime())) {
        return res.status(400).json({ error: 'Invalid departure date/time.' });
      }
      const arrDate = new Date(depDate.getTime() + calcMins * 60000);

      const created = await db.transaction(async (tx) => {
        // Server-side enforcement: blocked/verification-held drivers cannot publish new rides
        await assertDriverEligibleForNewBookings(tx, ctx.driverProfileId!);

        const [ride] = await tx
          .insert(rides)
          .values({
            driverProfileId: ctx.driverProfileId!,
            vehicleId: veh.id,
            originCity: originCity.trim(),
            originAddress: typeof originAddress === 'string' && originAddress.trim() ? originAddress.trim() : `${originCity.trim()} Central Hub`,
            originLat: oLat,
            originLng: oLng,
            destinationCity: destinationCity.trim(),
            destinationAddress: typeof destinationAddress === 'string' && destinationAddress.trim() ? destinationAddress.trim() : `${destinationCity.trim()} Drop Hub`,
            destinationLat: dLat,
            destinationLng: dLng,
            departureTime: depDate,
            estimatedArrivalTime: arrDate,
            distanceKm: calcDist,
            durationMinutes: calcMins,
            routePolyline: typeof routePolyline === 'string' ? routePolyline : '',
            totalSeats: seats,
            availableSeats: seats,
            pricePerSeatPaise: pricePaise,
            totalTripCostPaise: pricePaise * seats,
            luggageAllowance: typeof luggageAllowance === 'string' && luggageAllowance.trim() ? luggageAllowance.trim() : '1 cabin bag per passenger',
            musicPreference: typeof musicPreference === 'string' && musicPreference.trim() ? musicPreference.trim() : 'Soft instrumental / Bollywood',
            smokingAllowed: Boolean(smokingAllowed),
            petsAllowed: Boolean(petsAllowed),
            womenOnly: Boolean(womenOnly),
            instantBook: Boolean(instantBook),
            instructions: typeof instructions === 'string' ? instructions.trim().slice(0, 500) : '',
            status: 'scheduled',
            isDemo: false,
          })
          .returning();

        if (Array.isArray(stops)) {
          for (let idx = 0; idx < stops.length; idx++) {
            const st = stops[idx] as { city?: string; address?: string };
            if (st?.city?.trim()) {
              const stCoords = findCityCoordinates(st.city);
              await tx.insert(rideStops).values({
                rideId: ride.id,
                stopOrder: idx + 1,
                city: st.city.trim(),
                address: st.address?.trim() || `${st.city.trim()} Highway Stop`,
                lat: stCoords.lat,
                lng: stCoords.lng,
                estimatedArrivalOffsetMins: Math.round(((idx + 1) / (stops.length + 1)) * calcMins),
                segmentPricePaise: Math.round(pricePaise * 0.6),
              });
            }
          }
        }

        const seatLabels = ['Front Passenger', 'Rear Window Left', 'Rear Window Right', 'Rear Middle', 'Third Row Left', 'Third Row Right'];
        for (let s = 1; s <= seats; s++) {
          await tx.insert(rideSeats).values({
            rideId: ride.id,
            seatNumber: s,
            seatLabel: seatLabels[s - 1] || `Seat ${s}`,
            status: 'available',
          });
        }

        return ride;
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: 'RIDE_PUBLISHED',
        entityType: 'rides',
        entityId: created.id,
        details: { originCity, destinationCity, seats, pricePaise },
      });

      const mailCfg = getMailConfigStatus();
      const driverEmailTo = ctx.email;
      const stopCities = Array.isArray(stops)
        ? stops
            .map((s) => ((s as { city?: string })?.city || '').trim())
            .filter(Boolean)
        : [];
      if (mailCfg.configured && driverEmailTo) {
        const offerEmail = buildOfferRideDriverEmailContent({
          driverName: ctx.fullName || 'Driver',
          rideId: created.id,
          originCity: created.originCity,
          originAddress: created.originAddress,
          destinationCity: created.destinationCity,
          destinationAddress: created.destinationAddress,
          departureTime: created.departureTime,
          estimatedArrivalTime: created.estimatedArrivalTime,
          distanceKm: created.distanceKm,
          durationMinutes: created.durationMinutes,
          vehicleLabel: `${veh.makeModel}${veh.registrationNumber ? ` (${veh.registrationNumber})` : ''}`,
          availableSeats: created.availableSeats,
          pricePerSeatPaise: created.pricePerSeatPaise,
          instantBook: created.instantBook,
          stops: stopCities,
          instructions: created.instructions || undefined,
        });
        void sendTransactionalEmail({ to: driverEmailTo, ...offerEmail }).catch(() => {});
      }

      res.status(201).json({
        ride: created,
        emailNotification: {
          sent: mailCfg.configured && Boolean(driverEmailTo),
          fromAddress: mailCfg.adminEmail,
          mailConfigured: mailCfg.configured,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVER_COMMISSION_RESTRICTED') {
        return res.status(403).json({ error: DRIVER_RESTRICTION_MESSAGE });
      }
      if (msg === 'DRIVER_PAYMENT_VERIFICATION_HOLD') {
        return res.status(403).json({ error: DRIVER_VERIFICATION_MESSAGE });
      }
      console.error('Create ride failed:', err);
      res.status(500).json({ error: 'Failed to publish ride' });
    }
  });

  // Update Ride Status — Commission calculated ONLY when ride is marked 'completed'
  app.patch('/api/rides/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const { status, pricePerSeatInr, instructions } = req.body as Record<string, unknown>;

      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found' });

      const isAdmin = ctx.roles.includes('super_admin');
      if (ride.driverProfileId !== ctx.driverProfileId && !isAdmin) {
        return res.status(403).json({ error: 'Only the ride driver can update this trip.' });
      }

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM rides WHERE id = ${rideId} FOR UPDATE`);
        const [currentRide] = await tx.select().from(rides).where(eq(rides.id, rideId));

        if (currentRide.status === 'cancelled' && status === 'completed') {
          throw new Error('CANNOT_COMPLETE_CANCELLED_RIDE');
        }

        const updates: Partial<typeof rides.$inferInsert> = { updatedAt: new Date() };
        if (typeof pricePerSeatInr === 'number' && pricePerSeatInr >= 50 && currentRide.status === 'scheduled') {
          updates.pricePerSeatPaise = Math.round(pricePerSeatInr * 100);
          updates.totalTripCostPaise = updates.pricePerSeatPaise * currentRide.totalSeats;
        }
        if (typeof instructions === 'string') {
          updates.instructions = instructions.trim().slice(0, 500);
        }
        if (typeof status === 'string' && ['scheduled', 'active', 'completed', 'cancelled'].includes(status)) {
          updates.status = status;
        }

        const [saved] = await tx.update(rides).set(updates).where(eq(rides.id, rideId)).returning();

        let walletAfter = null;

        // Calculate 10% platform commission ONLY when ride is marked completed
        if (status === 'completed') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          const rule = await resolveRuleForRide(currentRide, tx);
          const [drv] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.id, currentRide.driverProfileId));

          let createdAnyCommission = false;
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected') continue;
            // Only settle confirmed/accepted/completed bookings (not unaccepted 'requested' ones)
            if (b.bookingStatus === 'requested') continue;

            const calc = calculateTripCommission(b.subtotalPaise, rule);
            const [existingPay] = await tx
              .select()
              .from(payments)
              .where(eq(payments.bookingId, b.id));

            const nextPayStatus =
              b.paymentStatus === 'payu_paid' ||
              b.paymentStatus === 'paytm_paid' ||
              existingPay?.status === 'payu_paid' ||
              existingPay?.status === 'paytm_paid'
                ? 'payu_paid'
                : 'payu_paid';

            await tx
              .update(bookings)
              .set({
                bookingStatus: 'completed',
                paymentMethod: 'payu',
                paymentStatus: nextPayStatus,
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

            await tx
              .update(payments)
              .set({
                paymentMethod: 'payu',
                status: 'payu_paid',
                collectedByDriver: false,
                verifiedServerSide: true,
                updatedAt: new Date(),
              })
              .where(eq(payments.bookingId, b.id));

            const insertedComm = await tx
              .insert(tripCommissions)
              .values({
                bookingId: b.id,
                rideId: currentRide.id,
                driverProfileId: currentRide.driverProfileId,
                passengerProfileId: b.passengerProfileId,
                commissionSettingId: rule.commissionSettingId || null,
                appliedSource: calc.appliedSource,
                commissionType: calc.commissionType,
                commissionPercentage: Math.round(calc.effectivePercent),
                commissionRateSnapshotBps: calc.commissionRateSnapshotBps,
                commissionFixedSnapshotPaise: calc.commissionFixedSnapshotPaise,
                commissionableAmountPaise: calc.commissionableAmountPaise,
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                paymentMethod: 'payu',
                paymentReference: existingPay?.utrReference || existingPay?.paymentRef || '',
                status: 'pending',
                isDemo: b.isDemo,
              })
              .onConflictDoNothing()
              .returning();

            if (insertedComm.length > 0) {
              createdAnyCommission = true;
            }

            await tx
              .insert(driverPayouts)
              .values({
                driverProfileId: currentRide.driverProfileId,
                bookingId: b.id,
                rideId: currentRide.id,
                grossPaise: calc.commissionableAmountPaise,
                commissionDeductedPaise: calc.adminCommissionPaise,
                netPayoutPaise: calc.driverNetPaise,
                payoutStatus: 'paid',
                upiOrBankRef: existingPay?.utrReference || existingPay?.paymentRef || '',
                settledAt: new Date(),
                isDemo: b.isDemo,
              })
              .onConflictDoNothing();
          }

          if (drv) {
            await tx
              .update(driverProfiles)
              .set({ totalTrips: drv.totalTrips + (currentRide.status !== 'completed' ? 1 : 0) })
              .where(eq(driverProfiles.id, drv.id));

            walletAfter = await recalculateDriverCommissionWallet(tx, drv.id);

            if (createdAnyCommission && walletAfter) {
              if (walletAfter.unpaidCompletedRidesCount >= 2) {
                await tx.insert(notifications).values({
                  profileId: drv.profileId,
                  title: 'Action Required: Ride Bookings Suspended',
                  body: DRIVER_RESTRICTION_MESSAGE,
                  category: 'payment',
                  link: '/driver',
                });
              } else if (walletAfter.unpaidCompletedRidesCount === 1) {
                await tx.insert(notifications).values({
                  profileId: drv.profileId,
                  title: 'Platform Commission Added to Wallet',
                  body: DRIVER_WARNING_MESSAGE,
                  category: 'payment',
                  link: '/driver',
                });
              }
            }
          }
        }

        // Cancelled rides generate ZERO commission
        if (status === 'cancelled') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected') continue;
            await tx
              .update(bookings)
              .set({
                bookingStatus: 'cancelled',
                paymentStatus: 'failed',
                adminCommissionPaise: 0,
                cancellationReason: 'Ride cancelled by driver (₹0 commission)',
                cancelledBy: 'driver',
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

            await tx
              .update(payments)
              .set({ status: 'failed', updatedAt: new Date() })
              .where(eq(payments.bookingId, b.id));
          }
        }

        return { ride: saved, wallet: walletAfter };
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: isAdmin ? 'super_admin' : 'driver',
        action: `RIDE_${String(status || 'UPDATED').toUpperCase()}`,
        entityType: 'rides',
        entityId: rideId,
        details: {
          status,
          driverAccountStatus: result.wallet?.accountStatus,
          unpaidRides: result.wallet?.unpaidCompletedRidesCount,
        },
      });

      if ((status === 'completed' || status === 'cancelled') && getMailConfigStatus().configured) {
        const affectedBookings = await db
          .select({ id: bookings.id, bookingStatus: bookings.bookingStatus })
          .from(bookings)
          .where(eq(bookings.rideId, rideId));
        for (const ab of affectedBookings) {
          if (status === 'completed' && ab.bookingStatus === 'completed') {
            void sendBookingLifecycleEmails({
              bookingId: ab.id,
              riderTitle: 'Trip Completed — Thank You for Riding with RideMitra',
            });
          } else if (status === 'cancelled' && ab.bookingStatus === 'cancelled') {
            void sendBookingLifecycleEmails({
              bookingId: ab.id,
              riderTitle: 'Ride Cancelled by Driver',
            });
          }
        }
      }

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'CANNOT_COMPLETE_CANCELLED_RIDE') {
        return res.status(400).json({ error: 'Cancelled rides cannot be marked completed.' });
      }
      console.error('Ride update failed:', err);
      res.status(500).json({ error: 'Failed to update ride' });
    }
  });

  // =========================================================================
  // PAYU PAYMENT GATEWAY — INITIATE, VERIFY, CANCEL & TRIPWISE LEDGER
  // =========================================================================

  app.post('/api/payments/payu/initiate', requireAuth, rateLimit(25, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const body = req.body as {
        purpose?: 'booking' | 'driver_commission';
        bookingId?: string;
        rideId?: string;
        seatsBooked?: number;
        pickupStop?: string;
        dropoffStop?: string;
        passengers?: Array<{ fullName?: string; age?: number; gender?: string }>;
      };

      const purpose = body.purpose === 'driver_commission' ? 'driver_commission' : 'booking';
      const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

      if (purpose === 'driver_commission') {
        if (!ctx.driverProfileId) {
          return res.status(403).json({ error: 'Driver profile required to settle commission.' });
        }
        const unpaidComms = await db
          .select()
          .from(tripCommissions)
          .where(
            and(
              eq(tripCommissions.driverProfileId, ctx.driverProfileId),
              inArray(tripCommissions.status, ['pending', 'rejected'])
            )
          );
        const amountPaise = unpaidComms.reduce((s, c) => s + c.adminCommissionPaise, 0);
        if (unpaidComms.length === 0 || amountPaise <= 0) {
          return res.status(400).json({ error: 'No pending commission balance to pay.' });
        }

        const orderId = `RM-COMM-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        const init = await initiatePayuOrder({
          orderId,
          amountPaise,
          customerId: ctx.profileId,
          customerName: ctx.fullName,
          customerEmail: ctx.email,
          customerPhone: ctx.phone,
          purpose: 'driver_commission',
          description: `RideMitra Driver Commission Settlement (${unpaidComms.length} record(s))`,
          callbackUrl: `${appUrl}/api/payments/payu/callback`,
        });

        return res.json({
          purpose: 'driver_commission',
          ...init,
          rideCount: new Set(unpaidComms.map((c) => c.rideId)).size,
          commissionIds: unpaidComms.map((c) => c.id),
        });
      }

      // Booking payment initiation
      const requestedSeats = Math.max(1, Math.min(6, Math.round(Number(body.seatsBooked || 1))));

      const txResult = await db.transaction(async (tx) => {
        // Retry existing pending PayU booking if bookingId supplied
        if (typeof body.bookingId === 'string' && body.bookingId) {
          const [existingBooking] = await tx
            .select()
            .from(bookings)
            .where(eq(bookings.id, body.bookingId));
          if (!existingBooking || existingBooking.passengerProfileId !== ctx.passengerProfileId) {
            throw new Error('BOOKING_NOT_FOUND');
          }
          if (existingBooking.paymentStatus === 'payu_paid' || existingBooking.paymentStatus === 'paytm_paid') {
            throw new Error('ALREADY_PAID');
          }
          const [ride] = await tx.select().from(rides).where(eq(rides.id, existingBooking.rideId));
          if (!ride) throw new Error('RIDE_NOT_FOUND');

          const orderId = `RM-PYU-${Date.now().toString(36).toUpperCase()}-${crypto
            .randomBytes(2)
            .toString('hex')
            .toUpperCase()}`;

          const [existingPay] = await tx
            .select()
            .from(payments)
            .where(eq(payments.bookingId, existingBooking.id));

          if (existingPay) {
            await tx
              .update(payments)
              .set({
                paymentRef: orderId,
                paymentMethod: 'payu',
                status: 'pending',
                updatedAt: new Date(),
              })
              .where(eq(payments.id, existingPay.id));
          } else {
            await tx.insert(payments).values({
              bookingId: existingBooking.id,
              paymentRef: orderId,
              paymentMethod: 'payu',
              amountPaise: existingBooking.totalPayablePaise,
              currency: 'INR',
              status: 'pending',
              collectedByDriver: false,
              verifiedServerSide: false,
              isDemo: false,
            });
          }

          return {
            booking: existingBooking,
            ride,
            orderId,
            amountPaise: existingBooking.totalPayablePaise,
            calc: {
              commissionableAmountPaise: existingBooking.subtotalPaise,
              adminCommissionPaise: existingBooking.adminCommissionPaise,
              driverNetPaise: existingBooking.driverNetPaise,
            },
          };
        }

        if (typeof body.rideId !== 'string' || !body.rideId) {
          throw new Error('RIDE_ID_REQUIRED');
        }

        const lockedRows = await tx.execute(
          sql`SELECT * FROM rides WHERE id = ${body.rideId} FOR UPDATE`
        );
        const locked = lockedRows.rows[0] as Record<string, unknown> | undefined;
        if (!locked) throw new Error('RIDE_NOT_FOUND');
        if (locked.status !== 'scheduled' && locked.status !== 'active') {
          throw new Error('RIDE_UNAVAILABLE');
        }
        const availSeats = Number(locked.available_seats);
        if (availSeats < requestedSeats) {
          throw new Error('INSUFFICIENT_SEATS');
        }

        const [ride] = await tx.select().from(rides).where(eq(rides.id, body.rideId));
        if (ride.driverProfileId === ctx.driverProfileId) {
          throw new Error('SELF_BOOKING_NOT_ALLOWED');
        }

        await assertDriverEligibleForNewBookings(tx, ride.driverProfileId);

        const subtotalPaise = ride.pricePerSeatPaise * requestedSeats;
        const rule = await resolveRuleForRide(ride, tx);
        const calc = calculateTripCommission(subtotalPaise, rule);

        const [booking] = await tx
          .insert(bookings)
          .values({
            rideId: ride.id,
            passengerProfileId: ctx.passengerProfileId!,
            pickupStop:
              typeof body.pickupStop === 'string' && body.pickupStop.trim()
                ? body.pickupStop.trim()
                : ride.originCity,
            dropoffStop:
              typeof body.dropoffStop === 'string' && body.dropoffStop.trim()
                ? body.dropoffStop.trim()
                : ride.destinationCity,
            seatsBooked: requestedSeats,
            subtotalPaise: calc.commissionableAmountPaise,
            adminCommissionPaise: calc.adminCommissionPaise,
            driverNetPaise: calc.driverNetPaise,
            totalPayablePaise: calc.commissionableAmountPaise,
            paymentMethod: 'payu',
            bookingStatus: 'requested',
            paymentStatus: 'payu_pending',
            isDemo: false,
          })
          .returning();

        await tx
          .update(rides)
          .set({
            availableSeats: ride.availableSeats - requestedSeats,
            updatedAt: new Date(),
          })
          .where(eq(rides.id, ride.id));

        const paxList = Array.isArray(body.passengers) ? body.passengers : [];
        for (let i = 0; i < requestedSeats; i++) {
          const paxItem = paxList[i] || {};
          await tx.insert(bookingPassengers).values({
            bookingId: booking.id,
            fullName: paxItem.fullName?.trim() || ctx.fullName,
            age: Number(paxItem.age || 28),
            gender: paxItem.gender || 'Prefer not to say',
            seatNumber: i + 1,
          });
        }

        const orderId = `RM-PYU-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        await tx.insert(payments).values({
          bookingId: booking.id,
          paymentRef: orderId,
          paymentMethod: 'payu',
          amountPaise: calc.commissionableAmountPaise,
          currency: 'INR',
          status: 'pending',
          collectedByDriver: false,
          verifiedServerSide: false,
          rawPayload: {
            orderId,
            respMsg: 'Initiated via PayU PG',
            txnAmountPaise: calc.commissionableAmountPaise,
          },
          isDemo: false,
        });

        return { booking, ride, orderId, amountPaise: calc.commissionableAmountPaise, calc };
      });

      const init = await initiatePayuOrder({
        orderId: txResult.orderId,
        amountPaise: txResult.amountPaise,
        customerId: ctx.profileId,
        customerName: ctx.fullName,
        customerEmail: ctx.email,
        customerPhone: ctx.phone,
        purpose: 'booking',
        description: `RideMitra ${txResult.ride.originCity} to ${txResult.ride.destinationCity}`,
        callbackUrl: `${appUrl}/api/payments/payu/callback`,
      });

      res.status(201).json({
        purpose: 'booking',
        bookingId: txResult.booking.id,
        rideId: txResult.ride.id,
        ...init,
        breakdown: txResult.calc,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'RIDE_ID_REQUIRED') return res.status(400).json({ error: 'Ride ID is required.' });
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Ride not found.' });
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      if (msg === 'ALREADY_PAID') return res.status(409).json({ error: 'This booking is already paid via PayU PG.' });
      if (msg === 'RIDE_UNAVAILABLE') return res.status(400).json({ error: 'This ride is no longer accepting bookings.' });
      if (msg === 'INSUFFICIENT_SEATS') return res.status(409).json({ error: 'Not enough available seats left on this ride.' });
      if (msg === 'SELF_BOOKING_NOT_ALLOWED') return res.status(400).json({ error: 'Drivers cannot book seats on their own ride.' });
      if (msg === 'DRIVER_COMMISSION_RESTRICTED') {
        return res.status(403).json({
          error: 'This driver is temporarily unavailable until pending platform commission dues are cleared.',
        });
      }
      if (msg === 'DRIVER_PAYMENT_VERIFICATION_HOLD') {
        return res.status(403).json({
          error: 'This driver is awaiting admin commission verification and cannot accept bookings yet.',
        });
      }
      console.error('PayU initiate error:', err);
      res.status(500).json({ error: 'Failed to initiate PayU payment' });
    }
  });

  app.post('/api/payments/payu/verify', requireAuth, rateLimit(25, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const {
        purpose,
        orderId,
        txnToken,
        bookingId,
        paymentMode,
        payerInfo,
        simulateOutcome,
      } = req.body as {
        purpose?: 'booking' | 'driver_commission';
        orderId?: string;
        txnToken?: string;
        bookingId?: string;
        paymentMode?: string;
        payerInfo?: string;
        simulateOutcome?: 'success' | 'failed';
      };

      if (!orderId?.trim()) {
        return res.status(400).json({ error: 'PayU Order ID is required.' });
      }

      const safePurpose = purpose === 'driver_commission' ? 'driver_commission' : 'booking';

      if (safePurpose === 'driver_commission') {
        if (!ctx.driverProfileId) {
          return res.status(403).json({ error: 'Driver profile required.' });
        }
        const unpaidComms = await db
          .select()
          .from(tripCommissions)
          .where(
            and(
              eq(tripCommissions.driverProfileId, ctx.driverProfileId),
              inArray(tripCommissions.status, ['pending', 'rejected'])
            )
          );
        const expectedAmountPaise = unpaidComms.reduce((s, c) => s + c.adminCommissionPaise, 0);
        if (unpaidComms.length === 0 || expectedAmountPaise <= 0) {
          return res.status(400).json({ error: 'No pending commission balance found.' });
        }

        const verifyRes = await verifyPayuOrder({
          orderId: orderId.trim(),
          txnToken,
          expectedAmountPaise,
          paymentMode,
          payerInfo,
          simulateOutcome,
        });

        if (!verifyRes.verified) {
          return res.status(402).json({
            verified: false,
            error: verifyRes.details.respMsg || 'PayU PG transaction failed.',
            payuDetails: verifyRes.details,
          });
        }

        const settled = await db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT id FROM driver_profiles WHERE id = ${ctx.driverProfileId} FOR UPDATE`
          );

          const commIds = unpaidComms.map((c) => c.id);
          const rideCount = new Set(unpaidComms.map((c) => c.rideId)).size;
          const utrOrTxn = verifyRes.details.bankTxnId || verifyRes.details.txnId;
          const receiptSvg = createPayuDigitalReceiptSvg({
            orderId: verifyRes.details.orderId,
            txnId: verifyRes.details.txnId,
            bankTxnId: verifyRes.details.bankTxnId,
            amountInr: expectedAmountPaise / 100,
            driverName: ctx.fullName,
            paymentMode: verifyRes.details.paymentMode,
          });

          const [settlement] = await tx
            .insert(commissionSettlements)
            .values({
              driverProfileId: ctx.driverProfileId!,
              amountPaise: expectedAmountPaise,
              utrNumber: utrOrTxn,
              screenshotDataUrl: receiptSvg,
              commissionIdsJson: commIds,
              rideCount,
              status: 'approved',
              adminNotes: `PayU PG Verified (${verifyRes.details.paymentMode}) · Order ${verifyRes.details.orderId} · Txn ${verifyRes.details.txnId}`,
              reviewedAt: new Date(),
              isDemo: false,
            })
            .returning();

          await tx
            .update(tripCommissions)
            .set({
              status: 'paid',
              paymentMethod: 'payu',
              settlementId: settlement.id,
              paymentReference: verifyRes.details.txnId,
              updatedAt: new Date(),
            })
            .where(inArray(tripCommissions.id, commIds));

          await tx
            .update(driverProfiles)
            .set({ lastPaymentVerifiedAt: new Date(), updatedAt: new Date() })
            .where(eq(driverProfiles.id, ctx.driverProfileId!));

          const updatedWallet = await recalculateDriverCommissionWallet(
            tx,
            ctx.driverProfileId!,
            { clearManualAdminSuspension: false }
          );

          await tx.insert(notifications).values({
            profileId: ctx.profileId,
            title: 'Commission Settled via PayU PG',
            body: `PayU Order ${verifyRes.details.orderId} (₹${(expectedAmountPaise / 100).toFixed(
              0
            )}) verified. Your driver account is active.`,
            category: 'payment',
            link: '/driver',
          });

          await writeAuditLog(
            {
              actorProfileId: ctx.profileId,
              actorEmail: ctx.email,
              actorRole: 'driver',
              action: 'DRIVER_COMMISSION_PAID_PAYU',
              entityType: 'commission_settlements',
              entityId: settlement.id,
              details: { ...verifyRes.details, amountPaise: expectedAmountPaise, rideCount },
            },
            tx
          );

          return { settlement, wallet: updatedWallet };
        });

        return res.json({
          verified: true,
          purpose: 'driver_commission',
          ...settled,
          payuDetails: verifyRes.details,
        });
      }

      // Booking verification
      const [payRow] = await db
        .select()
        .from(payments)
        .where(eq(payments.paymentRef, orderId.trim()));
      const targetBookingId = bookingId || payRow?.bookingId;
      if (!targetBookingId) {
        return res.status(404).json({ error: 'Booking payment record not found.' });
      }

      const [existingBooking] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, targetBookingId));
      if (!existingBooking || existingBooking.passengerProfileId !== ctx.passengerProfileId) {
        return res.status(403).json({ error: 'Not authorized to verify this booking payment.' });
      }

      const verifyRes = await verifyPayuOrder({
        orderId: orderId.trim(),
        txnToken,
        expectedAmountPaise: existingBooking.totalPayablePaise,
        paymentMode,
        payerInfo,
        simulateOutcome,
      });

      const txSaved = await db.transaction(async (tx) => {
        const [ride] = await tx.select().from(rides).where(eq(rides.id, existingBooking.rideId));

        if (!verifyRes.verified) {
          if (verifyRes.details.respCode === 'PENDING') {
            return { booking: existingBooking, payment: payRow || null, ride };
          }

          const [failedBooking] = await tx
            .update(bookings)
            .set({
              bookingStatus: 'cancelled',
              paymentStatus: 'failed',
              cancellationReason: `PayU PG Failed: ${verifyRes.details.respMsg}`,
              cancelledBy: 'system',
              updatedAt: new Date(),
            })
            .where(eq(bookings.id, existingBooking.id))
            .returning();

          if (ride) {
            await tx
              .update(rides)
              .set({
                availableSeats: Math.min(ride.totalSeats, ride.availableSeats + existingBooking.seatsBooked),
                updatedAt: new Date(),
              })
              .where(eq(rides.id, ride.id));
          }

          const [failedPayment] = await tx
            .update(payments)
            .set({
              status: 'failed',
              utrReference: verifyRes.details.txnId,
              verifiedServerSide: true,
              rawPayload: { ...verifyRes.details, bookingId: existingBooking.id, rideId: existingBooking.rideId },
              updatedAt: new Date(),
            })
            .where(eq(payments.bookingId, existingBooking.id))
            .returning();

          return { booking: failedBooking, payment: failedPayment, ride };
        }

        const nextBookingStatus = ride?.instantBook ? 'confirmed' : 'requested';
        const [updatedBooking] = await tx
          .update(bookings)
          .set({
            paymentMethod: 'payu',
            paymentStatus: 'payu_paid',
            bookingStatus: nextBookingStatus,
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, existingBooking.id))
          .returning();

        const [updatedPayment] = await tx
          .update(payments)
          .set({
            paymentRef: verifyRes.details.orderId,
            utrReference: verifyRes.details.bankTxnId || verifyRes.details.txnId,
            paymentMethod: 'payu',
            status: 'payu_paid',
            collectedByDriver: false,
            verifiedServerSide: true,
            rawPayload: {
              ...verifyRes.details,
              bookingId: updatedBooking.id,
              rideId: updatedBooking.rideId,
            },
            updatedAt: new Date(),
          })
          .where(eq(payments.bookingId, updatedBooking.id))
          .returning();

        if (ride) {
          const [drv] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.id, ride.driverProfileId));
          if (drv) {
            await tx.insert(notifications).values({
              profileId: drv.profileId,
              title: ride.instantBook ? 'Instant Seat Confirmed (PayU Paid)' : 'New Booking Request (PayU Paid)',
              body: `${ctx.fullName} paid ₹${(updatedBooking.totalPayablePaise / 100).toFixed(
                0
              )} via PayU PG (${verifyRes.details.paymentMode}) · Order ${verifyRes.details.orderId}.`,
              category: 'booking',
              link: '/driver',
            });
          }

          await tx.insert(notifications).values({
            profileId: ctx.profileId,
            title: ride.instantBook ? 'Seat Confirmed · PayU PG Paid' : 'Booking Request Sent · PayU PG Paid',
            body: `Paid ₹${(updatedBooking.totalPayablePaise / 100).toFixed(0)} for ${ride.originCity} to ${
              ride.destinationCity
            }. PayU Txn ID: ${verifyRes.details.txnId}.`,
            category: 'payment',
            link: '/passenger',
          });
        }

        await writeAuditLog(
          {
            actorProfileId: ctx.profileId,
            actorEmail: ctx.email,
            actorRole: 'passenger',
            action: 'BOOKING_PAID_PAYU',
            entityType: 'payments',
            entityId: updatedPayment?.id || updatedBooking.id,
            details: {
              bookingId: updatedBooking.id,
              rideId: updatedBooking.rideId,
              ...verifyRes.details,
            },
          },
          tx
        );

        return { booking: updatedBooking, payment: updatedPayment, ride };
      });

      if (!verifyRes.verified) {
        return res.status(402).json({
          verified: false,
          error: verifyRes.details.respMsg || 'PayU payment failed.',
          ...txSaved,
          payuDetails: verifyRes.details,
        });
      }

      void sendBookingLifecycleEmails({
        bookingId: txSaved.booking.id,
        riderTitle: txSaved.ride?.instantBook
          ? 'Trip Confirmed & PayU Paid'
          : 'Booking Request Sent (PayU Paid)',
        driverTitle: txSaved.ride?.instantBook
          ? 'New Instant Seat Confirmed (PayU Paid)'
          : 'New Paid Booking Request — Approval Needed',
        paymentRef: verifyRes.details.orderId,
        txnId: verifyRes.details.txnId,
      });

      res.json({
        verified: true,
        purpose: 'booking',
        ...txSaved,
        payuDetails: verifyRes.details,
      });
    } catch (err) {
      console.error('PayU verify error:', err);
      res.status(500).json({ error: 'Failed to verify PayU payment' });
    }
  });

  app.post('/api/payments/payu/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { bookingId } = req.body as { bookingId?: string };
      if (!bookingId) return res.status(400).json({ error: 'Booking ID required.' });

      await db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!booking || booking.passengerProfileId !== ctx.passengerProfileId) return;
        if (!['payu_pending', 'paytm_pending'].includes(booking.paymentStatus) || booking.bookingStatus === 'cancelled') {
          return;
        }

        await tx
          .update(bookings)
          .set({
            bookingStatus: 'cancelled',
            paymentStatus: 'failed',
            cancellationReason: 'PayU checkout closed before payment completion',
            cancelledBy: 'passenger',
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, bookingId));

        await tx
          .update(payments)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(eq(payments.bookingId, bookingId));

        const [ride] = await tx.select().from(rides).where(eq(rides.id, booking.rideId));
        if (ride) {
          await tx
            .update(rides)
            .set({
              availableSeats: Math.min(ride.totalSeats, ride.availableSeats + booking.seatsBooked),
              updatedAt: new Date(),
            })
            .where(eq(rides.id, ride.id));
        }
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Cancel pending PayU booking error:', err);
      res.status(500).json({ error: 'Failed to release pending booking' });
    }
  });

  // Tripwise Payments Ledger (Passenger, Driver, or Super Admin)
  app.get('/api/payments/tripwise', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const requestedRole = String(req.query.role || 'auto').toLowerCase();
      const scope = String(req.query.scope || 'live_and_demo').toLowerCase();
      const statusFilter = String(req.query.status || 'all').toLowerCase();
      const q = String(req.query.q || '').trim().toLowerCase();

      const isAdmin =
        ctx.roles.includes('super_admin') ||
        adminHasPermission(req.adminUser, 'tripwise_payments');
      let effectiveRole: 'admin' | 'driver' | 'passenger' = 'passenger';
      if (requestedRole === 'admin' && isAdmin) effectiveRole = 'admin';
      else if (requestedRole === 'driver' && ctx.driverProfileId) effectiveRole = 'driver';
      else if (requestedRole === 'auto') {
        if (isAdmin && req.query.admin === 'true') effectiveRole = 'admin';
        else if (ctx.driverProfileId) effectiveRole = 'driver';
      }

      const rows = await db
        .select({
          booking: bookings,
          ride: rides,
          passengerName: profiles.fullName,
          passengerEmail: profiles.email,
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .orderBy(desc(rides.departureTime), desc(bookings.createdAt));

      const allPayRows = await db.select().from(payments);
      const payByBooking = new Map(allPayRows.map((p) => [p.bookingId, p]));

      const allCommRows = await db.select().from(tripCommissions);
      const commByBooking = new Map(allCommRows.map((c) => [c.bookingId, c]));

      const allDrivers = await db
        .select({
          driverProfileId: driverProfiles.id,
          fullName: profiles.fullName,
          phone: profiles.phone,
        })
        .from(driverProfiles)
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id));
      const driverById = new Map(allDrivers.map((d) => [d.driverProfileId, d]));

      const allVehicles = await db.select().from(vehicles);
      const vehicleById = new Map(allVehicles.map((v) => [v.id, v]));

      const roleScopedRows = rows.filter((r) => {
        if (effectiveRole === 'admin') {
          if (scope === 'live') return !r.booking.isDemo;
          if (scope === 'demo') return r.booking.isDemo;
          return true;
        }
        if (effectiveRole === 'driver') {
          return r.ride.driverProfileId === ctx.driverProfileId;
        }
        return r.booking.passengerProfileId === ctx.passengerProfileId;
      });

      const tripMap = new Map<
        string,
        {
          rideId: string;
          originCity: string;
          destinationCity: string;
          departureTime: string;
          rideStatus: string;
          distanceKm: number;
          pricePerSeatPaise: number;
          driverName: string;
          vehicleModel: string;
          registrationNumber: string;
          isDemo: boolean;
          totalBookings: number;
          paidBookingsCount: number;
          totalFarePaise: number;
          totalPaidPaise: number;
          totalDriverNetPaise: number;
          totalCommissionPaise: number;
          commissionPaidPaise: number;
          commissionPendingPaise: number;
          payments: Array<Record<string, unknown>>;
        }
      >();

      for (const r of roleScopedRows) {
        const pay = payByBooking.get(r.booking.id);
        const comm = commByBooking.get(r.booking.id);
        const raw = (pay?.rawPayload || {}) as Record<string, unknown>;
        const payStatus = pay?.status || r.booking.paymentStatus || 'pending';
        const isPaid = payStatus === 'payu_paid' || payStatus === 'paytm_paid';

        if (statusFilter !== 'all') {
          if ((statusFilter === 'payu_paid' || statusFilter === 'paytm_paid') && !isPaid) continue;
          if (statusFilter === 'pending' && !['pending', 'payu_pending', 'paytm_pending'].includes(payStatus)) continue;
          if (statusFilter === 'failed' && payStatus !== 'failed') continue;
          if (statusFilter === 'refunded' && payStatus !== 'refunded') continue;
        }

        const drv = driverById.get(r.ride.driverProfileId);
        const veh = vehicleById.get(r.ride.vehicleId);
        const orderId = String(raw.orderId || pay?.paymentRef || '');
        const txnId = String(raw.txnId || '');
        const bankTxnId = String(raw.bankTxnId || pay?.utrReference || '');
        const paymentMode = String(raw.paymentMode || 'UPI');
        const gatewayName = String(raw.gatewayName || 'PAYU_PG');
        const respCode = String(raw.respCode || (isPaid ? '00' : '02'));
        const respMsg = String(raw.respMsg || (isPaid ? 'Payment Captured' : 'Pending'));
        const txnDate = String(raw.txnDate || pay?.updatedAt || r.booking.createdAt);

        if (q) {
          const hay = `${r.ride.originCity} ${r.ride.destinationCity} ${r.passengerName} ${
            drv?.fullName || ''
          } ${orderId} ${txnId} ${bankTxnId} ${paymentMode}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }

        if (!tripMap.has(r.ride.id)) {
          tripMap.set(r.ride.id, {
            rideId: r.ride.id,
            originCity: r.ride.originCity,
            destinationCity: r.ride.destinationCity,
            departureTime: new Date(r.ride.departureTime).toISOString(),
            rideStatus: r.ride.status,
            distanceKm: r.ride.distanceKm,
            pricePerSeatPaise: r.ride.pricePerSeatPaise,
            driverName: drv?.fullName || 'RideMitra Driver',
            vehicleModel: veh?.makeModel || 'Sedan',
            registrationNumber:
              effectiveRole === 'passenger' &&
              !['confirmed', 'completed'].includes(r.booking.bookingStatus)
                ? 'Verified Plate'
                : veh?.registrationNumber || '',
            isDemo: r.ride.isDemo,
            totalBookings: 0,
            paidBookingsCount: 0,
            totalFarePaise: 0,
            totalPaidPaise: 0,
            totalDriverNetPaise: 0,
            totalCommissionPaise: 0,
            commissionPaidPaise: 0,
            commissionPendingPaise: 0,
            payments: [],
          });
        }

        const bucket = tripMap.get(r.ride.id)!;
        const isActiveBooking = !['cancelled', 'rejected'].includes(r.booking.bookingStatus);

        bucket.totalBookings += 1;
        if (isPaid) bucket.paidBookingsCount += 1;
        if (isActiveBooking) {
          bucket.totalFarePaise += r.booking.totalPayablePaise;
          bucket.totalDriverNetPaise += r.booking.driverNetPaise;
          bucket.totalCommissionPaise += r.booking.adminCommissionPaise;
        }
        if (isPaid) {
          bucket.totalPaidPaise += pay?.amountPaise ?? r.booking.totalPayablePaise;
        }
        if (comm && comm.status !== 'reversed') {
          if (comm.status === 'paid') bucket.commissionPaidPaise += comm.adminCommissionPaise;
          else bucket.commissionPendingPaise += comm.adminCommissionPaise;
        }

        const gatewayDetails = {
          orderId,
          txnId,
          bankTxnId,
          paymentMode,
          gatewayName,
          respCode,
          respMsg,
          txnDate,
          mid: String(raw.mid || 'RM_PAYU_SANDBOX'),
          checksumVerified: Boolean(raw.checksumVerified ?? true),
          oauthVerified: Boolean(raw.oauthVerified ?? false),
          mode: String(raw.mode || 'sandbox'),
        };

        bucket.payments.push({
          bookingId: r.booking.id,
          paymentId: pay?.id || null,
          passengerName: r.passengerName,
          seatsBooked: r.booking.seatsBooked,
          pickupStop: r.booking.pickupStop,
          dropoffStop: r.booking.dropoffStop,
          bookingStatus: r.booking.bookingStatus,
          paymentStatus: payStatus,
          paymentMethod: pay?.paymentMethod || r.booking.paymentMethod || 'payu',
          amountPaise: pay?.amountPaise ?? r.booking.totalPayablePaise,
          driverNetPaise: r.booking.driverNetPaise,
          adminCommissionPaise: r.booking.adminCommissionPaise,
          commissionStatus: comm?.status || (r.ride.status === 'completed' ? 'pending' : 'unsettled'),
          verifiedServerSide: Boolean(pay?.verifiedServerSide),
          payuDetails: gatewayDetails,
          createdAt: new Date(r.booking.createdAt).toISOString(),
        });
      }

      const trips = Array.from(tripMap.values());
      const summary = {
        totalTrips: trips.length,
        totalTransactions: trips.reduce((s, t) => s + t.totalBookings, 0),
        paidTransactions: trips.reduce((s, t) => s + t.paidBookingsCount, 0),
        totalPaidPaise: trips.reduce((s, t) => s + t.totalPaidPaise, 0),
        totalDriverNetPaise: trips.reduce((s, t) => s + t.totalDriverNetPaise, 0),
        totalCommissionPaise: trips.reduce((s, t) => s + t.totalCommissionPaise, 0),
      };

      res.json({ role: effectiveRole, summary, trips });
    } catch (err) {
      console.error('Tripwise payments error:', err);
      res.status(500).json({ error: 'Failed to load tripwise payments' });
    }
  });

  // =========================================================================
  // BOOKINGS — PAYU PAYMENT GATEWAY ONLY
  // =========================================================================

  app.post('/api/bookings', requireAuth, rateLimit(20, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { rideId, seatsBooked, pickupStop, dropoffStop, passengers } =
        req.body as Record<string, unknown>;

      if (typeof rideId !== 'string' || !rideId) {
        return res.status(400).json({ error: 'Ride ID is required.' });
      }
      const requestedSeats = Math.max(1, Math.min(6, Math.round(Number(seatsBooked || 1))));
      const safeMethod = 'payu';

      const txResult = await db.transaction(async (tx) => {
        const lockedRows = await tx.execute(
          sql`SELECT * FROM rides WHERE id = ${rideId} FOR UPDATE`
        );
        const locked = lockedRows.rows[0] as Record<string, unknown> | undefined;
        if (!locked) throw new Error('RIDE_NOT_FOUND');
        if (locked.status !== 'scheduled' && locked.status !== 'active') {
          throw new Error('RIDE_UNAVAILABLE');
        }
        const availSeats = Number(locked.available_seats);
        if (availSeats < requestedSeats) {
          throw new Error('INSUFFICIENT_SEATS');
        }

        const [ride] = await tx.select().from(rides).where(eq(rides.id, rideId));
        if (ride.driverProfileId === ctx.driverProfileId) {
          throw new Error('SELF_BOOKING_NOT_ALLOWED');
        }

        await assertDriverEligibleForNewBookings(tx, ride.driverProfileId);

        const subtotalPaise = ride.pricePerSeatPaise * requestedSeats;
        const rule = await resolveRuleForRide(ride, tx);
        const calc = calculateTripCommission(subtotalPaise, rule);

        const [booking] = await tx
          .insert(bookings)
          .values({
            rideId: ride.id,
            passengerProfileId: ctx.passengerProfileId!,
            pickupStop:
              typeof pickupStop === 'string' && pickupStop.trim()
                ? pickupStop.trim()
                : ride.originCity,
            dropoffStop:
              typeof dropoffStop === 'string' && dropoffStop.trim()
                ? dropoffStop.trim()
                : ride.destinationCity,
            seatsBooked: requestedSeats,
            subtotalPaise: calc.commissionableAmountPaise,
            adminCommissionPaise: calc.adminCommissionPaise,
            driverNetPaise: calc.driverNetPaise,
            totalPayablePaise: calc.commissionableAmountPaise,
            paymentMethod: safeMethod,
            bookingStatus: 'requested',
            paymentStatus: 'payu_pending',
            isDemo: false,
          })
          .returning();

        await tx
          .update(rides)
          .set({
            availableSeats: ride.availableSeats - requestedSeats,
            updatedAt: new Date(),
          })
          .where(eq(rides.id, ride.id));

        const paxList = Array.isArray(passengers) ? passengers : [];
        for (let i = 0; i < requestedSeats; i++) {
          const paxItem = (paxList[i] || {}) as { fullName?: string; age?: number; gender?: string };
          await tx.insert(bookingPassengers).values({
            bookingId: booking.id,
            fullName: paxItem.fullName?.trim() || ctx.fullName,
            age: Number(paxItem.age || 28),
            gender: paxItem.gender || 'Prefer not to say',
            seatNumber: i + 1,
          });
        }

        const orderId = `RM-PYU-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        const [payment] = await tx
          .insert(payments)
          .values({
            bookingId: booking.id,
            paymentRef: orderId,
            paymentMethod: safeMethod,
            amountPaise: calc.commissionableAmountPaise,
            currency: 'INR',
            status: 'pending',
            collectedByDriver: false,
            verifiedServerSide: false,
            isDemo: false,
          })
          .returning();

        return { booking, payment, ride, calc };
      });

      res.status(201).json({
        booking: txResult.booking,
        payment: txResult.payment,
        breakdown: txResult.calc,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Ride not found.' });
      if (msg === 'RIDE_UNAVAILABLE') return res.status(400).json({ error: 'This ride is no longer accepting bookings.' });
      if (msg === 'INSUFFICIENT_SEATS') return res.status(409).json({ error: 'Not enough available seats left on this ride.' });
      if (msg === 'SELF_BOOKING_NOT_ALLOWED') return res.status(400).json({ error: 'Drivers cannot book seats on their own ride.' });
      if (msg === 'DRIVER_COMMISSION_RESTRICTED') {
        return res.status(403).json({
          error: 'This driver is temporarily unavailable until pending platform commission dues are cleared.',
        });
      }
      if (msg === 'DRIVER_PAYMENT_VERIFICATION_HOLD') {
        return res.status(403).json({
          error: 'This driver is awaiting admin commission verification and cannot accept bookings yet.',
        });
      }
      console.error('Booking creation error:', err);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  });

  app.get('/api/bookings/my', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          booking: bookings,
          ride: rides,
          driverUser: {
            fullName: profiles.fullName,
            avatarUrl: profiles.avatarUrl,
            phone: profiles.phone,
          },
          vehicle: {
            makeModel: vehicles.makeModel,
            vehicleType: vehicles.vehicleType,
            registrationNumber: vehicles.registrationNumber,
            color: vehicles.color,
          },
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(eq(bookings.passengerProfileId, ctx.passengerProfileId!))
        .orderBy(desc(bookings.createdAt));

      const payRows = await db.select().from(payments);
      const payMap = new Map(payRows.map((p) => [p.bookingId, p]));

      const enriched = rows.map((r) => ({
        ...r.booking,
        ride: {
          ...r.ride,
          driverName: r.driverUser.fullName,
          driverAvatar: r.driverUser.avatarUrl,
          driverPhone:
            r.booking.bookingStatus === 'confirmed' || r.booking.bookingStatus === 'completed'
              ? r.driverUser.phone
              : 'Shared after confirmation',
          vehicle: {
            makeModel: r.vehicle.makeModel,
            vehicleType: r.vehicle.vehicleType,
            color: r.vehicle.color,
            registrationNumber:
              r.booking.bookingStatus === 'confirmed' || r.booking.bookingStatus === 'completed'
                ? r.vehicle.registrationNumber
                : 'Verified Plate',
          },
        },
        payment: payMap.get(r.booking.id) || null,
      }));

      res.json({ bookings: enriched });
    } catch (err) {
      console.error('Failed to fetch passenger bookings:', err);
      res.status(500).json({ error: 'Failed to load your bookings' });
    }
  });

  app.patch('/api/bookings/:id/decision', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const bookingId = req.params.id;
      const { decision } = req.body as { decision?: 'accept' | 'reject' };

      if (decision !== 'accept' && decision !== 'reject') {
        return res.status(400).json({ error: 'Decision must be accept or reject.' });
      }

      const updated = await db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!booking) throw new Error('BOOKING_NOT_FOUND');

        const [ride] = await tx.select().from(rides).where(eq(rides.id, booking.rideId));
        if (!ride || ride.driverProfileId !== ctx.driverProfileId) {
          throw new Error('FORBIDDEN');
        }

        if (decision === 'accept') {
          // Restricted drivers cannot accept new bookings
          await assertDriverEligibleForNewBookings(tx, ctx.driverProfileId!);

          const [saved] = await tx
            .update(bookings)
            .set({ bookingStatus: 'confirmed', updatedAt: new Date() })
            .where(eq(bookings.id, bookingId))
            .returning();

          const [paxProf] = await tx
            .select()
            .from(passengerProfiles)
            .where(eq(passengerProfiles.id, booking.passengerProfileId));
          if (paxProf) {
            await tx.insert(notifications).values({
              profileId: paxProf.profileId,
              title: 'Seat Confirmed by Driver',
              body: `Driver confirmed your seat on ${ride.originCity} to ${ride.destinationCity} (${
                ['payu_paid', 'paytm_paid'].includes(booking.paymentStatus) ? 'PayU PG Paid' : 'PayU PG'
              }).`,
              category: 'booking',
              link: '/passenger',
            });
          }
          return saved;
        } else {
          const [saved] = await tx
            .update(bookings)
            .set({
              bookingStatus: 'rejected',
              paymentStatus: 'failed',
              cancellationReason: 'Declined by driver',
              cancelledBy: 'driver',
              updatedAt: new Date(),
            })
            .where(eq(bookings.id, bookingId))
            .returning();

          await tx
            .update(rides)
            .set({
              availableSeats: Math.min(ride.totalSeats, ride.availableSeats + booking.seatsBooked),
              updatedAt: new Date(),
            })
            .where(eq(rides.id, ride.id));

          return saved;
        }
      });

      void sendBookingLifecycleEmails({
        bookingId: updated.id,
        riderTitle:
          decision === 'accept'
            ? 'Seat Confirmed by Driver'
            : 'Booking Request Declined by Driver',
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      if (msg === 'FORBIDDEN') return res.status(403).json({ error: 'Only the ride driver can manage this request.' });
      if (msg === 'DRIVER_COMMISSION_RESTRICTED') {
        return res.status(403).json({ error: DRIVER_RESTRICTION_MESSAGE });
      }
      if (msg === 'DRIVER_PAYMENT_VERIFICATION_HOLD') {
        return res.status(403).json({ error: DRIVER_VERIFICATION_MESSAGE });
      }
      console.error('Decision error:', err);
      res.status(500).json({ error: 'Failed to update booking request' });
    }
  });

  app.post('/api/bookings/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const bookingId = req.params.id;
      const { reason } = req.body as { reason?: string };

      const result = await db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!booking) throw new Error('BOOKING_NOT_FOUND');

        const [ride] = await tx.select().from(rides).where(eq(rides.id, booking.rideId));
        const isPassengerOwner = booking.passengerProfileId === ctx.passengerProfileId;
        const isDriverOwner = ride && ride.driverProfileId === ctx.driverProfileId;
        const isAdmin = ctx.roles.includes('super_admin');

        if (!isPassengerOwner && !isDriverOwner && !isAdmin) {
          throw new Error('FORBIDDEN');
        }
        if (booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'completed') {
          throw new Error('CANNOT_CANCEL');
        }

        // Cancelled rides/bookings NEVER generate commission
        const [saved] = await tx
          .update(bookings)
          .set({
            bookingStatus: 'cancelled',
            paymentStatus: 'failed',
            adminCommissionPaise: 0,
            cancellationReason: reason?.trim() || 'Cancelled by user (₹0 commission)',
            cancelledBy: isAdmin ? 'admin' : isDriverOwner ? 'driver' : 'passenger',
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, bookingId))
          .returning();

        if (ride) {
          await tx
            .update(rides)
            .set({
              availableSeats: Math.min(ride.totalSeats, ride.availableSeats + booking.seatsBooked),
              updatedAt: new Date(),
            })
            .where(eq(rides.id, ride.id));
        }

        await tx
          .update(payments)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(eq(payments.bookingId, bookingId));

        return { booking: saved, refund: null };
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: ctx.roles.join(','),
        action: 'BOOKING_CANCELLED',
        entityType: 'bookings',
        entityId: bookingId,
        details: { reason: reason || 'Cancelled', commissionGenerated: 0 },
      });

      void sendBookingLifecycleEmails({
        bookingId,
        riderTitle: 'Booking Cancelled (₹0 Commission)',
        driverTitle: 'Rider Booking Cancelled',
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      if (msg === 'FORBIDDEN') return res.status(403).json({ error: 'Not authorized to cancel this booking.' });
      if (msg === 'CANNOT_CANCEL') return res.status(400).json({ error: 'Booking cannot be cancelled in its current state.' });
      console.error('Cancel booking error:', err);
      res.status(500).json({ error: 'Failed to cancel booking' });
    }
  });

  // =========================================================================
  // REVIEWS, MESSAGES & SUPPORT TICKETS
  // =========================================================================

  app.post('/api/reviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { bookingId, rating, comment } = req.body as {
        bookingId?: string;
        rating?: number;
        comment?: string;
      };
      if (!bookingId || typeof rating !== 'number' || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'Booking ID and rating (1-5) are required.' });
      }

      const [booking] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
      if (!booking || booking.passengerProfileId !== ctx.passengerProfileId) {
        return res.status(403).json({ error: 'You can only review your own completed trips.' });
      }

      const [ride] = await db.select().from(rides).where(eq(rides.id, booking.rideId));
      const [drv] = await db.select().from(driverProfiles).where(eq(driverProfiles.id, ride.driverProfileId));

      const [rev] = await db
        .insert(reviews)
        .values({
          bookingId: booking.id,
          rideId: ride.id,
          reviewerProfileId: ctx.profileId,
          revieweeProfileId: drv.profileId,
          rating: Math.round(rating),
          comment: (comment || '').trim().slice(0, 500),
          isDemo: false,
        })
        .returning();

      const newCount = drv.ratingCount + 1;
      const newAvg = Math.round((drv.ratingAvg * drv.ratingCount + Math.round(rating) * 100) / newCount);
      await db
        .update(driverProfiles)
        .set({ ratingCount: newCount, ratingAvg: newAvg, updatedAt: new Date() })
        .where(eq(driverProfiles.id, drv.id));

      res.status(201).json({ review: rev });
    } catch (err) {
      console.error('Review submission failed:', err);
      res.status(500).json({ error: 'Failed to submit review' });
    }
  });

  app.get('/api/messages/:rideId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rideId = req.params.rideId;
      const rows = await db
        .select({
          id: messages.id,
          rideId: messages.rideId,
          senderProfileId: messages.senderProfileId,
          receiverProfileId: messages.receiverProfileId,
          body: messages.body,
          createdAt: messages.createdAt,
          senderName: profiles.fullName,
        })
        .from(messages)
        .innerJoin(profiles, eq(messages.senderProfileId, profiles.id))
        .where(eq(messages.rideId, rideId))
        .orderBy(messages.createdAt);

      res.json({ messages: rows });
    } catch (err) {
      console.error('Load messages failed:', err);
      res.status(500).json({ error: 'Failed to load messages' });
    }
  });

  app.post('/api/messages', requireAuth, rateLimit(40, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { rideId, receiverProfileId, body } = req.body as {
        rideId?: string;
        receiverProfileId?: string;
        body?: string;
      };
      if (!rideId || !receiverProfileId || !body?.trim()) {
        return res.status(400).json({ error: 'Ride, receiver, and message text are required.' });
      }
      const [msg] = await db
        .insert(messages)
        .values({
          rideId,
          senderProfileId: ctx.profileId,
          receiverProfileId,
          body: body.trim().slice(0, 600),
        })
        .returning();
      res.status(201).json({ message: msg });
    } catch (err) {
      console.error('Send message failed:', err);
      res.status(500).json({ error: 'Failed to send message' });
    }
  });

  app.get('/api/support-tickets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.profileId, req.authUser!.profileId))
        .orderBy(desc(supportTickets.createdAt));
      res.json({ tickets: rows });
    } catch (err) {
      console.error('Load support tickets failed:', err);
      res.status(500).json({ error: 'Failed to load support tickets' });
    }
  });

  app.post('/api/support-tickets', requireAuth, rateLimit(10, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { category, subject, description, priority, rideId, bookingId, reportedProfileId } =
        req.body as Record<string, string>;
      if (!subject?.trim() || !description?.trim()) {
        return res.status(400).json({ error: 'Subject and description are required.' });
      }
      const [ticket] = await db
        .insert(supportTickets)
        .values({
          profileId: ctx.profileId,
          category: category || 'general',
          subject: subject.trim().slice(0, 140),
          description: description.trim().slice(0, 1500),
          priority: priority || (category === 'safety' ? 'high' : 'medium'),
          rideId: rideId || null,
          bookingId: bookingId || null,
          reportedProfileId: reportedProfileId || null,
        })
        .returning();

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: ctx.roles.join(','),
        action: 'SUPPORT_TICKET_CREATED',
        entityType: 'support_tickets',
        entityId: ticket.id,
        details: { category: ticket.category, priority: ticket.priority },
      });

      res.status(201).json({ ticket });
    } catch (err) {
      console.error('Create ticket failed:', err);
      res.status(500).json({ error: 'Failed to submit support ticket' });
    }
  });

  // =========================================================================
  // SUPER ADMIN API ROUTES (Strictly protected by requireRole('super_admin'))
  // =========================================================================

  app.get('/api/admin/overview', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const scope = String(req.query.scope || 'live_and_demo');
      const matchesScope = (isDemo: boolean) => {
        if (scope === 'live') return !isDemo;
        if (scope === 'demo') return isDemo;
        return true;
      };

      const allProfiles = await db.select().from(profiles);
      const allDrivers = await db.select().from(driverProfiles);
      const allPassengers = await db.select().from(passengerProfiles);
      const allRides = await db.select().from(rides);
      const allBookings = await db.select().from(bookings);
      const allCommissions = await db.select().from(tripCommissions);
      const allSettlements = await db.select().from(commissionSettlements);
      const allTickets = await db.select().from(supportTickets);

      const scopedProfiles = allProfiles.filter((x) => matchesScope(x.isDemo));
      const scopedDrivers = allDrivers.filter((x) => matchesScope(x.isDemo));
      const scopedPassengers = allPassengers.filter((x) => matchesScope(x.isDemo));
      const scopedRides = allRides.filter((x) => matchesScope(x.isDemo));
      const scopedBookings = allBookings.filter((x) => matchesScope(x.isDemo));
      const scopedCommissions = allCommissions.filter((x) => matchesScope(x.isDemo));
      const scopedSettlements = allSettlements.filter((x) => matchesScope(x.isDemo));

      const liveCommissionPaise = allCommissions
        .filter((c) => !c.isDemo && c.status !== 'reversed')
        .reduce((s, c) => s + c.adminCommissionPaise, 0);
      const demoCommissionPaise = allCommissions
        .filter((c) => c.isDemo && c.status !== 'reversed')
        .reduce((s, c) => s + c.adminCommissionPaise, 0);

      const totalBookingValuePaise = scopedBookings
        .filter((b) => b.bookingStatus === 'completed')
        .reduce((s, b) => s + b.totalPayablePaise, 0);

      const totalAdminCommissionPaise = scopedCommissions
        .filter((c) => c.status !== 'reversed')
        .reduce((s, c) => s + c.adminCommissionPaise, 0);

      const collectedCommissionPaise = scopedCommissions
        .filter((c) => c.status === 'paid')
        .reduce((s, c) => s + c.adminCommissionPaise, 0);

      const pendingCommissionPaise = scopedCommissions
        .filter((c) => ['pending', 'payment_verification', 'rejected'].includes(c.status))
        .reduce((s, c) => s + c.adminCommissionPaise, 0);

      const now = Date.now();
      const dailySeries = Array.from({ length: 7 }).map((_, idx) => {
        const dayOffset = 6 - idx;
        const d = new Date(now - dayOffset * 86400000);
        const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        const dayKey = d.toISOString().slice(0, 10);
        const dayComms = scopedCommissions.filter(
          (c) => c.status !== 'reversed' && new Date(c.createdAt).toISOString().slice(0, 10) === dayKey
        );
        return {
          label,
          grossPaise: dayComms.reduce((s, c) => s + c.commissionableAmountPaise, 0),
          commissionPaise: dayComms.reduce((s, c) => s + c.adminCommissionPaise, 0),
        };
      });

      const weeklySeries = ['Week -3', 'Week -2', 'Last Week', 'This Week'].map((label, idx) => {
        const startMs = now - (4 - idx) * 7 * 86400000;
        const endMs = now - (3 - idx) * 7 * 86400000;
        const wkComms = scopedCommissions.filter((c) => {
          const ts = new Date(c.createdAt).getTime();
          return c.status !== 'reversed' && ts >= startMs && ts < endMs;
        });
        return {
          label,
          grossPaise: wkComms.reduce((s, c) => s + c.commissionableAmountPaise, 0),
          commissionPaise: wkComms.reduce((s, c) => s + c.adminCommissionPaise, 0),
        };
      });

      const monthlySeries = Array.from({ length: 6 }).map((_, idx) => {
        const d = new Date();
        d.setMonth(d.getMonth() - (5 - idx));
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('en-IN', { month: 'short' });
        const mComms = scopedCommissions.filter(
          (c) => c.status !== 'reversed' && new Date(c.createdAt).toISOString().slice(0, 7) === ym
        );
        return {
          label,
          grossPaise: mComms.reduce((s, c) => s + c.commissionableAmountPaise, 0),
          commissionPaise: mComms.reduce((s, c) => s + c.adminCommissionPaise, 0),
        };
      });

      res.json({
        scope,
        stats: {
          totalUsers: scopedProfiles.length,
          activeDrivers: scopedDrivers.filter((d) => d.accountStatus === 'active' || d.accountStatus === 'payment_pending').length,
          restrictedDrivers: scopedDrivers.filter((d) => d.accountStatus === 'temporarily_restricted').length,
          pendingVerificationCount: scopedSettlements.filter((s) => s.status === 'payment_verification').length,
          pendingDrivers: scopedDrivers.filter((d) => d.licenseStatus === 'pending').length,
          totalPassengers: scopedPassengers.length,
          totalRides: scopedRides.length,
          completedTrips: scopedRides.filter((r) => r.status === 'completed').length,
          cancelledTrips: scopedRides.filter((r) => r.status === 'cancelled').length,
          totalBookingValuePaise,
          totalAdminCommissionPaise,
          collectedCommissionPaise,
          pendingCommissionPaise,
          openSupportTickets: allTickets.filter((t) => t.status === 'open').length,
          liveCommissionPaise,
          demoCommissionPaise,
        },
        charts: {
          daily: dailySeries,
          weekly: weeklySeries,
          monthly: monthlySeries,
        },
      });
    } catch (err) {
      console.error('Admin overview failed:', err);
      res.status(500).json({ error: 'Failed to load admin overview' });
    }
  });

  // Platform UPI & Bank Details Config
  app.get('/api/admin/payment-settings', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const settings = await getOrInitPlatformPaymentSettings();
      res.json({ settings });
    } catch (err) {
      console.error('Load platform payment settings failed:', err);
      res.status(500).json({ error: 'Failed to load platform UPI settings' });
    }
  });

  app.put('/api/admin/payment-settings', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { upiId, accountHolderName, bankName, bankAccountNumber, bankIfsc, paymentInstructions, qrCodeDataUrl } =
        req.body as Record<string, string>;

      if (!upiId?.trim() || !upiId.includes('@')) {
        return res.status(400).json({ error: 'Please enter a valid UPI ID (e.g., ridemitra@upi).' });
      }
      if (!accountHolderName?.trim()) {
        return res.status(400).json({ error: 'Account holder name is required.' });
      }

      const current = await getOrInitPlatformPaymentSettings();
      const generatedQr =
        qrCodeDataUrl?.startsWith('data:image/')
          ? qrCodeDataUrl
          : await generatePlatformUpiQr(
              upiId.trim(),
              accountHolderName.trim(),
              undefined,
              'RideMitra Commission Settlement'
            );

      const [updated] = await db
        .update(platformPaymentSettings)
        .set({
          upiId: upiId.trim(),
          accountHolderName: accountHolderName.trim(),
          bankName: (bankName || '').trim(),
          bankAccountNumber: (bankAccountNumber || '').trim(),
          bankIfsc: (bankIfsc || '').trim().toUpperCase(),
          paymentInstructions:
            paymentInstructions?.trim() ||
            'Pay your pending commission via UPI, then submit UTR reference and screenshot for admin verification.',
          qrCodeDataUrl: generatedQr,
          updatedBy: req.authUser!.profileId,
          updatedAt: new Date(),
        })
        .where(eq(platformPaymentSettings.id, current.id))
        .returning();

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'PLATFORM_UPI_SETTINGS_UPDATED',
        entityType: 'platform_payment_settings',
        entityId: updated.id,
        details: { upiId: updated.upiId, accountHolderName: updated.accountHolderName },
      });

      res.json({ settings: updated });
    } catch (err) {
      console.error('Update platform payment settings failed:', err);
      res.status(500).json({ error: 'Failed to update platform UPI settings' });
    }
  });

  // Full Financial & Commission Management Dataset (with Search & Filters)
  app.get('/api/admin/commission-management', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const paymentStatus = String(req.query.paymentStatus || 'all').trim();
      const fromDate = String(req.query.fromDate || '').trim();
      const toDate = String(req.query.toDate || '').trim();
      const scope = String(req.query.scope || 'live_and_demo').trim();

      const matchesScope = (isDemo: boolean) => {
        if (scope === 'live') return !isDemo;
        if (scope === 'demo') return isDemo;
        return true;
      };

      const driverRows = await db
        .select({
          driver: driverProfiles,
          profile: profiles,
        })
        .from(driverProfiles)
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id));

      const commRows = await db
        .select({
          commission: tripCommissions,
          rideOrigin: rides.originCity,
          rideDest: rides.destinationCity,
          rideDeparture: rides.departureTime,
          bookingStatus: bookings.bookingStatus,
          bookingPaymentStatus: bookings.paymentStatus,
          driverUserName: profiles.fullName,
          driverUserPhone: profiles.phone,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(bookings, eq(tripCommissions.bookingId, bookings.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(tripCommissions.createdAt));

      const settlementRows = await db
        .select({
          settlement: commissionSettlements,
          driverName: profiles.fullName,
          driverPhone: profiles.phone,
          driverEmail: profiles.email,
          driverAccountStatus: driverProfiles.accountStatus,
        })
        .from(commissionSettlements)
        .innerJoin(driverProfiles, eq(commissionSettlements.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(commissionSettlements.createdAt));

      const bookingRows = await db
        .select({
          booking: bookings,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
          departureTime: rides.departureTime,
          driverName: profiles.fullName,
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(bookings.createdAt));

      const scopedDrivers = driverRows.filter((d) => matchesScope(d.driver.isDemo));
      const scopedComms = commRows.filter((c) => matchesScope(c.commission.isDemo));
      const scopedSettlements = settlementRows.filter((s) => matchesScope(s.settlement.isDemo));
      const scopedBookings = bookingRows.filter((b) => matchesScope(b.booking.isDemo));

      const filteredDrivers = scopedDrivers.filter((d) => {
        if (paymentStatus !== 'all' && paymentStatus !== 'paid') {
          if (['active', 'payment_pending', 'temporarily_restricted', 'payment_verification'].includes(paymentStatus)) {
            if (d.driver.accountStatus !== paymentStatus) return false;
          }
        }
        if (q) {
          const hay = `${d.profile.fullName} ${d.profile.phone || ''} ${d.profile.email} ${d.driver.licenseNumber}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const fromMs = fromDate ? new Date(`${fromDate}T00:00:00.000Z`).getTime() : 0;
      const toMs = toDate ? new Date(`${toDate}T23:59:59.999Z`).getTime() : Number.MAX_SAFE_INTEGER;

      const filteredLedger = scopedComms.filter((c) => {
        const ts = new Date(c.commission.createdAt).getTime();
        if (ts < fromMs || ts > toMs) return false;
        if (paymentStatus !== 'all' && ['pending', 'payment_verification', 'paid', 'rejected', 'reversed'].includes(paymentStatus)) {
          if (c.commission.status !== paymentStatus) return false;
        }
        if (q) {
          const hay = `${c.driverUserName} ${c.driverUserPhone || ''} ${c.commission.rideId} ${c.commission.paymentReference || ''} ${c.rideOrigin} ${c.rideDest}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const totalGeneratedPaise = scopedComms
        .filter((c) => c.commission.status !== 'reversed')
        .reduce((s, c) => s + c.commission.adminCommissionPaise, 0);
      const totalCollectedPaise = scopedComms
        .filter((c) => c.commission.status === 'paid')
        .reduce((s, c) => s + c.commission.adminCommissionPaise, 0);
      const totalPendingPaise = scopedComms
        .filter((c) => ['pending', 'payment_verification', 'rejected'].includes(c.commission.status))
        .reduce((s, c) => s + c.commission.adminCommissionPaise, 0);

      res.json({
        summary: {
          totalGeneratedPaise,
          totalCollectedPaise,
          totalPendingPaise,
          cashPaidRidesCount: scopedBookings.filter((b) =>
            ['payu_paid', 'paytm_paid', 'cash_collected', 'upi_paid'].includes(b.booking.paymentStatus)
          ).length,
          pendingVerificationCount: scopedSettlements.filter((s) => s.settlement.status === 'payment_verification').length,
          activeDriversCount: scopedDrivers.filter((d) => d.driver.accountStatus === 'active').length,
          pendingCommissionDriversCount: scopedDrivers.filter((d) => d.driver.pendingCommissionPaise > 0).length,
          restrictedDriversCount: scopedDrivers.filter((d) => d.driver.accountStatus === 'temporarily_restricted').length,
        },
        drivers: filteredDrivers.map((d) => ({
          id: d.driver.id,
          profileId: d.profile.id,
          fullName: d.profile.fullName,
          email: d.profile.email,
          phone: d.profile.phone,
          city: d.profile.city,
          licenseNumber: d.driver.licenseNumber,
          licenseStatus: d.driver.licenseStatus,
          totalTrips: d.driver.totalTrips,
          accountStatus: d.driver.accountStatus,
          unpaidCompletedRidesCount: d.driver.unpaidCompletedRidesCount,
          pendingCommissionPaise: d.driver.pendingCommissionPaise,
          paidCommissionPaise: d.driver.paidCommissionPaise,
          restrictionReason: d.driver.restrictionReason,
          lastPaymentVerifiedAt: d.driver.lastPaymentVerifiedAt,
          isDemo: d.driver.isDemo,
        })),
        settlements: scopedSettlements.map((s) => ({
          ...s.settlement,
          driverName: s.driverName,
          driverPhone: s.driverPhone,
          driverEmail: s.driverEmail,
          driverAccountStatus: s.driverAccountStatus,
        })),
        ledger: filteredLedger.map((c) => ({
          ...c.commission,
          originCity: c.rideOrigin,
          destinationCity: c.rideDest,
          departureTime: c.rideDeparture,
          bookingStatus: c.bookingStatus,
          bookingPaymentStatus: c.bookingPaymentStatus,
          driverName: c.driverUserName,
          driverPhone: c.driverUserPhone,
        })),
        cashRides: scopedBookings.map((b) => ({
          ...b.booking,
          originCity: b.originCity,
          destinationCity: b.destinationCity,
          departureTime: b.departureTime,
          driverName: b.driverName,
        })),
      });
    } catch (err) {
      console.error('Admin commission management error:', err);
      res.status(500).json({ error: 'Failed to load commission management data' });
    }
  });

  app.get('/api/admin/commission-management/export.csv', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const paymentStatus = String(req.query.paymentStatus || 'all').trim();
      const fromDate = String(req.query.fromDate || '').trim();
      const toDate = String(req.query.toDate || '').trim();
      const scope = String(req.query.scope || 'live_and_demo').trim();

      const rows = await db
        .select({
          commission: tripCommissions,
          rideOrigin: rides.originCity,
          rideDest: rides.destinationCity,
          bookingPaymentStatus: bookings.paymentStatus,
          driverName: profiles.fullName,
          driverPhone: profiles.phone,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(bookings, eq(tripCommissions.bookingId, bookings.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(tripCommissions.createdAt));

      const fromMs = fromDate ? new Date(`${fromDate}T00:00:00.000Z`).getTime() : 0;
      const toMs = toDate ? new Date(`${toDate}T23:59:59.999Z`).getTime() : Number.MAX_SAFE_INTEGER;

      const filtered = rows.filter((c) => {
        if (scope === 'live' && c.commission.isDemo) return false;
        if (scope === 'demo' && !c.commission.isDemo) return false;
        const ts = new Date(c.commission.createdAt).getTime();
        if (ts < fromMs || ts > toMs) return false;
        if (paymentStatus !== 'all' && ['pending', 'payment_verification', 'paid', 'rejected', 'reversed'].includes(paymentStatus)) {
          if (c.commission.status !== paymentStatus) return false;
        }
        if (q) {
          const hay = `${c.driverName} ${c.driverPhone || ''} ${c.commission.rideId} ${c.commission.paymentReference || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const headers = [
        'Commission ID',
        'Ride ID',
        'Driver Name',
        'Driver Phone',
        'Corridor',
        'Trip Amount (INR)',
        'Driver Earnings (INR)',
        'Platform Commission (INR)',
        'Passenger Payment',
        'Commission Status',
        'UTR Reference',
        'Record Scope',
        'Created At',
      ];
      const lines = [headers.map(escapeCsvCell).join(',')];
      for (const r of filtered) {
        const c = r.commission;
        lines.push(
          [
            c.id,
            c.rideId,
            r.driverName,
            r.driverPhone || '',
            `${r.rideOrigin} -> ${r.rideDest}`,
            (c.commissionableAmountPaise / 100).toFixed(2),
            (c.driverNetPaise / 100).toFixed(2),
            (c.adminCommissionPaise / 100).toFixed(2),
            `${c.paymentMethod.toUpperCase()} (${r.bookingPaymentStatus})`,
            c.status,
            c.paymentReference || '',
            c.isDemo ? 'Demo' : 'Live',
            new Date(c.createdAt).toISOString(),
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ridemitra-admin-commission-report.csv"');
      res.send(`\uFEFF${lines.join('\n')}`);
    } catch (err) {
      console.error('Admin CSV export failed:', err);
      res.status(500).json({ error: 'Failed to export commission report' });
    }
  });

  app.get('/api/admin/drivers/:id/ledger', requireAuth, requireRole('super_admin'), async (req, res) => {
    try {
      const driverProfileId = req.params.id;
      const [drvRow] = await db
        .select({ driver: driverProfiles, profile: profiles })
        .from(driverProfiles)
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .where(eq(driverProfiles.id, driverProfileId));
      if (!drvRow) return res.status(404).json({ error: 'Driver not found.' });

      const comms = await db
        .select({
          commission: tripCommissions,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
          bookingPaymentStatus: bookings.paymentStatus,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(bookings, eq(tripCommissions.bookingId, bookings.id))
        .where(eq(tripCommissions.driverProfileId, driverProfileId))
        .orderBy(desc(tripCommissions.createdAt));

      const settlements = await db
        .select()
        .from(commissionSettlements)
        .where(eq(commissionSettlements.driverProfileId, driverProfileId))
        .orderBy(desc(commissionSettlements.createdAt));

      res.json({
        driver: { ...drvRow.driver, fullName: drvRow.profile.fullName, phone: drvRow.profile.phone, email: drvRow.profile.email },
        commissions: comms.map((c) => ({
          ...c.commission,
          originCity: c.originCity,
          destinationCity: c.destinationCity,
          bookingPaymentStatus: c.bookingPaymentStatus,
        })),
        settlements,
      });
    } catch (err) {
      console.error('Driver ledger failed:', err);
      res.status(500).json({ error: 'Failed to load driver ledger' });
    }
  });

  app.post('/api/admin/settlements/:id/review', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settlementId = req.params.id;
      const { action, adminNotes } = req.body as {
        action?: 'approve' | 'reject';
        adminNotes?: string;
      };

      if (action !== 'approve' && action !== 'reject') {
        return res.status(400).json({ error: 'Action must be approve or reject.' });
      }

      const result = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM commission_settlements WHERE id = ${settlementId} FOR UPDATE`
        );
        const [settlement] = await tx
          .select()
          .from(commissionSettlements)
          .where(eq(commissionSettlements.id, settlementId));

        if (!settlement) throw new Error('SETTLEMENT_NOT_FOUND');
        if (settlement.status !== 'payment_verification') {
          throw new Error('ALREADY_REVIEWED');
        }

        const [drv] = await tx
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, settlement.driverProfileId));
        if (!drv) throw new Error('DRIVER_NOT_FOUND');

        const commIds = Array.isArray(settlement.commissionIdsJson) ? settlement.commissionIdsJson : [];

        if (action === 'approve') {
          const [updatedSettlement] = await tx
            .update(commissionSettlements)
            .set({
              status: 'approved',
              adminNotes: adminNotes?.trim() || 'Verified & approved by Super Admin.',
              reviewedBy: req.authUser!.profileId,
              reviewedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(commissionSettlements.id, settlementId))
            .returning();

          if (commIds.length > 0) {
            await tx
              .update(tripCommissions)
              .set({
                status: 'paid',
                paymentReference: settlement.utrNumber,
                updatedAt: new Date(),
              })
              .where(inArray(tripCommissions.id, commIds));
          }

          await tx
            .update(driverProfiles)
            .set({ lastPaymentVerifiedAt: new Date(), updatedAt: new Date() })
            .where(eq(driverProfiles.id, drv.id));

          const updatedDriver = await recalculateDriverCommissionWallet(tx, drv.id);

          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: 'Commission Payment Verified — Account Active Again',
            body: `Your UPI payment (UTR ${settlement.utrNumber}) of ₹${(settlement.amountPaise / 100).toFixed(0)} has been verified. Your ride eligibility is now restored.`,
            category: 'payment',
            link: '/driver',
          });

          await writeAuditLog(
            {
              actorProfileId: req.authUser!.profileId,
              actorEmail: req.authUser!.email,
              actorRole: 'super_admin',
              action: 'COMMISSION_SETTLEMENT_APPROVED',
              entityType: 'commission_settlements',
              entityId: settlementId,
              details: {
                driverProfileId: drv.id,
                utrNumber: settlement.utrNumber,
                amountPaise: settlement.amountPaise,
                driverStatusAfter: updatedDriver?.accountStatus,
              },
            },
            tx
          );

          return { settlement: updatedSettlement, driverProfile: updatedDriver };
        } else {
          const rejectReason = adminNotes?.trim() || 'UPI UTR or payment screenshot could not be verified.';
          const [updatedSettlement] = await tx
            .update(commissionSettlements)
            .set({
              status: 'rejected',
              adminNotes: rejectReason,
              reviewedBy: req.authUser!.profileId,
              reviewedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(commissionSettlements.id, settlementId))
            .returning();

          if (commIds.length > 0) {
            await tx
              .update(tripCommissions)
              .set({
                status: 'pending',
                settlementId: null,
                updatedAt: new Date(),
              })
              .where(inArray(tripCommissions.id, commIds));
          }

          const updatedDriver = await recalculateDriverCommissionWallet(tx, drv.id);

          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: 'Commission Payment Verification Rejected',
            body: `Your submission (UTR ${settlement.utrNumber}) was rejected: ${rejectReason}. Please submit a valid UPI payment proof.`,
            category: 'payment',
            link: '/driver',
          });

          await writeAuditLog(
            {
              actorProfileId: req.authUser!.profileId,
              actorEmail: req.authUser!.email,
              actorRole: 'super_admin',
              action: 'COMMISSION_SETTLEMENT_REJECTED',
              entityType: 'commission_settlements',
              entityId: settlementId,
              details: {
                driverProfileId: drv.id,
                utrNumber: settlement.utrNumber,
                reason: rejectReason,
              },
            },
            tx
          );

          return { settlement: updatedSettlement, driverProfile: updatedDriver };
        }
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SETTLEMENT_NOT_FOUND') return res.status(404).json({ error: 'Settlement submission not found.' });
      if (msg === 'ALREADY_REVIEWED') {
        return res.status(409).json({ error: 'This settlement has already been reviewed. Duplicate approval blocked.' });
      }
      console.error('Settlement review failed:', err);
      res.status(500).json({ error: 'Failed to review commission settlement' });
    }
  });

  app.post('/api/admin/drivers/:id/access', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const driverProfileId = req.params.id;
      const { action, reason } = req.body as { action?: 'restrict' | 'restore'; reason?: string };
      if (action !== 'restrict' && action !== 'restore') {
        return res.status(400).json({ error: 'Action must be restrict or restore.' });
      }

      const updated = await db.transaction(async (tx) => {
        const [drv] = await tx
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, driverProfileId));
        if (!drv) throw new Error('DRIVER_NOT_FOUND');

        if (action === 'restrict') {
          const note = `Admin suspended: ${reason?.trim() || 'Manual compliance review'}`;
          const [saved] = await tx
            .update(driverProfiles)
            .set({
              accountStatus: 'temporarily_restricted',
              restrictionReason: note,
              updatedAt: new Date(),
            })
            .where(eq(driverProfiles.id, driverProfileId))
            .returning();

          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: 'Driver Access Temporarily Restricted',
            body: note,
            category: 'safety',
            link: '/driver',
          });

          await writeAuditLog(
            {
              actorProfileId: req.authUser!.profileId,
              actorEmail: req.authUser!.email,
              actorRole: 'super_admin',
              action: 'DRIVER_MANUALLY_RESTRICTED',
              entityType: 'driver_profiles',
              entityId: driverProfileId,
              details: { reason: note },
            },
            tx
          );
          return saved;
        } else {
          // Clear manual admin suspension & recalculate
          const restored = await recalculateDriverCommissionWallet(tx, driverProfileId, {
            clearManualAdminSuspension: true,
          });
          if (restored && restored.unpaidCompletedRidesCount >= 2) {
            throw new Error('CANNOT_RESTORE_UNPAID_DUES');
          }

          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: 'Driver Access Restored',
            body: 'Your RideMitra driver account access has been restored by Super Admin.',
            category: 'system',
            link: '/driver',
          });

          await writeAuditLog(
            {
              actorProfileId: req.authUser!.profileId,
              actorEmail: req.authUser!.email,
              actorRole: 'super_admin',
              action: 'DRIVER_MANUALLY_RESTORED',
              entityType: 'driver_profiles',
              entityId: driverProfileId,
              details: { reason: reason?.trim() || 'Admin manual restore' },
            },
            tx
          );
          return restored;
        }
      });

      res.json({ driverProfile: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVER_NOT_FOUND') return res.status(404).json({ error: 'Driver not found.' });
      if (msg === 'CANNOT_RESTORE_UNPAID_DUES') {
        return res.status(400).json({
          error: 'Driver still has 2+ unpaid completed rides. Verify/settle their commission dues first.',
        });
      }
      console.error('Driver access update failed:', err);
      res.status(500).json({ error: 'Failed to update driver access' });
    }
  });

  app.patch('/api/admin/commissions/ledger/:id/status', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const commId = req.params.id;
      const { status, paymentReference, reason } = req.body as {
        status?: 'pending' | 'paid' | 'reversed';
        paymentReference?: string;
        reason?: string;
      };

      if (!status || !['pending', 'paid', 'reversed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid commission status.' });
      }
      if (!reason?.trim()) {
        return res.status(400).json({ error: 'An audit reason is required when manually modifying payment status.' });
      }

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(tripCommissions)
          .where(eq(tripCommissions.id, commId));
        if (!existing) throw new Error('COMMISSION_NOT_FOUND');

        const [updated] = await tx
          .update(tripCommissions)
          .set({
            status,
            paymentReference:
              typeof paymentReference === 'string' && paymentReference.trim()
                ? paymentReference.trim().toUpperCase()
                : existing.paymentReference,
            reversedPaise: status === 'reversed' ? existing.adminCommissionPaise : 0,
            updatedAt: new Date(),
          })
          .where(eq(tripCommissions.id, commId))
          .returning();

        let wallet = null;
        if (existing.driverProfileId) {
          if (status === 'paid') {
            await tx
              .update(driverProfiles)
              .set({ lastPaymentVerifiedAt: new Date() })
              .where(eq(driverProfiles.id, existing.driverProfileId));
          }
          wallet = await recalculateDriverCommissionWallet(tx, existing.driverProfileId);
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_MANUAL_COMMISSION_STATUS_OVERRIDE',
            entityType: 'trip_commissions',
            entityId: commId,
            details: {
              previousStatus: existing.status,
              newStatus: status,
              paymentReference: updated.paymentReference,
              reason: reason.trim(),
            },
          },
          tx
        );

        return { commission: updated, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'COMMISSION_NOT_FOUND') return res.status(404).json({ error: 'Commission record not found.' });
      console.error('Manual commission status update failed:', err);
      res.status(500).json({ error: 'Failed to update commission status' });
    }
  });

  app.post('/api/admin/settlements/:id/delete', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settlementId = req.params.id;
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(commissionSettlements)
          .where(eq(commissionSettlements.id, settlementId));
        if (!existing) throw new Error('SETTLEMENT_NOT_FOUND');

        const commIds = Array.isArray(existing.commissionIdsJson) ? existing.commissionIdsJson : [];
        if (commIds.length > 0 && existing.status !== 'approved') {
          await tx
            .update(tripCommissions)
            .set({ status: 'pending', settlementId: null, updatedAt: new Date() })
            .where(inArray(tripCommissions.id, commIds));
        } else {
          await tx
            .update(tripCommissions)
            .set({ settlementId: null, updatedAt: new Date() })
            .where(eq(tripCommissions.settlementId, settlementId));
        }

        await tx.delete(commissionSettlements).where(eq(commissionSettlements.id, settlementId));
        const wallet = await recalculateDriverCommissionWallet(tx, existing.driverProfileId);

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_SETTLEMENT_DELETED',
            entityType: 'commission_settlements',
            entityId: settlementId,
            details: { utrNumber: existing.utrNumber, status: existing.status, amountPaise: existing.amountPaise },
          },
          tx
        );

        return { ok: true, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SETTLEMENT_NOT_FOUND') return res.status(404).json({ error: 'Settlement record not found.' });
      console.error('Delete settlement failed:', err);
      res.status(500).json({ error: 'Failed to delete settlement record' });
    }
  });

  app.delete('/api/admin/settlements/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settlementId = req.params.id;
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(commissionSettlements)
          .where(eq(commissionSettlements.id, settlementId));
        if (!existing) throw new Error('SETTLEMENT_NOT_FOUND');

        const commIds = Array.isArray(existing.commissionIdsJson) ? existing.commissionIdsJson : [];
        if (commIds.length > 0 && existing.status !== 'approved') {
          await tx
            .update(tripCommissions)
            .set({ status: 'pending', settlementId: null, updatedAt: new Date() })
            .where(inArray(tripCommissions.id, commIds));
        } else {
          await tx
            .update(tripCommissions)
            .set({ settlementId: null, updatedAt: new Date() })
            .where(eq(tripCommissions.settlementId, settlementId));
        }

        await tx.delete(commissionSettlements).where(eq(commissionSettlements.id, settlementId));
        const wallet = await recalculateDriverCommissionWallet(tx, existing.driverProfileId);

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_SETTLEMENT_DELETED',
            entityType: 'commission_settlements',
            entityId: settlementId,
            details: { utrNumber: existing.utrNumber, status: existing.status, amountPaise: existing.amountPaise },
          },
          tx
        );

        return { ok: true, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SETTLEMENT_NOT_FOUND') return res.status(404).json({ error: 'Settlement record not found.' });
      console.error('Delete settlement failed:', err);
      res.status(500).json({ error: 'Failed to delete settlement record' });
    }
  });

  app.get('/api/admin/users', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const allProfiles = await db.select().from(profiles).orderBy(desc(profiles.createdAt));
      const allRoles = await db.select().from(userRoles);
      const allDrivers = await db.select().from(driverProfiles);
      const allPassengers = await db.select().from(passengerProfiles);
      const allVehicles = await db.select().from(vehicles);
      const allDocs = await db.select().from(vehicleDocuments);

      const rolesMap = new Map<string, string[]>();
      for (const r of allRoles) {
        rolesMap.set(r.profileId, [...(rolesMap.get(r.profileId) || []), r.role]);
      }
      const drvMap = new Map(allDrivers.map((d) => [d.profileId, d]));
      const paxMap = new Map(allPassengers.map((p) => [p.profileId, p]));

      const users = allProfiles.map((p) => {
        const drv = drvMap.get(p.id) || null;
        const pax = paxMap.get(p.id) || null;
        const drvVehicles = drv ? allVehicles.filter((v) => v.driverProfileId === drv.id) : [];
        const vehDocs = drvVehicles.flatMap((v) => allDocs.filter((d) => d.vehicleId === v.id));
        return {
          ...p,
          roles: rolesMap.get(p.id) || ['passenger'],
          driverProfile: drv,
          passengerProfile: pax,
          vehicles: drvVehicles,
          documents: vehDocs,
        };
      });

      res.json({ users });
    } catch (err) {
      console.error('Admin users failed:', err);
      res.status(500).json({ error: 'Failed to load users' });
    }
  });

  app.get('/api/admin/users/:id', requireAuth, requireRole('super_admin'), async (req, res) => {
    try {
      const profileId = req.params.id;
      const [user] = await db.select().from(profiles).where(eq(profiles.id, profileId));
      if (!user) return res.status(404).json({ error: 'User not found.' });

      const roleRows = await db.select().from(userRoles).where(eq(userRoles.profileId, profileId));
      const [drv] = await db.select().from(driverProfiles).where(eq(driverProfiles.profileId, profileId));
      const [pax] = await db.select().from(passengerProfiles).where(eq(passengerProfiles.profileId, profileId));
      const userVehicles = drv
        ? await db.select().from(vehicles).where(eq(vehicles.driverProfileId, drv.id))
        : [];
      const userDocs =
        userVehicles.length > 0
          ? await db
              .select()
              .from(vehicleDocuments)
              .where(inArray(vehicleDocuments.vehicleId, userVehicles.map((v) => v.id)))
          : [];
      const userRides = drv
        ? await db.select().from(rides).where(eq(rides.driverProfileId, drv.id)).orderBy(desc(rides.departureTime)).limit(15)
        : [];
      const userBookings = pax
        ? await db
            .select({
              booking: bookings,
              originCity: rides.originCity,
              destinationCity: rides.destinationCity,
              departureTime: rides.departureTime,
            })
            .from(bookings)
            .innerJoin(rides, eq(bookings.rideId, rides.id))
            .where(eq(bookings.passengerProfileId, pax.id))
            .orderBy(desc(bookings.createdAt))
            .limit(15)
        : [];

      res.json({
        user: {
          ...user,
          roles: roleRows.map((r) => r.role),
          driverProfile: drv || null,
          passengerProfile: pax || null,
          vehicles: userVehicles,
          documents: userDocs,
          rides: userRides,
          bookings: userBookings.map((b) => ({
            ...b.booking,
            originCity: b.originCity,
            destinationCity: b.destinationCity,
            departureTime: b.departureTime,
          })),
        },
      });
    } catch (err) {
      console.error('Admin user detail failed:', err);
      res.status(500).json({ error: 'Failed to load user details' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const profileId = req.params.id;
      const body = req.body as {
        fullName?: string;
        phone?: string;
        city?: string;
        state?: string;
        bio?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
        mobileVerified?: boolean;
        emailVerified?: boolean;
        isDemo?: boolean;
        roles?: string[];
        driverUpdates?: {
          licenseNumber?: string;
          licenseStatus?: 'pending' | 'verified' | 'rejected';
          aadhaarLast4?: string;
          accountStatus?: 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification';
          restrictionReason?: string;
          instantBookDefault?: boolean;
        };
        vehicleUpdates?: {
          id?: string;
          makeModel?: string;
          registrationNumber?: string;
          vehicleType?: string;
          color?: string;
          seatCapacity?: number;
          acAvailable?: boolean;
          verificationStatus?: 'pending' | 'verified' | 'rejected';
        };
      };

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(profiles).where(eq(profiles.id, profileId));
        if (!existing) throw new Error('USER_NOT_FOUND');

        const profileUpdates: Partial<typeof profiles.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
          profileUpdates.fullName = body.fullName.trim().slice(0, 120);
        }
        if (typeof body.phone === 'string') {
          const cleaned = body.phone.trim();
          if (cleaned && !/^[+\d\s-]{6,20}$/.test(cleaned)) {
            throw new Error('INVALID_PHONE');
          }
          profileUpdates.phone = cleaned;
        }
        if (typeof body.city === 'string' && body.city.trim()) {
          profileUpdates.city = body.city.trim().slice(0, 80);
        }
        if (typeof body.state === 'string' && body.state.trim()) {
          profileUpdates.state = body.state.trim().slice(0, 80);
        }
        if (typeof body.bio === 'string') {
          profileUpdates.bio = body.bio.trim().slice(0, 500);
        }
        if (typeof body.emergencyContactName === 'string') {
          profileUpdates.emergencyContactName = body.emergencyContactName.trim().slice(0, 100);
        }
        if (typeof body.emergencyContactPhone === 'string') {
          profileUpdates.emergencyContactPhone = body.emergencyContactPhone.trim().slice(0, 25);
        }
        if (typeof body.mobileVerified === 'boolean') {
          profileUpdates.mobileVerified = body.mobileVerified;
        }
        if (typeof body.emailVerified === 'boolean') {
          profileUpdates.emailVerified = body.emailVerified;
        }
        if (typeof body.isDemo === 'boolean') {
          profileUpdates.isDemo = body.isDemo;
        }

        const [updatedProfile] = await tx
          .update(profiles)
          .set(profileUpdates)
          .where(eq(profiles.id, profileId))
          .returning();

        // Roles synchronization
        let finalRoles: string[] | undefined;
        if (Array.isArray(body.roles)) {
          const allowed = new Set(['passenger', 'driver', 'super_admin']);
          const cleanRoles = Array.from(new Set(body.roles.filter((r) => allowed.has(r))));
          if (cleanRoles.length === 0) cleanRoles.push('passenger');
          if (profileId === req.authUser!.profileId && !cleanRoles.includes('super_admin')) {
            throw new Error('CANNOT_DEMOTE_SELF');
          }
          await tx.delete(userRoles).where(eq(userRoles.profileId, profileId));
          await tx.insert(userRoles).values(cleanRoles.map((role) => ({ profileId, role })));
          finalRoles = cleanRoles;

          if (cleanRoles.includes('passenger')) {
            await tx
              .insert(passengerProfiles)
              .values({ profileId, preferredCity: updatedProfile.city || 'Hyderabad', isDemo: updatedProfile.isDemo })
              .onConflictDoNothing();
          }
          if (cleanRoles.includes('driver')) {
            const [existingDrv] = await tx
              .select()
              .from(driverProfiles)
              .where(eq(driverProfiles.profileId, profileId));
            if (!existingDrv) {
              await tx.insert(driverProfiles).values({
                profileId,
                licenseNumber: body.driverUpdates?.licenseNumber?.trim().toUpperCase() || `TS09-PENDING-${profileId.slice(0, 6).toUpperCase()}`,
                licenseStatus: body.driverUpdates?.licenseStatus || 'pending',
                aadhaarLast4: body.driverUpdates?.aadhaarLast4?.trim().slice(0, 4) || '',
                accountStatus: body.driverUpdates?.accountStatus || 'active',
                isDemo: updatedProfile.isDemo,
              });
            }
          }
        }

        // Driver updates if present
        let updatedDriver = null;
        if (body.driverUpdates) {
          const [drv] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.profileId, profileId));
          if (drv) {
            const drvSet: Partial<typeof driverProfiles.$inferInsert> = { updatedAt: new Date() };
            if (typeof body.driverUpdates.licenseNumber === 'string' && body.driverUpdates.licenseNumber.trim()) {
              drvSet.licenseNumber = body.driverUpdates.licenseNumber.trim().toUpperCase();
            }
            if (
              body.driverUpdates.licenseStatus &&
              ['pending', 'verified', 'rejected'].includes(body.driverUpdates.licenseStatus)
            ) {
              drvSet.licenseStatus = body.driverUpdates.licenseStatus;
            }
            if (typeof body.driverUpdates.aadhaarLast4 === 'string') {
              drvSet.aadhaarLast4 = body.driverUpdates.aadhaarLast4.trim().slice(0, 4);
            }
            if (typeof body.driverUpdates.instantBookDefault === 'boolean') {
              drvSet.instantBookDefault = body.driverUpdates.instantBookDefault;
            }
            if (
              body.driverUpdates.accountStatus &&
              ['active', 'payment_pending', 'temporarily_restricted', 'payment_verification'].includes(
                body.driverUpdates.accountStatus
              )
            ) {
              drvSet.accountStatus = body.driverUpdates.accountStatus;
              if (body.driverUpdates.accountStatus === 'temporarily_restricted') {
                drvSet.restrictionReason =
                  body.driverUpdates.restrictionReason?.trim() ||
                  (drv.restrictionReason || 'Admin suspended: Manual review');
                if (!drvSet.restrictionReason.startsWith('Admin suspended:')) {
                  drvSet.restrictionReason = `Admin suspended: ${drvSet.restrictionReason}`;
                }
              } else if (body.driverUpdates.accountStatus === 'active') {
                drvSet.restrictionReason = '';
              }
            } else if (typeof body.driverUpdates.restrictionReason === 'string') {
              drvSet.restrictionReason = body.driverUpdates.restrictionReason.trim();
            }

            [updatedDriver] = await tx
              .update(driverProfiles)
              .set(drvSet)
              .where(eq(driverProfiles.id, drv.id))
              .returning();
          }
        }

        // Vehicle updates if present
        let updatedVehicle = null;
        if (body.vehicleUpdates) {
          const [drv] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.profileId, profileId));
          if (drv) {
            const targetVeh = body.vehicleUpdates.id
              ? (await tx.select().from(vehicles).where(and(eq(vehicles.id, body.vehicleUpdates.id), eq(vehicles.driverProfileId, drv.id))))[0]
              : (await tx.select().from(vehicles).where(eq(vehicles.driverProfileId, drv.id)))[0];

            if (targetVeh) {
              const vehSet: Partial<typeof vehicles.$inferInsert> = { updatedAt: new Date() };
              if (typeof body.vehicleUpdates.makeModel === 'string' && body.vehicleUpdates.makeModel.trim()) {
                vehSet.makeModel = body.vehicleUpdates.makeModel.trim();
              }
              if (
                typeof body.vehicleUpdates.registrationNumber === 'string' &&
                body.vehicleUpdates.registrationNumber.trim()
              ) {
                vehSet.registrationNumber = body.vehicleUpdates.registrationNumber.trim().toUpperCase();
              }
              if (typeof body.vehicleUpdates.vehicleType === 'string' && body.vehicleUpdates.vehicleType.trim()) {
                vehSet.vehicleType = body.vehicleUpdates.vehicleType.trim().toLowerCase();
              }
              if (typeof body.vehicleUpdates.color === 'string' && body.vehicleUpdates.color.trim()) {
                vehSet.color = body.vehicleUpdates.color.trim();
              }
              if (typeof body.vehicleUpdates.seatCapacity === 'number' && body.vehicleUpdates.seatCapacity >= 1) {
                vehSet.seatCapacity = Math.min(8, Math.max(1, Math.round(body.vehicleUpdates.seatCapacity)));
              }
              if (typeof body.vehicleUpdates.acAvailable === 'boolean') {
                vehSet.acAvailable = body.vehicleUpdates.acAvailable;
              }
              if (
                body.vehicleUpdates.verificationStatus &&
                ['pending', 'verified', 'rejected'].includes(body.vehicleUpdates.verificationStatus)
              ) {
                vehSet.verificationStatus = body.vehicleUpdates.verificationStatus;
              }
              [updatedVehicle] = await tx
                .update(vehicles)
                .set(vehSet)
                .where(eq(vehicles.id, targetVeh.id))
                .returning();
            }
          }
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_USER_UPDATED',
            entityType: 'profiles',
            entityId: profileId,
            details: {
              fullName: updatedProfile.fullName,
              roles: finalRoles,
              mobileVerified: updatedProfile.mobileVerified,
              emailVerified: updatedProfile.emailVerified,
            },
          },
          tx
        );

        return { profile: updatedProfile, roles: finalRoles, driverProfile: updatedDriver, vehicle: updatedVehicle };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'USER_NOT_FOUND') return res.status(404).json({ error: 'User not found.' });
      if (msg === 'INVALID_PHONE') return res.status(400).json({ error: 'Invalid phone number format.' });
      if (msg === 'CANNOT_DEMOTE_SELF') {
        return res.status(400).json({ error: 'You cannot remove Super Admin privileges from your own active account.' });
      }
      console.error('Admin user update failed:', err);
      res.status(500).json({ error: 'Failed to update user details' });
    }
  });

  app.delete('/api/admin/users/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const profileId = req.params.id;
      if (profileId === req.authUser!.profileId) {
        return res.status(400).json({ error: 'You cannot delete your own currently logged-in Super Admin account.' });
      }

      const deletedInfo = await db.transaction(async (tx) => {
        const [target] = await tx.select().from(profiles).where(eq(profiles.id, profileId));
        if (!target) throw new Error('USER_NOT_FOUND');

        const [drv] = await tx.select().from(driverProfiles).where(eq(driverProfiles.profileId, profileId));
        const [pax] = await tx.select().from(passengerProfiles).where(eq(passengerProfiles.profileId, profileId));

        const affectedDriverIds = new Set<string>();

        // 1. Delete bookings where this user was a passenger
        if (pax) {
          const paxBookings = await tx
            .select()
            .from(bookings)
            .where(eq(bookings.passengerProfileId, pax.id));
          if (paxBookings.length > 0) {
            const bIds = paxBookings.map((b) => b.id);
            for (const b of paxBookings) {
              const [r] = await tx.select().from(rides).where(eq(rides.id, b.rideId));
              if (r) {
                affectedDriverIds.add(r.driverProfileId);
                if (['requested', 'accepted', 'confirmed'].includes(b.bookingStatus)) {
                  await tx
                    .update(rides)
                    .set({ availableSeats: Math.min(r.totalSeats, r.availableSeats + b.seatsBooked), updatedAt: new Date() })
                    .where(eq(rides.id, r.id));
                }
              }
            }
            await tx.delete(refunds).where(inArray(refunds.bookingId, bIds));
            await tx.delete(driverPayouts).where(inArray(driverPayouts.bookingId, bIds));
            await tx.delete(tripCommissions).where(inArray(tripCommissions.bookingId, bIds));
            await tx.delete(payments).where(inArray(payments.bookingId, bIds));
            await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, bIds));
            await tx.delete(reviews).where(inArray(reviews.bookingId, bIds));
            await tx.delete(messages).where(inArray(messages.bookingId, bIds));
            await tx.delete(bookings).where(inArray(bookings.id, bIds));
          }
        }

        // 2. Delete driver rides, bookings on those rides, settlements, vehicles, and driver profile
        if (drv) {
          const drvRides = await tx.select().from(rides).where(eq(rides.driverProfileId, drv.id));
          if (drvRides.length > 0) {
            const rideIds = drvRides.map((r) => r.id);
            const rideBookings = await tx.select().from(bookings).where(inArray(bookings.rideId, rideIds));
            if (rideBookings.length > 0) {
              const rbIds = rideBookings.map((b) => b.id);
              await tx.delete(refunds).where(inArray(refunds.bookingId, rbIds));
              await tx.delete(driverPayouts).where(inArray(driverPayouts.bookingId, rbIds));
              await tx.delete(tripCommissions).where(inArray(tripCommissions.bookingId, rbIds));
              await tx.delete(payments).where(inArray(payments.bookingId, rbIds));
              await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, rbIds));
              await tx.delete(reviews).where(inArray(reviews.bookingId, rbIds));
              await tx.delete(messages).where(inArray(messages.bookingId, rbIds));
              await tx.delete(bookings).where(inArray(bookings.id, rbIds));
            }
            await tx.delete(reviews).where(inArray(reviews.rideId, rideIds));
            await tx.delete(messages).where(inArray(messages.rideId, rideIds));
            await tx.delete(driverPayouts).where(inArray(driverPayouts.rideId, rideIds));
            await tx.delete(tripCommissions).where(inArray(tripCommissions.rideId, rideIds));
            await tx.delete(rideStops).where(inArray(rideStops.rideId, rideIds));
            await tx.delete(rideSeats).where(inArray(rideSeats.rideId, rideIds));
            await tx.delete(rides).where(inArray(rides.id, rideIds));
          }

          await tx.delete(driverPayouts).where(eq(driverPayouts.driverProfileId, drv.id));
          await tx.delete(tripCommissions).where(eq(tripCommissions.driverProfileId, drv.id));
          await tx.delete(commissionSettlements).where(eq(commissionSettlements.driverProfileId, drv.id));

          const drvVehicles = await tx.select().from(vehicles).where(eq(vehicles.driverProfileId, drv.id));
          if (drvVehicles.length > 0) {
            await tx.delete(vehicleDocuments).where(inArray(vehicleDocuments.vehicleId, drvVehicles.map((v) => v.id)));
            await tx.delete(vehicles).where(inArray(vehicles.id, drvVehicles.map((v) => v.id)));
          }
          await tx.delete(driverProfiles).where(eq(driverProfiles.id, drv.id));
          affectedDriverIds.delete(drv.id);
        }

        // 3. Delete remaining profile-linked records
        await tx
          .delete(reviews)
          .where(or(eq(reviews.reviewerProfileId, profileId), eq(reviews.revieweeProfileId, profileId)));
        await tx
          .delete(messages)
          .where(or(eq(messages.senderProfileId, profileId), eq(messages.receiverProfileId, profileId)));
        await tx.delete(supportTickets).where(eq(supportTickets.profileId, profileId));
        if (pax) await tx.delete(passengerProfiles).where(eq(passengerProfiles.id, pax.id));
        await tx.delete(userRoles).where(eq(userRoles.profileId, profileId));
        await tx.delete(userCredentials).where(eq(userCredentials.profileId, profileId));
        await tx.delete(notifications).where(eq(notifications.profileId, profileId));
        await tx.delete(profiles).where(eq(profiles.id, profileId));

        for (const otherDrvId of affectedDriverIds) {
          await recalculateDriverCommissionWallet(tx, otherDrvId);
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_USER_DELETED',
            entityType: 'profiles',
            entityId: profileId,
            details: { deletedEmail: target.email, deletedName: target.fullName },
          },
          tx
        );

        return { email: target.email, fullName: target.fullName };
      });

      res.json({ ok: true, deleted: deletedInfo });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'USER_NOT_FOUND') return res.status(404).json({ error: 'User not found.' });
      console.error('Admin delete user failed:', err);
      res.status(500).json({ error: 'Failed to delete user' });
    }
  });

  app.patch('/api/admin/drivers/:id/verify', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const driverProfileId = req.params.id;
      const { status } = req.body as { status?: 'verified' | 'rejected' | 'pending' };
      if (!status || !['verified', 'rejected', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'Invalid verification status.' });
      }

      const [updated] = await db
        .update(driverProfiles)
        .set({ licenseStatus: status, updatedAt: new Date() })
        .where(eq(driverProfiles.id, driverProfileId))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Driver profile not found.' });

      await db
        .update(vehicles)
        .set({ verificationStatus: status, updatedAt: new Date() })
        .where(eq(vehicles.driverProfileId, driverProfileId));

      await db.insert(notifications).values({
        profileId: updated.profileId,
        title: `Driver Verification ${status === 'verified' ? 'Approved' : 'Updated'}`,
        body: `Your driving licence and vehicle verification status is now ${status}.`,
        category: 'safety',
        link: '/driver',
      });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: `DRIVER_VERIFICATION_${status.toUpperCase()}`,
        entityType: 'driver_profiles',
        entityId: driverProfileId,
        details: { status },
      });

      res.json({ driverProfile: updated });
    } catch (err) {
      console.error('Driver verification failed:', err);
      res.status(500).json({ error: 'Failed to update driver verification' });
    }
  });

  app.patch('/api/admin/drivers/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const driverProfileId = req.params.id;
      const {
        fullName,
        phone,
        city,
        licenseNumber,
        licenseStatus,
        aadhaarLast4,
        accountStatus,
        restrictionReason,
        instantBookDefault,
        vehicle,
      } = req.body as {
        fullName?: string;
        phone?: string;
        city?: string;
        licenseNumber?: string;
        licenseStatus?: 'pending' | 'verified' | 'rejected';
        aadhaarLast4?: string;
        accountStatus?: 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification';
        restrictionReason?: string;
        instantBookDefault?: boolean;
        vehicle?: {
          id?: string;
          makeModel?: string;
          registrationNumber?: string;
          vehicleType?: string;
          color?: string;
          seatCapacity?: number;
          acAvailable?: boolean;
          verificationStatus?: 'pending' | 'verified' | 'rejected';
        };
      };

      const result = await db.transaction(async (tx) => {
        const [drv] = await tx.select().from(driverProfiles).where(eq(driverProfiles.id, driverProfileId));
        if (!drv) throw new Error('DRIVER_NOT_FOUND');

        const profUpdates: Partial<typeof profiles.$inferInsert> = { updatedAt: new Date() };
        if (typeof fullName === 'string' && fullName.trim().length >= 2) profUpdates.fullName = fullName.trim();
        if (typeof phone === 'string') profUpdates.phone = phone.trim();
        if (typeof city === 'string' && city.trim()) profUpdates.city = city.trim();
        if (Object.keys(profUpdates).length > 1) {
          await tx.update(profiles).set(profUpdates).where(eq(profiles.id, drv.profileId));
        }

        const drvUpdates: Partial<typeof driverProfiles.$inferInsert> = { updatedAt: new Date() };
        if (typeof licenseNumber === 'string' && licenseNumber.trim()) {
          drvUpdates.licenseNumber = licenseNumber.trim().toUpperCase();
        }
        if (licenseStatus && ['pending', 'verified', 'rejected'].includes(licenseStatus)) {
          drvUpdates.licenseStatus = licenseStatus;
        }
        if (typeof aadhaarLast4 === 'string') drvUpdates.aadhaarLast4 = aadhaarLast4.trim().slice(0, 4);
        if (typeof instantBookDefault === 'boolean') drvUpdates.instantBookDefault = instantBookDefault;
        if (
          accountStatus &&
          ['active', 'payment_pending', 'temporarily_restricted', 'payment_verification'].includes(accountStatus)
        ) {
          drvUpdates.accountStatus = accountStatus;
          if (accountStatus === 'temporarily_restricted') {
            const cleanReason = restrictionReason?.trim() || 'Manual compliance suspension';
            drvUpdates.restrictionReason = cleanReason.startsWith('Admin suspended:')
              ? cleanReason
              : `Admin suspended: ${cleanReason}`;
          } else if (accountStatus === 'active') {
            drvUpdates.restrictionReason = '';
          }
        } else if (typeof restrictionReason === 'string') {
          drvUpdates.restrictionReason = restrictionReason.trim();
        }

        const [updatedDriver] = await tx
          .update(driverProfiles)
          .set(drvUpdates)
          .where(eq(driverProfiles.id, driverProfileId))
          .returning();

        let updatedVehicle = null;
        if (vehicle) {
          const targetVeh = vehicle.id
            ? (await tx.select().from(vehicles).where(and(eq(vehicles.id, vehicle.id), eq(vehicles.driverProfileId, driverProfileId))))[0]
            : (await tx.select().from(vehicles).where(eq(vehicles.driverProfileId, driverProfileId)))[0];
          if (targetVeh) {
            const vSet: Partial<typeof vehicles.$inferInsert> = { updatedAt: new Date() };
            if (typeof vehicle.makeModel === 'string' && vehicle.makeModel.trim()) vSet.makeModel = vehicle.makeModel.trim();
            if (typeof vehicle.registrationNumber === 'string' && vehicle.registrationNumber.trim()) {
              vSet.registrationNumber = vehicle.registrationNumber.trim().toUpperCase();
            }
            if (typeof vehicle.vehicleType === 'string' && vehicle.vehicleType.trim()) {
              vSet.vehicleType = vehicle.vehicleType.trim().toLowerCase();
            }
            if (typeof vehicle.color === 'string' && vehicle.color.trim()) vSet.color = vehicle.color.trim();
            if (typeof vehicle.seatCapacity === 'number' && vehicle.seatCapacity >= 1) {
              vSet.seatCapacity = Math.min(8, Math.max(1, Math.round(vehicle.seatCapacity)));
            }
            if (typeof vehicle.acAvailable === 'boolean') vSet.acAvailable = vehicle.acAvailable;
            if (vehicle.verificationStatus && ['pending', 'verified', 'rejected'].includes(vehicle.verificationStatus)) {
              vSet.verificationStatus = vehicle.verificationStatus;
            }
            [updatedVehicle] = await tx
              .update(vehicles)
              .set(vSet)
              .where(eq(vehicles.id, targetVeh.id))
              .returning();
          }
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_DRIVER_UPDATED',
            entityType: 'driver_profiles',
            entityId: driverProfileId,
            details: { licenseStatus: updatedDriver.licenseStatus, accountStatus: updatedDriver.accountStatus },
          },
          tx
        );

        return { driverProfile: updatedDriver, vehicle: updatedVehicle };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVER_NOT_FOUND') return res.status(404).json({ error: 'Driver not found.' });
      console.error('Admin driver update failed:', err);
      res.status(500).json({ error: 'Failed to update driver details' });
    }
  });

  app.delete('/api/admin/drivers/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const driverProfileId = req.params.id;
      await db.transaction(async (tx) => {
        const [drv] = await tx.select().from(driverProfiles).where(eq(driverProfiles.id, driverProfileId));
        if (!drv) throw new Error('DRIVER_NOT_FOUND');

        const drvRides = await tx.select().from(rides).where(eq(rides.driverProfileId, drv.id));
        if (drvRides.length > 0) {
          const rideIds = drvRides.map((r) => r.id);
          const rideBookings = await tx.select().from(bookings).where(inArray(bookings.rideId, rideIds));
          if (rideBookings.length > 0) {
            const rbIds = rideBookings.map((b) => b.id);
            await tx.delete(refunds).where(inArray(refunds.bookingId, rbIds));
            await tx.delete(driverPayouts).where(inArray(driverPayouts.bookingId, rbIds));
            await tx.delete(tripCommissions).where(inArray(tripCommissions.bookingId, rbIds));
            await tx.delete(payments).where(inArray(payments.bookingId, rbIds));
            await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, rbIds));
            await tx.delete(reviews).where(inArray(reviews.bookingId, rbIds));
            await tx.delete(messages).where(inArray(messages.bookingId, rbIds));
            await tx.delete(bookings).where(inArray(bookings.id, rbIds));
          }
          await tx.delete(reviews).where(inArray(reviews.rideId, rideIds));
          await tx.delete(messages).where(inArray(messages.rideId, rideIds));
          await tx.delete(driverPayouts).where(inArray(driverPayouts.rideId, rideIds));
          await tx.delete(tripCommissions).where(inArray(tripCommissions.rideId, rideIds));
          await tx.delete(rideStops).where(inArray(rideStops.rideId, rideIds));
          await tx.delete(rideSeats).where(inArray(rideSeats.rideId, rideIds));
          await tx.delete(rides).where(inArray(rides.id, rideIds));
        }

        await tx.delete(driverPayouts).where(eq(driverPayouts.driverProfileId, drv.id));
        await tx.delete(tripCommissions).where(eq(tripCommissions.driverProfileId, drv.id));
        await tx.delete(commissionSettlements).where(eq(commissionSettlements.driverProfileId, drv.id));

        const drvVehicles = await tx.select().from(vehicles).where(eq(vehicles.driverProfileId, drv.id));
        if (drvVehicles.length > 0) {
          await tx.delete(vehicleDocuments).where(inArray(vehicleDocuments.vehicleId, drvVehicles.map((v) => v.id)));
          await tx.delete(vehicles).where(inArray(vehicles.id, drvVehicles.map((v) => v.id)));
        }

        await tx.delete(driverProfiles).where(eq(driverProfiles.id, drv.id));
        await tx
          .delete(userRoles)
          .where(and(eq(userRoles.profileId, drv.profileId), eq(userRoles.role, 'driver')));

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_DRIVER_PROFILE_DELETED',
            entityType: 'driver_profiles',
            entityId: driverProfileId,
            details: { profileId: drv.profileId, licenseNumber: drv.licenseNumber },
          },
          tx
        );
      });

      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVER_NOT_FOUND') return res.status(404).json({ error: 'Driver profile not found.' });
      console.error('Admin delete driver failed:', err);
      res.status(500).json({ error: 'Failed to delete driver profile' });
    }
  });

  app.get('/api/admin/rides', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          ride: rides,
          driverName: profiles.fullName,
          driverPhone: profiles.phone,
          driverEmail: profiles.email,
          vehicleModel: vehicles.makeModel,
          regNumber: vehicles.registrationNumber,
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .orderBy(desc(rides.departureTime));

      res.json({
        rides: rows.map((r) => ({
          ...r.ride,
          driverName: r.driverName,
          driverPhone: r.driverPhone,
          driverEmail: r.driverEmail,
          vehicleModel: r.vehicleModel,
          regNumber: r.regNumber,
        })),
      });
    } catch (err) {
      console.error('Admin rides failed:', err);
      res.status(500).json({ error: 'Failed to load rides' });
    }
  });

  app.get('/api/admin/rides/:id', requireAuth, requireRole('super_admin'), async (req, res) => {
    try {
      const rideId = req.params.id;
      const [row] = await db
        .select({
          ride: rides,
          driver: driverProfiles,
          driverName: profiles.fullName,
          driverPhone: profiles.phone,
          driverEmail: profiles.email,
          vehicle: vehicles,
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(eq(rides.id, rideId));

      if (!row) return res.status(404).json({ error: 'Ride not found.' });

      const stops = await db.select().from(rideStops).where(eq(rideStops.rideId, rideId));
      const rideBookings = await db
        .select({
          booking: bookings,
          passengerName: profiles.fullName,
          passengerPhone: profiles.phone,
          passengerEmail: profiles.email,
        })
        .from(bookings)
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .where(eq(bookings.rideId, rideId))
        .orderBy(desc(bookings.createdAt));

      res.json({
        ride: {
          ...row.ride,
          driverName: row.driverName,
          driverPhone: row.driverPhone,
          driverEmail: row.driverEmail,
          driverAccountStatus: row.driver.accountStatus,
          vehicle: row.vehicle,
          stops: stops.sort((a, b) => a.stopOrder - b.stopOrder),
          bookings: rideBookings.map((b) => ({
            ...b.booking,
            passengerName: b.passengerName,
            passengerPhone: b.passengerPhone,
            passengerEmail: b.passengerEmail,
          })),
        },
      });
    } catch (err) {
      console.error('Admin ride detail failed:', err);
      res.status(500).json({ error: 'Failed to load ride details' });
    }
  });

  app.patch('/api/admin/rides/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const rideId = req.params.id;
      const body = req.body as {
        originCity?: string;
        originAddress?: string;
        destinationCity?: string;
        destinationAddress?: string;
        departureTime?: string;
        estimatedArrivalTime?: string;
        distanceKm?: number;
        durationMinutes?: number;
        totalSeats?: number;
        availableSeats?: number;
        pricePerSeatInr?: number;
        luggageAllowance?: string;
        musicPreference?: string;
        smokingAllowed?: boolean;
        petsAllowed?: boolean;
        womenOnly?: boolean;
        instantBook?: boolean;
        instructions?: string;
        status?: 'scheduled' | 'active' | 'completed' | 'cancelled';
        commissionOverrideType?: 'none' | 'fixed' | 'percentage';
        commissionOverrideFixedInr?: number;
        commissionOverridePct?: number;
      };

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM rides WHERE id = ${rideId} FOR UPDATE`);
        const [currentRide] = await tx.select().from(rides).where(eq(rides.id, rideId));
        if (!currentRide) throw new Error('RIDE_NOT_FOUND');

        const updates: Partial<typeof rides.$inferInsert> = { updatedAt: new Date() };
        if (typeof body.originCity === 'string' && body.originCity.trim()) {
          updates.originCity = body.originCity.trim();
        }
        if (typeof body.originAddress === 'string' && body.originAddress.trim()) {
          updates.originAddress = body.originAddress.trim();
        }
        if (typeof body.destinationCity === 'string' && body.destinationCity.trim()) {
          updates.destinationCity = body.destinationCity.trim();
        }
        if (typeof body.destinationAddress === 'string' && body.destinationAddress.trim()) {
          updates.destinationAddress = body.destinationAddress.trim();
        }
        if (typeof body.departureTime === 'string' && body.departureTime) {
          const dt = new Date(body.departureTime);
          if (!Number.isNaN(dt.getTime())) updates.departureTime = dt;
        }
        if (typeof body.estimatedArrivalTime === 'string' && body.estimatedArrivalTime) {
          const at = new Date(body.estimatedArrivalTime);
          if (!Number.isNaN(at.getTime())) updates.estimatedArrivalTime = at;
        }
        if (typeof body.distanceKm === 'number' && body.distanceKm >= 0) {
          updates.distanceKm = Math.round(body.distanceKm);
        }
        if (typeof body.durationMinutes === 'number' && body.durationMinutes >= 0) {
          updates.durationMinutes = Math.round(body.durationMinutes);
        }
        const nextTotalSeats =
          typeof body.totalSeats === 'number' && body.totalSeats >= 1
            ? Math.min(8, Math.max(1, Math.round(body.totalSeats)))
            : currentRide.totalSeats;
        updates.totalSeats = nextTotalSeats;
        if (typeof body.availableSeats === 'number') {
          updates.availableSeats = Math.max(0, Math.min(nextTotalSeats, Math.round(body.availableSeats)));
        }
        if (typeof body.pricePerSeatInr === 'number' && body.pricePerSeatInr >= 10) {
          updates.pricePerSeatPaise = Math.round(body.pricePerSeatInr * 100);
          updates.totalTripCostPaise = updates.pricePerSeatPaise * nextTotalSeats;
        }
        if (typeof body.luggageAllowance === 'string') updates.luggageAllowance = body.luggageAllowance.trim();
        if (typeof body.musicPreference === 'string') updates.musicPreference = body.musicPreference.trim();
        if (typeof body.smokingAllowed === 'boolean') updates.smokingAllowed = body.smokingAllowed;
        if (typeof body.petsAllowed === 'boolean') updates.petsAllowed = body.petsAllowed;
        if (typeof body.womenOnly === 'boolean') updates.womenOnly = body.womenOnly;
        if (typeof body.instantBook === 'boolean') updates.instantBook = body.instantBook;
        if (typeof body.instructions === 'string') updates.instructions = body.instructions.trim().slice(0, 500);

        if (body.commissionOverrideType === 'none') {
          updates.commissionOverrideType = null;
          updates.commissionOverrideValue = null;
        } else if (body.commissionOverrideType === 'fixed') {
          updates.commissionOverrideType = 'fixed';
          updates.commissionOverrideValue = Math.max(0, Math.round(Number(body.commissionOverrideFixedInr || 0) * 100));
        } else if (body.commissionOverrideType === 'percentage') {
          updates.commissionOverrideType = 'percentage';
          updates.commissionOverrideValue = Math.max(0, Math.min(5000, Math.round(Number(body.commissionOverridePct || 0) * 100)));
        }

        if (body.status && ['scheduled', 'active', 'completed', 'cancelled'].includes(body.status)) {
          updates.status = body.status;
        }

        const [saved] = await tx.update(rides).set(updates).where(eq(rides.id, rideId)).returning();
        let wallet = null;

        if (body.status === 'completed' && currentRide.status !== 'completed') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          const rule = await resolveRuleForRide(saved, tx);
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected' || b.bookingStatus === 'requested') continue;
            const calc = calculateTripCommission(b.subtotalPaise, rule);
            const [existingPay] = await tx.select().from(payments).where(eq(payments.bookingId, b.id));

            await tx
              .update(bookings)
              .set({
                bookingStatus: 'completed',
                paymentMethod: 'payu',
                paymentStatus: 'payu_paid',
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

            await tx
              .update(payments)
              .set({ paymentMethod: 'payu', status: 'payu_paid', collectedByDriver: false, verifiedServerSide: true, updatedAt: new Date() })
              .where(eq(payments.bookingId, b.id));

            await tx
              .insert(tripCommissions)
              .values({
                bookingId: b.id,
                rideId: saved.id,
                driverProfileId: saved.driverProfileId,
                passengerProfileId: b.passengerProfileId,
                commissionSettingId: rule.commissionSettingId || null,
                appliedSource: calc.appliedSource,
                commissionType: calc.commissionType,
                commissionPercentage: Math.round(calc.effectivePercent),
                commissionRateSnapshotBps: calc.commissionRateSnapshotBps,
                commissionFixedSnapshotPaise: calc.commissionFixedSnapshotPaise,
                commissionableAmountPaise: calc.commissionableAmountPaise,
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                paymentMethod: 'payu',
                paymentReference: existingPay?.utrReference || existingPay?.paymentRef || '',
                status: 'pending',
                isDemo: b.isDemo,
              })
              .onConflictDoNothing();

            await tx
              .insert(driverPayouts)
              .values({
                driverProfileId: saved.driverProfileId,
                bookingId: b.id,
                rideId: saved.id,
                grossPaise: calc.commissionableAmountPaise,
                commissionDeductedPaise: calc.adminCommissionPaise,
                netPayoutPaise: calc.driverNetPaise,
                payoutStatus: 'paid',
                upiOrBankRef: existingPay?.utrReference || existingPay?.paymentRef || '',
                settledAt: new Date(),
                isDemo: b.isDemo,
              })
              .onConflictDoNothing();
          }

          const [drv] = await tx.select().from(driverProfiles).where(eq(driverProfiles.id, saved.driverProfileId));
          if (drv) {
            await tx
              .update(driverProfiles)
              .set({ totalTrips: drv.totalTrips + 1, updatedAt: new Date() })
              .where(eq(driverProfiles.id, drv.id));
            wallet = await recalculateDriverCommissionWallet(tx, drv.id);
          }
        } else if (body.status === 'cancelled' && currentRide.status !== 'cancelled') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected') continue;
            await tx
              .update(bookings)
              .set({
                bookingStatus: 'cancelled',
                paymentStatus: 'failed',
                adminCommissionPaise: 0,
                cancellationReason: 'Ride cancelled by Super Admin (₹0 commission)',
                cancelledBy: 'admin',
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));
            await tx.update(payments).set({ status: 'failed', updatedAt: new Date() }).where(eq(payments.bookingId, b.id));
          }
          await tx
            .update(tripCommissions)
            .set({ status: 'reversed', reversedPaise: sql`admin_commission_paise`, updatedAt: new Date() })
            .where(and(eq(tripCommissions.rideId, rideId), inArray(tripCommissions.status, ['pending', 'rejected'])));
          wallet = await recalculateDriverCommissionWallet(tx, saved.driverProfileId);
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_RIDE_UPDATED',
            entityType: 'rides',
            entityId: rideId,
            details: {
              originCity: saved.originCity,
              destinationCity: saved.destinationCity,
              status: saved.status,
              pricePerSeatPaise: saved.pricePerSeatPaise,
            },
          },
          tx
        );

        return { ride: saved, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Ride not found.' });
      console.error('Admin ride update failed:', err);
      res.status(500).json({ error: 'Failed to update ride details' });
    }
  });

  app.delete('/api/admin/rides/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const rideId = req.params.id;
      const result = await db.transaction(async (tx) => {
        const [ride] = await tx.select().from(rides).where(eq(rides.id, rideId));
        if (!ride) throw new Error('RIDE_NOT_FOUND');

        const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
        if (rideBookings.length > 0) {
          const bIds = rideBookings.map((b) => b.id);
          await tx.delete(refunds).where(inArray(refunds.bookingId, bIds));
          await tx.delete(driverPayouts).where(inArray(driverPayouts.bookingId, bIds));
          await tx.delete(tripCommissions).where(inArray(tripCommissions.bookingId, bIds));
          await tx.delete(payments).where(inArray(payments.bookingId, bIds));
          await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, bIds));
          await tx.delete(reviews).where(inArray(reviews.bookingId, bIds));
          await tx.delete(messages).where(inArray(messages.bookingId, bIds));
          await tx.delete(bookings).where(inArray(bookings.id, bIds));
        }

        await tx.delete(reviews).where(eq(reviews.rideId, rideId));
        await tx.delete(messages).where(eq(messages.rideId, rideId));
        await tx.delete(driverPayouts).where(eq(driverPayouts.rideId, rideId));
        await tx.delete(tripCommissions).where(eq(tripCommissions.rideId, rideId));
        await tx.delete(rideStops).where(eq(rideStops.rideId, rideId));
        await tx.delete(rideSeats).where(eq(rideSeats.rideId, rideId));
        await tx.delete(rides).where(eq(rides.id, rideId));

        if (ride.status === 'completed') {
          await tx
            .update(driverProfiles)
            .set({ totalTrips: sql`GREATEST(0, total_trips - 1)`, updatedAt: new Date() })
            .where(eq(driverProfiles.id, ride.driverProfileId));
        }
        const wallet = await recalculateDriverCommissionWallet(tx, ride.driverProfileId);

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_RIDE_DELETED',
            entityType: 'rides',
            entityId: rideId,
            details: { originCity: ride.originCity, destinationCity: ride.destinationCity },
          },
          tx
        );

        return { ok: true, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Ride not found.' });
      console.error('Admin delete ride failed:', err);
      res.status(500).json({ error: 'Failed to delete ride' });
    }
  });

  app.patch('/api/admin/rides/:id/commission-override', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const rideId = req.params.id;
      const { overrideType, fixedInr, percentage } = req.body as {
        overrideType: 'none' | 'fixed' | 'percentage';
        fixedInr?: number;
        percentage?: number;
      };

      let commissionOverrideType: string | null = null;
      let commissionOverrideValue: number | null = null;

      if (overrideType === 'fixed') {
        commissionOverrideType = 'fixed';
        commissionOverrideValue = Math.max(0, Math.round(Number(fixedInr || 0) * 100));
      } else if (overrideType === 'percentage') {
        commissionOverrideType = 'percentage';
        commissionOverrideValue = Math.max(0, Math.min(5000, Math.round(Number(percentage || 0) * 100)));
      }

      const [updated] = await db
        .update(rides)
        .set({
          commissionOverrideType,
          commissionOverrideValue,
          updatedAt: new Date(),
        })
        .where(eq(rides.id, rideId))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Ride not found.' });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'RIDE_COMMISSION_OVERRIDE_SET',
        entityType: 'rides',
        entityId: rideId,
        details: { commissionOverrideType, commissionOverrideValue },
      });

      res.json({ ride: updated });
    } catch (err) {
      console.error('Override failed:', err);
      res.status(500).json({ error: 'Failed to update ride commission override' });
    }
  });

  app.get('/api/admin/bookings', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          booking: bookings,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
          departureTime: rides.departureTime,
          passengerName: profiles.fullName,
          passengerPhone: profiles.phone,
          passengerEmail: profiles.email,
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .orderBy(desc(bookings.createdAt));

      res.json({
        bookings: rows.map((r) => ({
          ...r.booking,
          originCity: r.originCity,
          destinationCity: r.destinationCity,
          departureTime: r.departureTime,
          passengerName: r.passengerName,
          passengerPhone: r.passengerPhone,
          passengerEmail: r.passengerEmail,
        })),
      });
    } catch (err) {
      console.error('Admin bookings failed:', err);
      res.status(500).json({ error: 'Failed to load bookings' });
    }
  });

  app.get('/api/admin/bookings/:id', requireAuth, requireRole('super_admin'), async (req, res) => {
    try {
      const bookingId = req.params.id;
      const [row] = await db
        .select({
          booking: bookings,
          ride: rides,
          passengerName: profiles.fullName,
          passengerPhone: profiles.phone,
          passengerEmail: profiles.email,
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
        .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
        .where(eq(bookings.id, bookingId));

      if (!row) return res.status(404).json({ error: 'Booking not found.' });

      const coPassengers = await db
        .select()
        .from(bookingPassengers)
        .where(eq(bookingPassengers.bookingId, bookingId));
      const [payment] = await db.select().from(payments).where(eq(payments.bookingId, bookingId));
      const [commission] = await db.select().from(tripCommissions).where(eq(tripCommissions.bookingId, bookingId));
      const [drvRow] = await db
        .select({ name: profiles.fullName, phone: profiles.phone })
        .from(driverProfiles)
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .where(eq(driverProfiles.id, row.ride.driverProfileId));

      res.json({
        booking: {
          ...row.booking,
          originCity: row.ride.originCity,
          destinationCity: row.ride.destinationCity,
          departureTime: row.ride.departureTime,
          pricePerSeatPaise: row.ride.pricePerSeatPaise,
          passengerName: row.passengerName,
          passengerPhone: row.passengerPhone,
          passengerEmail: row.passengerEmail,
          driverName: drvRow?.name || 'Driver',
          driverPhone: drvRow?.phone || '',
          coPassengers,
          payment: payment || null,
          commission: commission || null,
        },
      });
    } catch (err) {
      console.error('Admin booking detail failed:', err);
      res.status(500).json({ error: 'Failed to load booking details' });
    }
  });

  app.patch('/api/admin/bookings/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const bookingId = req.params.id;
      const body = req.body as {
        pickupStop?: string;
        dropoffStop?: string;
        seatsBooked?: number;
        paymentMethod?: 'payu' | 'paytm' | 'cash' | 'upi';
        bookingStatus?: 'requested' | 'accepted' | 'confirmed' | 'completed' | 'rejected' | 'cancelled';
        paymentStatus?:
          | 'payu_pending'
          | 'payu_paid'
          | 'paytm_pending'
          | 'paytm_paid'
          | 'cash_pending'
          | 'cash_collected'
          | 'upi_pending'
          | 'upi_paid'
          | 'refunded'
          | 'failed';
        cancellationReason?: string;
      };

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bookings WHERE id = ${bookingId} FOR UPDATE`);
        const [existing] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!existing) throw new Error('BOOKING_NOT_FOUND');

        const [ride] = await tx.select().from(rides).where(eq(rides.id, existing.rideId));
        if (!ride) throw new Error('RIDE_NOT_FOUND');

        const nextSeats =
          typeof body.seatsBooked === 'number' && body.seatsBooked >= 1
            ? Math.min(ride.totalSeats, Math.max(1, Math.round(body.seatsBooked)))
            : existing.seatsBooked;

        const nextStatus =
          body.bookingStatus &&
          ['requested', 'accepted', 'confirmed', 'completed', 'rejected', 'cancelled'].includes(body.bookingStatus)
            ? body.bookingStatus
            : existing.bookingStatus;

        const nextMethod =
          body.paymentMethod === 'payu' ||
          body.paymentMethod === 'paytm' ||
          body.paymentMethod === 'upi' ||
          body.paymentMethod === 'cash'
            ? body.paymentMethod
            : existing.paymentMethod;
        const wasHoldingSeats = !['rejected', 'cancelled'].includes(existing.bookingStatus);
        const willHoldSeats = !['rejected', 'cancelled'].includes(nextStatus);

        let seatDelta = 0;
        if (wasHoldingSeats && !willHoldSeats) seatDelta = existing.seatsBooked;
        else if (!wasHoldingSeats && willHoldSeats) seatDelta = -nextSeats;
        else if (wasHoldingSeats && willHoldSeats) seatDelta = existing.seatsBooked - nextSeats;

        if (seatDelta !== 0) {
          const updatedAvail = Math.max(0, Math.min(ride.totalSeats, ride.availableSeats + seatDelta));
          await tx
            .update(rides)
            .set({ availableSeats: updatedAvail, updatedAt: new Date() })
            .where(eq(rides.id, ride.id));
        }

        const subtotalPaise = ride.pricePerSeatPaise * nextSeats;
        const rule = await resolveRuleForRide(ride, tx);
        const calc = calculateTripCommission(subtotalPaise, rule);

        let nextPayStatus = existing.paymentStatus;
        if (
          body.paymentStatus &&
          [
            'payu_pending',
            'payu_paid',
            'paytm_pending',
            'paytm_paid',
            'cash_pending',
            'cash_collected',
            'upi_pending',
            'upi_paid',
            'refunded',
            'failed',
          ].includes(body.paymentStatus)
        ) {
          nextPayStatus = body.paymentStatus;
        } else if (
          nextStatus === 'completed' &&
          !['payu_paid', 'paytm_paid', 'cash_collected', 'upi_paid'].includes(existing.paymentStatus)
        ) {
          nextPayStatus = 'payu_paid';
        } else if ((nextStatus === 'cancelled' || nextStatus === 'rejected') && !body.paymentStatus) {
          nextPayStatus = 'failed';
        }

        const isCancelledOrRejected = nextStatus === 'cancelled' || nextStatus === 'rejected';
        const [updatedBooking] = await tx
          .update(bookings)
          .set({
            pickupStop: typeof body.pickupStop === 'string' && body.pickupStop.trim() ? body.pickupStop.trim() : existing.pickupStop,
            dropoffStop: typeof body.dropoffStop === 'string' && body.dropoffStop.trim() ? body.dropoffStop.trim() : existing.dropoffStop,
            seatsBooked: nextSeats,
            subtotalPaise: calc.commissionableAmountPaise,
            adminCommissionPaise: isCancelledOrRejected ? 0 : calc.adminCommissionPaise,
            driverNetPaise: isCancelledOrRejected ? 0 : calc.driverNetPaise,
            totalPayablePaise: calc.commissionableAmountPaise,
            paymentMethod: nextMethod,
            bookingStatus: nextStatus,
            paymentStatus: nextPayStatus,
            cancellationReason:
              typeof body.cancellationReason === 'string' ? body.cancellationReason.trim() : existing.cancellationReason,
            cancelledBy: isCancelledOrRejected ? existing.cancelledBy || 'admin' : existing.cancelledBy,
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, bookingId))
          .returning();

        await tx
          .update(payments)
          .set({
            paymentMethod: nextMethod,
            amountPaise: calc.commissionableAmountPaise,
            status: ['payu_pending', 'paytm_pending'].includes(nextPayStatus) ? 'pending' : nextPayStatus,
            collectedByDriver: false,
            verifiedServerSide: ['payu_paid', 'paytm_paid'].includes(nextPayStatus),
            updatedAt: new Date(),
          })
          .where(eq(payments.bookingId, bookingId));

        if (nextStatus === 'completed') {
          await tx
            .insert(tripCommissions)
            .values({
              bookingId: updatedBooking.id,
              rideId: ride.id,
              driverProfileId: ride.driverProfileId,
              passengerProfileId: updatedBooking.passengerProfileId,
              commissionSettingId: rule.commissionSettingId || null,
              appliedSource: calc.appliedSource,
              commissionType: calc.commissionType,
              commissionPercentage: Math.round(calc.effectivePercent),
              commissionRateSnapshotBps: calc.commissionRateSnapshotBps,
              commissionFixedSnapshotPaise: calc.commissionFixedSnapshotPaise,
              commissionableAmountPaise: calc.commissionableAmountPaise,
              adminCommissionPaise: calc.adminCommissionPaise,
              driverNetPaise: calc.driverNetPaise,
              paymentMethod: nextMethod,
              status: 'pending',
              isDemo: updatedBooking.isDemo,
            })
            .onConflictDoNothing();

          await tx
            .insert(driverPayouts)
            .values({
              driverProfileId: ride.driverProfileId,
              bookingId: updatedBooking.id,
              rideId: ride.id,
              grossPaise: calc.commissionableAmountPaise,
              commissionDeductedPaise: calc.adminCommissionPaise,
              netPayoutPaise: calc.driverNetPaise,
              payoutStatus: nextMethod === 'cash' ? 'collected_in_cash' : 'paid',
              settledAt: new Date(),
              isDemo: updatedBooking.isDemo,
            })
            .onConflictDoNothing();
        } else if (isCancelledOrRejected) {
          await tx
            .update(tripCommissions)
            .set({ status: 'reversed', reversedPaise: sql`admin_commission_paise`, updatedAt: new Date() })
            .where(and(eq(tripCommissions.bookingId, bookingId), inArray(tripCommissions.status, ['pending', 'rejected'])));
        }

        const wallet = await recalculateDriverCommissionWallet(tx, ride.driverProfileId);

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_BOOKING_UPDATED',
            entityType: 'bookings',
            entityId: bookingId,
            details: {
              bookingStatus: updatedBooking.bookingStatus,
              paymentStatus: updatedBooking.paymentStatus,
              seatsBooked: updatedBooking.seatsBooked,
            },
          },
          tx
        );

        return { booking: updatedBooking, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Associated ride not found.' });
      console.error('Admin booking update failed:', err);
      res.status(500).json({ error: 'Failed to update booking' });
    }
  });

  app.delete('/api/admin/bookings/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const bookingId = req.params.id;
      const result = await db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!booking) throw new Error('BOOKING_NOT_FOUND');

        const [ride] = await tx.select().from(rides).where(eq(rides.id, booking.rideId));
        if (ride && ['requested', 'accepted', 'confirmed'].includes(booking.bookingStatus)) {
          await tx
            .update(rides)
            .set({
              availableSeats: Math.min(ride.totalSeats, ride.availableSeats + booking.seatsBooked),
              updatedAt: new Date(),
            })
            .where(eq(rides.id, ride.id));
        }

        await tx.delete(refunds).where(eq(refunds.bookingId, bookingId));
        await tx.delete(driverPayouts).where(eq(driverPayouts.bookingId, bookingId));
        await tx.delete(tripCommissions).where(eq(tripCommissions.bookingId, bookingId));
        await tx.delete(payments).where(eq(payments.bookingId, bookingId));
        await tx.delete(bookingPassengers).where(eq(bookingPassengers.bookingId, bookingId));
        await tx.delete(reviews).where(eq(reviews.bookingId, bookingId));
        await tx.delete(messages).where(eq(messages.bookingId, bookingId));
        await tx.delete(bookings).where(eq(bookings.id, bookingId));

        const wallet = ride ? await recalculateDriverCommissionWallet(tx, ride.driverProfileId) : null;

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_BOOKING_DELETED',
            entityType: 'bookings',
            entityId: bookingId,
            details: { rideId: booking.rideId, seatsBooked: booking.seatsBooked },
          },
          tx
        );

        return { ok: true, wallet };
      });

      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      console.error('Admin delete booking failed:', err);
      res.status(500).json({ error: 'Failed to delete booking' });
    }
  });

  app.get('/api/admin/commissions', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const settings = await db
        .select()
        .from(commissionSettings)
        .orderBy(desc(commissionSettings.createdAt));
      const ledger = await db
        .select({
          commission: tripCommissions,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
          driverName: profiles.fullName,
        })
        .from(tripCommissions)
        .innerJoin(rides, eq(tripCommissions.rideId, rides.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(tripCommissions.createdAt));

      res.json({
        settings,
        tripCommissions: ledger.map((l) => ({
          ...l.commission,
          originCity: l.originCity,
          destinationCity: l.destinationCity,
          driverName: l.driverName,
        })),
      });
    } catch (err) {
      console.error('Admin commissions failed:', err);
      res.status(500).json({ error: 'Failed to load commission settings' });
    }
  });

  app.post('/api/admin/commissions', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const {
        name,
        commissionType,
        fixedInr,
        percentage,
        minCommissionInr,
        maxCommissionInr,
        setAsDefault,
      } = req.body as {
        name: string;
        commissionType: 'fixed' | 'percentage';
        fixedInr?: number;
        percentage?: number;
        minCommissionInr?: number;
        maxCommissionInr?: number;
        setAsDefault?: boolean;
      };

      if (!name?.trim() || (commissionType !== 'fixed' && commissionType !== 'percentage')) {
        return res.status(400).json({ error: 'Valid rule name and commission type are required.' });
      }

      const fixedPaise = commissionType === 'fixed' ? Math.max(0, Math.round(Number(fixedInr || 0) * 100)) : 0;
      const pctBps = commissionType === 'percentage' ? Math.max(0, Math.min(5000, Math.round(Number(percentage || 0) * 100))) : 0;
      const minPaise = Math.max(0, Math.round(Number(minCommissionInr || 0) * 100));
      const maxPaise = Math.max(0, Math.round(Number(maxCommissionInr || 0) * 100));

      const created = await db.transaction(async (tx) => {
        if (setAsDefault) {
          await tx
            .update(commissionSettings)
            .set({ isDefault: false, updatedAt: new Date() })
            .where(eq(commissionSettings.isDefault, true));
        }

        const [saved] = await tx
          .insert(commissionSettings)
          .values({
            name: name.trim(),
            commissionType,
            fixedAmountPaise: fixedPaise,
            percentageBps: pctBps,
            minCommissionPaise: minPaise,
            maxCommissionPaise: maxPaise,
            isDefault: Boolean(setAsDefault),
            isActive: true,
            effectiveFrom: new Date(),
            createdBy: req.authUser!.profileId,
          })
          .returning();

        return saved;
      });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'COMMISSION_RULE_CREATED',
        entityType: 'commission_settings',
        entityId: created.id,
        details: {
          name: created.name,
          commissionType: created.commissionType,
          fixedAmountPaise: created.fixedAmountPaise,
          percentageBps: created.percentageBps,
          isDefault: created.isDefault,
        },
      });

      res.status(201).json({ setting: created });
    } catch (err) {
      console.error('Create commission rule failed:', err);
      res.status(500).json({ error: 'Failed to create commission setting' });
    }
  });

  app.patch('/api/admin/commissions/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settingId = req.params.id;
      const { name, commissionType, fixedInr, percentage, minCommissionInr, maxCommissionInr, isActive } =
        req.body as {
          name?: string;
          commissionType?: 'fixed' | 'percentage';
          fixedInr?: number;
          percentage?: number;
          minCommissionInr?: number;
          maxCommissionInr?: number;
          isActive?: boolean;
        };

      const [existing] = await db.select().from(commissionSettings).where(eq(commissionSettings.id, settingId));
      if (!existing) return res.status(404).json({ error: 'Commission rule not found.' });

      const nextType = commissionType === 'fixed' || commissionType === 'percentage' ? commissionType : (existing.commissionType as 'fixed' | 'percentage');
      const [updated] = await db
        .update(commissionSettings)
        .set({
          name: typeof name === 'string' && name.trim() ? name.trim() : existing.name,
          commissionType: nextType,
          fixedAmountPaise:
            nextType === 'fixed'
              ? typeof fixedInr === 'number'
                ? Math.max(0, Math.round(fixedInr * 100))
                : existing.fixedAmountPaise
              : 0,
          percentageBps:
            nextType === 'percentage'
              ? typeof percentage === 'number'
                ? Math.max(0, Math.min(5000, Math.round(percentage * 100)))
                : existing.percentageBps
              : 0,
          minCommissionPaise:
            typeof minCommissionInr === 'number' ? Math.max(0, Math.round(minCommissionInr * 100)) : existing.minCommissionPaise,
          maxCommissionPaise:
            typeof maxCommissionInr === 'number' ? Math.max(0, Math.round(maxCommissionInr * 100)) : existing.maxCommissionPaise,
          isActive: typeof isActive === 'boolean' ? isActive : existing.isActive,
          updatedAt: new Date(),
        })
        .where(eq(commissionSettings.id, settingId))
        .returning();

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'COMMISSION_RULE_UPDATED',
        entityType: 'commission_settings',
        entityId: settingId,
        details: { name: updated.name, commissionType: updated.commissionType },
      });

      res.json({ setting: updated });
    } catch (err) {
      console.error('Update commission rule failed:', err);
      res.status(500).json({ error: 'Failed to update commission rule' });
    }
  });

  app.delete('/api/admin/commissions/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settingId = req.params.id;
      const [existing] = await db.select().from(commissionSettings).where(eq(commissionSettings.id, settingId));
      if (!existing) return res.status(404).json({ error: 'Commission rule not found.' });
      if (existing.isDefault) {
        return res.status(400).json({ error: 'Activate another global default plan before deleting this active default rule.' });
      }
      await db.delete(commissionSettings).where(eq(commissionSettings.id, settingId));
      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'COMMISSION_RULE_DELETED',
        entityType: 'commission_settings',
        entityId: settingId,
        details: { name: existing.name },
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete commission rule failed:', err);
      res.status(500).json({ error: 'Failed to delete commission rule' });
    }
  });

  app.patch('/api/admin/commissions/:id/activate', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const settingId = req.params.id;
      const updated = await db.transaction(async (tx) => {
        await tx
          .update(commissionSettings)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(commissionSettings.isDefault, true));

        const [saved] = await tx
          .update(commissionSettings)
          .set({ isDefault: true, isActive: true, effectiveFrom: new Date(), updatedAt: new Date() })
          .where(eq(commissionSettings.id, settingId))
          .returning();
        return saved;
      });

      if (!updated) return res.status(404).json({ error: 'Commission setting not found.' });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'COMMISSION_DEFAULT_ACTIVATED',
        entityType: 'commission_settings',
        entityId: settingId,
        details: { name: updated.name },
      });

      res.json({ setting: updated });
    } catch (err) {
      console.error('Activate commission rule failed:', err);
      res.status(500).json({ error: 'Failed to activate commission rule' });
    }
  });

  app.get('/api/admin/transactions', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const allPayments = await db.select().from(payments).orderBy(desc(payments.createdAt));
      const allPayouts = await db
        .select({
          payout: driverPayouts,
          driverName: profiles.fullName,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
        })
        .from(driverPayouts)
        .innerJoin(driverProfiles, eq(driverPayouts.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(rides, eq(driverPayouts.rideId, rides.id))
        .orderBy(desc(driverPayouts.createdAt));

      const allRefunds = await db.select().from(refunds).orderBy(desc(refunds.createdAt));

      res.json({
        payments: allPayments,
        payouts: allPayouts.map((p) => ({
          ...p.payout,
          driverName: p.driverName,
          originCity: p.originCity,
          destinationCity: p.destinationCity,
        })),
        refunds: allRefunds,
      });
    } catch (err) {
      console.error('Admin transactions failed:', err);
      res.status(500).json({ error: 'Failed to load transactions' });
    }
  });

  app.get('/api/admin/reviews', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          review: reviews,
          reviewerName: profiles.fullName,
          originCity: rides.originCity,
          destinationCity: rides.destinationCity,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.reviewerProfileId, profiles.id))
        .innerJoin(rides, eq(reviews.rideId, rides.id))
        .orderBy(desc(reviews.createdAt));

      res.json({
        reviews: rows.map((r) => ({
          ...r.review,
          reviewerName: r.reviewerName,
          originCity: r.originCity,
          destinationCity: r.destinationCity,
        })),
      });
    } catch (err) {
      console.error('Admin reviews failed:', err);
      res.status(500).json({ error: 'Failed to load reviews' });
    }
  });

  app.patch('/api/admin/reviews/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const reviewId = req.params.id;
      const { rating, comment } = req.body as { rating?: number; comment?: string };
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(reviews).where(eq(reviews.id, reviewId));
        if (!existing) throw new Error('REVIEW_NOT_FOUND');

        const nextRating = typeof rating === 'number' ? Math.max(1, Math.min(5, Math.round(rating))) : existing.rating;
        const [updated] = await tx
          .update(reviews)
          .set({
            rating: nextRating,
            comment: typeof comment === 'string' ? comment.trim().slice(0, 500) : existing.comment,
          })
          .where(eq(reviews.id, reviewId))
          .returning();

        const revieweeReviews = await tx
          .select()
          .from(reviews)
          .where(eq(reviews.revieweeProfileId, existing.revieweeProfileId));
        const count = revieweeReviews.length;
        const avg = count > 0 ? Math.round((revieweeReviews.reduce((s, r) => s + r.rating, 0) / count) * 100) : 480;
        await tx
          .update(driverProfiles)
          .set({ ratingCount: count, ratingAvg: avg, updatedAt: new Date() })
          .where(eq(driverProfiles.profileId, existing.revieweeProfileId));

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_REVIEW_UPDATED',
            entityType: 'reviews',
            entityId: reviewId,
            details: { rating: updated.rating },
          },
          tx
        );
        return updated;
      });
      res.json({ review: result });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'REVIEW_NOT_FOUND') return res.status(404).json({ error: 'Review not found.' });
      console.error('Admin update review failed:', err);
      res.status(500).json({ error: 'Failed to update review' });
    }
  });

  app.delete('/api/admin/reviews/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const reviewId = req.params.id;
      await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(reviews).where(eq(reviews.id, reviewId));
        if (!existing) throw new Error('REVIEW_NOT_FOUND');
        await tx.delete(reviews).where(eq(reviews.id, reviewId));

        const revieweeReviews = await tx
          .select()
          .from(reviews)
          .where(eq(reviews.revieweeProfileId, existing.revieweeProfileId));
        const count = revieweeReviews.length;
        const avg = count > 0 ? Math.round((revieweeReviews.reduce((s, r) => s + r.rating, 0) / count) * 100) : 480;
        await tx
          .update(driverProfiles)
          .set({ ratingCount: count, ratingAvg: avg, updatedAt: new Date() })
          .where(eq(driverProfiles.profileId, existing.revieweeProfileId));

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_REVIEW_DELETED',
            entityType: 'reviews',
            entityId: reviewId,
            details: { revieweeProfileId: existing.revieweeProfileId },
          },
          tx
        );
      });
      res.json({ ok: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'REVIEW_NOT_FOUND') return res.status(404).json({ error: 'Review not found.' });
      console.error('Admin delete review failed:', err);
      res.status(500).json({ error: 'Failed to delete review' });
    }
  });

  app.get('/api/admin/support-tickets', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          ticket: supportTickets,
          userName: profiles.fullName,
          userEmail: profiles.email,
        })
        .from(supportTickets)
        .innerJoin(profiles, eq(supportTickets.profileId, profiles.id))
        .orderBy(desc(supportTickets.createdAt));

      res.json({
        tickets: rows.map((r) => ({
          ...r.ticket,
          userName: r.userName,
          userEmail: r.userEmail,
        })),
      });
    } catch (err) {
      console.error('Admin tickets failed:', err);
      res.status(500).json({ error: 'Failed to load support tickets' });
    }
  });

  app.patch('/api/admin/support-tickets/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { status, priority, adminNotes } = req.body as {
        status?: string;
        priority?: string;
        adminNotes?: string;
      };
      const [existing] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id));
      if (!existing) return res.status(404).json({ error: 'Ticket not found.' });

      const [updated] = await db
        .update(supportTickets)
        .set({
          status: status || existing.status,
          priority: priority || existing.priority,
          adminNotes: typeof adminNotes === 'string' ? adminNotes.trim() : existing.adminNotes,
          updatedAt: new Date(),
        })
        .where(eq(supportTickets.id, req.params.id))
        .returning();

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'SUPPORT_TICKET_UPDATED',
        entityType: 'support_tickets',
        entityId: updated.id,
        details: { status: updated.status, priority: updated.priority },
      });

      res.json({ ticket: updated });
    } catch (err) {
      console.error('Ticket update failed:', err);
      res.status(500).json({ error: 'Failed to update ticket' });
    }
  });

  app.delete('/api/admin/support-tickets/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const [deleted] = await db
        .delete(supportTickets)
        .where(eq(supportTickets.id, req.params.id))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Ticket not found.' });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'ADMIN_SUPPORT_TICKET_DELETED',
        entityType: 'support_tickets',
        entityId: deleted.id,
        details: { subject: deleted.subject },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete support ticket failed:', err);
      res.status(500).json({ error: 'Failed to delete support ticket' });
    }
  });

  app.get('/api/admin/audit-logs', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      res.json({ logs: rows });
    } catch (err) {
      console.error('Audit logs failed:', err);
      res.status(500).json({ error: 'Failed to load audit logs' });
    }
  });

  app.get('/api/admin/email-status', requireAuth, requireRole('super_admin'), async (_req, res) => {
    const mailCfg = getMailConfigStatus();
    res.json({
      domain: mailCfg.domain || OFFICIAL_MAIL_DOMAIN,
      adminEmail: mailCfg.adminEmail || OFFICIAL_ADMIN_EMAIL,
      fromAddress: mailCfg.fromAddress,
      replyTo: mailCfg.replyTo,
      provider: mailCfg.provider,
      configured: mailCfg.configured,
    });
  });

  app.post('/api/admin/email-test', requireAuth, requireRole('super_admin'), rateLimit(10, 60000), async (req: AuthRequest, res) => {
    try {
      const targetEmail = String((req.body as { to?: string })?.to || req.authUser?.email || OFFICIAL_ADMIN_EMAIL)
        .trim()
        .toLowerCase();
      if (!targetEmail || !targetEmail.includes('@')) {
        return res.status(400).json({ error: 'Valid recipient email address is required.' });
      }
      const mailCfg = getMailConfigStatus();
      if (!mailCfg.configured) {
        return res.status(503).json({
          ok: false,
          mailConfigured: false,
          fromAddress: mailCfg.fromAddress,
          error: 'SMTP / Resend credentials are not configured in server Secrets yet.',
        });
      }
      const content = buildBroadcastAnnouncementEmailContent({
        recipientName: req.authUser?.fullName || 'RideMitra Administrator',
        title: `Test Email from ${OFFICIAL_MAIL_DOMAIN}`,
        body: `Your RideMitra domain (${OFFICIAL_MAIL_DOMAIN}) and sender mailbox (${OFFICIAL_ADMIN_EMAIL}) are verified and delivering transactional emails.`,
      });
      const sent = await sendTransactionalEmail({ to: targetEmail, ...content });
      if (!sent.ok) {
        return res.status(502).json({
          ok: false,
          mailConfigured: true,
          fromAddress: mailCfg.fromAddress,
          error: sent.error || 'Email delivery failed.',
        });
      }
      res.json({
        ok: true,
        mailConfigured: true,
        fromAddress: mailCfg.fromAddress,
        to: targetEmail,
      });
    } catch (err) {
      console.error('Admin email test failed:', err);
      res.status(500).json({ error: 'Failed to send test email.' });
    }
  });

  app.post('/api/admin/notifications/broadcast', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { title, body, sendEmail } = req.body as {
        title?: string;
        body?: string;
        sendEmail?: boolean;
      };
      if (!title?.trim() || !body?.trim()) {
        return res.status(400).json({ error: 'Title and message body are required.' });
      }
      const cleanTitle = title.trim();
      const cleanBody = body.trim();
      const shouldEmail = sendEmail !== false;

      const realProfiles = await db.select().from(profiles).where(eq(profiles.isDemo, false));
      const allUsers = await db.select().from(users);

      for (const p of realProfiles) {
        await db.insert(notifications).values({
          profileId: p.id,
          title: cleanTitle,
          body: cleanBody,
          category: 'system',
        });
      }

      // Collect unique active email recipients across registered users and live profiles
      const suspendedEmails = new Set<string>();
      const suspendedProfileIds = new Set<string>();
      for (const u of allUsers) {
        if (u.accountStatus === 'suspended') {
          if (u.email) suspendedEmails.add(u.email.trim().toLowerCase());
          if (u.profileId) suspendedProfileIds.add(u.profileId);
        }
      }

      const recipientMap = new Map<string, string>();
      for (const p of realProfiles) {
        if (suspendedProfileIds.has(p.id)) continue;
        const em = (p.email || '').trim().toLowerCase();
        if (em && !suspendedEmails.has(em) && em.includes('@') && !em.endsWith('@demo.ridemitra.in')) {
          recipientMap.set(em, p.fullName || 'RideMitra Member');
        }
      }
      for (const u of allUsers) {
        if (u.accountStatus === 'suspended') continue;
        const em = (u.email || '').trim().toLowerCase();
        if (em && em.includes('@') && !em.endsWith('@demo.ridemitra.in')) {
          if (!recipientMap.has(em)) {
            recipientMap.set(em, u.fullName || 'RideMitra Member');
          }
        }
      }

      const mailCfg = getMailConfigStatus();
      let emailedCount = 0;
      let emailFailedCount = 0;

      if (shouldEmail && mailCfg.configured && recipientMap.size > 0) {
        const recipients = Array.from(recipientMap.entries());
        const batchSize = 5;
        for (let i = 0; i < recipients.length; i += batchSize) {
          const chunk = recipients.slice(i, i + batchSize);
          const results = await Promise.allSettled(
            chunk.map(([emailAddr, name]) => {
              const mailPayload = buildBroadcastAnnouncementEmailContent({
                recipientName: name,
                title: cleanTitle,
                body: cleanBody,
              });
              return sendTransactionalEmail({ to: emailAddr, ...mailPayload });
            })
          );
          for (const r of results) {
            if (r.status === 'fulfilled' && r.value.ok) {
              emailedCount += 1;
            } else {
              emailFailedCount += 1;
            }
          }
        }
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'NOTIFICATION_BROADCAST',
        entityType: 'notifications',
        entityId: 'broadcast',
        details: {
          recipientCount: realProfiles.length,
          totalEmailRecipients: recipientMap.size,
          emailedCount,
          emailFailedCount,
          sendEmail: shouldEmail,
          fromAddress: mailCfg.adminEmail,
          title: cleanTitle,
        },
      });
      res.json({
        sentCount: realProfiles.length,
        totalEmailRecipients: recipientMap.size,
        emailedCount,
        emailFailedCount,
        mailConfigured: mailCfg.configured,
        mailProvider: mailCfg.provider,
        fromAddress: mailCfg.adminEmail,
      });
    } catch (err) {
      console.error('Broadcast failed:', err);
      res.status(500).json({ error: 'Failed to send broadcast notification' });
    }
  });

  // Ensure /api/* middleware errors (e.g. malformed JSON body or 413) always return JSON rather than HTML
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API error middleware caught:', err);
    if (res.headersSent) return;
    const status = (err as { status?: number })?.status || 500;
    const message =
      status === 413
        ? 'Request payload is too large.'
        : err instanceof SyntaxError
        ? 'Invalid JSON request payload.'
        : 'Internal server error. Please try again.';
    res.status(status).json({ error: message });
  });

  // Explicit /api 404 JSON fallback so unknown API routes never fall through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite dev middleware or static dist serving (skipped in Vercel serverless mode)
  const includeFrontendMiddleware = options?.includeFrontendMiddleware !== false;
  if (includeFrontendMiddleware) {
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

if (!process.env.VERCEL) {
  createExpressApp({ includeFrontendMiddleware: true })
    .then((app) => {
      const PORT = Number(process.env.PORT || 3000);
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`RideMitra server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start RideMitra server:', err);
      process.exit(1);
    });
}
