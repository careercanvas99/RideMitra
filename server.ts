import './src/lib/loadEnv.ts';
import crypto from 'crypto';
import express from 'express';
import compression from 'compression';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, like, gte, inArray, lte, notInArray, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  adminCommissionPayouts,
  paymentGatewayConfigs,
  auditLogs,
  bookingPassengers,
  bookings,
  commissionSettings,
  commissionSettlements,
  driverPayouts,
  driverProfiles,
  emailGatewayConfigs,
  messages,
  notifications,
  passengerProfiles,
  payments,
  platformPaymentSettings,
  profiles,
  refunds,
  reviews,
  rideSeats,
  rideStops,
  rides,
  rideLiveLocations,
  ridePayments,
  ridePaymentNotifications,
  ridePaymentWebhookEvents,
  ridePaymentAuditLogs,
  sosAlerts,
  supportTickets,
  teamRoles,
  tripCommissions,
  tripShareLinks,
  userRoles,
  vehicleDocuments,
  vehicles,
} from './src/db/schema.ts';
import { ensureSeedData, generatePlatformUpiQr } from './src/db/seed.ts';
import {
  adminHasPermission,
  DEFAULT_OWNER_ADMIN_EMAIL,
  getConfiguredAdminEmail,
  getPgErrorInfo,
  isConfiguredAdminEmail,
  isPgConnectivityFailure,
  isPgMissingColumnError,
  isPgMissingTableError,
  loadAuthUserByProfileId,
  optionalAuth,
  rateLimit,
  requireAdminPermission,
  requireAdminSession,
  requireAuth,
  requireRole,
  runDbWithTransientRetry,
  sanitizePublicProfile,
} from './src/middleware/auth.ts';
import type { AdminUserRecord, AuthRequest, AuthUserContext } from './src/middleware/auth.ts';
import {
  clearSessionCookie,
  consumePasswordResetToken,
  createPasswordResetToken,
  createUserSession,
  ensureCustomAuthSchema,
  hashPassword,
  PASSWORD_RESET_TTL_MINUTES,
  revokeAllUserSessions,
  revokeSessionToken,
  setSessionCookie,
  validatePasswordStrength,
  verifyAndUpgradeLegacyPassword,
  verifyPassword,
} from './src/lib/customAuth.ts';
import {
  calculateTripCommission,
  DEFAULT_PLATFORM_COMMISSION_RULE,
  DRIVER_RESTRICTION_MESSAGE,
  DRIVER_VERIFICATION_MESSAGE,
  DRIVER_WARNING_MESSAGE,
  getEndOfIstDayDate,
} from './src/lib/commission.ts';
import type { CommissionRuleInput, CommissionType } from './src/lib/commission.ts';
import { filterIndianCities, findCityCoordinates, haversineDistanceKm } from './src/lib/indianCities.ts';
import {
  buildAdminTripCreatedEmailContent,
  buildBroadcastAnnouncementEmailContent,
  buildDriverBookingAlertEmailContent,
  buildOfferRideDriverEmailContent,
  buildPasswordChangedEmailContent,
  buildPasswordResetEmailContent,
  buildRiderTripDetailsEmailContent,
  buildSupportTicketAlertEmail,
  buildSupportTicketConfirmationEmail,
  buildSupportTicketResolutionEmail,
  buildTripUpdateEmailContent,
  getMailConfigPublicMeta,
  getMailConfigStatus,
  getResolvedMailConfig,
  invalidateMailConfigCache,
  OFFICIAL_ADMIN_EMAIL,
  OFFICIAL_INFO_EMAIL,
  OFFICIAL_MAIL_DOMAIN,
  sendTransactionalEmail,
  verifySmtpCredentials,
} from './src/lib/mailer.ts';
import {
  createCashfreeDigitalReceiptSvg,
  getCashfreeCredentials,
  getCashfreePublicMeta,
  initiateCashfreeOrder,
  initiateCashfreeRefund,
  isBlankOrMaskedCredential,
  maskCredential,
  upsertPaymentGatewayConfig,
  verifyCashfreeOrder,
  verifyCashfreeWebhookSignature,
} from './src/lib/cashfree.ts';
import {
  fetchCashfreePgOrderSettlement,
  getCashfreePayoutCredentials,
  getCashfreePayoutPublicMeta,
  sendCashfreePayoutTransfer,
  verifyCashfreePayoutCredentials,
} from './src/lib/cashfreePayouts.ts';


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
    const resolvedMail = await getResolvedMailConfig();
    if (!resolvedMail.configured) return;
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

async function sendRideLifecycleUpdates(params: {
  rideId: string;
  updateTitle: string;
  riderTitle: string;
  extraNote?: string;
  includeBookingStatuses?: string[];
}) {
  try {
    const resolvedMail = await getResolvedMailConfig();
    if (!resolvedMail.configured) return;

    const [ride] = await db.select().from(rides).where(eq(rides.id, params.rideId)).limit(1);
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
    const rideBookings = await db.select().from(bookings).where(eq(bookings.rideId, ride.id));

    const vehicleLabel = veh
      ? `${veh.makeModel}${veh.registrationNumber ? ` (${veh.registrationNumber})` : ''}`
      : 'Verified Car';
    const activeConfirmedCount = rideBookings.filter((b) =>
      ['confirmed', 'completed'].includes(b.bookingStatus)
    ).length;

    // 1. Send updated trip email to Driver
    if (drvProf?.email && drvProf.email.includes('@')) {
      const driverMail = buildTripUpdateEmailContent({
        recipientName: drvProf.fullName || 'Driver',
        recipientRole: 'driver',
        updateTitle: params.updateTitle,
        rideId: ride.id,
        rideStatus: ride.status,
        originCity: ride.originCity,
        destinationCity: ride.destinationCity,
        originAddress: ride.originAddress,
        destinationAddress: ride.destinationAddress,
        departureTime: ride.departureTime,
        estimatedArrivalTime: ride.estimatedArrivalTime,
        vehicleLabel,
        driverName: drvProf.fullName || 'RideMitra Driver',
        driverPhone: drvProf.phone || undefined,
        availableSeats: ride.availableSeats,
        totalSeats: ride.totalSeats,
        pricePerSeatPaise: ride.pricePerSeatPaise,
        confirmedBookingsCount: activeConfirmedCount,
        instructions: ride.instructions || undefined,
        extraNote: params.extraNote,
      });
      await sendTransactionalEmail({
        to: drvProf.email,
        mailbox: 'admin',
        ...driverMail,
      }).catch(() => {});
    }

    // 2. Send updated trip email to Admin
    const adminMail = buildTripUpdateEmailContent({
      recipientName: 'RideMitra Admin',
      recipientRole: 'admin',
      updateTitle: params.updateTitle,
      rideId: ride.id,
      rideStatus: ride.status,
      originCity: ride.originCity,
      destinationCity: ride.destinationCity,
      originAddress: ride.originAddress,
      destinationAddress: ride.destinationAddress,
      departureTime: ride.departureTime,
      estimatedArrivalTime: ride.estimatedArrivalTime,
      vehicleLabel,
      driverName: drvProf?.fullName || 'RideMitra Driver',
      driverPhone: drvProf?.phone || undefined,
      availableSeats: ride.availableSeats,
      totalSeats: ride.totalSeats,
      pricePerSeatPaise: ride.pricePerSeatPaise,
      confirmedBookingsCount: activeConfirmedCount,
      instructions: ride.instructions || undefined,
      extraNote: params.extraNote,
    });
    await sendTransactionalEmail({
      to: OFFICIAL_ADMIN_EMAIL,
      replyTo: drvProf?.email || OFFICIAL_INFO_EMAIL,
      mailbox: 'admin',
      ...adminMail,
    }).catch(() => {});

    // 3. Send updated respective trip email to every affected Passenger / Rider
    const targetStatuses = params.includeBookingStatuses || ['confirmed', 'completed'];
    for (const ab of rideBookings) {
      if (!targetStatuses.includes(ab.bookingStatus)) continue;
      await sendBookingLifecycleEmails({
        bookingId: ab.id,
        riderTitle: params.riderTitle,
      });
    }
  } catch (err) {
    console.error('Ride lifecycle email dispatch warning:', err instanceof Error ? err.message : 'Unknown error');
  }
}

// Perf: global commission rule changes rarely (admin action) but was
// queried on every public-config and ride-search request. 60s in-memory
// cache for the non-transactional path only; admin commission writes
// call invalidatePublicConfigCache(). Transactional callers always read
// fresh inside their transaction.
let commissionRuleCache: { value: CommissionRuleInput; expiresAt: number } | null = null;
let publicConfigCache: { value: Record<string, unknown>; expiresAt: number } | null = null;
function invalidatePublicConfigCache() {
  commissionRuleCache = null;
  publicConfigCache = null;
}

async function getActiveGlobalCommissionRule(txOrDb: DbTransaction | typeof db = db): Promise<CommissionRuleInput> {
  const useCache = txOrDb === db;
  if (useCache && commissionRuleCache && commissionRuleCache.expiresAt > Date.now()) {
    return commissionRuleCache.value;
  }
  const [def] = await txOrDb
    .select()
    .from(commissionSettings)
    .where(and(eq(commissionSettings.isDefault, true), eq(commissionSettings.isActive, true)))
    .orderBy(desc(commissionSettings.effectiveFrom))
    .limit(1);

  const rule: CommissionRuleInput = !def
    ? { ...DEFAULT_PLATFORM_COMMISSION_RULE }
    : {
        commissionType: def.commissionType as CommissionType,
        fixedAmountPaise: def.fixedAmountPaise,
        percentageBps: def.percentageBps,
        minCommissionPaise: def.minCommissionPaise,
        maxCommissionPaise: def.maxCommissionPaise,
        appliedSource: 'global_default',
        commissionSettingId: def.id,
      };
  if (useCache) {
    commissionRuleCache = { value: rule, expiresAt: Date.now() + 60_000 };
  }
  return rule;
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
        'All RideMitra passenger fares (paid only after trip start) and driver settlements are processed via Cashfree Payment Gateway.',
      qrCodeDataUrl,
    })
    .returning();
  return created;
}

async function releaseDriverBankPayout(
  payoutId: string,
  options?: {
    isEodSweep?: boolean;
    immediateSweep?: boolean;
    retryLiveGateway?: boolean;
    requireLiveGateway?: boolean;
    actorEmail?: string;
    actorProfileId?: string | null;
  }
): Promise<{
  status: string;
  payout: typeof driverPayouts.$inferSelect | null;
  transferMode?: 'neft' | 'upi';
  gatewayProvider?: string;
  livePayoutGatewayConfigured?: boolean;
  reason?: string;
}> {
  const forceImmediate = Boolean(options?.isEodSweep || options?.immediateSweep || options?.retryLiveGateway);
  const cfPayoutCfg = await getCashfreePayoutCredentials();

  // Phase 1: Inspect payout + destination details before external API call
  const prep = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM driver_payouts WHERE id = ${payoutId} FOR UPDATE`);
    const [payout] = await tx.select().from(driverPayouts).where(eq(driverPayouts.id, payoutId));
    if (!payout) return { kind: 'not_found' as const };

    const alreadyReleased = payout.payoutStatus === 'released' || payout.payoutStatus === 'paid';
    const alreadySentViaLiveGateway = payout.gatewayProvider === 'cashfree_payouts' && Boolean(payout.gatewayTransferId);
    if (alreadyReleased && (!options?.retryLiveGateway || alreadySentViaLiveGateway)) {
      if (payout.payoutStatus === 'paid') {
        const [normalized] = await tx
          .update(driverPayouts)
          .set({ payoutStatus: 'released', updatedAt: new Date() })
          .where(eq(driverPayouts.id, payoutId))
          .returning();
        return { kind: 'already_released' as const, payout: normalized };
      }
      return { kind: 'already_released' as const, payout };
    }

    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, payout.bookingId));
    const [ride] = await tx.select().from(rides).where(eq(rides.id, payout.rideId));
    if (!forceImmediate && (!booking || !ride || ride.status !== 'completed')) {
      return { kind: 'blocked' as const, status: payout.payoutStatus, payout, reason: 'Trip is not completed yet.' };
    }

    const isRiderPaid = Boolean(
      booking && ['cashfree_paid', 'cash_collected', 'upi_paid'].includes(booking.paymentStatus)
    );
    if (!forceImmediate && !isRiderPaid) {
      const [waiting] = await tx
        .update(driverPayouts)
        .set({
          payoutStatus: 'awaiting_rider_payment',
          failureReason: 'Waiting for rider to complete online trip payment.',
          updatedAt: new Date(),
        })
        .where(eq(driverPayouts.id, payoutId))
        .returning();
      return { kind: 'blocked' as const, status: 'awaiting_rider_payment', payout: waiting, reason: 'Waiting for rider payment.' };
    }

    const [drv] = await tx
      .select()
      .from(driverProfiles)
      .where(eq(driverProfiles.id, payout.driverProfileId));
    if (!drv) {
      return { kind: 'blocked' as const, status: 'failed', payout, reason: 'Driver profile not found.' };
    }

    const [drvProfile] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, drv.profileId));

    const hasBankDetails = Boolean(
      drv.bankAccountHolderName?.trim() &&
        drv.bankAccountNumber?.trim() &&
        drv.bankIfscCode?.trim()
    );
    const hasUpiDetails = Boolean(drv.upiId?.trim());

    if (!forceImmediate && !hasBankDetails && !hasUpiDetails) {
      const [needsBank] = await tx
        .update(driverPayouts)
        .set({
          payoutStatus: 'bank_details_required',
          failureReason:
            'Driver bank account or UPI details missing. Add Bank Account or UPI ID in Driver Hub to release payout.',
          updatedAt: new Date(),
        })
        .where(eq(driverPayouts.id, payoutId))
        .returning();

      await tx.insert(notifications).values({
        profileId: drv.profileId,
        title: 'Add Bank or UPI Details for Driver Payout',
        body: `₹${(payout.netPayoutPaise / 100).toFixed(
          2
        )} net trip payout is ready${ride ? ` for ${ride.originCity} → ${ride.destinationCity}` : ''}. Add your bank account or UPI ID in Driver Hub for instant release (no admin approval needed).`,
        category: 'payment',
        link: '/driver',
      });

      return { kind: 'blocked' as const, status: 'bank_details_required', payout: needsBank, reason: 'Driver bank or UPI details missing.' };
    }

    return {
      kind: 'ready' as const,
      payout,
      booking,
      ride,
      drv,
      drvProfile,
      hasBankDetails,
      hasUpiDetails,
    };
  });

  if (prep.kind === 'not_found') {
    return { status: 'not_found', payout: null, reason: 'Payout not found.' };
  }
  if (prep.kind === 'already_released') {
    return {
      status: 'released',
      payout: prep.payout,
      transferMode: prep.payout.transferMode === 'upi' ? 'upi' : 'neft',
      gatewayProvider: prep.payout.gatewayProvider,
      livePayoutGatewayConfigured: cfPayoutCfg.configured,
    };
  }
  if (prep.kind === 'blocked') {
    return {
      status: prep.status,
      payout: prep.payout,
      reason: prep.reason,
      livePayoutGatewayConfigured: cfPayoutCfg.configured,
    };
  }

  const { payout, booking, ride, drv, drvProfile, hasBankDetails, hasUpiDetails } = prep;
  const useBank = hasBankDetails;
  const transferMode: 'neft' | 'upi' = useBank ? 'neft' : 'upi';
  const generatedRef = `${useBank ? 'RM-NEFT' : 'RM-UPI'}-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const phoneDigits = String(drvProfile?.phone || '').replace(/\D/g, '').slice(-10);
  const fallbackUpi =
    phoneDigits.length === 10
      ? `${phoneDigits}@upi`
      : drvProfile?.email?.trim() || 'driver@upi';

  const destinationUpi = hasUpiDetails ? drv.upiId.trim() : fallbackUpi;
  const maskedAcc = useBank ? maskCredential(drv.bankAccountNumber, 2, 4) : destinationUpi;
  const beneficiary =
    drv.bankAccountHolderName?.trim() ||
    drvProfile?.fullName?.trim() ||
    (useBank ? 'Driver Bank Account' : 'Driver UPI Account');
  const ifscCode = useBank ? drv.bankIfscCode.trim().toUpperCase() : 'UPI';

  const payoutMeta = await getCashfreePayoutPublicMeta();
  if ((options?.requireLiveGateway || options?.retryLiveGateway) && payoutMeta.payoutsMode === 'none') {
    return {
      status: 'payout_gateway_not_configured',
      payout,
      transferMode,
      livePayoutGatewayConfigured: false,
      reason:
        payoutMeta.statusHint ||
        'Cashfree credentials are not configured. Save your Cashfree App ID & Secret Key (or Payouts V2 keys) in Platform UPI & Gateway settings.',
    };
  }

  let gatewayProvider: 'cashfree_payouts' | 'ledger' = 'ledger';
  let gatewayTransferId = '';
  let gatewayTransferStatus = 'LEDGER_RECORDED';
  let finalRef = generatedRef;

  // Phase 2: Call real Cashfree Payouts V2 API if configured (and not already sent live)
  if (payoutMeta.configured && (payout.gatewayProvider !== 'cashfree_payouts' || !payout.gatewayTransferId)) {
    if (!useBank && !hasUpiDetails) {
      const [needsBank] = await db
        .update(driverPayouts)
        .set({
          payoutStatus: 'bank_details_required',
          failureReason: 'Driver bank account or UPI ID is required for live Cashfree Payouts transfer.',
          updatedAt: new Date(),
        })
        .where(eq(driverPayouts.id, payoutId))
        .returning();
      return {
        status: 'bank_details_required',
        payout: needsBank,
        transferMode,
        livePayoutGatewayConfigured: true,
        reason: 'Driver has not saved a real Bank Account or UPI ID yet for live Cashfree Payouts transfer.',
      };
    }

    const transferAttemptId = `RM_DP_${payout.id.replace(/-/g, '').slice(0, 12)}_${Date.now().toString(36).toUpperCase()}`;
    const cfRes = await sendCashfreePayoutTransfer({
      transferId: transferAttemptId,
      amountPaise: payout.netPayoutPaise,
      transferMode,
      beneficiarySeed: `drv_${drv.id}`,
      beneficiaryName: beneficiary,
      beneficiaryEmail: drvProfile?.email || undefined,
      beneficiaryPhone: drvProfile?.phone || undefined,
      bankAccountNumber: useBank ? drv.bankAccountNumber.trim() : undefined,
      bankIfsc: useBank ? ifscCode : undefined,
      vpa: !useBank ? destinationUpi : undefined,
      remarks: ride ? `RideMitra ${ride.originCity} to ${ride.destinationCity}` : 'RideMitra Driver Payout',
    });

    if (!cfRes.ok) {
      const [failedRow] = await db
        .update(driverPayouts)
        .set({
          gatewayProvider: 'ledger',
          gatewayTransferId: '',
          gatewayTransferStatus: cfRes.status,
          failureReason: cfRes.errorMessage || 'Cashfree Payouts transfer failed.',
          updatedAt: new Date(),
        })
        .where(eq(driverPayouts.id, payoutId))
        .returning();
      return {
        status: 'gateway_error',
        payout: failedRow,
        transferMode,
        gatewayProvider: 'ledger',
        livePayoutGatewayConfigured: payoutMeta.configured,
        reason: cfRes.errorMessage || 'Cashfree Payouts transfer failed.',
      };
    }

    gatewayProvider = 'cashfree_payouts';
    gatewayTransferId = cfRes.cfTransferId;
    gatewayTransferStatus = cfRes.status;
    finalRef = cfRes.utr || cfRes.transferId || generatedRef;
  }

  // Phase 3: Commit released status in PostgreSQL
  const now = new Date();
  const released = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(driverPayouts)
      .set({
        payoutStatus: 'released',
        payoutMethod: useBank ? 'bank_transfer' : 'upi',
        transferMode,
        immediateSweep: forceImmediate,
        beneficiaryName: beneficiary,
        bankAccountMasked: maskedAcc,
        bankIfscCode: ifscCode,
        upiOrBankRef: finalRef,
        gatewayProvider,
        gatewayTransferId,
        gatewayTransferStatus,
        failureReason: '',
        settledAt: now,
        eodProcessedAt: options?.isEodSweep ? now : payout.eodProcessedAt,
        updatedAt: now,
      })
      .where(eq(driverPayouts.id, payoutId))
      .returning();

    if (booking && booking.paymentStatus !== 'cash_collected') {
      await tx
        .update(tripCommissions)
        .set({
          status: 'paid',
          paymentReference: finalRef,
          updatedAt: now,
        })
        .where(
          and(
            eq(tripCommissions.bookingId, payout.bookingId),
            inArray(tripCommissions.status, ['pending', 'payment_verification', 'rejected'])
          )
        );
      await recalculateDriverCommissionWallet(tx, drv.id);
    }

    await tx.insert(notifications).values({
      profileId: drv.profileId,
      title: options?.isEodSweep
        ? `End-of-Day ${useBank ? 'NEFT Bank' : 'UPI'} Payout Released`
        : `Trip Earnings Released to ${useBank ? 'NEFT Bank Account' : 'UPI ID'}`,
      body: `₹${(payout.netPayoutPaise / 100).toFixed(2)} (after 10% commission) ${
        gatewayProvider === 'cashfree_payouts' ? 'transferred via Cashfree Payouts' : 'settled in ledger'
      } to ${useBank ? drv.bankName || 'Bank Account' : 'UPI'} (${maskedAcc}) · Ref ${finalRef}.`,
      category: 'payment',
      link: '/driver',
    });

    await writeAuditLog(
      {
        actorProfileId: options?.actorProfileId || null,
        actorEmail: options?.actorEmail || 'system@ridemitra.live',
        actorRole: options?.actorProfileId ? 'super_admin' : 'system',
        action: options?.isEodSweep ? 'DRIVER_PAYOUT_EOD_RELEASED' : 'DRIVER_PAYOUT_RELEASED',
        entityType: 'driver_payouts',
        entityId: payoutId,
        details: {
          rideId: payout.rideId,
          bookingId: payout.bookingId,
          netPayoutPaise: payout.netPayoutPaise,
          commissionDeductedPaise: payout.commissionDeductedPaise,
          payoutMethod: useBank ? 'bank_transfer' : 'upi',
          transferMode,
          immediateSweep: forceImmediate,
          gatewayProvider,
          gatewayTransferId,
          gatewayTransferStatus,
          bankAccountMasked: maskedAcc,
          bankIfscCode: ifscCode,
          bankRef: finalRef,
        },
      },
      tx
    );

    return updated;
  });

  return {
    status: 'released',
    payout: released,
    transferMode,
    gatewayProvider,
    livePayoutGatewayConfigured: cfPayoutCfg.configured,
  };
}

async function processEndOfDayDriverPayouts(options?: {
  forceAllReady?: boolean;
  includeUnsentLivePayouts?: boolean;
  actorEmail?: string;
  actorProfileId?: string | null;
}): Promise<{
  checked: number;
  released: number;
  neftCount: number;
  upiCount: number;
  totalReleasedPaise: number;
  failedCount: number;
  errors: string[];
  livePayoutGatewayConfigured: boolean;
  awaitingBank: number;
  awaitingRider: number;
  bankDetailsMissing: number;
  pendingRemaining: number;
}> {
  await ensureSeedData();
  const now = new Date();
  const cfPayoutCfg = await getCashfreePayoutCredentials();
  const payoutMeta = await getCashfreePayoutPublicMeta();

  // Backfill any completed ride bookings missing a driver_payouts record so 0 payouts are missed
  const completedBookingsWithoutPayout = await runDbWithTransientRetry(() =>
    db
      .select({
        booking: bookings,
        ride: rides,
      })
      .from(bookings)
      .innerJoin(rides, eq(bookings.rideId, rides.id))
      .where(
        and(
          eq(rides.status, 'completed'),
          inArray(bookings.bookingStatus, ['completed', 'confirmed'])
        )
      )
  );

  if (completedBookingsWithoutPayout.length > 0) {
    const existingPayoutBookingRows = await db
      .select({ bookingId: driverPayouts.bookingId })
      .from(driverPayouts);
    const existingSet = new Set(existingPayoutBookingRows.map((r) => r.bookingId));

    for (const row of completedBookingsWithoutPayout) {
      if (existingSet.has(row.booking.id)) continue;
      const gross = row.booking.totalPayablePaise || 0;
      const comm =
        row.booking.adminCommissionPaise > 0
          ? row.booking.adminCommissionPaise
          : Math.round(gross * 0.1);
      const net =
        row.booking.driverNetPaise > 0 ? row.booking.driverNetPaise : Math.max(0, gross - comm);
      await db
        .insert(driverPayouts)
        .values({
          driverProfileId: row.ride.driverProfileId,
          bookingId: row.booking.id,
          rideId: row.ride.id,
          grossPaise: gross,
          commissionDeductedPaise: comm,
          netPayoutPaise: net,
          payoutStatus: 'ready_for_release',
          payoutDueAt: getEndOfIstDayDate(now),
          payoutMethod: 'bank_transfer',
          transferMode: 'neft',
          immediateSweep: true,
          isDemo: row.booking.isDemo,
        })
        .onConflictDoNothing();
    }
  }

  // Sweep non-released payouts, plus (when live Cashfree Payouts is configured) any ledger-only or unsent rows
  const candidates = await runDbWithTransientRetry(() =>
    db
      .select()
      .from(driverPayouts)
      .where(
        payoutMeta.configured && options?.includeUnsentLivePayouts !== false
          ? or(
              notInArray(driverPayouts.payoutStatus, ['released', 'paid', 'reversed', 'cancelled']),
              and(
                eq(driverPayouts.payoutStatus, 'released'),
                or(
                  notInArray(driverPayouts.gatewayProvider, ['cashfree_payouts']),
                  eq(driverPayouts.gatewayTransferId, '')
                )
              )
            )
          : notInArray(driverPayouts.payoutStatus, ['released', 'paid', 'reversed', 'cancelled'])
      )
  );

  let checked = 0;
  let released = 0;
  let neftCount = 0;
  let upiCount = 0;
  let totalReleasedPaise = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (const p of candidates) {
    const isDue = !p.payoutDueAt || new Date(p.payoutDueAt).getTime() <= now.getTime();
    if (!options?.forceAllReady && !isDue && p.payoutStatus === 'scheduled_eod') {
      continue;
    }
    checked += 1;
    const res = await releaseDriverBankPayout(p.id, {
      isEodSweep: true,
      immediateSweep: true,
      retryLiveGateway: payoutMeta.configured,
      actorEmail: options?.actorEmail,
      actorProfileId: options?.actorProfileId,
    });
    if (res.status === 'released' && res.payout) {
      released += 1;
      totalReleasedPaise += res.payout.netPayoutPaise || 0;
      if (res.transferMode === 'upi') upiCount += 1;
      else neftCount += 1;
    } else if (res.reason) {
      failedCount += 1;
      errors.push(res.reason);
    }
  }

  return {
    checked,
    released,
    neftCount,
    upiCount,
    totalReleasedPaise,
    failedCount,
    errors,
    livePayoutGatewayConfigured: payoutMeta.configured,
    awaitingBank: 0,
    awaitingRider: 0,
    bankDetailsMissing: 0,
    pendingRemaining: failedCount,
  };
}

export async function createExpressApp(options?: {
  includeFrontendMiddleware?: boolean;
  httpServer?: http.Server;
}): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', 1);
  // gzip/brotli-capable compression for HTML/JSON/JS/CSS (skips small
  // bodies and already-compressed media by content type).
  app.use(compression());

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

  // Ensure platform settings, default commission rules, and custom auth tables exist lazily on API traffic
  app.use('/api', async (req, _res, next) => {
    if (req.path === '/health' || req.path === '/health/database') {
      return next();
    }
    try {
      await ensureCustomAuthSchema().catch((err) => {
        console.error('Custom auth schema init warning:', err instanceof Error ? err.message : err);
      });
      await ensureSeedData();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health/database', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      return res.json({ success: true, database: 'connected' });
    } catch (err) {
      console.error('Database health check failed:', err);
      return res.status(503).json({
        success: false,
        database: 'disconnected',
        message: 'Database connection failed',
      });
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
      // Perf: 3 DB queries per hit before; now 60s in-memory cache.
      // Admin config/commission/gateway writes invalidate it.
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      if (publicConfigCache && publicConfigCache.expiresAt > Date.now()) {
        return res.json(publicConfigCache.value);
      }
      const globalRule = await getActiveGlobalCommissionRule();
      const paySettings = await getOrInitPlatformPaymentSettings();
      const cfMeta = await getCashfreePublicMeta();
      const runtimeMapsKey = (
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();
      const payload = {
        paymentModel: 'cashfree_post_trip_start',
        paymentGateway: 'cashfree',
        cashfreeConfigured: cfMeta.configured,
        cashfreeEnv: cfMeta.environment,
        cashfreeAppIdMasked: cfMeta.appIdMasked || 'UNCONFIGURED',
        googleMapsConfigured: Boolean(runtimeMapsKey),
        googleMapsApiKey: runtimeMapsKey,
        defaultCommission: globalRule,
        platformUpiId: paySettings.upiId,
      };
      publicConfigCache = { value: payload, expiresAt: Date.now() + 60_000 };
      res.json(payload);
    } catch (err) {
      console.error('Failed to load public config:', err);
      res.status(500).json({ error: 'Failed to load configuration' });
    }
  });

  // Pan-India Location Search (Curated Hubs + OpenStreetMap Nominatim India live lookup)
  const locationSearchCache = new Map<
    string,
    { expiresAt: number; items: Array<{ label: string; subLabel: string; address: string; lat: number; lng: number }> }
  >();

  app.get('/api/locations/search', rateLimit(90, 60000), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 80);
      const localMatches = filterIndianCities(q, 8).map((c) => ({
        label: c.name,
        subLabel: `${c.popularHub}, ${c.state}`,
        address: `${c.popularHub}, ${c.name}, ${c.state}`,
        lat: c.lat,
        lng: c.lng,
      }));

      if (q.length < 2) {
        return res.json({ locations: localMatches });
      }

      const cacheKey = q.toLowerCase();
      const cached = locationSearchCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json({ locations: cached.items });
      }

      const merged = [...localMatches];
      const seenLabels = new Set(merged.map((m) => m.label.toLowerCase()));

      if (merged.length < 6) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2800);
          const url = `https://nominatim.openstreetmap.org/search?countrycodes=in&format=jsonv2&addressdetails=1&limit=8&q=${encodeURIComponent(
            q
          )}`;
          const nomRes = await fetch(url, {
            headers: {
              'User-Agent': 'RideMitra-PanIndia/1.0 (https://ridemitra.live)',
              Accept: 'application/json',
            },
            signal: controller.signal,
          }).finally(() => clearTimeout(timer));

          if (nomRes.ok) {
            const nomJson = (await nomRes.json().catch(() => [])) as Array<{
              name?: string;
              display_name?: string;
              lat?: string;
              lon?: string;
              address?: Record<string, string>;
            }>;
            for (const item of Array.isArray(nomJson) ? nomJson : []) {
              const addr = item.address || {};
              const primary =
                item.name ||
                addr.city ||
                addr.town ||
                addr.village ||
                addr.suburb ||
                addr.county ||
                (item.display_name || '').split(',')[0]?.trim();
              const statePart = addr.state_district || addr.state || 'India';
              const lat = Number(item.lat);
              const lng = Number(item.lon);
              if (!primary || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
              const key = primary.toLowerCase();
              if (seenLabels.has(key)) continue;
              seenLabels.add(key);
              merged.push({
                label: primary,
                subLabel: [addr.county || addr.state_district, addr.state].filter(Boolean).join(', ') || 'India',
                address: item.display_name || `${primary}, ${statePart}`,
                lat,
                lng,
              });
              if (merged.length >= 10) break;
            }
          }
        } catch {
          // Graceful fallback to local curated list if external geocoder times out
        }
      }

      locationSearchCache.set(cacheKey, {
        expiresAt: Date.now() + 10 * 60 * 1000,
        items: merged,
      });

      res.json({ locations: merged });
    } catch {
      res.json({
        locations: filterIndianCities('', 8).map((c) => ({
          label: c.name,
          subLabel: `${c.popularHub}, ${c.state}`,
          address: `${c.popularHub}, ${c.name}, ${c.state}`,
          lat: c.lat,
          lng: c.lng,
        })),
      });
    }
  });

  // =========================================================================
  // CUSTOM NODE.JS + SQL AUTHENTICATION, SESSION & TEAM GOVERNANCE APIs
  // =========================================================================

  function normalizeEmailAddress(raw: string): string | null {
    const cleaned = (raw || '').trim().toLowerCase();
    if (!cleaned || cleaned.length > 160) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) return null;
    return cleaned;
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
        error: 'Users must be between 18 and 110 years of age.',
        cleanDob,
      };
    }
    return { ok: true, cleanDob };
  }

  // Public system readiness status (booleans & non-secret labels only)
  app.get('/api/auth/system-status', async (_req, res) => {
    let databaseConnected = false;
    try {
      await db.execute(sql`SELECT 1`);
      databaseConnected = true;
    } catch {
      databaseConnected = false;
    }
    try {
      const mail = getMailConfigStatus();
      const cfMeta = await getCashfreePublicMeta();
      res.json({
        authConfigured: true,
        authMode: 'sql_custom',
        databaseConnected,
        mailConfigured: mail.configured,
        mailProvider: mail.provider,
        mailDomain: mail.domain,
        mailFrom: mail.adminEmail,
        cashfreeConfigured: cfMeta.configured,
        cashfreeEnvironment: cfMeta.environment,
        paymentGatewayName: cfMeta.displayName || 'Online Payment',
      });
    } catch (err) {
      console.error('Error checking auth system status:', err);
      res.status(500).json({ error: 'Unable to check system configuration.' });
    }
  });

  // Register a new RideMitra account directly in SQL with Argon2id password hashing
  app.post('/api/auth/register', rateLimit(20, 60000), async (req, res) => {
    try {
      await ensureCustomAuthSchema();
      const body = (req.body || {}) as {
        fullName?: string;
        email?: string;
        password?: string;
        confirmPassword?: string;
        phone?: string;
        city?: string;
        rememberMe?: boolean;
      };
      const cleanName = String(body.fullName || '').trim().slice(0, 120);
      const cleanEmail = normalizeEmailAddress(String(body.email || ''));
      const password = String(body.password || '');
      const confirmPassword = String(body.confirmPassword ?? password);
      const cleanPhone = String(body.phone || '').trim().slice(0, 30);
      const cleanCity = String(body.city || '').trim().slice(0, 80) || 'Hyderabad';

      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Full Name must contain at least 2 characters.' });
      }
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error || 'Please use a stronger password.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and Confirm Password must match.' });
      }

      const [existingProfile] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(sql`lower(${profiles.email}) = ${cleanEmail}`)
        .limit(1);
      if (existingProfile) {
        return res.status(409).json({
          error: 'An account with this email address is already registered. Please sign in instead.',
        });
      }

      const newId = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const isOwner = isConfiguredAdminEmail(cleanEmail);

      const [profileRow] = await db
        .insert(profiles)
        .values({
          id: newId,
          uid: newId,
          email: cleanEmail,
          passwordHash,
          fullName: cleanName,
          role: isOwner ? 'super_admin' : 'user',
          accountStatus: 'active',
          phone: cleanPhone,
          city: cleanCity,
          emailVerified: true,
          lastLoginAt: new Date(),
        })
        .returning();

      await db
        .insert(passengerProfiles)
        .values({
          profileId: profileRow.id,
          preferredCity: cleanCity,
          isDemo: false,
        })
        .onConflictDoNothing();

      await db
        .insert(userRoles)
        .values({ profileId: profileRow.id, role: 'passenger' })
        .onConflictDoNothing();

      if (isOwner) {
        await db
          .insert(userRoles)
          .values({ profileId: profileRow.id, role: 'super_admin' })
          .onConflictDoNothing();
      }

      const rememberMe = body.rememberMe !== false;
      const { token } = await createUserSession(profileRow.id, {
        rememberMe,
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || ''),
      });
      setSessionCookie(req, res, token, rememberMe);

      const authCtx = await loadAuthUserByProfileId(profileRow.id);
      const { resolveProfileAdminRecord } = await import('./src/middleware/auth.ts');
      const adminUser = await resolveProfileAdminRecord(profileRow);

      await writeAuditLog({
        actorProfileId: profileRow.id,
        actorEmail: cleanEmail,
        actorRole: profileRow.role,
        action: 'USER_REGISTERED',
        entityType: 'profiles',
        entityId: profileRow.id,
        details: { email: cleanEmail, city: cleanCity },
        ipAddress: req.ip || '',
      }).catch(() => {});

      res.status(201).json({
        ok: true,
        token,
        user: {
          id: profileRow.id,
          email: profileRow.email,
          created_at: profileRow.createdAt.toISOString(),
        },
        profile: sanitizePublicProfile(profileRow),
        roles: authCtx?.roles || ['passenger'],
        adminUser: adminUser || null,
        redirectTo: adminUser ? 'admin' : 'passenger',
      });
    } catch (err) {
      console.error('Register account error:', err);
      res.status(500).json({ error: 'Unable to complete registration. Please try again.' });
    }
  });

  // Sign in with email & password verified against Argon2id hash in SQL
  app.post('/api/auth/login', rateLimit(15, 60000), async (req, res) => {
    try {
      await ensureCustomAuthSchema();
      const body = (req.body || {}) as {
        email?: string;
        password?: string;
        rememberMe?: boolean;
      };
      const cleanEmail = normalizeEmailAddress(String(body.email || ''));
      const password = String(body.password || '');
      const rememberMe = Boolean(body.rememberMe);

      if (!cleanEmail || !password) {
        return res.status(400).json({ error: 'Please enter a valid email address and password.' });
      }

      const [profileRow] = await db
        .select()
        .from(profiles)
        .where(sql`lower(${profiles.email}) = ${cleanEmail}`)
        .limit(1);

      if (!profileRow) {
        return res.status(401).json({ error: 'Invalid email address or password.' });
      }

      if (profileRow.accountStatus === 'suspended' || profileRow.accountStatus === 'deactivated') {
        return res.status(403).json({
          error:
            profileRow.accountStatus === 'suspended'
              ? 'Your account has been suspended by an administrator.'
              : 'Your account has been deactivated. Please contact support.',
        });
      }

      let validPassword = false;
      if (profileRow.passwordHash) {
        validPassword = await verifyPassword(password, profileRow.passwordHash);
      } else {
        // Transparent one-time upgrade for pre-existing accounts stored before custom SQL auth
        validPassword = await verifyAndUpgradeLegacyPassword(profileRow, password);
      }

      if (!validPassword) {
        return res.status(401).json({ error: 'Invalid email address or password.' });
      }

      const [updatedProfile] = await db
        .update(profiles)
        .set({ lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(profiles.id, profileRow.id))
        .returning();
      const activeProfile = updatedProfile || profileRow;

      const { token } = await createUserSession(activeProfile.id, {
        rememberMe,
        ipAddress: req.ip || '',
        userAgent: String(req.headers['user-agent'] || ''),
      });
      setSessionCookie(req, res, token, rememberMe);

      const authCtx = await loadAuthUserByProfileId(activeProfile.id);
      const { resolveProfileAdminRecord } = await import('./src/middleware/auth.ts');
      const adminUser = await resolveProfileAdminRecord(activeProfile);

      await writeAuditLog({
        actorProfileId: activeProfile.id,
        actorEmail: activeProfile.email,
        actorRole: activeProfile.role || 'user',
        action: adminUser ? 'ADMIN_SIGNED_IN' : 'USER_SIGNED_IN',
        entityType: 'profiles',
        entityId: activeProfile.id,
        details: { email: activeProfile.email, role: activeProfile.role },
        ipAddress: req.ip || '',
      }).catch(() => {});

      const rolesList = authCtx?.roles || ['passenger'];
      res.json({
        ok: true,
        token,
        user: {
          id: activeProfile.id,
          email: activeProfile.email,
          created_at: activeProfile.createdAt.toISOString(),
        },
        profile: sanitizePublicProfile(activeProfile),
        roles: rolesList,
        adminUser: adminUser || null,
        redirectTo: adminUser ? 'admin' : rolesList.includes('driver') ? 'driver' : 'passenger',
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  // Revoke current session and clear session cookie
  app.post('/api/auth/logout', async (req, res) => {
    try {
      const { extractSessionTokenFromRequest } = await import('./src/lib/customAuth.ts');
      const { token } = extractSessionTokenFromRequest(req);
      if (token) {
        await revokeSessionToken(token).catch(() => {});
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    }
  });

  // Revoke all active sessions for current user
  app.post('/api/auth/logout-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await revokeAllUserSessions(req.authUser!.profileId);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout all error:', err);
      res.status(500).json({ error: 'Unable to sign out from all devices.' });
    }
  });

  // Forgot password — creates hashed single-use reset token and sends email via SMTP
  app.post('/api/auth/forgot-password', rateLimit(10, 60000), async (req, res) => {
    try {
      await ensureCustomAuthSchema();
      const body = (req.body || {}) as { email?: string };
      const cleanEmail = normalizeEmailAddress(String(body.email || ''));
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid registered email address.' });
      }

      const genericMessage = `If an account exists for ${cleanEmail}, a secure password reset link has been sent to your email.`;

      const [profileRow] = await db
        .select()
        .from(profiles)
        .where(sql`lower(${profiles.email}) = ${cleanEmail}`)
        .limit(1);

      if (!profileRow || profileRow.accountStatus !== 'active') {
        return res.json({ ok: true, message: genericMessage });
      }

      const { token } = await createPasswordResetToken(profileRow.id);
      const origin = String(
        req.headers.origin || process.env.APP_URL || 'https://ridemitra.live'
      ).replace(/\/+$/, '');
      const resetUrl = `${origin}/?page=reset-password&token=${encodeURIComponent(token)}`;
      const emailContent = buildPasswordResetEmailContent({
        fullName: profileRow.fullName || 'RideMitra User',
        resetUrl,
        expiryMinutes: PASSWORD_RESET_TTL_MINUTES,
      });

      const mailRes = await sendTransactionalEmail({
        to: profileRow.email,
        subject: emailContent.subject,
        text: emailContent.text,
        html: emailContent.html,
        mailbox: 'admin',
      });
      if (!mailRes.ok) {
        console.warn('Password reset email dispatch skipped/failed:', mailRes.error);
      }

      res.json({ ok: true, message: genericMessage });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'Unable to process password reset request right now.' });
    }
  });

  // Reset password using hashed single-use token
  app.post('/api/auth/reset-password', rateLimit(15, 60000), async (req, res) => {
    try {
      await ensureCustomAuthSchema();
      const body = (req.body || {}) as {
        token?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      const rawToken = String(body.token || '').trim();
      const newPassword = String(body.newPassword || '');
      const confirmPassword = String(body.confirmPassword ?? newPassword);

      if (!rawToken) {
        return res.status(400).json({ error: 'Password reset token is missing or invalid.' });
      }
      const pwdCheck = validatePasswordStrength(newPassword);
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error || 'Weak password.' });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New Password and Confirm New Password do not match.' });
      }

      const consumed = await consumePasswordResetToken(rawToken);
      if (!consumed) {
        return res.status(400).json({
          error: 'Your password reset link is invalid or has expired. Please request a new reset link.',
        });
      }

      const nextHash = await hashPassword(newPassword);
      const [updated] = await db
        .update(profiles)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(profiles.id, consumed.profileId))
        .returning();

      await revokeAllUserSessions(consumed.profileId);
      clearSessionCookie(req, res);

      if (updated) {
        const notice = buildPasswordChangedEmailContent({
          fullName: updated.fullName || 'RideMitra User',
          timestampIso: new Date().toISOString(),
        });
        void sendTransactionalEmail({
          to: updated.email,
          subject: notice.subject,
          text: notice.text,
          html: notice.html,
          mailbox: 'admin',
        }).catch(() => {});
      }

      res.json({
        ok: true,
        message: 'Your password has been updated. Please sign in with your new password.',
      });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Unable to reset password right now.' });
    }
  });

  // Change password for authenticated user
  app.post('/api/auth/change-password', requireAuth, rateLimit(15, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const body = (req.body || {}) as {
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      const newPassword = String(body.newPassword || '');
      const confirmPassword = String(body.confirmPassword ?? newPassword);

      const pwdCheck = validatePasswordStrength(newPassword);
      if (!pwdCheck.ok) {
        return res.status(400).json({ error: pwdCheck.error || 'Weak password.' });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New Password and Confirm New Password do not match.' });
      }

      const [profileRow] = await db.select().from(profiles).where(eq(profiles.id, ctx.profileId)).limit(1);
      if (!profileRow) {
        return res.status(404).json({ error: 'User profile not found.' });
      }

      if (body.currentPassword) {
        const curOk = profileRow.passwordHash
          ? await verifyPassword(String(body.currentPassword), profileRow.passwordHash)
          : await verifyAndUpgradeLegacyPassword(profileRow, String(body.currentPassword));
        if (!curOk) {
          return res.status(401).json({ error: 'Current password is incorrect.' });
        }
      }

      const nextHash = await hashPassword(newPassword);
      await db
        .update(profiles)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(profiles.id, profileRow.id));

      await revokeAllUserSessions(profileRow.id, req.sessionId);

      const notice = buildPasswordChangedEmailContent({
        fullName: profileRow.fullName || 'RideMitra User',
        timestampIso: new Date().toISOString(),
      });
      void sendTransactionalEmail({
        to: profileRow.email,
        subject: notice.subject,
        text: notice.text,
        html: notice.html,
        mailbox: 'admin',
      }).catch(() => {});

      res.json({ ok: true, message: 'Password updated successfully.' });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'Unable to update password right now.' });
    }
  });

  // Sync non-privileged user profile metadata
  app.post('/api/auth/sync-profile', requireAuth, rateLimit(40, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const body = (req.body || {}) as {
        fullName?: string;
        phone?: string;
        city?: string;
        state?: string;
        recordLogin?: boolean;
      };

      const updates: Partial<typeof profiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.recordLogin) {
        updates.lastLoginAt = new Date();
      }
      if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
        updates.fullName = body.fullName.trim().slice(0, 120);
      }
      if (typeof body.phone === 'string') {
        const cleaned = body.phone.trim();
        if (!cleaned || /^[+\d\s-]{8,20}$/.test(cleaned)) {
          updates.phone = cleaned;
        }
      }
      if (typeof body.city === 'string' && body.city.trim()) {
        updates.city = body.city.trim().slice(0, 80);
      }
      if (typeof body.state === 'string' && body.state.trim()) {
        updates.state = body.state.trim().slice(0, 80);
      }

      const [updated] = await db
        .update(profiles)
        .set(updates)
        .where(eq(profiles.id, ctx.profileId))
        .returning();

      res.json({
        ok: true,
        profile: updated ? sanitizePublicProfile(updated) : null,
        roles: ctx.roles,
        adminUser: req.adminUser || null,
      });
    } catch (err) {
      console.error('Sync profile error:', err);
      res.status(500).json({ error: 'Unable to sync user profile.' });
    }
  });

  // User dashboard summary for authenticated account view
  app.get('/api/user/dashboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const [profile] = await db.select().from(profiles).where(eq(profiles.id, ctx.profileId)).limit(1);
      if (!profile) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      res.json({
        accountStatus: profile.accountStatus,
        emailVerified: profile.emailVerified,
        role: profile.role,
        roles: ctx.roles,
        lastLoginAt: profile.lastLoginAt ? profile.lastLoginAt.toISOString() : null,
        createdAt: profile.createdAt.toISOString(),
        adminUser: req.adminUser || null,
      });
    } catch (err) {
      console.error('User dashboard summary error:', err);
      res.status(500).json({ error: 'Unable to load dashboard summary.' });
    }
  });

  // =========================================================================
  // TEAM ROLES, STAFF ACCESS & USER GOVERNANCE APIs (Server-Side RBAC)
  // =========================================================================

  const ADMIN_PERMISSION_CATALOG = [
    { key: 'dashboard', label: 'Overview & Analytics', group: 'Overview' },
    { key: 'users', label: 'Users, Roles & Account Governance', group: 'Access & Governance' },
    { key: 'team_roles', label: 'Team Roles & Staff Access', group: 'Access & Governance' },
    { key: 'drivers', label: 'Drivers & Document Verification', group: 'Operations' },
    { key: 'rides', label: 'Ride Management', group: 'Operations' },
    { key: 'bookings', label: 'Bookings & Online Payments', group: 'Operations' },
    { key: 'passengers', label: 'Passengers Directory', group: 'Operations' },
    { key: 'tripwise_payments', label: 'Tripwise Payments Ledger', group: 'Finance' },
    { key: 'payment_verification', label: 'Driver Bank Payouts & Settlements', group: 'Finance' },
    { key: 'commissions', label: 'Commission Rules & Wallets', group: 'Finance' },
    { key: 'upi_settings', label: 'Platform UPI & QR Settings', group: 'Finance' },
    { key: 'reports', label: 'Revenue Reports & Exports', group: 'Finance' },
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
      const allProfiles = await db
        .select()
        .from(profiles)
        .where(eq(profiles.isDemo, false))
        .orderBy(profiles.createdAt);

      const membersList = allProfiles.filter((p) => {
        const r = (p.role || 'user').toLowerCase();
        return (
          Boolean(p.teamRoleId) ||
          r === 'super_admin' ||
          r === 'admin' ||
          !['user', 'passenger', 'driver'].includes(r)
        );
      });

      const memberCountByRole = new Map<string, number>();
      for (const m of membersList) {
        const key = m.teamRoleId || m.role;
        memberCountByRole.set(key, (memberCountByRole.get(key) || 0) + 1);
      }

      res.json({
        permissionCatalog: ADMIN_PERMISSION_CATALOG,
        authMode: 'sql_custom',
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
          department: m.department || 'Operations',
          phone: m.phone || '',
          isActive: m.accountStatus === 'active',
          accountStatus: m.accountStatus,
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
      if (!slug || ['super_admin', 'admin', 'user', 'passenger', 'driver'].includes(slug)) {
        return res.status(400).json({ error: 'Please choose a different custom team role name.' });
      }

      const [existing] = await db
        .select({ id: teamRoles.id })
        .from(teamRoles)
        .where(or(eq(teamRoles.slug, slug), like(teamRoles.name, cleanName)))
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
          createdByProfileId: req.authUser?.profileId || null,
        })
        .returning();

      await writeAuditLog({
        actorProfileId: req.authUser?.profileId,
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
        actorProfileId: req.authUser?.profileId,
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
        .select({ id: profiles.id })
        .from(profiles)
        .where(or(eq(profiles.teamRoleId, roleId), eq(profiles.role, existing.slug)))
        .limit(1);
      if (assignedMember) {
        return res.status(409).json({
          error: 'Cannot delete a team role while team members are assigned to it. Reassign them first.',
        });
      }

      await db.delete(teamRoles).where(eq(teamRoles.id, roleId));
      await writeAuditLog({
        actorProfileId: req.authUser?.profileId,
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

  // Assign a registered Supabase user to an authorized team role (or create via Supabase Admin API if configured)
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
      const initialPassword = String(body.password || '');

      if (!cleanEmail) {
        return res.status(400).json({ error: 'Valid work Email Address is required.' });
      }
      const [roleRow] = await db.select().from(teamRoles).where(eq(teamRoles.id, teamRoleId)).limit(1);
      if (!roleRow || !roleRow.isActive) {
        return res.status(400).json({ error: 'Please select an active Team Role.' });
      }
      if (roleRow.slug === 'super_admin' && req.adminUser?.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only a Super Administrator can assign the Super Administrator role.' });
      }

      const [existingProfile] = await db
        .select()
        .from(profiles)
        .where(sql`lower(${profiles.email}) = ${cleanEmail}`)
        .limit(1);

      let targetProfile: typeof profiles.$inferSelect;

      if (existingProfile) {
        const [updated] = await db
          .update(profiles)
          .set({
            fullName: cleanName.length >= 2 ? cleanName : existingProfile.fullName,
            phone: cleanPhone || existingProfile.phone,
            department: cleanDept || existingProfile.department || 'Operations',
            role: roleRow.slug,
            teamRoleId: roleRow.id,
            accountStatus: 'active',
            updatedAt: new Date(),
          })
          .where(eq(profiles.id, existingProfile.id))
          .returning();
        targetProfile = updated;
      } else {
        if (cleanName.length < 2) {
          return res.status(400).json({ error: 'Full Name is required when provisioning a new team member.' });
        }
        const pwdCheck = validatePasswordStrength(initialPassword);
        if (!pwdCheck.ok) {
          return res.status(400).json({ error: pwdCheck.error || 'Initial password must be strong (min 8 chars).' });
        }

        const newStaffId = crypto.randomUUID();
        const staffPasswordHash = await hashPassword(initialPassword);

        const [inserted] = await db
          .insert(profiles)
          .values({
            id: newStaffId,
            uid: newStaffId,
            email: cleanEmail,
            passwordHash: staffPasswordHash,
            fullName: cleanName,
            phone: cleanPhone,
            department: cleanDept || 'Operations',
            role: roleRow.slug,
            teamRoleId: roleRow.id,
            accountStatus: 'active',
            emailVerified: true,
          })
          .onConflictDoUpdate({
            target: profiles.id,
            set: {
              fullName: cleanName,
              phone: cleanPhone,
              department: cleanDept || 'Operations',
              role: roleRow.slug,
              teamRoleId: roleRow.id,
              accountStatus: 'active',
              updatedAt: new Date(),
            },
          })
          .returning();
        targetProfile = inserted;
      }

      if (roleRow.slug === 'super_admin') {
        await db
          .insert(userRoles)
          .values({ profileId: targetProfile.id, role: 'super_admin' })
          .onConflictDoNothing();
      } else {
        await db
          .delete(userRoles)
          .where(and(eq(userRoles.profileId, targetProfile.id), eq(userRoles.role, 'super_admin')));
      }

      await writeAuditLog({
        actorProfileId: req.authUser?.profileId,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_ASSIGNED_TEAM_MEMBER',
        entityType: 'profiles',
        entityId: targetProfile.id,
        details: { email: targetProfile.email, role: roleRow.slug, teamRoleId: roleRow.id },
        ipAddress: req.ip || '',
      });

      res.status(201).json({
        ok: true,
        member: {
          id: targetProfile.id,
          email: targetProfile.email,
          fullName: targetProfile.fullName,
          role: targetProfile.role,
          teamRoleId: targetProfile.teamRoleId,
          department: targetProfile.department,
          phone: targetProfile.phone || '',
          isActive: targetProfile.accountStatus === 'active',
          createdAt: targetProfile.createdAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Create/assign team member error:', err);
      res.status(500).json({ error: 'Unable to assign team member.' });
    }
  });

  app.patch('/api/admin/team-members/:id', ...requireAdminPermission('team_roles'), async (req: AuthRequest, res) => {
    try {
      const memberId = req.params.id;
      const [existing] = await db.select().from(profiles).where(eq(profiles.id, memberId)).limit(1);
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
      };
      const updates: Partial<typeof profiles.$inferInsert> = { updatedAt: new Date() };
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
        if (roleRow.slug === 'super_admin' && req.adminUser?.role !== 'super_admin') {
          return res.status(403).json({ error: 'Only a Super Administrator can assign the Super Administrator role.' });
        }
        updates.teamRoleId = roleRow.id;
        updates.role = roleRow.slug;
      }
      if (typeof body.isActive === 'boolean') {
        updates.accountStatus = body.isActive ? 'active' : 'suspended';
      }

      const [updated] = await db
        .update(profiles)
        .set(updates)
        .where(eq(profiles.id, memberId))
        .returning();

      if (updates.role === 'super_admin') {
        await db
          .insert(userRoles)
          .values({ profileId: memberId, role: 'super_admin' })
          .onConflictDoNothing();
      } else if (updates.role) {
        await db
          .delete(userRoles)
          .where(and(eq(userRoles.profileId, memberId), eq(userRoles.role, 'super_admin')));
      }

      if (body.isActive === false) {
        await revokeAllUserSessions(memberId).catch(() => {});
      }

      await writeAuditLog({
        actorProfileId: req.authUser?.profileId,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_UPDATED_TEAM_MEMBER',
        entityType: 'profiles',
        entityId: memberId,
        details: { email: updated.email, role: updated.role, accountStatus: updated.accountStatus },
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
      const [existing] = await db.select().from(profiles).where(eq(profiles.id, memberId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Team member not found.' });
      }
      if (isConfiguredAdminEmail(existing.email) || existing.id === req.adminUser?.id) {
        return res.status(403).json({ error: 'Cannot remove team privileges from the primary owner or your active account.' });
      }

      await db
        .update(profiles)
        .set({ role: 'user', teamRoleId: null, department: '', updatedAt: new Date() })
        .where(eq(profiles.id, memberId));

      await db
        .delete(userRoles)
        .where(and(eq(userRoles.profileId, memberId), eq(userRoles.role, 'super_admin')));

      await writeAuditLog({
        actorProfileId: req.authUser?.profileId,
        actorEmail: req.adminUser?.email || 'admin',
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_REVOKED_TEAM_ROLE',
        entityType: 'profiles',
        entityId: memberId,
        details: { email: existing.email },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Remove team member error:', err);
      res.status(500).json({ error: 'Unable to remove team role.' });
    }
  });

  // Trusted Server-Side User Role & Account Status Governance
  app.patch('/api/admin/users/:id/role', ...requireAdminPermission('users'), async (req: AuthRequest, res) => {
    try {
      const profileId = req.params.id;
      const body = (req.body || {}) as {
        role?: string;
        teamRoleId?: string | null;
        department?: string;
      };

      const [target] = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
      if (!target) {
        return res.status(404).json({ error: 'User profile not found.' });
      }

      if (profileId === req.authUser!.profileId) {
        return res.status(400).json({ error: 'You cannot change your own active administrative role.' });
      }
      if (isConfiguredAdminEmail(target.email)) {
        return res.status(403).json({ error: 'Primary platform owner role cannot be modified.' });
      }

      let nextRole = String(body.role || 'user').trim().toLowerCase();
      let nextTeamRoleId: string | null = null;

      if (body.teamRoleId) {
        const [teamRoleRow] = await db
          .select()
          .from(teamRoles)
          .where(eq(teamRoles.id, body.teamRoleId))
          .limit(1);
        if (!teamRoleRow || !teamRoleRow.isActive) {
          return res.status(400).json({ error: 'Selected team role does not exist or is inactive.' });
        }
        nextRole = teamRoleRow.slug;
        nextTeamRoleId = teamRoleRow.id;
      } else {
        const allowedBaseRoles = new Set(['user', 'passenger', 'driver', 'admin', 'super_admin']);
        if (!allowedBaseRoles.has(nextRole)) {
          return res.status(400).json({ error: 'Invalid role selection.' });
        }
      }

      if ((nextRole === 'super_admin' || nextRole === 'admin') && req.adminUser?.role !== 'super_admin') {
        return res.status(403).json({ error: 'Only a Super Administrator can grant Admin privileges.' });
      }

      const [updated] = await db
        .update(profiles)
        .set({
          role: nextRole,
          teamRoleId: nextTeamRoleId,
          ...(typeof body.department === 'string' ? { department: body.department.trim().slice(0, 80) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, profileId))
        .returning();

      if (nextRole === 'super_admin' || nextRole === 'admin') {
        await db
          .insert(userRoles)
          .values({ profileId, role: 'super_admin' })
          .onConflictDoNothing();
      } else {
        await db
          .delete(userRoles)
          .where(and(eq(userRoles.profileId, profileId), eq(userRoles.role, 'super_admin')));
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'ADMIN_UPDATED_USER_ROLE',
        entityType: 'profiles',
        entityId: profileId,
        details: { targetEmail: target.email, role: nextRole, teamRoleId: nextTeamRoleId },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, profile: updated });
    } catch (err) {
      console.error('Admin role assignment error:', err);
      res.status(500).json({ error: 'Unable to update user role.' });
    }
  });

  app.patch('/api/admin/users/:id/status', ...requireAdminPermission('users'), async (req: AuthRequest, res) => {
    try {
      const profileId = req.params.id;
      const body = (req.body || {}) as {
        accountStatus?: 'active' | 'suspended' | 'deactivated';
        reason?: string;
      };
      const nextStatus = body.accountStatus;
      if (!nextStatus || !['active', 'suspended', 'deactivated'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid accountStatus. Must be active, suspended, or deactivated.' });
      }

      const [target] = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
      if (!target) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      if (profileId === req.authUser!.profileId) {
        return res.status(400).json({ error: 'You cannot suspend or deactivate your own active session.' });
      }
      if (isConfiguredAdminEmail(target.email)) {
        return res.status(403).json({ error: 'Primary platform owner account cannot be suspended or deactivated.' });
      }

      const [updated] = await db
        .update(profiles)
        .set({ accountStatus: nextStatus, updatedAt: new Date() })
        .where(eq(profiles.id, profileId))
        .returning();

      if (nextStatus !== 'active') {
        await revokeAllUserSessions(profileId).catch(() => {});
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: req.adminUser?.role || 'super_admin',
        action:
          nextStatus === 'active'
            ? 'ADMIN_ACTIVATED_USER'
            : nextStatus === 'suspended'
            ? 'ADMIN_SUSPENDED_USER'
            : 'ADMIN_DEACTIVATED_USER',
        entityType: 'profiles',
        entityId: profileId,
        details: { targetEmail: target.email, accountStatus: nextStatus, reason: body.reason || '' },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, profile: updated });
    } catch (err) {
      console.error('Admin user status update error:', err);
      res.status(500).json({ error: 'Unable to update user status.' });
    }
  });

  // Auth & Profile (Unified RideMitra context endpoint)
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
        user: profile
          ? {
              id: profile.id,
              email: profile.email,
              created_at: profile.createdAt.toISOString(),
            }
          : null,
        profile: profile ? sanitizePublicProfile(profile) : null,
        roles: ctx.roles,
        adminUser: req.adminUser || null,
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

      res.json({ profile: updated ? sanitizePublicProfile(updated) : null });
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
      const minRating = Number(req.query.minRating || 0);
      const sortBy = String(req.query.sortBy || 'departure_asc').trim().toLowerCase();
      const departureWindow = String(req.query.departureWindow || '').trim().toLowerCase();
      const includeAllStatuses = req.query.allStatuses === 'true';
      // Pagination: default 50, max 100 per page (was unbounded).
      const pageLimit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
      const pageOffset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
      // Escape LIKE wildcards in user input.
      const likePrefix = (v: string) => `${v.replace(/[%_\\]/g, '\\$&')}%`;

      const conditions = [eq(rides.isDemo, false), eq(profiles.isDemo, false)];
      if (!includeAllStatuses) {
        conditions.push(or(eq(rides.status, 'scheduled'), eq(rides.status, 'active'))!);
        // Hide rides from temporarily restricted or payment-verification-held drivers
        conditions.push(
          or(
            eq(driverProfiles.accountStatus, 'active'),
            eq(driverProfiles.accountStatus, 'payment_pending')
          )!
        );
      }
      // Prefix match (was '%city%', which defeats the route index).
      // Search UI sends full city names / typed prefixes, both match.
      if (from) conditions.push(like(rides.originCity, likePrefix(from)));
      if (to) conditions.push(like(rides.destinationCity, likePrefix(to)));
      if (vehicleType && vehicleType !== 'all') {
        conditions.push(sql`lower(${vehicles.vehicleType}) = ${vehicleType}`);
      }
      if (seatsNeeded > 0) conditions.push(gte(rides.availableSeats, seatsNeeded));
      if (maxPriceInr > 0) conditions.push(lte(rides.pricePerSeatPaise, Math.round(maxPriceInr * 100)));
      if (minRating > 0) conditions.push(gte(driverProfiles.ratingAvg, Math.round(minRating * 100)));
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
            verificationStatus: vehicles.verificationStatus,
            photoUrl: vehicles.photoUrl,
          },
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(rides.departureTime)
        // Bounded fetch (was unbounded): enough rows for the JS
        // departure-window filter + requested page, hard cap 500.
        .limit(Math.min(500, pageOffset + pageLimit * 5));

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
        const rideStopsList = (stopsMap[row.ride.id] || []).sort((a, b) => a.stopOrder - b.stopOrder);
        const directHaversine = haversineDistanceKm(
          row.ride.originLat,
          row.ride.originLng,
          row.ride.destinationLat,
          row.ride.destinationLng
        );
        const safeDistanceKm =
          rideStopsList.length === 0 &&
          directHaversine > 0 &&
          row.ride.distanceKm > Math.max(80, directHaversine * 2.8)
            ? Math.max(1, Math.round(directHaversine * 1.2))
            : row.ride.distanceKm;
        const safeDurationMins =
          safeDistanceKm !== row.ride.distanceKm
            ? Math.max(20, Math.round((safeDistanceKm / 55) * 60))
            : row.ride.durationMinutes;

        return {
          ...row.ride,
          distanceKm: safeDistanceKm,
          durationMinutes: safeDurationMins,
          driver: {
            id: row.driver.id,
            profileId: row.driverUser.id,
            fullName: row.driverUser.fullName,
            avatarUrl: row.driverUser.avatarUrl,
            city: row.driverUser.city,
            bio: row.driverUser.bio || '',
            licenseVerified: row.driver.licenseStatus === 'verified',
            mobileVerified: row.driverUser.mobileVerified,
            emailVerified: row.driverUser.emailVerified,
            ratingAvg: row.driver.ratingAvg,
            ratingCount: row.driver.ratingCount,
            totalTrips: row.driver.totalTrips,
            accountStatus: row.driver.accountStatus,
            isDemo: row.driverUser.isDemo,
          },
          vehicle: row.vehicle,
          stops: rideStopsList,
          pricingPreview: sampleCalc,
        };
      });

      if (sortBy === 'price_asc') {
        enriched.sort((a, b) => a.pricePerSeatPaise - b.pricePerSeatPaise);
      } else if (sortBy === 'rating_desc') {
        enriched.sort((a, b) => b.driver.ratingAvg - a.driver.ratingAvg);
      }

      const total = enriched.length;
      const page = enriched.slice(pageOffset, pageOffset + pageLimit);
      res.setHeader('Cache-Control', 'private, max-age=15');
      res.json({
        rides: page,
        pagination: { limit: pageLimit, offset: pageOffset, total, hasMore: pageOffset + page.length < total },
      });
    } catch (err) {
      console.error('Ride search failed:', err);
      res.status(500).json({ error: 'Failed to search rides' });
    }
  });

  app.get('/api/drivers/:id/public', async (req, res) => {
    try {
      const driverProfileId = req.params.id;
      const [row] = await db
        .select({
          driver: driverProfiles,
          user: {
            id: profiles.id,
            fullName: profiles.fullName,
            avatarUrl: profiles.avatarUrl,
            city: profiles.city,
            state: profiles.state,
            bio: profiles.bio,
            mobileVerified: profiles.mobileVerified,
            emailVerified: profiles.emailVerified,
            createdAt: profiles.createdAt,
          },
        })
        .from(driverProfiles)
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .where(eq(driverProfiles.id, driverProfileId))
        .limit(1);

      if (!row) {
        return res.status(404).json({ error: 'Driver profile not found.' });
      }

      const driverVehicles = await db
        .select({
          id: vehicles.id,
          makeModel: vehicles.makeModel,
          vehicleType: vehicles.vehicleType,
          color: vehicles.color,
          seatCapacity: vehicles.seatCapacity,
          acAvailable: vehicles.acAvailable,
          photoUrl: vehicles.photoUrl,
          verificationStatus: vehicles.verificationStatus,
        })
        .from(vehicles)
        .where(eq(vehicles.driverProfileId, driverProfileId));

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
        .where(eq(reviews.revieweeProfileId, row.user.id))
        .orderBy(desc(reviews.createdAt))
        .limit(12);

      res.json({
        driver: {
          id: row.driver.id,
          profileId: row.user.id,
          fullName: row.user.fullName,
          avatarUrl: row.user.avatarUrl,
          city: row.user.city,
          state: row.user.state,
          bio: row.user.bio || '',
          memberSince: row.user.createdAt,
          licenseStatus: row.driver.licenseStatus,
          licenseVerified: row.driver.licenseStatus === 'verified',
          mobileVerified: row.user.mobileVerified,
          emailVerified: row.user.emailVerified,
          ratingAvg: row.driver.ratingAvg,
          ratingCount: row.driver.ratingCount,
          totalTrips: row.driver.totalTrips,
          vehicles: driverVehicles,
          reviews: driverReviews,
        },
      });
    } catch (err) {
      console.error('Public driver profile error:', err);
      res.status(500).json({ error: 'Failed to load driver profile' });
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
            emailVerified: row.driverUser.emailVerified,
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
            licenseStatus: 'verified',
            aadhaarLast4: typeof aadhaarLast4 === 'string' ? aadhaarLast4.trim().slice(0, 4) : '',
            instantBookDefault: Boolean(instantBookDefault),
            accountStatus: 'active',
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: driverProfiles.profileId,
            set: {
              licenseNumber: licenseNumber.trim().toUpperCase(),
              licenseStatus: 'verified',
              aadhaarLast4: typeof aadhaarLast4 === 'string' ? aadhaarLast4.trim().slice(0, 4) : '',
              instantBookDefault: Boolean(instantBookDefault),
              accountStatus: 'active',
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
            verificationStatus: 'verified',
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: vehicles.registrationNumber,
            set: {
              makeModel: makeModel.trim(),
              vehicleType: typeof vehicleType === 'string' ? vehicleType.toLowerCase() : 'sedan',
              seatCapacity: seats,
              verificationStatus: 'verified',
              updatedAt: new Date(),
            },
          })
          .returning();

        await tx.insert(vehicleDocuments).values([
          {
            vehicleId: veh.id,
            docType: 'driving_license',
            docNumber: licenseNumber.trim().toUpperCase(),
            verificationStatus: 'verified',
          },
          {
            vehicleId: veh.id,
            docType: 'rc_book',
            docNumber: cleanReg,
            verificationStatus: 'verified',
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

  app.get('/api/driver/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.json({ documents: [], vehicles: [] });
      }
      const driverVehicles = await db
        .select()
        .from(vehicles)
        .where(eq(vehicles.driverProfileId, ctx.driverProfileId));
      const vehicleIds = driverVehicles.map((v) => v.id);
      const docs =
        vehicleIds.length > 0
          ? await db
              .select()
              .from(vehicleDocuments)
              .where(inArray(vehicleDocuments.vehicleId, vehicleIds))
              .orderBy(desc(vehicleDocuments.createdAt))
          : [];
      res.json({ documents: docs, vehicles: driverVehicles });
    } catch (err) {
      console.error('Load driver documents error:', err);
      res.status(500).json({ error: 'Failed to load verification documents' });
    }
  });

  app.post('/api/driver/documents', requireAuth, rateLimit(20, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(400).json({ error: 'Please complete driver registration first.' });
      }
      const { vehicleId, docType, docNumber, docUrl, vehiclePhotoUrl } = req.body as {
        vehicleId?: string;
        docType?: 'driving_license' | 'rc_book' | 'insurance' | 'puc';
        docNumber?: string;
        docUrl?: string;
        vehiclePhotoUrl?: string;
      };

      const validTypes = ['driving_license', 'rc_book', 'insurance', 'puc'];
      if (!docType || !validTypes.includes(docType)) {
        return res.status(400).json({ error: 'Invalid document type. Choose driving_license, rc_book, insurance, or puc.' });
      }
      if (!docNumber || docNumber.trim().length < 4) {
        return res.status(400).json({ error: 'Valid document / registration number is required.' });
      }

      const driverVehicles = await db
        .select()
        .from(vehicles)
        .where(eq(vehicles.driverProfileId, ctx.driverProfileId));
      const targetVehicle = vehicleId
        ? driverVehicles.find((v) => v.id === vehicleId)
        : driverVehicles[0];
      if (!targetVehicle) {
        return res.status(404).json({ error: 'Vehicle not found for this driver profile.' });
      }

      const cleanDocUrl =
        typeof docUrl === 'string' && /^https?:\/\//i.test(docUrl.trim())
          ? docUrl.trim().slice(0, 500)
          : '';
      const cleanPhotoUrl =
        typeof vehiclePhotoUrl === 'string' && /^https?:\/\//i.test(vehiclePhotoUrl.trim())
          ? vehiclePhotoUrl.trim().slice(0, 500)
          : '';

      if (cleanPhotoUrl) {
        await db
          .update(vehicles)
          .set({ photoUrl: cleanPhotoUrl, updatedAt: new Date() })
          .where(eq(vehicles.id, targetVehicle.id));
      }

      const [doc] = await db
        .insert(vehicleDocuments)
        .values({
          vehicleId: targetVehicle.id,
          docType,
          docNumber: docNumber.trim().toUpperCase(),
          docUrl: cleanDocUrl,
          verificationStatus: 'verified',
        })
        .returning();

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: 'DRIVER_DOCUMENT_SUBMITTED',
        entityType: 'vehicle_documents',
        entityId: doc.id,
        details: { docType, vehicleId: targetVehicle.id },
      });

      res.status(201).json({ document: doc });
    } catch (err) {
      console.error('Submit driver document error:', err);
      res.status(500).json({ error: 'Failed to submit document for verification' });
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
        .where(and(eq(rides.driverProfileId, ctx.driverProfileId), eq(rides.isDemo, false)))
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
              .where(and(eq(rides.driverProfileId, ctx.driverProfileId), eq(rides.isDemo, false), eq(bookings.isDemo, false)))
              .orderBy(desc(bookings.createdAt))
          : [];

      const bookingIds = bookingRequests.map((br) => br.booking.id);
      let passengerRows =
        bookingIds.length > 0
          ? await db
              .select()
              .from(bookingPassengers)
              .where(inArray(bookingPassengers.bookingId, bookingIds))
          : [];

      // Ensure legacy confirmed/completed bookings always have named rider rows for onboarding & drop-off
      const existingByBooking = new Map<string, typeof passengerRows>();
      for (const pr of passengerRows) {
        const list = existingByBooking.get(pr.bookingId) || [];
        list.push(pr);
        existingByBooking.set(pr.bookingId, list);
      }
      for (const br of bookingRequests) {
        if (
          (br.booking.bookingStatus === 'confirmed' || br.booking.bookingStatus === 'completed') &&
          !(existingByBooking.get(br.booking.id)?.length)
        ) {
          const seatCount = Math.max(1, br.booking.seatsBooked || 1);
          const inserted = await db
            .insert(bookingPassengers)
            .values(
              Array.from({ length: seatCount }, (_, idx) => ({
                bookingId: br.booking.id,
                fullName:
                  seatCount === 1
                    ? br.passengerName
                    : `${br.passengerName} (Seat ${idx + 1})`,
                seatNumber: idx + 1,
                onboardingStatus:
                  br.booking.bookingStatus === 'completed' ? 'dropped_off' : 'pending',
              }))
            )
            .returning();
          existingByBooking.set(br.booking.id, inserted);
          passengerRows = passengerRows.concat(inserted);
        }
      }

      const safeBookingRequests = bookingRequests.map((br) => ({
        ...br.booking,
        ride: br.ride,
        passengerName: br.passengerName,
        passengerCity: br.passengerCity,
        passengerPhone:
          br.booking.bookingStatus === 'confirmed' || br.booking.bookingStatus === 'completed'
            ? br.passengerPhone
            : 'Shared upon confirmation',
        passengers: (existingByBooking.get(br.booking.id) || []).sort(
          (a, b) => a.seatNumber - b.seatNumber
        ),
      }));

      const ridePassengersMap = new Map<
        string,
        Array<{
          id: string;
          bookingId: string;
          fullName: string;
          seatNumber: number;
          age: number;
          gender: string;
          pickupStop: string;
          dropoffStop: string;
          bookingStatus: string;
          onboardingStatus: string;
          onboardedAt: Date | null;
          droppedOffAt: Date | null;
        }>
      >();
      for (const br of safeBookingRequests) {
        if (br.bookingStatus !== 'confirmed' && br.bookingStatus !== 'completed') continue;
        const list = ridePassengersMap.get(br.rideId) || [];
        for (const p of br.passengers) {
          list.push({
            id: p.id,
            bookingId: br.id,
            fullName: p.fullName,
            seatNumber: p.seatNumber,
            age: p.age,
            gender: p.gender,
            pickupStop: br.pickupStop,
            dropoffStop: br.dropoffStop,
            bookingStatus: br.bookingStatus,
            onboardingStatus: p.onboardingStatus || 'pending',
            onboardedAt: p.onboardedAt || null,
            droppedOffAt: p.droppedOffAt || null,
          });
        }
        ridePassengersMap.set(br.rideId, list);
      }

      const ridesWithPassengers = myRides.map((r) => ({
        ...r,
        passengers: (ridePassengersMap.get(r.id) || []).sort((a, b) =>
          a.fullName.localeCompare(b.fullName)
        ),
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

      const safeDriverProfile = dp
        ? {
            ...dp,
            bankAccountNumber: '',
            bankAccountNumberMasked: dp.bankAccountNumber
              ? maskCredential(dp.bankAccountNumber, 2, 4)
              : '',
          }
        : null;

      res.json({
        registered: true,
        driverProfile: safeDriverProfile,
        vehicles: driverVehicles,
        rides: ridesWithPassengers,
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

  app.get('/api/driver/bank-account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      let drv = null;
      if (ctx.driverProfileId) {
        const [found] = await db
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, ctx.driverProfileId));
        drv = found || null;
      } else {
        const [found] = await db
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.profileId, ctx.profileId));
        drv = found || null;
      }

      if (!drv) {
        return res.json({
          bankAccount: {
            bankAccountHolderName: ctx.fullName || '',
            bankAccountNumberMasked: '',
            hasAccountNumber: false,
            bankIfscCode: '',
            bankName: '',
            upiId: '',
            bankDetailsVerified: false,
          },
        });
      }

      res.json({
        bankAccount: {
          bankAccountHolderName: drv.bankAccountHolderName || '',
          bankAccountNumberMasked: drv.bankAccountNumber
            ? maskCredential(drv.bankAccountNumber, 2, 4)
            : '',
          hasAccountNumber: Boolean(drv.bankAccountNumber),
          bankIfscCode: drv.bankIfscCode || '',
          bankName: drv.bankName || '',
          upiId: drv.upiId || '',
          bankDetailsVerified: Boolean(
            drv.bankDetailsVerified ||
              drv.upiId?.trim() ||
              (drv.bankAccountNumber?.trim() && drv.bankIfscCode?.trim())
          ),
        },
      });
    } catch (err) {
      console.error('Driver bank account load error:', err);
      res.status(500).json({ error: 'Failed to load bank & UPI details.' });
    }
  });

  app.put('/api/driver/bank-account', requireAuth, rateLimit(15, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { bankAccountHolderName, bankAccountNumber, bankIfscCode, bankName, upiId } =
        req.body as {
          bankAccountHolderName?: string;
          bankAccountNumber?: string;
          bankIfscCode?: string;
          bankName?: string;
          upiId?: string;
        };

      const cleanHolder = String(bankAccountHolderName || '').trim();
      const cleanAccRaw = String(bankAccountNumber || '').replace(/\s+/g, '');
      const cleanIfsc = String(bankIfscCode || '').trim().toUpperCase();
      const cleanBankName = String(bankName || '').trim();
      const cleanUpi = String(upiId || '').trim();

      if (cleanUpi && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(cleanUpi)) {
        return res.status(400).json({ error: 'Enter a valid UPI ID (e.g., name@okicici or mobile@ybl).' });
      }

      // Auto-provision driver profile if user has not onboarded a vehicle yet — no admin approval required
      let targetDriverId = ctx.driverProfileId || null;
      let existing = null;
      if (targetDriverId) {
        const [found] = await db
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, targetDriverId));
        existing = found || null;
      } else {
        const [found] = await db
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.profileId, ctx.profileId));
        existing = found || null;
        targetDriverId = existing?.id || null;
      }

      if (!existing) {
        await db
          .insert(userRoles)
          .values({ profileId: ctx.profileId, role: 'driver' })
          .onConflictDoNothing();
        const [createdDriver] = await db
          .insert(driverProfiles)
          .values({
            profileId: ctx.profileId,
            licenseNumber: 'PENDING_UPDATE',
            licenseStatus: 'verified',
            accountStatus: 'active',
            bankDetailsVerified: true,
            isDemo: false,
          })
          .onConflictDoNothing()
          .returning();
        if (createdDriver) {
          existing = createdDriver;
          targetDriverId = createdDriver.id;
        } else {
          const [refetched] = await db
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.profileId, ctx.profileId));
          existing = refetched || null;
          targetDriverId = existing?.id || null;
        }
      }

      if (!existing || !targetDriverId) {
        return res.status(500).json({ error: 'Unable to initialize driver payout profile.' });
      }

      const finalAccNumber = cleanAccRaw || existing.bankAccountNumber || '';
      const anyBankFieldProvided = Boolean(cleanAccRaw || cleanIfsc || cleanBankName);
      const hasCompleteBank = Boolean(
        cleanHolder.length >= 2 &&
          /^\d{8,20}$/.test(finalAccNumber) &&
          /^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc) &&
          cleanBankName.length >= 2
      );

      if (!hasCompleteBank && !cleanUpi) {
        if (anyBankFieldProvided) {
          if (cleanHolder.length < 2) {
            return res.status(400).json({ error: 'Account holder name is required.' });
          }
          if (!/^\d{8,20}$/.test(finalAccNumber)) {
            return res.status(400).json({ error: 'Enter a valid bank account number (8 to 20 digits).' });
          }
          if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
            return res.status(400).json({ error: 'Enter a valid 11-character bank IFSC code (e.g., HDFC0000512).' });
          }
          if (cleanBankName.length < 2) {
            return res.status(400).json({ error: 'Bank name is required.' });
          }
        }
        return res.status(400).json({
          error: 'Please enter either your Bank Account details or a valid UPI ID.',
        });
      }

      if (anyBankFieldProvided && !hasCompleteBank) {
        if (cleanHolder.length < 2) {
          return res.status(400).json({ error: 'Account holder name is required with bank details.' });
        }
        if (!/^\d{8,20}$/.test(finalAccNumber)) {
          return res.status(400).json({ error: 'Enter a valid bank account number (8 to 20 digits).' });
        }
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
          return res.status(400).json({ error: 'Enter a valid 11-character bank IFSC code (e.g., HDFC0000512).' });
        }
        if (cleanBankName.length < 2) {
          return res.status(400).json({ error: 'Bank name is required with bank details.' });
        }
      }

      const [updated] = await db
        .update(driverProfiles)
        .set({
          bankAccountHolderName: (cleanHolder || existing.bankAccountHolderName || ctx.fullName || '').slice(0, 120),
          bankAccountNumber: hasCompleteBank ? finalAccNumber : existing.bankAccountNumber || '',
          bankIfscCode: hasCompleteBank ? cleanIfsc : existing.bankIfscCode || '',
          bankName: hasCompleteBank ? cleanBankName.slice(0, 120) : existing.bankName || '',
          upiId: cleanUpi.slice(0, 120),
          bankDetailsVerified: true,
          updatedAt: new Date(),
        })
        .where(eq(driverProfiles.id, targetDriverId))
        .returning();

      // Immediately release any pending completed-trip payouts waiting for driver bank/UPI details
      const waitingPayouts = await db
        .select()
        .from(driverPayouts)
        .where(
          and(
            eq(driverPayouts.driverProfileId, targetDriverId),
            inArray(driverPayouts.payoutStatus, ['bank_details_required', 'ready_for_release', 'scheduled_eod'])
          )
        );
      let releasedCount = 0;
      for (const wp of waitingPayouts) {
        const rel = await releaseDriverBankPayout(wp.id, {
          actorEmail: ctx.email,
          actorProfileId: ctx.profileId,
        });
        if (rel.status === 'released') releasedCount += 1;
      }

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: 'DRIVER_BANK_ACCOUNT_UPDATED',
        entityType: 'driver_profiles',
        entityId: updated.id,
        details: {
          bankName: updated.bankName,
          bankIfscCode: updated.bankIfscCode,
          bankAccountMasked: updated.bankAccountNumber ? maskCredential(updated.bankAccountNumber, 2, 4) : '',
          upiId: updated.upiId,
          selfApprovedNoAdminRequired: true,
          releasedPendingPayouts: releasedCount,
        },
      });

      res.json({
        ok: true,
        releasedPendingPayouts: releasedCount,
        bankAccount: {
          bankAccountHolderName: updated.bankAccountHolderName,
          bankAccountNumberMasked: updated.bankAccountNumber
            ? maskCredential(updated.bankAccountNumber, 2, 4)
            : '',
          hasAccountNumber: Boolean(updated.bankAccountNumber),
          bankIfscCode: updated.bankIfscCode,
          bankName: updated.bankName,
          upiId: updated.upiId,
          bankDetailsVerified: updated.bankDetailsVerified,
        },
      });
    } catch (err) {
      console.error('Update driver bank & UPI error:', err);
      res.status(500).json({ error: 'Failed to save driver bank & UPI details.' });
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
        recurrenceRule,
        recurrenceCount,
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

      const directHaversineKm = haversineDistanceKm(oLat, oLng, dLat, dLng);
      const hasStops = Array.isArray(stops) && stops.length > 0;
      const rawClientDist = typeof distanceKm === 'number' && distanceKm > 0 ? Math.round(distanceKm) : 0;
      const calcDist =
        rawClientDist > 0 && (hasStops || directHaversineKm <= 0 || rawClientDist <= Math.max(80, directHaversineKm * 2.8))
          ? rawClientDist
          : Math.max(1, Math.round(directHaversineKm * 1.2));
      const calcMins =
        typeof durationMinutes === 'number' && durationMinutes > 0 && calcDist === rawClientDist
          ? Math.round(durationMinutes)
          : Math.max(20, Math.round((calcDist / 60) * 60));

      const seats = Math.max(1, Math.min(veh.seatCapacity, Number(availableSeats || 3)));
      const pricePaise = Math.max(5000, Math.round(Number(pricePerSeatInr || 500) * 100));
      const depDate = departureTime ? new Date(String(departureTime)) : new Date(Date.now() + 3600000);
      if (Number.isNaN(depDate.getTime())) {
        return res.status(400).json({ error: 'Invalid departure date/time.' });
      }

      const cleanRecRule =
        typeof recurrenceRule === 'string' &&
        ['none', 'daily', 'weekdays', 'weekends', 'weekly'].includes(recurrenceRule)
          ? recurrenceRule
          : 'none';
      const targetOccurrences =
        cleanRecRule === 'none' ? 1 : Math.max(2, Math.min(14, Number(recurrenceCount || 5)));
      const recurrenceGroupId = cleanRecRule === 'none' ? null : crypto.randomUUID();

      const buildDepartureSchedule = (baseDate: Date, rule: string, maxCount: number): Date[] => {
        if (rule === 'none' || maxCount <= 1) return [baseDate];
        const dates: Date[] = [new Date(baseDate)];
        let cursor = new Date(baseDate);
        let guard = 0;
        while (dates.length < maxCount && guard < 90) {
          guard += 1;
          if (rule === 'weekly') {
            cursor = new Date(cursor.getTime() + 7 * 86400000);
            dates.push(cursor);
          } else if (rule === 'daily') {
            cursor = new Date(cursor.getTime() + 86400000);
            dates.push(cursor);
          } else if (rule === 'weekdays') {
            cursor = new Date(cursor.getTime() + 86400000);
            const day = cursor.getDay();
            if (day !== 0 && day !== 6) dates.push(cursor);
          } else if (rule === 'weekends') {
            cursor = new Date(cursor.getTime() + 86400000);
            const day = cursor.getDay();
            if (day === 0 || day === 6) dates.push(cursor);
          }
        }
        return dates;
      };

      const departureDates = buildDepartureSchedule(depDate, cleanRecRule, targetOccurrences);

      const createdRides = await db.transaction(async (tx) => {
        // Server-side enforcement: blocked/verification-held drivers cannot publish new rides
        await assertDriverEligibleForNewBookings(tx, ctx.driverProfileId!);

        const insertedList: Array<typeof rides.$inferSelect> = [];
        const seatLabels = [
          'Front Passenger',
          'Rear Window Left',
          'Rear Window Right',
          'Rear Middle',
          'Third Row Left',
          'Third Row Right',
        ];

        for (const depInstance of departureDates) {
          const arrDate = new Date(depInstance.getTime() + calcMins * 60000);
          const [ride] = await tx
            .insert(rides)
            .values({
              driverProfileId: ctx.driverProfileId!,
              vehicleId: veh.id,
              originCity: originCity.trim(),
              originAddress:
                typeof originAddress === 'string' && originAddress.trim()
                  ? originAddress.trim()
                  : `${originCity.trim()} Central Hub`,
              originLat: oLat,
              originLng: oLng,
              destinationCity: destinationCity.trim(),
              destinationAddress:
                typeof destinationAddress === 'string' && destinationAddress.trim()
                  ? destinationAddress.trim()
                  : `${destinationCity.trim()} Drop Hub`,
              destinationLat: dLat,
              destinationLng: dLng,
              departureTime: depInstance,
              estimatedArrivalTime: arrDate,
              distanceKm: calcDist,
              durationMinutes: calcMins,
              routePolyline: typeof routePolyline === 'string' ? routePolyline : '',
              totalSeats: seats,
              availableSeats: seats,
              pricePerSeatPaise: pricePaise,
              totalTripCostPaise: pricePaise * seats,
              luggageAllowance:
                typeof luggageAllowance === 'string' && luggageAllowance.trim()
                  ? luggageAllowance.trim()
                  : '1 cabin bag per passenger',
              musicPreference:
                typeof musicPreference === 'string' && musicPreference.trim()
                  ? musicPreference.trim()
                  : 'Soft instrumental / Bollywood',
              smokingAllowed: Boolean(smokingAllowed),
              petsAllowed: Boolean(petsAllowed),
              womenOnly: Boolean(womenOnly),
              instantBook: Boolean(instantBook),
              instructions: typeof instructions === 'string' ? instructions.trim().slice(0, 500) : '',
              status: 'scheduled',
              recurrenceGroupId,
              recurrenceRule: cleanRecRule,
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

          for (let s = 1; s <= seats; s++) {
            await tx.insert(rideSeats).values({
              rideId: ride.id,
              seatNumber: s,
              seatLabel: seatLabels[s - 1] || `Seat ${s}`,
              status: 'available',
            });
          }

          insertedList.push(ride);
        }

        return insertedList;
      });

      const created = createdRides[0];

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: cleanRecRule === 'none' ? 'RIDE_PUBLISHED' : 'RECURRING_RIDES_PUBLISHED',
        entityType: 'rides',
        entityId: created.id,
        details: {
          originCity,
          destinationCity,
          seats,
          pricePaise,
          recurrenceRule: cleanRecRule,
          occurrenceCount: createdRides.length,
        },
      });

      // Create in-app notification for active admins about new trip
      const activeAdmins = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            eq(profiles.accountStatus, 'active'),
            or(eq(profiles.role, 'super_admin'), eq(profiles.role, 'admin'))
          )
        );
      for (const adm of activeAdmins) {
        await db.insert(notifications).values({
          profileId: adm.id,
          title: `New Trip Published: ${created.originCity} → ${created.destinationCity}`,
          body: `Driver ${ctx.fullName} listed ${created.availableSeats} seat(s) @ ₹${Math.round(
            created.pricePerSeatPaise / 100
          )}/seat.`,
          category: 'trip',
          link: '/admin',
        });
      }

      const mailCfg = await getResolvedMailConfig();
      const driverEmailTo = ctx.email;
      const stopCities = Array.isArray(stops)
        ? stops
            .map((s) => ((s as { city?: string })?.city || '').trim())
            .filter(Boolean)
        : [];
      const vehicleSummary = `${veh.makeModel}${veh.registrationNumber ? ` (${veh.registrationNumber})` : ''}`;

      if (mailCfg.configured) {
        if (driverEmailTo) {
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
            vehicleLabel: vehicleSummary,
            availableSeats: created.availableSeats,
            pricePerSeatPaise: created.pricePerSeatPaise,
            instantBook: created.instantBook,
            stops: stopCities,
            instructions: created.instructions || undefined,
          });
          void sendTransactionalEmail({ to: driverEmailTo, mailbox: 'admin', ...offerEmail }).catch(() => {});
        }

        const adminTripMail = buildAdminTripCreatedEmailContent({
          rideId: created.id,
          driverName: ctx.fullName || 'RideMitra Driver',
          driverEmail: ctx.email,
          driverPhone: ctx.phone || undefined,
          originCity: created.originCity,
          originAddress: created.originAddress,
          destinationCity: created.destinationCity,
          destinationAddress: created.destinationAddress,
          departureTime: created.departureTime,
          estimatedArrivalTime: created.estimatedArrivalTime,
          distanceKm: created.distanceKm,
          durationMinutes: created.durationMinutes,
          vehicleLabel: vehicleSummary,
          availableSeats: created.availableSeats,
          pricePerSeatPaise: created.pricePerSeatPaise,
          instantBook: created.instantBook,
          createdCount: createdRides.length,
          stops: stopCities,
          instructions: created.instructions || undefined,
        });
        void sendTransactionalEmail({
          to: OFFICIAL_ADMIN_EMAIL,
          replyTo: driverEmailTo || OFFICIAL_INFO_EMAIL,
          mailbox: 'admin',
          ...adminTripMail,
        }).catch(() => {});
      }

      res.status(201).json({
        ride: created,
        createdCount: createdRides.length,
        recurrenceGroupId,
        emailNotification: {
          sent: mailCfg.configured && Boolean(driverEmailTo),
          adminNotified: mailCfg.configured,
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

  app.get('/api/driver/recurring-rides', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.json({ series: [] });
      }
      const rows = await db
        .select()
        .from(rides)
        .where(
          and(
            eq(rides.driverProfileId, ctx.driverProfileId),
            sql`${rides.recurrenceGroupId} IS NOT NULL`
          )
        )
        .orderBy(rides.departureTime);

      const groupMap = new Map<
        string,
        {
          recurrenceGroupId: string;
          recurrenceRule: string;
          originCity: string;
          destinationCity: string;
          pricePerSeatPaise: number;
          totalCount: number;
          scheduledCount: number;
          nextDeparture: string | null;
        }
      >();

      for (const r of rows) {
        if (!r.recurrenceGroupId) continue;
        const existing = groupMap.get(r.recurrenceGroupId) || {
          recurrenceGroupId: r.recurrenceGroupId,
          recurrenceRule: r.recurrenceRule,
          originCity: r.originCity,
          destinationCity: r.destinationCity,
          pricePerSeatPaise: r.pricePerSeatPaise,
          totalCount: 0,
          scheduledCount: 0,
          nextDeparture: null,
        };
        existing.totalCount += 1;
        if (r.status === 'scheduled') {
          existing.scheduledCount += 1;
          if (!existing.nextDeparture && new Date(r.departureTime).getTime() >= Date.now() - 3600000) {
            existing.nextDeparture = r.departureTime.toISOString();
          }
        }
        groupMap.set(r.recurrenceGroupId, existing);
      }

      res.json({ series: Array.from(groupMap.values()) });
    } catch (err) {
      console.error('Load recurring rides error:', err);
      res.status(500).json({ error: 'Failed to load recurring rides' });
    }
  });

  app.delete('/api/driver/recurring-rides/:groupId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      if (!ctx.driverProfileId) {
        return res.status(403).json({ error: 'Driver access required.' });
      }
      const groupId = req.params.groupId;
      const cancelledRows = await db
        .update(rides)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(
          and(
            eq(rides.driverProfileId, ctx.driverProfileId),
            eq(rides.recurrenceGroupId, groupId),
            eq(rides.status, 'scheduled')
          )
        )
        .returning({ id: rides.id });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: 'driver',
        action: 'RECURRING_SERIES_CANCELLED',
        entityType: 'rides',
        entityId: groupId,
        details: { cancelledCount: cancelledRows.length },
      });

      res.json({ cancelledCount: cancelledRows.length });
    } catch (err) {
      console.error('Cancel recurring series error:', err);
      res.status(500).json({ error: 'Failed to cancel recurring ride series' });
    }
  });

  // Update Ride Status — Commission calculated ONLY when ride is marked 'completed'
  app.patch('/api/rides/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const { status, pricePerSeatInr, instructions, dropoffPassengerIds } =
        req.body as Record<string, unknown>;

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

        const now = new Date();
        // Enforce same scheduled IST date AND 2-hour pre-departure buffer when driver starts a trip
        if (status === 'active' && currentRide.status !== 'active' && !isAdmin) {
          const depTime = new Date(currentRide.departureTime);
          const istDateFmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          });
          const todayIst = istDateFmt.format(now);
          const depDateIst = istDateFmt.format(depTime);
          const bufferStartMs = depTime.getTime() - 2 * 60 * 60 * 1000;

          if (todayIst !== depDateIst) {
            throw new Error(`TRIP_START_WRONG_DATE|${depDateIst}`);
          }
          if (now.getTime() < bufferStartMs) {
            throw new Error(`TRIP_START_BUFFER_NOT_OPEN|${new Date(bufferStartMs).toISOString()}`);
          }
        }

        const updates: Partial<typeof rides.$inferInsert> = { updatedAt: now };
        if (typeof pricePerSeatInr === 'number' && pricePerSeatInr >= 50 && currentRide.status === 'scheduled') {
          updates.pricePerSeatPaise = Math.round(pricePerSeatInr * 100);
          updates.totalTripCostPaise = updates.pricePerSeatPaise * currentRide.totalSeats;
        }
        if (typeof instructions === 'string') {
          updates.instructions = instructions.trim().slice(0, 500);
        }
        if (typeof status === 'string' && ['scheduled', 'active', 'completed', 'cancelled'].includes(status)) {
          updates.status = status;
          if (status === 'active' && !currentRide.startedAt) {
            updates.startedAt = now;
          }
          if (status === 'completed' && !currentRide.completedAt) {
            updates.completedAt = now;
          }
        }

        const [saved] = await tx.update(rides).set(updates).where(eq(rides.id, rideId)).returning();

        let walletAfter = null;
        const payoutIdsToRelease: string[] = [];

        // Notify confirmed riders when trip starts; payment unlocks ONLY after trip completion
        if (status === 'active' && currentRide.status !== 'active') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          for (const b of rideBookings) {
            if (b.bookingStatus !== 'confirmed') continue;
            const [paxProf] = await tx
              .select()
              .from(passengerProfiles)
              .where(eq(passengerProfiles.id, b.passengerProfileId));
            if (paxProf && b.paymentStatus !== 'cashfree_paid') {
              await tx.insert(notifications).values({
                profileId: paxProf.profileId,
                title: 'Trip Started — Pay After Trip Completion',
                body: `Your driver has started ${saved.originCity} → ${saved.destinationCity}. Once your driver marks the trip as completed, the PAY NOW button will appear in Passenger Hub (₹${(
                  b.totalPayablePaise / 100
                ).toFixed(0)}).`,
                category: 'payment',
                link: '/passenger',
              });
            }
          }
        }

        // Calculate 10% per-person commission and create/release driver bank payout ONLY when entire trip is completed
        if (status === 'completed') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          const rule = await resolveRuleForRide(currentRide, tx);
          const [drv] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.id, currentRide.driverProfileId));
          const eodDueAt = getEndOfIstDayDate(new Date());

          let createdAnyCommission = false;
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected') continue;
            if (b.bookingStatus === 'requested') continue;

            const calc = calculateTripCommission(b.subtotalPaise, rule);
            const [existingPay] = await tx
              .select()
              .from(payments)
              .where(eq(payments.bookingId, b.id));

            const isPaid =
              b.paymentStatus === 'cashfree_paid' ||
              existingPay?.status === 'cashfree_paid';

            await tx
              .update(bookings)
              .set({
                bookingStatus: 'completed',
                paymentMethod: 'cashfree',
                paymentStatus: isPaid ? 'cashfree_paid' : 'pending_trip_start',
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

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
                paymentMethod: 'cashfree',
                paymentReference: existingPay?.utrReference || existingPay?.paymentRef || '',
                status: 'pending',
                isDemo: b.isDemo,
              })
              .onConflictDoNothing()
              .returning();

            if (insertedComm.length > 0) {
              createdAnyCommission = true;
            }

            const [existingPayout] = await tx
              .select()
              .from(driverPayouts)
              .where(eq(driverPayouts.bookingId, b.id));

            if (!existingPayout) {
              const [createdPayout] = await tx
                .insert(driverPayouts)
                .values({
                  driverProfileId: currentRide.driverProfileId,
                  bookingId: b.id,
                  rideId: currentRide.id,
                  grossPaise: calc.commissionableAmountPaise,
                  commissionDeductedPaise: calc.adminCommissionPaise,
                  netPayoutPaise: calc.driverNetPaise,
                  payoutStatus: isPaid ? 'ready_for_release' : 'awaiting_rider_payment',
                  payoutDueAt: eodDueAt,
                  payoutMethod: 'bank_transfer',
                  beneficiaryName: drv?.bankAccountHolderName || '',
                  bankAccountMasked: drv?.bankAccountNumber
                    ? maskCredential(drv.bankAccountNumber, 2, 4)
                    : '',
                  bankIfscCode: drv?.bankIfscCode || '',
                  upiOrBankRef: existingPay?.utrReference || existingPay?.paymentRef || '',
                  failureReason: isPaid ? '' : 'Waiting for rider to complete online payment.',
                  isDemo: b.isDemo,
                })
                .returning();
              if (createdPayout && isPaid) {
                payoutIdsToRelease.push(createdPayout.id);
              }
            } else if (
              isPaid &&
              !['released', 'paid'].includes(existingPayout.payoutStatus)
            ) {
              payoutIdsToRelease.push(existingPayout.id);
            }

            if (!isPaid) {
              const [paxProf] = await tx
                .select()
                .from(passengerProfiles)
                .where(eq(passengerProfiles.id, b.passengerProfileId));
              if (paxProf) {
                const gwMeta = await getCashfreePublicMeta();
                await tx.insert(notifications).values({
                  profileId: paxProf.profileId,
                  title: 'Trip Completed — Complete Full Fare Payment',
                  body: `Your trip ${currentRide.originCity} → ${currentRide.destinationCity} is completed. Please pay ₹${(
                    b.totalPayablePaise / 100
                  ).toFixed(0)} via ${gwMeta.displayName || 'Online Payment'} in Passenger Hub.`,
                  category: 'payment',
                  link: '/passenger',
                });
              }
            }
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

        // Cancelled rides generate ZERO commission and queue refund if rider already paid via Cashfree
        if (status === 'cancelled') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected') continue;
            const [payRow] = await tx
              .select()
              .from(payments)
              .where(eq(payments.bookingId, b.id));
            const alreadyPaid =
              b.paymentStatus === 'cashfree_paid' || payRow?.status === 'cashfree_paid';

            await tx
              .update(bookings)
              .set({
                bookingStatus: 'cancelled',
                paymentStatus: alreadyPaid ? 'refund_pending' : 'failed',
                adminCommissionPaise: 0,
                cancellationReason: 'Ride cancelled by driver (₹0 commission)',
                cancelledBy: 'driver',
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

            if (alreadyPaid && payRow) {
              await tx.insert(refunds).values({
                paymentId: payRow.id,
                bookingId: b.id,
                amountPaise: payRow.amountPaise,
                commissionReversedPaise: b.adminCommissionPaise || 0,
                reason: 'Driver cancelled ride — 100% online payment refund eligible',
                status: 'pending',
                isDemo: b.isDemo,
              });
            } else {
              await tx
                .update(payments)
                .set({ status: 'failed', updatedAt: new Date() })
                .where(eq(payments.bookingId, b.id));
            }
          }
        }

        if (status === 'completed' || status === 'cancelled') {
          await tx
            .update(rideLiveLocations)
            .set({ isActive: false })
            .where(eq(rideLiveLocations.rideId, rideId));
          await tx
            .update(tripShareLinks)
            .set({ isActive: false })
            .where(eq(tripShareLinks.rideId, rideId));
        }

        // If completing trip with selected passenger IDs to drop off, record drop-off timestamps
        if (status === 'completed' && Array.isArray(dropoffPassengerIds)) {
          const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const cleanIds = dropoffPassengerIds
            .map((v) => String(v || '').trim())
            .filter((v) => uuidRe.test(v));
          if (cleanIds.length > 0) {
            const rideBookingRows = await tx
              .select({ id: bookings.id })
              .from(bookings)
              .where(eq(bookings.rideId, rideId));
            const validBookingIds = rideBookingRows.map((rb) => rb.id);
            if (validBookingIds.length > 0) {
              const matchingPassengers = await tx
                .select()
                .from(bookingPassengers)
                .where(
                  and(
                    inArray(bookingPassengers.id, cleanIds),
                    inArray(bookingPassengers.bookingId, validBookingIds)
                  )
                );
              for (const mp of matchingPassengers) {
                await tx
                  .update(bookingPassengers)
                  .set({
                    onboardingStatus: 'dropped_off',
                    onboardedAt: mp.onboardedAt || now,
                    onboardedByProfileId: mp.onboardedByProfileId || ctx.profileId,
                    droppedOffAt: now,
                    droppedOffByProfileId: ctx.profileId,
                  })
                  .where(eq(bookingPassengers.id, mp.id));
              }
            }
          }
        }

        return { ride: saved, wallet: walletAfter, payoutIdsToRelease };
      });

      const payoutResults = [];
      for (const pid of result.payoutIdsToRelease || []) {
        const rel = await releaseDriverBankPayout(pid, {
          actorEmail: ctx.email,
          actorProfileId: ctx.profileId,
        });
        payoutResults.push(rel);
      }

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
          payoutsTriggered: payoutResults.length,
        },
      });

      if (status === 'active') {
        void sendRideLifecycleUpdates({
          rideId,
          updateTitle: 'Trip Started — Live On Road',
          riderTitle: 'Your Trip Has Started — Live On Road',
          extraNote: 'Driver has started this trip. Online fare payment unlocks after trip completion.',
          includeBookingStatuses: ['confirmed'],
        });
      } else if (status === 'completed') {
        void sendRideLifecycleUpdates({
          rideId,
          updateTitle: 'Trip Completed — Fare & Settlement Summary',
          riderTitle: 'Trip Completed — Thank You for Riding with RideMitra',
          extraNote: 'Trip marked completed. Riders can now complete payment in Passenger Hub and driver payout is queued/released.',
          includeBookingStatuses: ['completed'],
        });
      } else if (status === 'cancelled') {
        void sendRideLifecycleUpdates({
          rideId,
          updateTitle: 'Trip Cancelled',
          riderTitle: 'Ride Cancelled by Driver',
          extraNote: 'This trip has been cancelled (₹0 platform commission).',
          includeBookingStatuses: ['cancelled'],
        });
      } else if (typeof pricePerSeatInr === 'number' || typeof instructions === 'string') {
        void sendRideLifecycleUpdates({
          rideId,
          updateTitle: 'Trip Details Updated',
          riderTitle: 'Trip Details Updated by Driver',
          extraNote: 'The fare or trip instructions for this ride were updated.',
          includeBookingStatuses: ['requested', 'confirmed'],
        });
      }

      res.json({ ride: result.ride, wallet: result.wallet, payouts: payoutResults });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'CANNOT_COMPLETE_CANCELLED_RIDE') {
        return res.status(400).json({ error: 'Cancelled rides cannot be marked completed.' });
      }
      if (msg.startsWith('TRIP_START_WRONG_DATE|')) {
        const depDate = msg.split('|')[1] || '';
        const formatted = depDate
          ? new Date(`${depDate}T00:00:00+05:30`).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            })
          : 'the scheduled date';
        return res.status(400).json({
          error: `Trip can only be started on the same trip date (${formatted}), within 2 hours before scheduled departure.`,
        });
      }
      if (msg.startsWith('TRIP_START_BUFFER_NOT_OPEN|')) {
        const bufIso = msg.split('|')[1] || '';
        const formattedBuf = bufIso
          ? new Date(bufIso).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            })
          : '2 hours before departure';
        return res.status(400).json({
          error: `Trip start buffer opens 2 hours before departure (from ${formattedBuf} IST on the trip date).`,
        });
      }
      console.error('Ride update failed:', err);
      res.status(500).json({ error: 'Failed to update ride' });
    }
  });

  // Driver Onboards Selected Rider / Passenger Name(s) Into Car
  app.post('/api/rides/:id/passengers/onboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const { passengerIds } = req.body as { passengerIds?: unknown };
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const cleanIds = Array.isArray(passengerIds)
        ? passengerIds.map((v) => String(v || '').trim()).filter((v) => uuidRe.test(v))
        : [];

      if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one passenger name to onboard.' });
      }

      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found.' });

      const isAdmin = ctx.roles.includes('super_admin');
      if (ride.driverProfileId !== ctx.driverProfileId && !isAdmin) {
        return res.status(403).json({ error: 'Only the ride driver can onboard passengers.' });
      }
      if (ride.status !== 'active') {
        return res.status(400).json({
          error: 'Start the trip within the 2-hour window before onboarding passengers.',
        });
      }

      const rideBookings = await db.select().from(bookings).where(eq(bookings.rideId, rideId));
      const confirmedBookingIds = rideBookings
        .filter((b) => b.bookingStatus === 'confirmed' || b.bookingStatus === 'completed')
        .map((b) => b.id);
      if (confirmedBookingIds.length === 0) {
        return res.status(400).json({ error: 'No confirmed passengers on this trip yet.' });
      }

      const targetPassengers = await db
        .select()
        .from(bookingPassengers)
        .where(
          and(
            inArray(bookingPassengers.id, cleanIds),
            inArray(bookingPassengers.bookingId, confirmedBookingIds)
          )
        );
      if (targetPassengers.length === 0) {
        return res.status(404).json({ error: 'Selected passenger(s) not found on this ride.' });
      }

      const now = new Date();
      const updatedList = await db.transaction(async (tx) => {
        const updatedRows = [];
        for (const tp of targetPassengers) {
          if (tp.onboardingStatus === 'dropped_off') continue;
          const [upd] = await tx
            .update(bookingPassengers)
            .set({
              onboardingStatus: 'onboarded',
              onboardedAt: tp.onboardedAt || now,
              onboardedByProfileId: ctx.profileId,
            })
            .where(eq(bookingPassengers.id, tp.id))
            .returning();
          if (upd) updatedRows.push(upd);
        }

        const notifiedBookings = new Set<string>();
        for (const upd of updatedRows) {
          if (notifiedBookings.has(upd.bookingId)) continue;
          notifiedBookings.add(upd.bookingId);
          const b = rideBookings.find((rb) => rb.id === upd.bookingId);
          if (!b) continue;
          const [paxProf] = await tx
            .select()
            .from(passengerProfiles)
            .where(eq(passengerProfiles.id, b.passengerProfileId));
          if (paxProf) {
            const names = updatedRows
              .filter((r) => r.bookingId === upd.bookingId)
              .map((r) => r.fullName)
              .join(', ');
            await tx.insert(notifications).values({
              profileId: paxProf.profileId,
              title: 'Passenger Onboarded',
              body: `Driver confirmed ${names} onboarded ${ride.originCity} → ${ride.destinationCity}. Have a safe journey!`,
              category: 'trip',
              link: '/passenger',
            });
          }
        }
        return updatedRows;
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: isAdmin ? 'super_admin' : 'driver',
        action: 'RIDE_PASSENGERS_ONBOARDED',
        entityType: 'rides',
        entityId: rideId,
        details: {
          passengerNames: updatedList.map((p) => p.fullName),
          passengerIds: updatedList.map((p) => p.id),
        },
      });

      const onboardedBookingIds = Array.from(new Set(updatedList.map((u) => u.bookingId)));
      for (const bid of onboardedBookingIds) {
        void sendBookingLifecycleEmails({
          bookingId: bid,
          riderTitle: 'Passenger Onboarded — Trip In Progress',
        });
      }

      res.json({ onboarded: updatedList });
    } catch (err) {
      console.error('Onboard passengers failed:', err);
      res.status(500).json({ error: 'Failed to onboard selected passengers.' });
    }
  });

  // Driver Drops Off Selected Passenger / Rider Name(s)
  app.post('/api/rides/:id/passengers/dropoff', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const { passengerIds } = req.body as { passengerIds?: unknown };
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const cleanIds = Array.isArray(passengerIds)
        ? passengerIds.map((v) => String(v || '').trim()).filter((v) => uuidRe.test(v))
        : [];

      if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one passenger name to drop off.' });
      }

      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found.' });

      const isAdmin = ctx.roles.includes('super_admin');
      if (ride.driverProfileId !== ctx.driverProfileId && !isAdmin) {
        return res.status(403).json({ error: 'Only the ride driver can drop off passengers.' });
      }
      if (ride.status !== 'active' && ride.status !== 'completed') {
        return res.status(400).json({
          error: 'Passengers can only be dropped off on an active or completed trip.',
        });
      }

      const rideBookings = await db.select().from(bookings).where(eq(bookings.rideId, rideId));
      const validBookingIds = rideBookings
        .filter((b) => b.bookingStatus === 'confirmed' || b.bookingStatus === 'completed')
        .map((b) => b.id);
      if (validBookingIds.length === 0) {
        return res.status(400).json({ error: 'No confirmed passengers on this trip.' });
      }

      const targetPassengers = await db
        .select()
        .from(bookingPassengers)
        .where(
          and(
            inArray(bookingPassengers.id, cleanIds),
            inArray(bookingPassengers.bookingId, validBookingIds)
          )
        );
      if (targetPassengers.length === 0) {
        return res.status(404).json({ error: 'Selected passenger(s) not found on this ride.' });
      }

      const now = new Date();
      const updatedList = await db.transaction(async (tx) => {
        const updatedRows = [];
        for (const tp of targetPassengers) {
          const [upd] = await tx
            .update(bookingPassengers)
            .set({
              onboardingStatus: 'dropped_off',
              onboardedAt: tp.onboardedAt || now,
              onboardedByProfileId: tp.onboardedByProfileId || ctx.profileId,
              droppedOffAt: now,
              droppedOffByProfileId: ctx.profileId,
            })
            .where(eq(bookingPassengers.id, tp.id))
            .returning();
          if (upd) updatedRows.push(upd);
        }

        const notifiedBookings = new Set<string>();
        for (const upd of updatedRows) {
          if (notifiedBookings.has(upd.bookingId)) continue;
          notifiedBookings.add(upd.bookingId);
          const b = rideBookings.find((rb) => rb.id === upd.bookingId);
          if (!b) continue;
          const [paxProf] = await tx
            .select()
            .from(passengerProfiles)
            .where(eq(passengerProfiles.id, b.passengerProfileId));
          if (paxProf) {
            const names = updatedRows
              .filter((r) => r.bookingId === upd.bookingId)
              .map((r) => r.fullName)
              .join(', ');
            await tx.insert(notifications).values({
              profileId: paxProf.profileId,
              title: 'Passenger Dropped Off',
              body: `Driver marked ${names} as dropped off for ${ride.originCity} → ${ride.destinationCity}.`,
              category: 'trip',
              link: '/passenger',
            });
          }
        }
        return updatedRows;
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: isAdmin ? 'super_admin' : 'driver',
        action: 'RIDE_PASSENGERS_DROPPED_OFF',
        entityType: 'rides',
        entityId: rideId,
        details: {
          passengerNames: updatedList.map((p) => p.fullName),
          passengerIds: updatedList.map((p) => p.id),
        },
      });

      const droppedBookingIds = Array.from(new Set(updatedList.map((u) => u.bookingId)));
      for (const bid of droppedBookingIds) {
        void sendBookingLifecycleEmails({
          bookingId: bid,
          riderTitle: 'Passenger Dropped Off Safely',
        });
      }

      res.json({ droppedOff: updatedList });
    } catch (err) {
      console.error('Drop off passengers failed:', err);
      res.status(500).json({ error: 'Failed to mark selected passengers as dropped off.' });
    }
  });

  // =========================================================================
  // CASHFREE PAYMENT GATEWAY — INITIATE, VERIFY, WEBHOOK & TRIPWISE LEDGER
  // =========================================================================

  app.post('/api/payments/cashfree/initiate', requireAuth, rateLimit(25, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const body = req.body as {
        purpose?: 'booking' | 'driver_commission';
        bookingId?: string;
        rideId?: string;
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

        const orderId = `RM_CF_COMM_${Date.now().toString(36).toUpperCase()}_${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        const init = await initiateCashfreeOrder({
          orderId,
          amountPaise,
          customerId: ctx.profileId,
          customerName: ctx.fullName,
          customerEmail: ctx.email,
          customerPhone: ctx.phone,
          purpose: 'driver_commission',
          description: `RideMitra Driver Commission Settlement (${unpaidComms.length} record(s))`,
          callbackUrl: `${appUrl}/?cf_order_id=${orderId}`,
        });

        return res.json({
          purpose: 'driver_commission',
          ...init,
          rideCount: new Set(unpaidComms.map((c) => c.rideId)).size,
          commissionIds: unpaidComms.map((c) => c.id),
        });
      }

      // Booking full fare payment initiation (STRICT RULE: rider CANNOT pay before the trip is marked completed)
      if (typeof body.bookingId !== 'string' || !body.bookingId.trim()) {
        return res.status(400).json({
          error:
            'Rider cannot pay before trip completion. Book your seat first and pay once the driver completes the trip.',
        });
      }

      const txResult = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bookings WHERE id = ${body.bookingId!.trim()} FOR UPDATE`);
        const [existingBooking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, body.bookingId!.trim()));
        if (!existingBooking || existingBooking.passengerProfileId !== ctx.passengerProfileId) {
          throw new Error('BOOKING_NOT_FOUND');
        }
        if (existingBooking.bookingStatus === 'cancelled' || existingBooking.bookingStatus === 'rejected') {
          throw new Error('BOOKING_CANCELLED');
        }
        if (!['confirmed', 'completed'].includes(existingBooking.bookingStatus)) {
          throw new Error('DRIVER_ACCEPTANCE_REQUIRED');
        }
        if (existingBooking.paymentStatus === 'cashfree_paid') {
          throw new Error('ALREADY_PAID');
        }

        const [existingRidePayment] = await tx
          .select()
          .from(ridePayments)
          .where(eq(ridePayments.bookingId, existingBooking.id));
        if (existingRidePayment?.paymentStatus === 'successful') {
          throw new Error('ALREADY_PAID');
        }

        const [ride] = await tx.select().from(rides).where(eq(rides.id, existingBooking.rideId));
        if (!ride) throw new Error('RIDE_NOT_FOUND');
        if (ride.status === 'cancelled') throw new Error('RIDE_UNAVAILABLE');
        if (ride.status !== 'completed') {
          throw new Error('TRIP_NOT_COMPLETED');
        }

        const orderId = `RM_CF_${Date.now().toString(36).toUpperCase()}_${crypto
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
              paymentMethod: 'cashfree',
              status: 'pending',
              updatedAt: new Date(),
            })
            .where(eq(payments.id, existingPay.id));
        } else {
          await tx.insert(payments).values({
            bookingId: existingBooking.id,
            paymentRef: orderId,
            paymentMethod: 'cashfree',
            amountPaise: existingBooking.totalPayablePaise,
            currency: 'INR',
            status: 'pending',
            collectedByDriver: false,
            verifiedServerSide: false,
            isDemo: false,
          });
        }

        const [drvProf] = await tx
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, ride.driverProfileId));
        const [drvUser] = drvProf
          ? await tx.select().from(profiles).where(eq(profiles.id, drvProf.profileId))
          : [undefined];
        const driverAuthUid = drvUser?.uid || drvProf?.profileId || ctx.uid;
        const exactAmountStr = (existingBooking.totalPayablePaise / 100).toFixed(2);

        if (existingRidePayment) {
          await tx
            .update(ridePayments)
            .set({
              paymentStatus: 'processing',
              paymentMethod: 'cashfree',
              gatewayName: 'cashfree',
              gatewayOrderId: orderId,
              updatedAt: new Date(),
            })
            .where(eq(ridePayments.id, existingRidePayment.id));
        } else {
          await tx.insert(ridePayments).values({
            bookingId: existingBooking.id,
            passengerId: ctx.uid,
            driverId: driverAuthUid,
            amount: exactAmountStr,
            currency: 'INR',
            paymentMethod: 'cashfree',
            paymentStatus: 'processing',
            gatewayName: 'cashfree',
            gatewayOrderId: orderId,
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
      });

      const init = await initiateCashfreeOrder({
        orderId: txResult.orderId,
        amountPaise: txResult.amountPaise,
        customerId: ctx.profileId,
        customerName: ctx.fullName,
        customerEmail: ctx.email,
        customerPhone: ctx.phone,
        purpose: 'booking',
        description: `RideMitra ${txResult.ride.originCity} to ${txResult.ride.destinationCity}`,
        callbackUrl: `${appUrl}/?cf_order_id=${txResult.orderId}`,
      });

      const gwMeta = await getCashfreePublicMeta();
      const gwName = gwMeta.displayName || 'Online Payment';

      await db
        .update(payments)
        .set({
          rawPayload: {
            orderId: init.orderId,
            cfOrderId: init.cfOrderId,
            paymentSessionId: init.paymentSessionId,
            paymentLinkUrl: init.paymentLinkUrl || '',
            mid: init.mid,
            mode: init.mode,
            gatewayName: gwName,
            respMsg: `Initiated via ${gwName}`,
            txnAmountPaise: txResult.amountPaise,
          },
          updatedAt: new Date(),
        })
        .where(eq(payments.paymentRef, txResult.orderId));

      res.status(201).json({
        purpose: 'booking',
        bookingId: txResult.booking.id,
        rideId: txResult.ride.id,
        ...init,
        breakdown: txResult.calc,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'RIDE_NOT_FOUND') return res.status(404).json({ error: 'Ride not found.' });
      if (msg === 'BOOKING_NOT_FOUND') return res.status(404).json({ error: 'Booking not found.' });
      if (msg === 'BOOKING_CANCELLED') {
        return res.status(400).json({ error: 'Cancelled or declined bookings cannot be paid.' });
      }
      if (msg === 'DRIVER_ACCEPTANCE_REQUIRED') {
        return res.status(400).json({
          error: 'Driver must accept your booking request before you can proceed to payment.',
        });
      }
      if (msg === 'TRIP_NOT_COMPLETED' || msg === 'TRIP_NOT_STARTED') {
        return res.status(400).json({
          error:
            'Payment becomes available only after the driver marks the trip as completed. Passengers cannot pay before trip completion.',
        });
      }
      if (msg === 'ALREADY_PAID') {
        return res.status(409).json({ error: 'This booking is already paid successfully.' });
      }
      if (msg === 'RIDE_UNAVAILABLE') {
        return res.status(400).json({ error: 'This ride has been cancelled.' });
      }
      if (msg === 'CASHFREE_NOT_CONFIGURED') {
        return res.status(503).json({ error: 'Payment Gateway credentials are not configured.' });
      }
      if (msg.startsWith('CASHFREE_ORDER_ERROR:')) {
        return res.status(502).json({ error: msg.replace('CASHFREE_ORDER_ERROR:', '') });
      }
      console.error('Payment initiate error:', err);
      res.status(500).json({ error: 'Failed to initiate online payment' });
    }
  });

  app.post('/api/payments/cashfree/verify', requireAuth, rateLimit(25, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const gwMeta = await getCashfreePublicMeta();
      const gwName = gwMeta.displayName || 'Online Payment';
      const { purpose, orderId, txnToken, bookingId, paymentMode, payerInfo } = req.body as {
        purpose?: 'booking' | 'driver_commission';
        orderId?: string;
        txnToken?: string;
        bookingId?: string;
        paymentMode?: string;
        payerInfo?: string;
      };

      if (!orderId?.trim()) {
        return res.status(400).json({ error: 'Order ID is required.' });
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

        const verifyRes = await verifyCashfreeOrder({
          orderId: orderId.trim(),
          txnToken,
          expectedAmountPaise,
          paymentMode,
          payerInfo,
        });

        if (!verifyRes.verified) {
          return res.status(402).json({
            verified: false,
            error: verifyRes.details.respMsg || `${gwName} payment is not completed yet.`,
            cashfreeDetails: verifyRes.details,
          });
        }

        const settled = await db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT id FROM driver_profiles WHERE id = ${ctx.driverProfileId} FOR UPDATE`
          );

          const commIds = unpaidComms.map((c) => c.id);
          const rideCount = new Set(unpaidComms.map((c) => c.rideId)).size;
          const utrOrTxn = verifyRes.details.bankTxnId || verifyRes.details.txnId;
          const receiptSvg = createCashfreeDigitalReceiptSvg({
            orderId: verifyRes.details.orderId,
            txnId: verifyRes.details.txnId,
            bankTxnId: verifyRes.details.bankTxnId,
            amountInr: expectedAmountPaise / 100,
            payerName: ctx.fullName,
            paymentMode: verifyRes.details.paymentMode,
            gatewayDisplayName: gwName,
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
              adminNotes: `${gwName} Verified (${verifyRes.details.paymentMode}) · Order ${verifyRes.details.orderId} · Payment ${verifyRes.details.txnId}`,
              reviewedAt: new Date(),
              isDemo: false,
            })
            .returning();

          await tx
            .update(tripCommissions)
            .set({
              status: 'paid',
              paymentMethod: 'cashfree',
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
            title: `Commission Settled via ${gwName}`,
            body: `Order ${verifyRes.details.orderId} (₹${(expectedAmountPaise / 100).toFixed(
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
              action: 'DRIVER_COMMISSION_PAID_CASHFREE',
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
          cashfreeDetails: verifyRes.details,
        });
      }

      // Booking payment verification
      const [payRow] = await db
        .select()
        .from(payments)
        .where(eq(payments.paymentRef, orderId.trim()));
      const [rpByOrder] = await db
        .select()
        .from(ridePayments)
        .where(eq(ridePayments.gatewayOrderId, orderId.trim()));
      const targetBookingId = bookingId || payRow?.bookingId || rpByOrder?.bookingId;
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

      const [existingRidePayment] = await db
        .select()
        .from(ridePayments)
        .where(eq(ridePayments.bookingId, existingBooking.id));
      if (existingRidePayment?.paymentStatus === 'successful') {
        return res.json({
          verified: true,
          alreadyVerified: true,
          purpose: 'booking',
          booking: existingBooking,
          payment: payRow || null,
          ridePayment: existingRidePayment,
          cashfreeDetails: payRow?.rawPayload || {},
        });
      }

      const verifyRes = await verifyCashfreeOrder({
        orderId: orderId.trim(),
        txnToken,
        expectedAmountPaise: existingBooking.totalPayablePaise,
        paymentMode,
        payerInfo,
      });

      if (!verifyRes.verified) {
        if (['FAILED', 'USER_DROPPED', 'VOID', 'EXPIRED', 'TERMINATED'].includes(verifyRes.details.respCode)) {
          await db
            .update(ridePayments)
            .set({ paymentStatus: 'failed', updatedAt: new Date() })
            .where(
              and(
                eq(ridePayments.bookingId, existingBooking.id),
                sql`${ridePayments.paymentStatus} <> 'successful'`
              )
            );
        }
        return res.status(402).json({
          verified: false,
          error: verifyRes.details.respMsg || `${gwName} payment has not completed yet.`,
          booking: existingBooking,
          payment: payRow || null,
          ridePayment: existingRidePayment || null,
          cashfreeDetails: verifyRes.details,
        });
      }

      const txSaved = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bookings WHERE id = ${existingBooking.id} FOR UPDATE`);
        const [ride] = await tx.select().from(rides).where(eq(rides.id, existingBooking.rideId));
        if (!ride || ride.status !== 'completed') {
          throw new Error('TRIP_NOT_COMPLETED');
        }

        const nextBookingStatus = 'completed';

        const [updatedBooking] = await tx
          .update(bookings)
          .set({
            paymentMethod: 'cashfree',
            paymentStatus: 'cashfree_paid',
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
            paymentMethod: 'cashfree',
            status: 'cashfree_paid',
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

        const [drv] = await tx
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, ride.driverProfileId));
        const [drvUser] = drv
          ? await tx.select().from(profiles).where(eq(profiles.id, drv.profileId))
          : [undefined];
        const driverAuthUid = drvUser?.uid || drv?.profileId || ctx.uid;

        const [lockedRp] = await tx
          .select()
          .from(ridePayments)
          .where(eq(ridePayments.bookingId, updatedBooking.id));

        let savedRidePayment = lockedRp;
        if (lockedRp) {
          if (lockedRp.paymentStatus !== 'successful') {
            const [updRp] = await tx
              .update(ridePayments)
              .set({
                paymentStatus: 'successful',
                paymentMethod: String(verifyRes.details.paymentMode || 'cashfree').toLowerCase(),
                gatewayName: 'cashfree',
                gatewayOrderId: verifyRes.details.orderId,
                gatewayPaymentId: verifyRes.details.txnId,
                gatewayTransactionId: verifyRes.details.bankTxnId || verifyRes.details.txnId,
                paidAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(ridePayments.id, lockedRp.id))
              .returning();
            savedRidePayment = updRp;
          }
        } else {
          const [insRp] = await tx
            .insert(ridePayments)
            .values({
              bookingId: updatedBooking.id,
              passengerId: ctx.uid,
              driverId: driverAuthUid,
              amount: (updatedBooking.totalPayablePaise / 100).toFixed(2),
              currency: 'INR',
              paymentMethod: String(verifyRes.details.paymentMode || 'cashfree').toLowerCase(),
              paymentStatus: 'successful',
              gatewayName: 'cashfree',
              gatewayOrderId: verifyRes.details.orderId,
              gatewayPaymentId: verifyRes.details.txnId,
              gatewayTransactionId: verifyRes.details.bankTxnId || verifyRes.details.txnId,
              paidAt: new Date(),
            })
            .returning();
          savedRidePayment = insRp;
        }

        let payoutIdToRelease: string | null = null;
        if (drv) {
          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: 'Payment Received Successfully!',
            body: `₹${(updatedBooking.totalPayablePaise / 100).toFixed(0)} received from ${ctx.fullName} for booking #${updatedBooking.id
              .slice(0, 8)
              .toUpperCase()}.`,
            category: 'payment',
            link: '/driver',
          });
        }

        await tx.insert(notifications).values({
          profileId: ctx.profileId,
          title: 'Payment Successful',
          body: `Paid ₹${(updatedBooking.totalPayablePaise / 100).toFixed(0)} for ${ride.originCity} to ${
            ride.destinationCity
          }. Transaction ID: ${verifyRes.details.txnId}.`,
          category: 'payment',
          link: '/passenger',
        });

        const [existingPayout] = await tx
          .select()
          .from(driverPayouts)
          .where(eq(driverPayouts.bookingId, updatedBooking.id));
        if (existingPayout) {
          await tx
            .update(driverPayouts)
            .set({
              payoutStatus: 'ready_for_release',
              payoutDueAt: existingPayout.payoutDueAt || getEndOfIstDayDate(new Date()),
              upiOrBankRef: verifyRes.details.bankTxnId || verifyRes.details.txnId,
              failureReason: '',
              updatedAt: new Date(),
            })
            .where(eq(driverPayouts.id, existingPayout.id));
          payoutIdToRelease = existingPayout.id;
        }

        await writeAuditLog(
          {
            actorProfileId: ctx.profileId,
            actorEmail: ctx.email,
            actorRole: 'passenger',
            action: 'BOOKING_PAID_CASHFREE',
            entityType: 'payments',
            entityId: updatedPayment?.id || updatedBooking.id,
            details: {
              bookingId: updatedBooking.id,
              rideId: updatedBooking.rideId,
              ridePaymentId: savedRidePayment?.id,
              receiptNumber: savedRidePayment?.receiptNumber,
              ...verifyRes.details,
            },
          },
          tx
        );

        return {
          booking: updatedBooking,
          payment: updatedPayment,
          ridePayment: savedRidePayment,
          ride,
          payoutIdToRelease,
        };
      });

      if (txSaved.payoutIdToRelease) {
        await releaseDriverBankPayout(txSaved.payoutIdToRelease, {
          actorEmail: ctx.email,
          actorProfileId: ctx.profileId,
        });
      }

      void sendBookingLifecycleEmails({
        bookingId: txSaved.booking.id,
        riderTitle: 'Payment Successful — RideMitra Receipt',
        driverTitle: `Payment Received Successfully via ${gwName}`,
        paymentRef: verifyRes.details.orderId,
        txnId: verifyRes.details.txnId,
      });

      res.json({
        verified: true,
        purpose: 'booking',
        booking: txSaved.booking,
        payment: txSaved.payment,
        ridePayment: txSaved.ridePayment,
        ride: txSaved.ride,
        cashfreeDetails: verifyRes.details,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'TRIP_NOT_COMPLETED') {
        return res.status(400).json({
          error: 'Payment can only be verified after the trip is marked completed.',
        });
      }
      console.error('Cashfree verify error:', err);
      res.status(500).json({ error: 'Failed to verify Cashfree payment' });
    }
  });

  const handleCashfreeWebhookRequest = async (req: express.Request, res: express.Response) => {
    try {
      const cfg = await getCashfreeCredentials();
      const rawBody = (req as express.Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
      const timestamp = String(req.headers['x-webhook-timestamp'] || '');
      const signature = String(req.headers['x-webhook-signature'] || '');

      if (
        !cfg.configured ||
        !verifyCashfreeWebhookSignature({
          rawBody,
          timestamp,
          signature,
          secretKey: cfg.secretKey,
        })
      ) {
        return res.status(401).json({ error: 'Invalid Cashfree webhook signature' });
      }

      const event = req.body as {
        event_id?: string;
        type?: string;
        data?: {
          order?: { order_id?: string; order_amount?: number };
          payment?: {
            cf_payment_id?: string | number;
            payment_status?: string;
            payment_group?: string;
            payment_amount?: number;
            bank_reference?: string;
            payment_message?: string;
            payment_time?: string;
          };
        };
      };

      const orderId = String(event.data?.order?.order_id || '').trim();
      const cfPaymentId = String(event.data?.payment?.cf_payment_id || '').trim();
      const bankRef = String(event.data?.payment?.bank_reference || '').trim();
      const paymentStatus = String(event.data?.payment?.payment_status || '').toUpperCase();
      const eventType = String(event.type || 'PAYMENT_WEBHOOK');
      const paidAmountInr = Number(event.data?.payment?.payment_amount || event.data?.order?.order_amount || 0);
      const gatewayEventId = String(
        event.event_id ||
          `${eventType}:${orderId || 'no_order'}:${cfPaymentId || 'no_pay'}:${paymentStatus || 'unknown'}`
      );

      // Idempotent deduplication check
      const [existingEvt] = await db
        .select()
        .from(ridePaymentWebhookEvents)
        .where(eq(ridePaymentWebhookEvents.gatewayEventId, gatewayEventId));
      if (existingEvt && existingEvt.processingStatus === 'processed') {
        return res.json({ ok: true, duplicate: true, eventId: gatewayEventId });
      }

      const [webhookEvt] = await db
        .insert(ridePaymentWebhookEvents)
        .values({
          gatewayName: 'cashfree',
          gatewayEventId,
          gatewayPaymentId: cfPaymentId || null,
          eventType,
          processingStatus: 'received',
          payload: event as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing()
        .returning();

      const [payRow] = orderId
        ? await db.select().from(payments).where(eq(payments.paymentRef, orderId))
        : [undefined];
      const [rpRow] = orderId
        ? await db.select().from(ridePayments).where(eq(ridePayments.gatewayOrderId, orderId))
        : [undefined];

      const targetBookingId = rpRow?.bookingId || payRow?.bookingId;
      if (!orderId || !targetBookingId) {
        if (webhookEvt?.id) {
          await db
            .update(ridePaymentWebhookEvents)
            .set({ processingStatus: 'ignored', processedAt: new Date() })
            .where(eq(ridePaymentWebhookEvents.id, webhookEvt.id));
        }
        return res.json({ ok: true, ignored: true });
      }

      if (['FAILED', 'USER_DROPPED', 'CANCELLED'].includes(paymentStatus)) {
        await db
          .update(ridePayments)
          .set({ paymentStatus: 'failed', updatedAt: new Date() })
          .where(
            and(
              eq(ridePayments.bookingId, targetBookingId),
              sql`${ridePayments.paymentStatus} <> 'successful'`
            )
          );
        if (webhookEvt?.id) {
          await db
            .update(ridePaymentWebhookEvents)
            .set({ processingStatus: 'processed', processedAt: new Date() })
            .where(eq(ridePaymentWebhookEvents.id, webhookEvt.id));
        }
        return res.json({ ok: true, status: 'failed' });
      }

      if (paymentStatus !== 'SUCCESS') {
        if (webhookEvt?.id) {
          await db
            .update(ridePaymentWebhookEvents)
            .set({ processingStatus: 'ignored', processedAt: new Date() })
            .where(eq(ridePaymentWebhookEvents.id, webhookEvt.id));
        }
        return res.json({ ok: true, ignored: true });
      }

      const payoutIdToRelease = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bookings WHERE id = ${targetBookingId} FOR UPDATE`);
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, targetBookingId));
        if (!booking) return null;

        const expectedInr = Number((booking.totalPayablePaise / 100).toFixed(2));
        if (paidAmountInr > 0 && paidAmountInr + 0.01 < expectedInr) {
          throw new Error('WEBHOOK_AMOUNT_MISMATCH');
        }

        const [ride] = await tx.select().from(rides).where(eq(rides.id, booking.rideId));
        if (!ride || ride.status !== 'completed') {
          return null;
        }

        await tx
          .update(bookings)
          .set({ paymentMethod: 'cashfree', paymentStatus: 'cashfree_paid', updatedAt: new Date() })
          .where(eq(bookings.id, booking.id));

        if (payRow) {
          await tx
            .update(payments)
            .set({
              status: 'cashfree_paid',
              utrReference: bankRef || cfPaymentId,
              verifiedServerSide: true,
              rawPayload: {
                orderId,
                txnId: cfPaymentId,
                bankTxnId: bankRef,
                paymentMode: String(event.data?.payment?.payment_group || 'UPI').toUpperCase(),
                gatewayName: 'CASHFREE_WEBHOOK',
                respCode: 'PAID',
                respMsg: event.data?.payment?.payment_message || 'Verified via Cashfree Webhook',
                txnDate: event.data?.payment?.payment_time || new Date().toISOString(),
                mid: maskCredential(cfg.appId, 6, 4),
                checksumVerified: true,
                mode: cfg.environment,
              },
              updatedAt: new Date(),
            })
            .where(eq(payments.id, payRow.id));
        }

        const [existingRp] = await tx
          .select()
          .from(ridePayments)
          .where(eq(ridePayments.bookingId, booking.id));

        if (existingRp && existingRp.paymentStatus !== 'successful') {
          await tx
            .update(ridePayments)
            .set({
              paymentStatus: 'successful',
              paymentMethod: String(event.data?.payment?.payment_group || 'cashfree').toLowerCase(),
              gatewayOrderId: orderId,
              gatewayPaymentId: cfPaymentId || orderId,
              gatewayTransactionId: bankRef || cfPaymentId || orderId,
              paidAt: event.data?.payment?.payment_time
                ? new Date(event.data.payment.payment_time)
                : new Date(),
              updatedAt: new Date(),
            })
            .where(eq(ridePayments.id, existingRp.id));
        }

        const [existingPayout] = await tx
          .select()
          .from(driverPayouts)
          .where(eq(driverPayouts.bookingId, booking.id));
        if (existingPayout && !['released', 'paid'].includes(existingPayout.payoutStatus)) {
          await tx
            .update(driverPayouts)
            .set({ payoutStatus: 'ready_for_release', updatedAt: new Date() })
            .where(eq(driverPayouts.id, existingPayout.id));
          return existingPayout.id;
        }
        return null;
      });

      if (webhookEvt?.id) {
        await db
          .update(ridePaymentWebhookEvents)
          .set({ processingStatus: 'processed', processedAt: new Date() })
          .where(eq(ridePaymentWebhookEvents.id, webhookEvt.id));
      }

      if (payoutIdToRelease) {
        await releaseDriverBankPayout(payoutIdToRelease);
      }

      res.json({ ok: true, eventId: gatewayEventId });
    } catch (err) {
      console.error('Cashfree webhook processing error:', err);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  };

  app.post('/api/payments/cashfree/webhook', handleCashfreeWebhookRequest);
  app.post('/api/ride-payments/webhook', handleCashfreeWebhookRequest);

  const expireStaleProcessingRidePayments = async () => {
    try {
      const cutoff = new Date(Date.now() - 30 * 1000);
      await db
        .update(ridePayments)
        .set({ paymentStatus: 'pending', updatedAt: new Date() })
        .where(
          and(
            eq(ridePayments.paymentStatus, 'processing'),
            lte(ridePayments.updatedAt, cutoff)
          )
        );
    } catch {
      // Non-fatal cleanup
    }
  };

  app.post('/api/payments/cashfree/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { bookingId, reason } = req.body as {
        bookingId?: string;
        reason?: 'cancelled' | 'timeout';
      };
      if (!bookingId) return res.status(400).json({ error: 'Booking ID required.' });

      const nextStatus = reason === 'timeout' ? 'failed' : 'pending';

      await db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
        if (!booking || booking.passengerProfileId !== ctx.passengerProfileId) return;
        if (booking.paymentStatus === 'cashfree_paid') return;

        await tx
          .update(payments)
          .set({ status: nextStatus, updatedAt: new Date() })
          .where(eq(payments.bookingId, bookingId));

        await tx
          .update(ridePayments)
          .set({ paymentStatus: nextStatus, updatedAt: new Date() })
          .where(
            and(
              eq(ridePayments.bookingId, bookingId),
              inArray(ridePayments.paymentStatus, ['processing', 'pending'])
            )
          );
      });

      res.json({ ok: true, status: nextStatus });
    } catch (err) {
      console.error('Cancel Cashfree checkout session error:', err);
      res.status(500).json({ error: 'Failed to update pending payment session' });
    }
  });

  // Dedicated Post-Trip Ride Payments REST Endpoints (Mirrors Supabase Edge Functions)
  app.get('/api/ride-payments/driver-history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      await expireStaleProcessingRidePayments();
      const paymentRows = await db
        .select()
        .from(ridePayments)
        .where(eq(ridePayments.driverId, ctx.uid))
        .orderBy(desc(ridePayments.createdAt));

      const bookingIds = paymentRows.map((p) => p.bookingId);
      const bookingJoinRows =
        bookingIds.length > 0
          ? await db
              .select({
                booking: bookings,
                ride: rides,
                passenger: {
                  fullName: profiles.fullName,
                  avatarUrl: profiles.avatarUrl,
                  city: profiles.city,
                },
              })
              .from(bookings)
              .innerJoin(rides, eq(bookings.rideId, rides.id))
              .innerJoin(passengerProfiles, eq(bookings.passengerProfileId, passengerProfiles.id))
              .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
              .where(inArray(bookings.id, bookingIds))
          : [];

      const bookingMap = new Map(bookingJoinRows.map((r) => [r.booking.id, r]));
      const notifs = await db
        .select()
        .from(ridePaymentNotifications)
        .where(eq(ridePaymentNotifications.recipientId, ctx.uid))
        .orderBy(desc(ridePaymentNotifications.createdAt))
        .limit(30);

      const items = paymentRows.map((p) => {
        const bInfo = bookingMap.get(p.bookingId);
        return {
          ...p,
          amountInr: Number(p.amount),
          bookingShortId: p.bookingId.slice(0, 8).toUpperCase(),
          passengerName: bInfo?.passenger.fullName || 'Passenger',
          passengerAvatarUrl: bInfo?.passenger.avatarUrl || '',
          passengerCity: bInfo?.passenger.city || '',
          pickupStop: bInfo?.booking.pickupStop || bInfo?.ride.originCity || '',
          dropoffStop: bInfo?.booking.dropoffStop || bInfo?.ride.destinationCity || '',
          seatsBooked: bInfo?.booking.seatsBooked || 1,
          tripOrigin: bInfo?.ride.originCity || '',
          tripDestination: bInfo?.ride.destinationCity || '',
          tripCompletedAt: bInfo?.ride.updatedAt || p.createdAt,
        };
      });

      const totalReceivedInr = items
        .filter((i) => i.paymentStatus === 'successful')
        .reduce((s, i) => s + i.amountInr, 0);
      const totalPendingInr = items
        .filter((i) => ['pending', 'processing', 'failed'].includes(i.paymentStatus))
        .reduce((s, i) => s + i.amountInr, 0);

      res.json({
        summary: {
          totalTransactions: items.length,
          successfulCount: items.filter((i) => i.paymentStatus === 'successful').length,
          pendingCount: items.filter((i) => ['pending', 'processing', 'failed'].includes(i.paymentStatus)).length,
          totalReceivedInr,
          totalPendingInr,
        },
        payments: items,
        notifications: notifs,
      });
    } catch (err) {
      console.error('Driver payment history error:', err);
      res.status(500).json({ error: 'Failed to load driver payment history' });
    }
  });

  app.get('/api/ride-payments/passenger-history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      await expireStaleProcessingRidePayments();
      const paymentRows = await db
        .select()
        .from(ridePayments)
        .where(eq(ridePayments.passengerId, ctx.uid))
        .orderBy(desc(ridePayments.createdAt));

      const bookingIds = paymentRows.map((p) => p.bookingId);
      const bookingJoinRows =
        bookingIds.length > 0
          ? await db
              .select({
                booking: bookings,
                ride: rides,
                vehicle: vehicles,
                driver: {
                  fullName: profiles.fullName,
                  avatarUrl: profiles.avatarUrl,
                },
              })
              .from(bookings)
              .innerJoin(rides, eq(bookings.rideId, rides.id))
              .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
              .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
              .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
              .where(inArray(bookings.id, bookingIds))
          : [];

      const bookingMap = new Map(bookingJoinRows.map((r) => [r.booking.id, r]));
      const notifs = await db
        .select()
        .from(ridePaymentNotifications)
        .where(eq(ridePaymentNotifications.recipientId, ctx.uid))
        .orderBy(desc(ridePaymentNotifications.createdAt))
        .limit(30);

      const items = paymentRows.map((p) => {
        const bInfo = bookingMap.get(p.bookingId);
        return {
          ...p,
          amountInr: Number(p.amount),
          bookingShortId: p.bookingId.slice(0, 8).toUpperCase(),
          driverName: bInfo?.driver.fullName || 'Driver',
          driverAvatarUrl: bInfo?.driver.avatarUrl || '',
          vehicleDetails: bInfo?.vehicle
            ? `${bInfo.vehicle.makeModel} (${bInfo.vehicle.color} · ${bInfo.vehicle.registrationNumber})`
            : 'Verified RideMitra Vehicle',
          pickupStop: bInfo?.booking.pickupStop || bInfo?.ride.originCity || '',
          dropoffStop: bInfo?.booking.dropoffStop || bInfo?.ride.destinationCity || '',
          seatsBooked: bInfo?.booking.seatsBooked || 1,
          tripOrigin: bInfo?.ride.originCity || '',
          tripDestination: bInfo?.ride.destinationCity || '',
          tripCompletedAt: bInfo?.ride.updatedAt || p.createdAt,
        };
      });

      const totalPaidInr = items
        .filter((i) => i.paymentStatus === 'successful')
        .reduce((s, i) => s + i.amountInr, 0);
      const totalDueInr = items
        .filter((i) => ['pending', 'processing', 'failed'].includes(i.paymentStatus))
        .reduce((s, i) => s + i.amountInr, 0);

      res.json({
        summary: {
          totalTransactions: items.length,
          successfulCount: items.filter((i) => i.paymentStatus === 'successful').length,
          pendingCount: items.filter((i) => ['pending', 'processing', 'failed'].includes(i.paymentStatus)).length,
          totalPaidInr,
          totalDueInr,
        },
        payments: items,
        notifications: notifs,
      });
    } catch (err) {
      console.error('Passenger payment history error:', err);
      res.status(500).json({ error: 'Failed to load passenger payment history' });
    }
  });

  app.post('/api/ride-payments/notifications/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { notificationId } = req.body as { notificationId?: string };
      if (notificationId) {
        await db
          .update(ridePaymentNotifications)
          .set({ isRead: true })
          .where(
            and(
              eq(ridePaymentNotifications.id, notificationId),
              eq(ridePaymentNotifications.recipientId, ctx.uid)
            )
          );
      } else {
        await db
          .update(ridePaymentNotifications)
          .set({ isRead: true })
          .where(eq(ridePaymentNotifications.recipientId, ctx.uid));
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark ride payment notifications read error:', err);
      res.status(500).json({ error: 'Failed to mark notifications read' });
    }
  });

  app.get('/api/ride-payments/:bookingId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const bookingId = req.params.bookingId;
      const [rp] = await db
        .select()
        .from(ridePayments)
        .where(eq(ridePayments.bookingId, bookingId));
      if (!rp) return res.status(404).json({ error: 'Ride payment not found.' });

      const isAdmin = ctx.roles.includes('super_admin');
      if (rp.passengerId !== ctx.uid && rp.driverId !== ctx.uid && !isAdmin) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      const logs = await db
        .select()
        .from(ridePaymentAuditLogs)
        .where(eq(ridePaymentAuditLogs.paymentId, rp.id))
        .orderBy(desc(ridePaymentAuditLogs.createdAt));

      res.json({ payment: rp, auditLogs: logs });
    } catch (err) {
      console.error('Get ride payment error:', err);
      res.status(500).json({ error: 'Failed to load ride payment' });
    }
  });

  // Tripwise Payments Ledger (Passenger, Driver, or Super Admin)
  app.get('/api/payments/tripwise', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      await expireStaleProcessingRidePayments();
      const gwMeta = await getCashfreePublicMeta();
      const defaultGatewayDisplay = gwMeta.displayName || 'Online Payment';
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
        const payStatus =
          r.booking.paymentStatus === 'cashfree_paid' || pay?.status === 'cashfree_paid'
            ? 'cashfree_paid'
            : r.booking.paymentStatus || pay?.status || 'pending_trip_start';
        const isPaid = payStatus === 'cashfree_paid';

        if (statusFilter !== 'all') {
          if (statusFilter === 'cashfree_paid' && !isPaid) continue;
          if (
            statusFilter === 'pending' &&
            !['pending', 'pending_trip_start', 'cashfree_pending'].includes(payStatus)
          ) {
            continue;
          }
          if (statusFilter === 'failed' && payStatus !== 'failed') continue;
          if (statusFilter === 'refunded' && payStatus !== 'refunded') continue;
        }

        const drv = driverById.get(r.ride.driverProfileId);
        const veh = vehicleById.get(r.ride.vehicleId);
        const orderId = String(raw.orderId || pay?.paymentRef || '');
        const txnId = String(raw.txnId || '');
        const bankTxnId = String(raw.bankTxnId || pay?.utrReference || '');
        const paymentMode = String(raw.paymentMode || 'UPI');
        const gatewayName = String(
          raw.gatewayName && !String(raw.gatewayName).startsWith('CASHFREE')
            ? raw.gatewayName
            : defaultGatewayDisplay
        );
        const respCode = String(raw.respCode || (isPaid ? 'PAID' : 'PENDING'));
        const respMsg = String(
          raw.respMsg ||
            (isPaid
              ? `Payment Captured via ${defaultGatewayDisplay}`
              : r.ride.status === 'scheduled'
              ? 'Unlocks once trip starts'
              : `Ready for ${defaultGatewayDisplay}`)
        );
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
          cfOrderId: raw.cfOrderId ? String(raw.cfOrderId) : undefined,
          txnId,
          bankTxnId,
          paymentMode,
          gatewayName,
          respCode,
          respMsg,
          txnDate,
          mid: String(raw.mid || 'MERCHANT'),
          checksumVerified: Boolean(raw.checksumVerified ?? true),
          mode: String(raw.mode || 'production'),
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
          paymentMethod: pay?.paymentMethod || r.booking.paymentMethod || 'cashfree',
          amountPaise: pay?.amountPaise ?? r.booking.totalPayablePaise,
          driverNetPaise: r.booking.driverNetPaise,
          adminCommissionPaise: r.booking.adminCommissionPaise,
          commissionStatus: comm?.status || (r.ride.status === 'completed' ? 'pending' : 'unsettled'),
          verifiedServerSide: Boolean(pay?.verifiedServerSide),
          cashfreeDetails: gatewayDetails,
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
  // BOOKINGS — SEAT RESERVATION FIRST, CASHFREE FULL PAYMENT ONLY AFTER TRIP STARTS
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
      const safeMethod = 'cashfree';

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
        const initialBookingStatus = ride.instantBook ? 'confirmed' : 'requested';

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
            bookingStatus: initialBookingStatus,
            paymentStatus: 'pending_trip_start',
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

        const orderId = `RM_CF_${Date.now().toString(36).toUpperCase()}_${crypto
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
            rawPayload: {
              orderId,
              respMsg: 'Seat reserved · Pay via Online Payment after trip completion',
              txnAmountPaise: calc.commissionableAmountPaise,
            },
            isDemo: false,
          })
          .returning();

        const [drv] = await tx
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, ride.driverProfileId));
        const [drvUser] = drv
          ? await tx.select().from(profiles).where(eq(profiles.id, drv.profileId))
          : [undefined];

        if (drv) {
          await tx.insert(notifications).values({
            profileId: drv.profileId,
            title: ride.instantBook
              ? 'New Instant Seat Confirmed'
              : 'New Seat Booking Request',
            body: `${ctx.fullName} reserved ${requestedSeats} seat(s) on ${ride.originCity} → ${
              ride.destinationCity
            } (₹${(calc.commissionableAmountPaise / 100).toFixed(0)} · Payable after trip completion).`,
            category: 'booking',
            link: '/driver',
          });
        }

        await tx.insert(notifications).values({
          profileId: ctx.profileId,
          title: ride.instantBook ? 'Seat Confirmed — Driver Contact Unlocked' : 'Seat Request Sent',
          body: ride.instantBook
            ? `Your seat on ${ride.originCity} → ${ride.destinationCity} is confirmed. Driver: ${
                drvUser?.fullName || 'Driver'
              } (${drvUser?.phone || 'Phone shared in Passenger Hub'}). Payment unlocks once the trip is completed.`
            : `Seat request sent for ${ride.originCity} → ${ride.destinationCity}. Driver mobile number will appear once accepted, and payment opens after trip completion.`,
          category: 'booking',
          link: '/passenger',
        });

        return { booking, payment, ride, calc, driverPhone: drvUser?.phone || '' };
      });

      void sendBookingLifecycleEmails({
        bookingId: txResult.booking.id,
        riderTitle: txResult.ride.instantBook
          ? 'Seat Confirmed — Pay After Trip Completion'
          : 'Seat Request Sent — Awaiting Driver Acceptance',
        driverTitle: txResult.ride.instantBook
          ? 'Instant Seat Confirmed'
          : 'New Seat Booking Request — Accept Rider',
      });

      res.status(201).json({
        booking: txResult.booking,
        payment: txResult.payment,
        breakdown: txResult.calc,
        driverPhone: txResult.ride.instantBook ? txResult.driverPhone : 'Shared when driver accepts',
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
      await expireStaleProcessingRidePayments();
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
            verificationStatus: vehicles.verificationStatus,
          },
        })
        .from(bookings)
        .innerJoin(rides, eq(bookings.rideId, rides.id))
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(and(eq(bookings.passengerProfileId, ctx.passengerProfileId!), eq(rides.isDemo, false)))
        .orderBy(desc(bookings.createdAt));

      const bookingIds = rows.map((r) => r.booking.id);
      const [payRows, ridePayRows, refundRows, paxRows] =
        bookingIds.length > 0
          ? await Promise.all([
              db.select().from(payments).where(inArray(payments.bookingId, bookingIds)),
              db.select().from(ridePayments).where(inArray(ridePayments.bookingId, bookingIds)),
              db.select().from(refunds).where(inArray(refunds.bookingId, bookingIds)),
              db.select().from(bookingPassengers).where(inArray(bookingPassengers.bookingId, bookingIds)),
            ])
          : [[], [], [], []];

      const payMap = new Map(payRows.map((p) => [p.bookingId, p]));
      const ridePayMap = new Map(ridePayRows.map((rp) => [rp.bookingId, rp]));
      const refundMap = new Map(refundRows.map((rf) => [rf.bookingId, rf]));
      const paxMap = new Map<string, typeof paxRows>();
      for (const px of paxRows) {
        const list = paxMap.get(px.bookingId) || [];
        list.push(px);
        paxMap.set(px.bookingId, list);
      }

      const enriched = rows.map((r) => {
        const isAccepted =
          r.booking.bookingStatus === 'confirmed' || r.booking.bookingStatus === 'completed';
        const rp = ridePayMap.get(r.booking.id) || null;
        return {
          ...r.booking,
          passengers: (paxMap.get(r.booking.id) || []).sort(
            (a, b) => a.seatNumber - b.seatNumber
          ),
          ride: {
            ...r.ride,
            driverName: r.driverUser.fullName,
            driverProfileId: r.ride.driverProfileId,
            driverAvatar: r.driverUser.avatarUrl,
            driverPhone: isAccepted ? r.driverUser.phone : 'Shared when driver accepts',
            vehicle: {
              makeModel: r.vehicle.makeModel,
              vehicleType: r.vehicle.vehicleType,
              color: r.vehicle.color,
              registrationNumber: isAccepted
                ? r.vehicle.registrationNumber
                : r.vehicle.verificationStatus === 'verified'
                ? 'Verified Plate (Hidden)'
                : 'Plate Pending Acceptance',
            },
          },
          payment: payMap.get(r.booking.id) || null,
          ridePayment: rp
            ? {
                ...rp,
                amountInr: Number(rp.amount),
              }
            : null,
          refund: refundMap.get(r.booking.id) || null,
        };
      });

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
          const [drvUser] = await tx
            .select()
            .from(profiles)
            .where(eq(profiles.id, ctx.profileId));

          if (paxProf) {
            await tx.insert(notifications).values({
              profileId: paxProf.profileId,
              title: 'Rider Accepted — Driver Mobile Unlocked',
              body: `Driver ${drvUser?.fullName || ctx.fullName} accepted your seat on ${
                ride.originCity
              } → ${ride.destinationCity}. Driver Mobile: ${
                drvUser?.phone || 'Available in Passenger Hub'
              }. Online payment unlocks once the trip completes.`,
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
            ? 'Booking Accepted — Driver Mobile Number Unlocked'
            : 'Booking Request Declined by Driver',
        driverTitle:
          decision === 'accept'
            ? 'Seat Request Accepted — Rider Confirmed'
            : 'Seat Request Declined',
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

        const [payRow] = await tx
          .select()
          .from(payments)
          .where(eq(payments.bookingId, bookingId));
        const alreadyPaid =
          booking.paymentStatus === 'cashfree_paid' || payRow?.status === 'cashfree_paid';

        // Policy-based refund calculation:
        // Driver/Admin cancel or >= 2h before departure -> 100% refund; < 2h before departure -> 75% refund
        let refundRow: typeof refunds.$inferSelect | null = null;
        if (alreadyPaid && payRow) {
          const hoursUntilDeparture = ride
            ? (new Date(ride.departureTime).getTime() - Date.now()) / 3600000
            : 24;
          const fullRefund = isAdmin || isDriverOwner || hoursUntilDeparture >= 2;
          const refundPct = fullRefund ? 100 : 75;
          const refundAmountPaise = Math.max(
            100,
            Math.round((payRow.amountPaise * refundPct) / 100)
          );

          const [createdRefund] = await tx
            .insert(refunds)
            .values({
              paymentId: payRow.id,
              bookingId: booking.id,
              amountPaise: refundAmountPaise,
              commissionReversedPaise: booking.adminCommissionPaise || 0,
              reason: `${reason?.trim() || 'Booking cancelled'} (${refundPct}% cancellation policy)`,
              status: 'pending',
              isDemo: booking.isDemo,
            })
            .returning();
          refundRow = createdRefund;
        }

        // Cancelled bookings generate ZERO commission
        const [saved] = await tx
          .update(bookings)
          .set({
            bookingStatus: 'cancelled',
            paymentStatus: alreadyPaid ? 'refund_pending' : 'failed',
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

        if (!alreadyPaid) {
          await tx
            .update(payments)
            .set({ status: 'failed', updatedAt: new Date() })
            .where(eq(payments.bookingId, bookingId));
        }

        return { booking: saved, refund: refundRow };
      });

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: ctx.roles.join(','),
        action: 'BOOKING_CANCELLED',
        entityType: 'bookings',
        entityId: bookingId,
        details: {
          reason: reason || 'Cancelled',
          commissionGenerated: 0,
          refundQueued: Boolean(result.refund),
          refundPaise: result.refund?.amountPaise ?? 0,
        },
      });

      void sendBookingLifecycleEmails({
        bookingId,
        riderTitle: result.refund
          ? 'Booking Cancelled — Refund Queued'
          : 'Booking Cancelled (₹0 Commission)',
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
  // LIVE GPS TRACKING, TRIP SHARE LINKS & EMERGENCY SOS / USER REPORTING
  // =========================================================================

  app.post('/api/rides/:id/live-location', requireAuth, rateLimit(120, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const { lat, lng, heading, speedKmh, accuracyMeters, isActive } = req.body as {
        lat?: number;
        lng?: number;
        heading?: number;
        speedKmh?: number;
        accuracyMeters?: number;
        isActive?: boolean;
      };

      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found.' });
      if (!ctx.driverProfileId || ride.driverProfileId !== ctx.driverProfileId) {
        return res.status(403).json({ error: 'Only the assigned driver can broadcast GPS for this trip.' });
      }
      if (ride.status !== 'active' && isActive !== false) {
        return res.status(400).json({ error: 'Live GPS broadcasting is only allowed during an active trip.' });
      }
      if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return res.status(400).json({ error: 'Valid GPS latitude and longitude are required.' });
      }

      const [saved] = await db
        .insert(rideLiveLocations)
        .values({
          rideId: ride.id,
          driverProfileId: ctx.driverProfileId,
          lat,
          lng,
          heading: typeof heading === 'number' ? heading : null,
          speedKmh: typeof speedKmh === 'number' ? speedKmh : null,
          accuracyMeters: typeof accuracyMeters === 'number' ? accuracyMeters : null,
          isActive: isActive !== false,
          recordedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: rideLiveLocations.rideId,
          set: {
            lat,
            lng,
            heading: typeof heading === 'number' ? heading : null,
            speedKmh: typeof speedKmh === 'number' ? speedKmh : null,
            accuracyMeters: typeof accuracyMeters === 'number' ? accuracyMeters : null,
            isActive: isActive !== false,
            recordedAt: new Date(),
          },
        })
        .returning();

      res.json({ location: saved });
    } catch (err) {
      console.error('Live location update failed:', err);
      res.status(500).json({ error: 'Failed to update live trip GPS location' });
    }
  });

  app.get('/api/rides/:id/live-location', requireAuth, async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rideId = req.params.id;
      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found.' });

      const isAdmin = Boolean(req.adminUser) || ctx.roles.includes('super_admin');
      const isDriverOwner = Boolean(ctx.driverProfileId && ride.driverProfileId === ctx.driverProfileId);
      let isParticipant = false;
      if (ctx.passengerProfileId) {
        const [bookingRow] = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.rideId, rideId),
              eq(bookings.passengerProfileId, ctx.passengerProfileId),
              inArray(bookings.bookingStatus, ['accepted', 'confirmed', 'completed'])
            )
          )
          .limit(1);
        isParticipant = Boolean(bookingRow);
      }

      if (!isAdmin && !isDriverOwner && !isParticipant) {
        return res.status(403).json({ error: 'Only confirmed ride participants can view live GPS location.' });
      }

      const [loc] = await db
        .select()
        .from(rideLiveLocations)
        .where(eq(rideLiveLocations.rideId, rideId))
        .limit(1);

      res.json({
        rideStatus: ride.status,
        origin: { lat: ride.originLat, lng: ride.originLng, label: ride.originCity },
        destination: { lat: ride.destinationLat, lng: ride.destinationLng, label: ride.destinationCity },
        location: loc || null,
      });
    } catch (err) {
      console.error('Fetch live location error:', err);
      res.status(500).json({ error: 'Failed to load live trip location' });
    }
  });

  app.post('/api/trips/share', requireAuth, rateLimit(20, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const {
        rideId,
        bookingId,
        recipientName,
        recipientPhone,
        emergencyContactName,
        emergencyContactPhone,
      } = req.body as {
        rideId?: string;
        bookingId?: string;
        recipientName?: string;
        recipientPhone?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
      };

      if (!rideId) return res.status(400).json({ error: 'Ride ID is required.' });
      const [ride] = await db.select().from(rides).where(eq(rides.id, rideId));
      if (!ride) return res.status(404).json({ error: 'Ride not found.' });

      const isDriverOwner = Boolean(ctx.driverProfileId && ride.driverProfileId === ctx.driverProfileId);
      let validBookingId: string | null = null;
      if (ctx.passengerProfileId) {
        const [paxBooking] = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.rideId, rideId),
              eq(bookings.passengerProfileId, ctx.passengerProfileId),
              bookingId ? eq(bookings.id, bookingId) : sql`true`
            )
          )
          .limit(1);
        if (paxBooking) validBookingId = paxBooking.id;
      }

      if (!isDriverOwner && !validBookingId) {
        return res.status(403).json({ error: 'You can only share trips you are driving or booked on.' });
      }

      const shareToken = crypto.randomBytes(18).toString('base64url');
      const expiresAt = new Date(
        Math.max(Date.now(), new Date(ride.estimatedArrivalTime).getTime()) + 12 * 3600000
      );

      const finalRecipientName = (recipientName || emergencyContactName || '').trim().slice(0, 80);
      const finalRecipientPhone = (recipientPhone || emergencyContactPhone || '').trim().slice(0, 24);

      const [link] = await db
        .insert(tripShareLinks)
        .values({
          shareToken,
          rideId: ride.id,
          bookingId: validBookingId,
          createdByProfileId: ctx.profileId,
          recipientName: finalRecipientName,
          recipientPhone: finalRecipientPhone,
          isActive: true,
          expiresAt,
        })
        .returning();

      const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
      const host = String(req.get('host') || '');
      const proto =
        forwardedProto || (host.includes('localhost') || host.startsWith('127.0.0.1') ? req.protocol : 'https');

      res.status(201).json({
        shareLink: link,
        share: link,
        shareToken,
        shareUrl: `${proto}://${host}/?track=${encodeURIComponent(shareToken)}`,
      });
    } catch (err) {
      console.error('Create trip share link error:', err);
      res.status(500).json({ error: 'Failed to create live trip share link' });
    }
  });

  app.get('/api/trips/live/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!token || token.length < 10) {
        return res.status(404).json({ error: 'Invalid live trip link.' });
      }
      const [link] = await db
        .select()
        .from(tripShareLinks)
        .where(eq(tripShareLinks.shareToken, token))
        .limit(1);

      if (!link || !link.isActive || new Date(link.expiresAt).getTime() < Date.now()) {
        return res.status(404).json({ error: 'This live trip share link has expired or been revoked.' });
      }

      const [rideRow] = await db
        .select({
          ride: rides,
          driverName: profiles.fullName,
          driverLicenseStatus: driverProfiles.licenseStatus,
          vehicleModel: vehicles.makeModel,
          vehicleType: vehicles.vehicleType,
          vehicleColor: vehicles.color,
          vehiclePlate: vehicles.registrationNumber,
          vehicleVerificationStatus: vehicles.verificationStatus,
        })
        .from(rides)
        .innerJoin(driverProfiles, eq(rides.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .innerJoin(vehicles, eq(rides.vehicleId, vehicles.id))
        .where(eq(rides.id, link.rideId))
        .limit(1);

      if (!rideRow) {
        return res.status(404).json({ error: 'Trip no longer exists.' });
      }

      const [liveLoc] = await db
        .select()
        .from(rideLiveLocations)
        .where(eq(rideLiveLocations.rideId, link.rideId))
        .limit(1);

      const [creator] = await db
        .select({ fullName: profiles.fullName })
        .from(profiles)
        .where(eq(profiles.id, link.createdByProfileId))
        .limit(1);

      res.json({
        shareToken: link.shareToken,
        emergencyContactName: link.recipientName || 'Trusted Emergency Contact',
        expiresAt: link.expiresAt,
        sharedByFirstName: (creator?.fullName || 'Traveller').split(' ')[0],
        ride: {
          id: rideRow.ride.id,
          originCity: rideRow.ride.originCity,
          originAddress: rideRow.ride.originAddress || rideRow.ride.originCity,
          originLat: Number(rideRow.ride.originLat),
          originLng: Number(rideRow.ride.originLng),
          destinationCity: rideRow.ride.destinationCity,
          destinationAddress: rideRow.ride.destinationAddress || rideRow.ride.destinationCity,
          destinationLat: Number(rideRow.ride.destinationLat),
          destinationLng: Number(rideRow.ride.destinationLng),
          departureTime: rideRow.ride.departureTime,
          estimatedArrivalTime: rideRow.ride.estimatedArrivalTime,
          status: rideRow.ride.status,
        },
        driver: {
          firstName: (rideRow.driverName || 'Driver').split(' ')[0],
          licenseVerified: rideRow.driverLicenseStatus === 'verified',
        },
        vehicle: {
          makeModel: rideRow.vehicleModel || 'Registered Vehicle',
          color: rideRow.vehicleColor || 'Standard',
          maskedRegistration: rideRow.vehiclePlate
            ? `${rideRow.vehiclePlate.slice(0, 5)}••••${rideRow.vehiclePlate.slice(-2)}`
            : 'Registered Vehicle',
          verified: rideRow.vehicleVerificationStatus === 'verified',
        },
        liveLocation:
          liveLoc && liveLoc.isActive
            ? {
                lat: Number(liveLoc.lat),
                lng: Number(liveLoc.lng),
                speedKmph: liveLoc.speedKmh ?? null,
                recordedAt: liveLoc.recordedAt,
              }
            : null,
      });
    } catch (err) {
      console.error('Public live trip lookup error:', err);
      res.status(500).json({ error: 'Failed to load shared live trip.' });
    }
  });

  app.post('/api/safety/sos', requireAuth, rateLimit(10, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { rideId, bookingId, lat, lng, locationLabel, notes, reporterRole } = req.body as {
        rideId?: string;
        bookingId?: string;
        lat?: number;
        lng?: number;
        locationLabel?: string;
        notes?: string;
        reporterRole?: string;
      };

      const [alert] = await db
        .insert(sosAlerts)
        .values({
          rideId: rideId || null,
          bookingId: bookingId || null,
          triggeredByProfileId: ctx.profileId,
          reporterRole: reporterRole === 'driver' ? 'driver' : 'passenger',
          lat: typeof lat === 'number' ? lat : null,
          lng: typeof lng === 'number' ? lng : null,
          locationLabel: (locationLabel || '').trim().slice(0, 200),
          notes: (notes || 'Emergency SOS triggered by RideMitra user').trim().slice(0, 500),
          status: 'active',
        })
        .returning();

      const adminRows = await db
        .select({ id: profiles.id, email: profiles.email })
        .from(profiles)
        .where(
          and(
            eq(profiles.accountStatus, 'active'),
            or(eq(profiles.role, 'super_admin'), eq(profiles.role, 'admin'))
          )
        );

      for (const adm of adminRows) {
        await db.insert(notifications).values({
          profileId: adm.id,
          title: `EMERGENCY SOS ALERT from ${ctx.fullName}`,
          body: `${ctx.fullName} (${ctx.phone || ctx.email}) triggered SOS${
            locationLabel ? ` near ${locationLabel}` : ''
          }. Open Admin Console > Support & SOS immediately.`,
          category: 'safety',
          link: '/admin',
        });
      }

      const sosMailCfg = await getResolvedMailConfig();
      if (sosMailCfg.configured) {
        void sendTransactionalEmail({
          to: [OFFICIAL_ADMIN_EMAIL, OFFICIAL_INFO_EMAIL],
          replyTo: ctx.email || OFFICIAL_INFO_EMAIL,
          subject: `[URGENT SOS] RideMitra Emergency Alert by ${ctx.fullName}`,
          text: `Emergency SOS Alert\nUser: ${ctx.fullName}\nEmail: ${ctx.email}\nPhone: ${
            ctx.phone || 'N/A'
          }\nRide ID: ${rideId || 'N/A'}\nLocation: ${locationLabel || 'N/A'} (${
            lat ?? 'N/A'
          }, ${lng ?? 'N/A'})\nNotes: ${alert.notes}`,
          html: `<p><strong>URGENT RideMitra SOS Alert</strong></p><p>User: ${ctx.fullName} (${ctx.email}, ${
            ctx.phone || 'N/A'
          })</p><p>Ride ID: ${rideId || 'N/A'}</p><p>GPS: ${lat ?? 'N/A'}, ${lng ?? 'N/A'} ${
            locationLabel || ''
          }</p><p>Notes: ${alert.notes}</p>`,
        }).catch(() => {});
      }

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: alert.reporterRole,
        action: 'EMERGENCY_SOS_TRIGGERED',
        entityType: 'sos_alerts',
        entityId: alert.id,
        details: { rideId, bookingId, lat, lng, locationLabel },
      });

      res.status(201).json({ alert });
    } catch (err) {
      console.error('Trigger SOS error:', err);
      res.status(500).json({ error: 'Failed to trigger Emergency SOS alert.' });
    }
  });

  app.get('/api/safety/sos/my', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(sosAlerts)
        .where(eq(sosAlerts.triggeredByProfileId, req.authUser!.profileId))
        .orderBy(desc(sosAlerts.createdAt))
        .limit(20);
      res.json({ alerts: rows });
    } catch (err) {
      console.error('Load my SOS error:', err);
      res.status(500).json({ error: 'Failed to load SOS history' });
    }
  });

  app.post('/api/safety/report-user', requireAuth, rateLimit(10, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const { reportedProfileId, rideId, bookingId, reason, details } = req.body as {
        reportedProfileId?: string;
        rideId?: string;
        bookingId?: string;
        reason?: string;
        details?: string;
      };
      if (!reason || reason.trim().length < 3 || !details || details.trim().length < 5) {
        return res.status(400).json({ error: 'Reason and incident details are required.' });
      }
      const [ticket] = await db
        .insert(supportTickets)
        .values({
          profileId: ctx.profileId,
          rideId: rideId || null,
          bookingId: bookingId || null,
          reportedProfileId: reportedProfileId || null,
          category: 'suspicious_user',
          subject: `Safety Report: ${reason.trim().slice(0, 100)}`,
          description: details.trim().slice(0, 1000),
          priority: 'high',
          status: 'open',
        })
        .returning();

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: ctx.roles.join(','),
        action: 'SUSPICIOUS_USER_REPORTED',
        entityType: 'support_tickets',
        entityId: ticket.id,
        details: { reportedProfileId, rideId, bookingId },
      });

      res.status(201).json({ ticket });
    } catch (err) {
      console.error('Report suspicious user error:', err);
      res.status(500).json({ error: 'Failed to submit safety report.' });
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
      if (booking.bookingStatus !== 'completed') {
        return res.status(400).json({ error: 'You can rate and review a driver only after the trip is completed.' });
      }
      const [existingReview] = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.bookingId, bookingId))
        .limit(1);
      if (existingReview) {
        return res.status(409).json({ error: 'You have already submitted a review for this booking.' });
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
      const cleanCategory = (category || 'general').trim();
      const cleanSubject = subject.trim().slice(0, 140);
      const cleanDescription = description.trim().slice(0, 1500);
      const cleanPriority = priority || (cleanCategory === 'safety' ? 'high' : 'medium');

      const [ticket] = await db
        .insert(supportTickets)
        .values({
          profileId: ctx.profileId,
          category: cleanCategory,
          subject: cleanSubject,
          description: cleanDescription,
          priority: cleanPriority,
          rideId: rideId || null,
          bookingId: bookingId || null,
          reportedProfileId: reportedProfileId || null,
        })
        .returning();

      // Alert active admins in-app
      const adminRows = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          and(
            eq(profiles.accountStatus, 'active'),
            or(eq(profiles.role, 'super_admin'), eq(profiles.role, 'admin'))
          )
        );
      for (const adm of adminRows) {
        await db.insert(notifications).values({
          profileId: adm.id,
          title: `New Support Ticket (${cleanCategory})`,
          body: `${ctx.fullName} (${ctx.email}): ${cleanSubject}`,
          category: 'support',
          link: '/admin',
        });
      }

      const mailCfg = await getResolvedMailConfig();
      let emailAlertSent = false;
      let userConfirmationSent = false;
      if (mailCfg.configured) {
        const alertPayload = buildSupportTicketAlertEmail({
          ticketId: ticket.id,
          sourceLabel: 'Support Ticket',
          senderName: ctx.fullName || 'RideMitra User',
          senderEmail: ctx.email,
          category: ticket.category,
          priority: ticket.priority,
          subject: ticket.subject,
          description: ticket.description,
          rideId: ticket.rideId,
          bookingId: ticket.bookingId,
        });
        const alertRes = await sendTransactionalEmail({
          to: [OFFICIAL_INFO_EMAIL, OFFICIAL_ADMIN_EMAIL],
          replyTo: ctx.email || OFFICIAL_INFO_EMAIL,
          mailbox: 'info',
          ...alertPayload,
        }).catch(() => ({ ok: false }));
        emailAlertSent = Boolean(alertRes.ok);

        if (ctx.email && ctx.email.includes('@')) {
          const confirmPayload = buildSupportTicketConfirmationEmail({
            recipientName: ctx.fullName || 'RideMitra Member',
            ticketId: ticket.id,
            category: ticket.category,
            subject: ticket.subject,
            description: ticket.description,
          });
          const confRes = await sendTransactionalEmail({
            to: ctx.email,
            replyTo: OFFICIAL_INFO_EMAIL,
            mailbox: 'info',
            ...confirmPayload,
          }).catch(() => ({ ok: false }));
          userConfirmationSent = Boolean(confRes.ok);
        }
      }

      await writeAuditLog({
        actorProfileId: ctx.profileId,
        actorEmail: ctx.email,
        actorRole: ctx.roles.join(','),
        action: 'SUPPORT_TICKET_CREATED',
        entityType: 'support_tickets',
        entityId: ticket.id,
        details: {
          category: ticket.category,
          priority: ticket.priority,
          emailAlertSent,
          userConfirmationSent,
        },
      });

      res.status(201).json({
        ticket,
        emailNotification: {
          routedTo: [OFFICIAL_INFO_EMAIL, OFFICIAL_ADMIN_EMAIL],
          emailAlertSent,
          userConfirmationSent,
          mailConfigured: mailCfg.configured,
        },
      });
    } catch (err) {
      console.error('Create ticket failed:', err);
      res.status(500).json({ error: 'Failed to submit support ticket' });
    }
  });

  app.post('/api/contact', optionalAuth, rateLimit(8, 60000), async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser || null;
      const { name, email, category, subject, message } = req.body as Record<string, string>;
      const cleanName = (name || ctx?.fullName || '').trim().slice(0, 120);
      const cleanEmail = (email || ctx?.email || '').trim().toLowerCase().slice(0, 160);
      const cleanCategory = (category || 'technical').trim().slice(0, 40);
      const cleanSubject = (subject || `Support Inquiry from ${cleanName || 'Website Visitor'}`)
        .trim()
        .slice(0, 140);
      const cleanMessage = (message || '').trim().slice(0, 2000);

      if (!cleanName || !cleanEmail || !cleanEmail.includes('@') || !cleanMessage) {
        return res.status(400).json({ error: 'Name, valid email address, and message are required.' });
      }

      let createdTicketId = `INQ-${Date.now().toString(36).toUpperCase()}`;
      let savedTicket: typeof supportTickets.$inferSelect | null = null;

      if (ctx) {
        const [ticket] = await db
          .insert(supportTickets)
          .values({
            profileId: ctx.profileId,
            category: cleanCategory,
            subject: cleanSubject,
            description: `${cleanMessage}\n\n[Contact Email: ${cleanEmail}]`,
            priority: cleanCategory === 'safety' ? 'high' : 'medium',
          })
          .returning();
        savedTicket = ticket;
        createdTicketId = ticket.id;
      }

      const mailCfg = await getResolvedMailConfig();
      let emailDelivered = false;
      let userCopySent = false;

      if (mailCfg.configured) {
        const alertPayload = buildSupportTicketAlertEmail({
          ticketId: createdTicketId,
          sourceLabel: 'Contact Us / Technical Inquiry',
          senderName: cleanName,
          senderEmail: cleanEmail,
          category: cleanCategory,
          priority: cleanCategory === 'safety' ? 'high' : 'medium',
          subject: cleanSubject,
          description: cleanMessage,
        });
        const sentAlert = await sendTransactionalEmail({
          to: [OFFICIAL_INFO_EMAIL, OFFICIAL_ADMIN_EMAIL],
          replyTo: cleanEmail,
          mailbox: 'info',
          ...alertPayload,
        }).catch(() => ({ ok: false }));
        emailDelivered = Boolean(sentAlert.ok);

        const confirmPayload = buildSupportTicketConfirmationEmail({
          recipientName: cleanName,
          ticketId: createdTicketId,
          category: cleanCategory,
          subject: cleanSubject,
          description: cleanMessage,
        });
        const sentCopy = await sendTransactionalEmail({
          to: cleanEmail,
          replyTo: OFFICIAL_INFO_EMAIL,
          mailbox: 'info',
          ...confirmPayload,
        }).catch(() => ({ ok: false }));
        userCopySent = Boolean(sentCopy.ok);
      }

      await writeAuditLog({
        actorProfileId: ctx?.profileId || null,
        actorEmail: cleanEmail,
        actorRole: ctx ? ctx.roles.join(',') : 'guest',
        action: 'CONTACT_INQUIRY_SUBMITTED',
        entityType: 'support_tickets',
        entityId: createdTicketId,
        details: { category: cleanCategory, emailDelivered, userCopySent, routedTo: [OFFICIAL_INFO_EMAIL, OFFICIAL_ADMIN_EMAIL] },
      });

      res.status(201).json({
        ok: true,
        referenceId: createdTicketId,
        ticket: savedTicket,
        emailDelivered,
        userCopySent,
        mailConfigured: mailCfg.configured,
        supportEmails: [OFFICIAL_INFO_EMAIL, OFFICIAL_ADMIN_EMAIL],
      });
    } catch (err) {
      console.error('Contact submission failed:', err);
      res.status(500).json({ error: 'Failed to submit contact inquiry.' });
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

      const [activeSosRows, pendingRefundRows, pendingDocRows] = await Promise.all([
        db.select().from(sosAlerts).where(inArray(sosAlerts.status, ['active', 'acknowledged'])),
        db.select().from(refunds).where(eq(refunds.status, 'pending')),
        db.select().from(vehicleDocuments).where(eq(vehicleDocuments.verificationStatus, 'pending')),
      ]);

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
          activeSosCount: activeSosRows.length,
          pendingRefundsCount: pendingRefundRows.length,
          pendingDocsCount: pendingDocRows.length,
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

      invalidatePublicConfigCache();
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
            ['cashfree_paid', 'cash_collected', 'upi_paid'].includes(b.booking.paymentStatus)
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

  app.get('/api/admin/users', ...requireAdminSession, async (req: AuthRequest, res) => {
    try {
      const canView =
        adminHasPermission(req.adminUser, 'users') ||
        adminHasPermission(req.adminUser, 'drivers') ||
        adminHasPermission(req.adminUser, 'passengers') ||
        adminHasPermission(req.adminUser, 'team_roles');
      if (!canView) {
        return res.status(403).json({ error: 'Access denied. Users directory permission required.' });
      }
      const allProfiles = await db.select().from(profiles).orderBy(desc(profiles.createdAt));
      const allRoles = await db.select().from(userRoles);
      const allTeamRoles = await db.select().from(teamRoles);
      const allDrivers = await db.select().from(driverProfiles);
      const allPassengers = await db.select().from(passengerProfiles);
      const allVehicles = await db.select().from(vehicles);
      const allDocs = await db.select().from(vehicleDocuments);

      const rolesMap = new Map<string, string[]>();
      for (const r of allRoles) {
        rolesMap.set(r.profileId, [...(rolesMap.get(r.profileId) || []), r.role]);
      }
      const teamRoleMap = new Map(allTeamRoles.map((tr) => [tr.id, tr]));
      const drvMap = new Map(allDrivers.map((d) => [d.profileId, d]));
      const paxMap = new Map(allPassengers.map((p) => [p.profileId, p]));

      const users = allProfiles.map((p) => {
        const drv = drvMap.get(p.id) || null;
        const pax = paxMap.get(p.id) || null;
        const drvVehicles = drv ? allVehicles.filter((v) => v.driverProfileId === drv.id) : [];
        const vehDocs = drvVehicles.flatMap((v) => allDocs.filter((d) => d.vehicleId === v.id));
        const teamRole = p.teamRoleId ? teamRoleMap.get(p.teamRoleId) || null : null;
        return {
          ...sanitizePublicProfile(p),
          role: p.role,
          teamRoleId: p.teamRoleId,
          teamRoleName: teamRole?.name || null,
          accountStatus: p.accountStatus,
          roles: rolesMap.get(p.id) || ['passenger'],
          driverProfile: drv,
          passengerProfile: pax,
          vehicles: drvVehicles,
          documents: vehDocs,
        };
      });

      res.json({ users, teamRoles: allTeamRoles });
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
          ...sanitizePublicProfile(user),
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
        if (isConfiguredAdminEmail(target.email)) {
          throw new Error('CANNOT_DELETE_OWNER');
        }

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
      if (msg === 'CANNOT_DELETE_OWNER') {
        return res.status(403).json({ error: 'Primary platform owner account cannot be deleted.' });
      }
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

  app.get('/api/admin/verifications', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const docs = await db
        .select({
          doc: vehicleDocuments,
          vehicle: vehicles,
          driverProfile: driverProfiles,
          driverUser: {
            id: profiles.id,
            fullName: profiles.fullName,
            email: profiles.email,
            phone: profiles.phone,
            city: profiles.city,
          },
        })
        .from(vehicleDocuments)
        .innerJoin(vehicles, eq(vehicleDocuments.vehicleId, vehicles.id))
        .innerJoin(driverProfiles, eq(vehicles.driverProfileId, driverProfiles.id))
        .innerJoin(profiles, eq(driverProfiles.profileId, profiles.id))
        .orderBy(desc(vehicleDocuments.createdAt));

      res.json({
        documents: docs.map((r) => ({
          ...r.doc,
          vehicleModel: r.vehicle.makeModel,
          registrationNumber: r.vehicle.registrationNumber,
          vehicleVerificationStatus: r.vehicle.verificationStatus,
          vehiclePhotoUrl: r.vehicle.photoUrl,
          driverProfileId: r.driverProfile.id,
          licenseStatus: r.driverProfile.licenseStatus,
          driverName: r.driverUser.fullName,
          driverEmail: r.driverUser.email,
          driverPhone: r.driverUser.phone,
          driverCity: r.driverUser.city,
        })),
      });
    } catch (err) {
      console.error('Admin load verifications failed:', err);
      res.status(500).json({ error: 'Failed to load verification requests' });
    }
  });

  app.patch('/api/admin/vehicle-documents/:id/verify', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const docId = req.params.id;
      const { status } = req.body as { status?: 'verified' | 'rejected' | 'pending' };
      if (!status || !['verified', 'rejected', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'Invalid verification status.' });
      }

      const [updatedDoc] = await db
        .update(vehicleDocuments)
        .set({
          verificationStatus: status,
          reviewedBy: req.authUser!.profileId,
          reviewedAt: new Date(),
        })
        .where(eq(vehicleDocuments.id, docId))
        .returning();

      if (!updatedDoc) return res.status(404).json({ error: 'Document not found.' });

      const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, updatedDoc.vehicleId));
      if (veh) {
        if (updatedDoc.docType === 'rc_book') {
          await db
            .update(vehicles)
            .set({ verificationStatus: status, updatedAt: new Date() })
            .where(eq(vehicles.id, veh.id));
        }
        if (updatedDoc.docType === 'driving_license') {
          await db
            .update(driverProfiles)
            .set({ licenseStatus: status, updatedAt: new Date() })
            .where(eq(driverProfiles.id, veh.driverProfileId));
        }
        const [drv] = await db
          .select()
          .from(driverProfiles)
          .where(eq(driverProfiles.id, veh.driverProfileId));
        if (drv) {
          await db.insert(notifications).values({
            profileId: drv.profileId,
            title: `Document Verification: ${updatedDoc.docType.replace('_', ' ').toUpperCase()}`,
            body: `Your ${updatedDoc.docType.replace('_', ' ')} (${updatedDoc.docNumber}) status is now ${status}.`,
            category: 'safety',
            link: '/driver',
          });
        }
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: req.adminUser?.role || 'super_admin',
        action: `DOCUMENT_VERIFICATION_${status.toUpperCase()}`,
        entityType: 'vehicle_documents',
        entityId: docId,
        details: { docType: updatedDoc.docType, status },
      });

      res.json({ document: updatedDoc });
    } catch (err) {
      console.error('Verify vehicle document failed:', err);
      res.status(500).json({ error: 'Failed to update document verification' });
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

        const adminPayoutIdsToRelease: string[] = [];
        if (body.status === 'completed' && currentRide.status !== 'completed') {
          const rideBookings = await tx.select().from(bookings).where(eq(bookings.rideId, rideId));
          const rule = await resolveRuleForRide(saved, tx);
          const [drvRow] = await tx
            .select()
            .from(driverProfiles)
            .where(eq(driverProfiles.id, saved.driverProfileId));
          const eodDueAt = getEndOfIstDayDate(new Date());

          for (const b of rideBookings) {
            if (b.bookingStatus === 'cancelled' || b.bookingStatus === 'rejected' || b.bookingStatus === 'requested') continue;
            const calc = calculateTripCommission(b.subtotalPaise, rule);
            const [existingPay] = await tx.select().from(payments).where(eq(payments.bookingId, b.id));
            const isPaid = b.paymentStatus === 'cashfree_paid' || existingPay?.status === 'cashfree_paid';

            await tx
              .update(bookings)
              .set({
                bookingStatus: 'completed',
                paymentMethod: 'cashfree',
                paymentStatus: isPaid ? 'cashfree_paid' : 'pending_trip_start',
                adminCommissionPaise: calc.adminCommissionPaise,
                driverNetPaise: calc.driverNetPaise,
                updatedAt: new Date(),
              })
              .where(eq(bookings.id, b.id));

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
                paymentMethod: 'cashfree',
                paymentReference: existingPay?.utrReference || existingPay?.paymentRef || '',
                status: 'pending',
                isDemo: b.isDemo,
              })
              .onConflictDoNothing();

            const [createdPayout] = await tx
              .insert(driverPayouts)
              .values({
                driverProfileId: saved.driverProfileId,
                bookingId: b.id,
                rideId: saved.id,
                grossPaise: calc.commissionableAmountPaise,
                commissionDeductedPaise: calc.adminCommissionPaise,
                netPayoutPaise: calc.driverNetPaise,
                payoutStatus: isPaid ? 'ready_for_release' : 'awaiting_rider_payment',
                payoutDueAt: eodDueAt,
                payoutMethod: drvRow?.bankAccountNumber?.trim()
                  ? 'bank_transfer'
                  : drvRow?.upiId?.trim()
                  ? 'upi'
                  : 'bank_transfer',
                beneficiaryName: drvRow?.bankAccountHolderName || '',
                bankAccountMasked: drvRow?.bankAccountNumber
                  ? maskCredential(drvRow.bankAccountNumber, 2, 4)
                  : drvRow?.upiId || '',
                bankIfscCode: drvRow?.bankIfscCode || (drvRow?.upiId ? 'UPI' : ''),
                upiOrBankRef: existingPay?.utrReference || existingPay?.paymentRef || '',
                failureReason: isPaid ? '' : 'Waiting for rider to complete online payment.',
                isDemo: b.isDemo,
              })
              .onConflictDoNothing()
              .returning();
            if (createdPayout && isPaid) {
              adminPayoutIdsToRelease.push(createdPayout.id);
            }
          }

          if (drvRow) {
            await tx
              .update(driverProfiles)
              .set({ totalTrips: drvRow.totalTrips + 1, updatedAt: new Date() })
              .where(eq(driverProfiles.id, drvRow.id));
            wallet = await recalculateDriverCommissionWallet(tx, drvRow.id);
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

        return { ride: saved, wallet, adminPayoutIdsToRelease };
      });

      for (const pid of result.adminPayoutIdsToRelease || []) {
        await releaseDriverBankPayout(pid, {
          actorEmail: req.authUser!.email,
          actorProfileId: req.authUser!.profileId,
        });
      }

      const nextStatus = result.ride.status;
      void sendRideLifecycleUpdates({
        rideId,
        updateTitle:
          nextStatus === 'completed'
            ? 'Trip Completed by Admin'
            : nextStatus === 'cancelled'
            ? 'Trip Cancelled by Admin'
            : nextStatus === 'active'
            ? 'Trip Started — Live On Road'
            : 'Trip Schedule / Details Updated by Admin',
        riderTitle:
          nextStatus === 'completed'
            ? 'Trip Completed — Thank You for Riding with RideMitra'
            : nextStatus === 'cancelled'
            ? 'Ride Cancelled by Admin Support'
            : 'Trip Details Updated by RideMitra Support',
        extraNote: 'Trip details or status were updated by RideMitra Administrator.',
        includeBookingStatuses:
          nextStatus === 'cancelled' ? ['cancelled'] : ['requested', 'confirmed', 'completed'],
      });

      res.json({ ride: result.ride, wallet: result.wallet });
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
        paymentMethod?: 'cashfree' | 'cash' | 'upi';
        bookingStatus?: 'requested' | 'accepted' | 'confirmed' | 'completed' | 'rejected' | 'cancelled';
        paymentStatus?:
          | 'pending_trip_start'
          | 'cashfree_pending'
          | 'cashfree_paid'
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
          body.paymentMethod === 'cashfree' ||
          body.paymentMethod === 'upi' ||
          body.paymentMethod === 'cash'
            ? body.paymentMethod
            : existing.paymentMethod || 'cashfree';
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
            'pending_trip_start',
            'cashfree_pending',
            'cashfree_paid',
            'cash_pending',
            'cash_collected',
            'upi_pending',
            'upi_paid',
            'refunded',
            'failed',
          ].includes(body.paymentStatus)
        ) {
          nextPayStatus = body.paymentStatus;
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
            status: ['pending_trip_start', 'cashfree_pending'].includes(nextPayStatus)
              ? 'pending'
              : nextPayStatus,
            collectedByDriver: false,
            verifiedServerSide: nextPayStatus === 'cashfree_paid',
            updatedAt: new Date(),
          })
          .where(eq(payments.bookingId, bookingId));

        if (nextStatus === 'completed') {
          const isPaid = ['cashfree_paid', 'cash_collected', 'upi_paid'].includes(nextPayStatus);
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
              payoutStatus: isPaid ? 'ready_for_release' : 'awaiting_rider_payment',
              payoutDueAt: getEndOfIstDayDate(new Date()),
              payoutMethod: 'bank_transfer',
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

      invalidatePublicConfigCache();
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

      invalidatePublicConfigCache();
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
      invalidatePublicConfigCache();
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

      invalidatePublicConfigCache();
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
          driverUpiId: driverProfiles.upiId,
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
          driverUpiId: p.driverUpiId || '',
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

  app.patch('/api/admin/driver-payouts/:id/reference', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const payoutId = req.params.id;
      const body = (req.body || {}) as {
        upiOrBankRef?: string;
        payoutMethod?: 'bank_transfer' | 'upi';
      };
      const cleanRef = String(body.upiOrBankRef || '').trim().slice(0, 80);
      if (cleanRef.length < 3) {
        return res.status(400).json({ error: 'Please enter a valid Bank NEFT UTR or UPI Transaction Reference (min 3 characters).' });
      }

      const [existing] = await db
        .select()
        .from(driverPayouts)
        .where(eq(driverPayouts.id, payoutId))
        .limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Driver payout record not found.' });
      }

      const now = new Date();
      const nextMethod =
        body.payoutMethod === 'upi' || body.payoutMethod === 'bank_transfer'
          ? body.payoutMethod
          : existing.payoutMethod === 'upi'
          ? 'upi'
          : 'bank_transfer';
      const nextTransferMode = nextMethod === 'upi' ? 'upi' : 'neft';

      const [updated] = await db
        .update(driverPayouts)
        .set({
          upiOrBankRef: cleanRef,
          payoutMethod: nextMethod,
          transferMode: nextTransferMode,
          payoutStatus: 'released',
          gatewayTransferStatus: 'PG_DIRECT_UTR_RECORDED',
          failureReason: '',
          settledAt: existing.settledAt || now,
          updatedAt: now,
        })
        .where(eq(driverPayouts.id, payoutId))
        .returning();

      await db
        .update(tripCommissions)
        .set({
          paymentReference: cleanRef,
          status: 'paid',
          updatedAt: now,
        })
        .where(eq(tripCommissions.bookingId, existing.bookingId));

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'DRIVER_PAYOUT_UTR_UPDATED',
        entityType: 'driver_payouts',
        entityId: payoutId,
        details: {
          upiOrBankRef: cleanRef,
          payoutMethod: nextMethod,
          netPayoutPaise: existing.netPayoutPaise,
        },
      });

      res.json({ ok: true, payout: updated });
    } catch (err) {
      console.error('Update driver payout reference failed:', err);
      res.status(500).json({ error: 'Failed to save driver payout UTR reference' });
    }
  });

  app.get('/api/admin/cashfree-settlements', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const payoutMeta = await getCashfreePayoutPublicMeta();
      const recentPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.isDemo, false))
        .orderBy(desc(payments.createdAt))
        .limit(20);

      const cfPayments = recentPayments.filter((p) => {
        const ref = String(p.paymentRef || '');
        const raw = (p.rawPayload || {}) as Record<string, unknown>;
        const rawOrder = String(raw.order_id || raw.orderId || '');
        return p.paymentMethod === 'cashfree' || ref.startsWith('RM_CF_') || rawOrder.startsWith('RM_CF_');
      });

      const settlements = await Promise.all(
        cfPayments.slice(0, 12).map(async (p) => {
          const raw = (p.rawPayload || {}) as Record<string, unknown>;
          const orderId = String(raw.order_id || raw.orderId || p.paymentRef || '').trim();
          const live = await fetchCashfreePgOrderSettlement(orderId);
          return {
            ...live,
            paymentId: p.id,
            bookingId: p.bookingId,
            orderId,
            amountPaise: p.amountPaise,
            paymentStatus: p.status,
            createdAt: p.createdAt.toISOString(),
          };
        })
      );

      res.json({
        ok: true,
        payoutsMode: payoutMeta.payoutsMode,
        settlements,
      });
    } catch (err) {
      console.error('Admin Cashfree settlements lookup failed:', err);
      res.status(500).json({ error: 'Failed to fetch Cashfree PG settlements' });
    }
  });

  app.post('/api/admin/driver-payouts/:id/release', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const payoutId = req.params.id;
      const body = (req.body || {}) as { retryLiveGateway?: boolean };
      const result = await releaseDriverBankPayout(payoutId, {
        immediateSweep: true,
        retryLiveGateway: Boolean(body.retryLiveGateway),
        actorEmail: req.authUser!.email,
        actorProfileId: req.authUser!.profileId,
      });
      if (result.status === 'not_found') {
        return res.status(404).json({ error: 'Driver payout record not found.' });
      }
      if (result.status === 'gateway_error' || result.status === 'payout_gateway_not_configured' || result.status === 'bank_details_required') {
        return res.status(400).json({ error: result.reason || 'Live Cashfree Payouts transfer failed.', ...result });
      }
      res.json(result);
    } catch (err) {
      console.error('Admin release driver payout failed:', err);
      res.status(500).json({ error: 'Failed to release driver payout' });
    }
  });

  app.post('/api/admin/driver-payouts/run-eod', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const summary = await processEndOfDayDriverPayouts({
        forceAllReady: true,
        includeUnsentLivePayouts: true,
        actorEmail: req.authUser!.email,
        actorProfileId: req.authUser!.profileId,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      console.error('Admin EOD driver payout sweep failed:', err);
      res.status(500).json({ error: 'Failed to run End-of-Day driver payout settlement' });
    }
  });

  const buildAdminCommissionPayoutSnapshot = async (txOrDb: typeof db | DbTransaction = db) => {
    const commRows = await txOrDb
      .select()
      .from(tripCommissions)
      .where(eq(tripCommissions.isDemo, false));

    const totalCommissionEarnedPaise = commRows
      .filter((c) => c.status !== 'reversed')
      .reduce((sum, c) => sum + (c.adminCommissionPaise || 0), 0);

    const collectedCommissionPaise = commRows
      .filter((c) => c.status === 'paid')
      .reduce((sum, c) => sum + (c.adminCommissionPaise || 0), 0);

    const payoutRows = await txOrDb
      .select()
      .from(adminCommissionPayouts)
      .orderBy(desc(adminCommissionPayouts.settledAt));

    const totalTransferredPaise = payoutRows
      .filter((p) => p.status === 'released')
      .reduce((sum, p) => sum + (p.amountPaise || 0), 0);

    const availableToTransferPaise = Math.max(0, totalCommissionEarnedPaise - totalTransferredPaise);

    return {
      summary: {
        totalCommissionEarnedPaise,
        collectedCommissionPaise,
        totalTransferredPaise,
        availableToTransferPaise,
        totalTransfersCount: payoutRows.length,
      },
      payouts: payoutRows.map((p) => ({
        id: p.id,
        transferMethod: p.transferMethod,
        amountPaise: p.amountPaise,
        beneficiaryName: p.beneficiaryName,
        bankName: p.bankName,
        bankAccountMasked: p.bankAccountMasked,
        bankIfsc: p.bankIfsc,
        upiId: p.upiId,
        transferReference: p.transferReference,
        gatewayProvider: p.gatewayProvider,
        gatewayTransferId: p.gatewayTransferId,
        gatewayTransferStatus: p.gatewayTransferStatus,
        status: p.status,
        notes: p.notes,
        initiatedByEmail: p.initiatedByEmail,
        settledAt: p.settledAt.toISOString(),
        createdAt: p.createdAt.toISOString(),
      })),
    };
  };

  const lookupServerOutboundIp = async (): Promise<string> => {
    try {
      const ipRes = await fetch('https://api.ipify.org?format=json', {
        signal: AbortSignal.timeout(2000),
      });
      if (ipRes.ok) {
        const ipJson = (await ipRes.json().catch(() => ({}))) as { ip?: string };
        return String(ipJson.ip || '').trim();
      }
    } catch {
      // Non-fatal
    }
    return '';
  };

  app.get('/api/admin/payout-gateway-config', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const [meta, serverOutboundIp] = await Promise.all([
        getCashfreePayoutPublicMeta(),
        lookupServerOutboundIp(),
      ]);
      res.json({ config: { ...meta, serverOutboundIp } });
    } catch (err) {
      console.error('Admin payout gateway config read error:', err);
      res.status(500).json({ error: 'Failed to load Cashfree configuration' });
    }
  });

  app.put('/api/admin/payout-gateway-config', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { clientId, secretKey, environment, isActive } = req.body as {
        clientId?: string;
        secretKey?: string;
        environment?: 'production' | 'sandbox';
        isActive?: boolean;
      };
      const existing = await getCashfreePayoutCredentials();
      const pgExisting = await getCashfreeCredentials();
      const nextClientId = isBlankOrMaskedCredential(clientId) ? existing.clientId || pgExisting.appId : String(clientId).trim();
      const nextSecret = isBlankOrMaskedCredential(secretKey) ? existing.secretKey || pgExisting.secretKey : String(secretKey).trim();
      const nextEnv =
        environment === 'sandbox' || environment === 'production'
          ? environment
          : existing.configured
          ? existing.environment
          : pgExisting.environment;
      const nextActive = typeof isActive === 'boolean' ? isActive : existing.isActive;

      if (!nextClientId || !nextSecret) {
        return res.status(400).json({
          error: 'Cashfree App ID / Client ID and Secret Key are required.',
        });
      }

      const verification = await verifyCashfreePayoutCredentials({
        clientId: nextClientId,
        secretKey: nextSecret,
        environment: nextEnv,
      });

      if (!verification.ok) {
        return res.status(400).json({
          error: verification.message,
          code: verification.errorCode,
          matchesPgKeys: verification.matchesPgKeys,
        });
      }

      if (verification.mode === 'pg_direct') {
        await db.delete(paymentGatewayConfigs).where(eq(paymentGatewayConfigs.provider, 'cashfree_payouts'));
        await upsertPaymentGatewayConfig({
          provider: 'cashfree',
          displayName: pgExisting.displayName || 'Online Payment',
          environment: nextEnv,
          appId: nextClientId,
          secretKey: nextSecret,
          apiVersion: pgExisting.apiVersion || '2025-01-01',
          isActive: nextActive,
        });
      } else {
        await upsertPaymentGatewayConfig({
          provider: 'cashfree_payouts',
          displayName: 'Cashfree Payouts',
          environment: nextEnv,
          appId: nextClientId,
          secretKey: nextSecret,
          apiVersion: '2024-01-01',
          isActive: nextActive,
        });
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'PAYOUT_GATEWAY_CONFIG_UPDATED',
        entityType: 'payment_gateway_configs',
        entityId: verification.mode === 'pg_direct' ? 'cashfree' : 'cashfree_payouts',
        details: {
          mode: verification.mode,
          environment: nextEnv,
          clientIdMasked: maskCredential(nextClientId, 6, 4),
          isActive: nextActive,
          ipWhitelisted: verification.ipWhitelisted,
        },
      });

      const [meta, serverOutboundIp] = await Promise.all([
        getCashfreePayoutPublicMeta(),
        lookupServerOutboundIp(),
      ]);
      invalidatePublicConfigCache();
      res.json({ ok: true, config: { ...meta, serverOutboundIp }, verification });
    } catch (err) {
      console.error('Admin payout gateway config update error:', err);
      res.status(500).json({ error: 'Failed to save Cashfree credentials' });
    }
  });

  app.post('/api/admin/payout-gateway-config/test', requireAuth, requireRole('super_admin'), async (req, res) => {
    try {
      const body = (req.body || {}) as {
        clientId?: string;
        secretKey?: string;
        environment?: 'production' | 'sandbox';
      };
      const candidate =
        body.clientId || body.secretKey || body.environment
          ? {
              clientId: isBlankOrMaskedCredential(body.clientId) ? undefined : body.clientId!.trim(),
              secretKey: isBlankOrMaskedCredential(body.secretKey) ? undefined : body.secretKey!.trim(),
              environment: body.environment,
            }
          : undefined;
      const verification = await verifyCashfreePayoutCredentials(candidate);
      const [meta, serverOutboundIp] = await Promise.all([
        getCashfreePayoutPublicMeta(),
        lookupServerOutboundIp(),
      ]);
      if (!verification.ok) {
        return res.status(400).json({
          ok: false,
          error: verification.message,
          verification,
          config: { ...meta, serverOutboundIp },
        });
      }
      res.json({
        ok: true,
        message: verification.message,
        verification,
        config: { ...meta, serverOutboundIp },
      });
    } catch (err) {
      console.error('Admin payout gateway config test error:', err);
      res.status(500).json({ error: 'Failed to test Cashfree connection' });
    }
  });

  app.delete('/api/admin/payout-gateway-config', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      await db.delete(paymentGatewayConfigs).where(eq(paymentGatewayConfigs.provider, 'cashfree_payouts'));
      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'PAYOUT_GATEWAY_CONFIG_CLEARED',
        entityType: 'payment_gateway_configs',
        entityId: 'cashfree_payouts',
        details: {},
      });
      const meta = await getCashfreePayoutPublicMeta();
      invalidatePublicConfigCache();
      res.json({ ok: true, config: meta });
    } catch (err) {
      console.error('Admin payout gateway config clear error:', err);
      res.status(500).json({ error: 'Failed to clear Cashfree Payouts configuration' });
    }
  });

  app.get('/api/admin/commission-payouts', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const settings = await getOrInitPlatformPaymentSettings();
      const snapshot = await buildAdminCommissionPayoutSnapshot(db);
      const payoutGateway = await getCashfreePayoutPublicMeta();
      res.json({
        ...snapshot,
        payoutGateway,
        defaultDestination: {
          beneficiaryName: settings.accountHolderName || '',
          bankName: settings.bankName || '',
          bankAccountNumber: settings.bankAccountNumber || '',
          bankAccountMasked: settings.bankAccountNumber
            ? maskCredential(settings.bankAccountNumber, 2, 4)
            : '',
          bankIfsc: settings.bankIfsc || '',
          upiId: settings.upiId || '',
        },
      });
    } catch (err) {
      console.error('Admin commission payouts fetch error:', err);
      res.status(500).json({ error: 'Failed to load admin commission payouts' });
    }
  });

  app.post('/api/admin/commission-payouts/send', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as {
        transferMethod?: string;
        amountInr?: number | string;
        amountPaise?: number;
        beneficiaryName?: string;
        bankName?: string;
        bankAccountNumber?: string;
        bankIfsc?: string;
        upiId?: string;
        notes?: string;
        saveAsDefault?: boolean;
        requireLiveGateway?: boolean;
      };

      const transferMethod = String(body.transferMethod || '').trim().toLowerCase();
      if (transferMethod !== 'neft' && transferMethod !== 'upi') {
        return res.status(400).json({ error: 'Transfer method must be either NEFT or UPI.' });
      }

      const parsedAmountPaise =
        typeof body.amountPaise === 'number' && Number.isFinite(body.amountPaise)
          ? Math.round(body.amountPaise)
          : Math.round(Number(body.amountInr || 0) * 100);

      if (!Number.isFinite(parsedAmountPaise) || parsedAmountPaise < 100) {
        return res.status(400).json({ error: 'Please enter an amount of at least ₹1.00.' });
      }

      const beneficiaryName = String(body.beneficiaryName || '').trim().slice(0, 120);
      if (beneficiaryName.length < 2) {
        return res.status(400).json({ error: 'Beneficiary / account holder name is required.' });
      }

      const cleanBankName = String(body.bankName || '').trim().slice(0, 120);
      const cleanAccountNumber = String(body.bankAccountNumber || '').replace(/\s+/g, '');
      const cleanIfsc = String(body.bankIfsc || '').trim().toUpperCase();
      const cleanUpi = String(body.upiId || '').trim().slice(0, 120);
      const cleanNotes = String(body.notes || '').trim().slice(0, 240);

      if (transferMethod === 'neft') {
        if (cleanBankName.length < 2) {
          return res.status(400).json({ error: 'Bank name is required for NEFT transfer.' });
        }
        if (!/^\d{8,20}$/.test(cleanAccountNumber)) {
          return res.status(400).json({ error: 'Enter a valid bank account number (8 to 20 digits) for NEFT.' });
        }
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
          return res.status(400).json({ error: 'Enter a valid 11-character bank IFSC code (e.g., HDFC0000512).' });
        }
      } else {
        if (!/^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$/.test(cleanUpi)) {
          return res.status(400).json({ error: 'Please enter a valid UPI ID (e.g., admin@okhdfcbank).' });
        }
      }

      const preSnapshot = await buildAdminCommissionPayoutSnapshot(db);
      if (preSnapshot.summary.availableToTransferPaise <= 0) {
        return res.status(400).json({ error: 'No available commission balance left to transfer right now.' });
      }
      if (parsedAmountPaise > preSnapshot.summary.availableToTransferPaise) {
        return res.status(400).json({
          error: `Transfer amount exceeds available commission balance (₹${(
            preSnapshot.summary.availableToTransferPaise / 100
          ).toFixed(2)}).`,
        });
      }

      const payoutMeta = await getCashfreePayoutPublicMeta();
      if (body.requireLiveGateway && payoutMeta.payoutsMode === 'none') {
        return res.status(400).json({
          error:
            payoutMeta.statusHint ||
            'Cashfree credentials are not configured. Save your Cashfree App ID & Secret Key under Platform UPI & Gateway settings first.',
        });
      }

      const transferAttemptId = `RM_ADM_${transferMethod.toUpperCase()}_${Date.now().toString(36).toUpperCase()}_${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      let gatewayProvider: 'cashfree_payouts' | 'ledger' = 'ledger';
      let gatewayTransferId = '';
      let gatewayTransferStatus = 'LEDGER_RECORDED';
      const customRef = String((body as { manualReference?: string }).manualReference || '')
        .trim()
        .slice(0, 64);
      let finalTransferReference =
        customRef ||
        `RM-ADM-${transferMethod.toUpperCase()}-${Date.now()
          .toString(36)
          .toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      if (payoutMeta.configured) {
        const cfRes = await sendCashfreePayoutTransfer({
          transferId: transferAttemptId,
          amountPaise: parsedAmountPaise,
          transferMode: transferMethod as 'neft' | 'upi',
          beneficiarySeed: `admin_${req.authUser!.profileId}`,
          beneficiaryName,
          beneficiaryEmail: req.authUser!.email,
          bankAccountNumber: transferMethod === 'neft' ? cleanAccountNumber : undefined,
          bankIfsc: transferMethod === 'neft' ? cleanIfsc : undefined,
          vpa: transferMethod === 'upi' ? cleanUpi : undefined,
          remarks: cleanNotes || 'RideMitra Admin Commission Payout',
        });

        if (!cfRes.ok) {
          return res.status(400).json({
            error: cfRes.errorMessage || 'Cashfree Payouts rejected admin commission transfer.',
            gatewayErrorCode: cfRes.errorCode,
          });
        }

        gatewayProvider = 'cashfree_payouts';
        gatewayTransferId = cfRes.cfTransferId;
        gatewayTransferStatus = cfRes.status;
        finalTransferReference = cfRes.utr || cfRes.transferId || finalTransferReference;
      }

      const txResult = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM platform_payment_settings LIMIT 1 FOR UPDATE`);
        const currentSnapshot = await buildAdminCommissionPayoutSnapshot(tx);

        if (currentSnapshot.summary.availableToTransferPaise <= 0) {
          throw new Error('NO_AVAILABLE_COMMISSION');
        }
        if (parsedAmountPaise > currentSnapshot.summary.availableToTransferPaise) {
          throw new Error(`EXCEEDS_AVAILABLE:${currentSnapshot.summary.availableToTransferPaise}`);
        }

        const now = new Date();
        const maskedAccount =
          transferMethod === 'neft' ? maskCredential(cleanAccountNumber, 2, 4) : cleanUpi;

        const [created] = await tx
          .insert(adminCommissionPayouts)
          .values({
            transferMethod,
            amountPaise: parsedAmountPaise,
            beneficiaryName,
            bankName: transferMethod === 'neft' ? cleanBankName : '',
            bankAccountNumber: transferMethod === 'neft' ? cleanAccountNumber : '',
            bankAccountMasked: maskedAccount,
            bankIfsc: transferMethod === 'neft' ? cleanIfsc : 'UPI',
            upiId: transferMethod === 'upi' ? cleanUpi : '',
            transferReference: finalTransferReference,
            gatewayProvider,
            gatewayTransferId,
            gatewayTransferStatus,
            status: 'released', // Immediately released — zero pending or in_progress
            notes: cleanNotes,
            initiatedByProfileId: req.authUser!.profileId,
            initiatedByEmail: req.authUser!.email,
            settledAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (body.saveAsDefault) {
          const [ps] = await tx.select().from(platformPaymentSettings).limit(1);
          if (ps) {
            await tx
              .update(platformPaymentSettings)
              .set({
                accountHolderName: beneficiaryName,
                ...(transferMethod === 'neft'
                  ? {
                      bankName: cleanBankName,
                      bankAccountNumber: cleanAccountNumber,
                      bankIfsc: cleanIfsc,
                    }
                  : {
                      upiId: cleanUpi,
                    }),
                updatedBy: req.authUser!.profileId,
                updatedAt: now,
              })
              .where(eq(platformPaymentSettings.id, ps.id));
          }
        }

        await writeAuditLog(
          {
            actorProfileId: req.authUser!.profileId,
            actorEmail: req.authUser!.email,
            actorRole: 'super_admin',
            action: 'ADMIN_COMMISSION_PAYOUT_RELEASED',
            entityType: 'admin_commission_payouts',
            entityId: created.id,
            details: {
              transferMethod,
              amountPaise: parsedAmountPaise,
              beneficiaryName,
              bankName: transferMethod === 'neft' ? cleanBankName : undefined,
              accountMasked: maskedAccount,
              bankIfsc: transferMethod === 'neft' ? cleanIfsc : 'UPI',
              transferReference: finalTransferReference,
              gatewayProvider,
              gatewayTransferId,
              gatewayTransferStatus,
              status: 'released',
            },
          },
          tx
        );

        const updatedSnapshot = await buildAdminCommissionPayoutSnapshot(tx);
        return { created, updatedSnapshot };
      });

      res.json({
        ok: true,
        livePayoutGatewayConfigured: payoutMeta.configured,
        payout: {
          ...txResult.created,
          settledAt: txResult.created.settledAt.toISOString(),
          createdAt: txResult.created.createdAt.toISOString(),
        },
        ...txResult.updatedSnapshot,
      });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'NO_AVAILABLE_COMMISSION') {
        return res.status(400).json({ error: 'No available commission balance left to transfer right now.' });
      }
      if (msg.startsWith('EXCEEDS_AVAILABLE:')) {
        const avail = Number(msg.split(':')[1] || 0);
        return res.status(400).json({
          error: `Transfer amount exceeds available commission balance (₹${(avail / 100).toFixed(2)}).`,
        });
      }
      console.error('Admin commission payout send failed:', err);
      res.status(500).json({ error: 'Failed to send admin commission payout' });
    }
  });

  app.get('/api/admin/gateway-config', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const meta = await getCashfreePublicMeta();
      res.json({ config: meta });
    } catch (err) {
      console.error('Admin gateway config read error:', err);
      res.status(500).json({ error: 'Failed to load payment gateway configuration' });
    }
  });

  app.put('/api/admin/gateway-config', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { appId, secretKey, displayName, environment, isActive } = req.body as {
        appId?: string;
        secretKey?: string;
        displayName?: string;
        environment?: 'production' | 'sandbox';
        isActive?: boolean;
      };
      const existing = await getCashfreeCredentials();
      const nextAppId = isBlankOrMaskedCredential(appId) ? existing.appId : String(appId).trim();
      const nextSecret = isBlankOrMaskedCredential(secretKey) ? existing.secretKey : String(secretKey).trim();
      const cleanDisplayName =
        typeof displayName === 'string' ? displayName.trim().slice(0, 60) : existing.displayName;
      if (typeof displayName === 'string' && cleanDisplayName.length < 2) {
        return res.status(400).json({ error: 'Payment Gateway Display Name must be at least 2 characters.' });
      }
      const nextDisplayName = cleanDisplayName || 'Online Payment';
      const nextEnv =
        environment === 'sandbox' || environment === 'production'
          ? environment
          : existing.environment;
      const nextActive = typeof isActive === 'boolean' ? isActive : existing.isActive;

      if (!nextAppId || !nextSecret) {
        return res.status(400).json({ error: 'Payment Gateway App ID and Secret Key are required.' });
      }

      await upsertPaymentGatewayConfig({
        provider: 'cashfree',
        displayName: nextDisplayName,
        environment: nextEnv,
        appId: nextAppId,
        secretKey: nextSecret,
        apiVersion: existing.apiVersion || '2025-01-01',
        isActive: nextActive,
      });

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'PAYMENT_GATEWAY_CONFIG_UPDATED',
        entityType: 'payment_gateway_configs',
        entityId: 'cashfree',
        details: {
          displayName: nextDisplayName,
          environment: nextEnv,
          appIdMasked: maskCredential(nextAppId, 6, 4),
          isActive: nextActive,
        },
      });

      const meta = await getCashfreePublicMeta();
      invalidatePublicConfigCache();
      res.json({ ok: true, config: meta });
    } catch (err) {
      console.error('Admin gateway config update error:', err);
      res.status(500).json({ error: 'Failed to update payment gateway configuration' });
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
      const { status, priority, adminNotes, sendEmail } = req.body as {
        status?: string;
        priority?: string;
        adminNotes?: string;
        sendEmail?: boolean;
      };
      const [existing] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id));
      if (!existing) return res.status(404).json({ error: 'Ticket not found.' });

      const nextStatus = status || existing.status;
      const nextNotes = typeof adminNotes === 'string' ? adminNotes.trim() : existing.adminNotes;

      const [updated] = await db
        .update(supportTickets)
        .set({
          status: nextStatus,
          priority: priority || existing.priority,
          adminNotes: nextNotes,
          updatedAt: new Date(),
        })
        .where(eq(supportTickets.id, req.params.id))
        .returning();

      // Look up ticket owner for in-app notification & resolution email
      const [ownerProfile] = await db
        .select({
          id: profiles.id,
          email: profiles.email,
          fullName: profiles.fullName,
        })
        .from(profiles)
        .where(eq(profiles.id, updated.profileId))
        .limit(1);

      if (ownerProfile) {
        const statusHuman = nextStatus.replace(/_/g, ' ').toUpperCase();
        await db.insert(notifications).values({
          profileId: ownerProfile.id,
          title: `Support Ticket ${statusHuman}: ${updated.subject}`,
          body:
            nextNotes ||
            `Your support ticket status was updated to ${statusHuman} by RideMitra Support (${OFFICIAL_INFO_EMAIL}).`,
          category: 'support',
          link: '/passenger',
        });
      }

      let emailSent = false;
      let emailError: string | undefined;
      let fromAddress: string | undefined;
      const shouldSendEmail = sendEmail !== false;
      const mailCfg = await getResolvedMailConfig();

      if (shouldSendEmail && ownerProfile?.email && ownerProfile.email.includes('@')) {
        if (mailCfg.configured) {
          const resolutionPayload = buildSupportTicketResolutionEmail({
            recipientName: ownerProfile.fullName || 'RideMitra Member',
            ticketId: updated.id,
            subject: updated.subject,
            category: updated.category,
            status: updated.status,
            adminNotes: updated.adminNotes || '',
          });
          const mailResult = await sendTransactionalEmail({
            to: ownerProfile.email,
            replyTo: OFFICIAL_INFO_EMAIL,
            mailbox: 'info',
            ...resolutionPayload,
          });
          emailSent = mailResult.ok;
          emailError = mailResult.error;
          fromAddress = mailResult.fromAddress;
        } else {
          emailError =
            'SMTP not connected yet. Configure admin@ridemitra.live / info@ridemitra.live in Admin → Notifications to send resolution emails.';
        }
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'SUPPORT_TICKET_UPDATED',
        entityType: 'support_tickets',
        entityId: updated.id,
        details: {
          status: updated.status,
          priority: updated.priority,
          emailSent,
          fromAddress: fromAddress || OFFICIAL_INFO_EMAIL,
        },
      });

      res.json({
        ticket: updated,
        emailSent,
        emailError,
        fromAddress: fromAddress || mailCfg.supportFromAddress,
        mailConfigured: mailCfg.configured,
      });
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

  app.get('/api/admin/sos', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          alert: sosAlerts,
          reporterName: profiles.fullName,
          reporterEmail: profiles.email,
          reporterPhone: profiles.phone,
        })
        .from(sosAlerts)
        .innerJoin(profiles, eq(sosAlerts.triggeredByProfileId, profiles.id))
        .orderBy(desc(sosAlerts.createdAt));

      const rideIds = rows.map((r) => r.alert.rideId).filter((id): id is string => Boolean(id));
      const rideRows =
        rideIds.length > 0 ? await db.select().from(rides).where(inArray(rides.id, rideIds)) : [];
      const rideMap = new Map(rideRows.map((r) => [r.id, r]));

      res.json({
        alerts: rows.map((r) => {
          const ride = r.alert.rideId ? rideMap.get(r.alert.rideId) : undefined;
          return {
            ...r.alert,
            reporterName: r.reporterName,
            reporterEmail: r.reporterEmail,
            reporterPhone: r.reporterPhone || '',
            originCity: ride?.originCity || '',
            destinationCity: ride?.destinationCity || '',
            routeLabel: ride ? `${ride.originCity} → ${ride.destinationCity}` : 'General Trip',
          };
        }),
      });
    } catch (err) {
      console.error('Admin SOS alerts fetch failed:', err);
      res.status(500).json({ error: 'Failed to load SOS alerts' });
    }
  });

  app.patch('/api/admin/sos/:id', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const { status, adminNotes } = req.body as {
        status?: 'active' | 'acknowledged' | 'resolved';
        adminNotes?: string;
      };
      if (status && !['active', 'acknowledged', 'resolved'].includes(status)) {
        return res.status(400).json({ error: 'Invalid SOS status.' });
      }
      const [existing] = await db.select().from(sosAlerts).where(eq(sosAlerts.id, req.params.id));
      if (!existing) return res.status(404).json({ error: 'SOS alert not found.' });

      const nextStatus = status || existing.status;
      const [updated] = await db
        .update(sosAlerts)
        .set({
          status: nextStatus,
          adminNotes: typeof adminNotes === 'string' ? adminNotes.trim() : existing.adminNotes,
          acknowledgedBy: req.authUser!.profileId,
          resolvedAt: nextStatus === 'resolved' ? new Date() : existing.resolvedAt,
          updatedAt: new Date(),
        })
        .where(eq(sosAlerts.id, req.params.id))
        .returning();

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: req.adminUser?.role || 'super_admin',
        action: `SOS_ALERT_${nextStatus.toUpperCase()}`,
        entityType: 'sos_alerts',
        entityId: updated.id,
        details: { status: nextStatus },
      });

      res.json({ alert: updated });
    } catch (err) {
      console.error('Update SOS alert failed:', err);
      res.status(500).json({ error: 'Failed to update SOS alert' });
    }
  });

  app.get('/api/admin/refunds', requireAuth, requireRole('super_admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          refund: refunds,
          paymentRef: payments.paymentRef,
          totalPayablePaise: bookings.totalPayablePaise,
          rideId: bookings.rideId,
          passengerProfileId: bookings.passengerProfileId,
        })
        .from(refunds)
        .innerJoin(payments, eq(refunds.paymentId, payments.id))
        .innerJoin(bookings, eq(refunds.bookingId, bookings.id))
        .orderBy(desc(refunds.createdAt));

      const paxIds = Array.from(new Set(rows.map((r) => r.passengerProfileId)));
      const rideIds = Array.from(new Set(rows.map((r) => r.rideId)));
      const paxRows =
        paxIds.length > 0
          ? await db
              .select({
                passengerProfileId: passengerProfiles.id,
                fullName: profiles.fullName,
                email: profiles.email,
              })
              .from(passengerProfiles)
              .innerJoin(profiles, eq(passengerProfiles.profileId, profiles.id))
              .where(inArray(passengerProfiles.id, paxIds))
          : [];
      const paxMap = new Map(paxRows.map((p) => [p.passengerProfileId, p]));
      const rideRows =
        rideIds.length > 0 ? await db.select().from(rides).where(inArray(rides.id, rideIds)) : [];
      const rideMap = new Map(rideRows.map((r) => [r.id, r]));

      res.json({
        refunds: rows.map((r) => {
          const pax = paxMap.get(r.passengerProfileId);
          const ride = rideMap.get(r.rideId);
          return {
            ...r.refund,
            paymentRef: r.paymentRef,
            totalPayablePaise: r.totalPayablePaise,
            passengerName: pax?.fullName || 'Passenger',
            passengerEmail: pax?.email || '',
            originCity: ride?.originCity || '',
            destinationCity: ride?.destinationCity || '',
            refundMethod: r.refund.refundReference?.startsWith('RM_MAN') ? 'manual' : 'cashfree',
            routeLabel: ride ? `${ride.originCity} → ${ride.destinationCity}` : 'Trip',
          };
        }),
      });
    } catch (err) {
      console.error('Load refunds error:', err);
      res.status(500).json({ error: 'Failed to load refunds' });
    }
  });

  app.post('/api/admin/refunds/:id/process', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const refundId = req.params.id;
      const { action, method } = req.body as { action?: 'cashfree' | 'manual'; method?: 'cashfree' | 'manual' };
      const chosenMode = action || method || 'cashfree';
      const [rf] = await db.select().from(refunds).where(eq(refunds.id, refundId));
      if (!rf) return res.status(404).json({ error: 'Refund record not found.' });
      if (rf.status === 'processed') {
        return res.status(400).json({ error: 'Refund has already been processed.' });
      }

      const [payRow] = await db.select().from(payments).where(eq(payments.id, rf.paymentId));
      const [bookingRow] = await db.select().from(bookings).where(eq(bookings.id, rf.bookingId));

      let refundRef =
        chosenMode === 'manual'
          ? `RM_MAN_${Date.now().toString(36).toUpperCase()}`
          : `RM_RF_${Date.now().toString(36).toUpperCase()}`;
      let nextStatus: 'processed' | 'failed' = 'processed';
      let gatewayMsg = 'Refund marked processed by administrator.';

      if (chosenMode !== 'manual' && payRow?.paymentRef) {
        const cfRes = await initiateCashfreeRefund({
          orderId: payRow.paymentRef,
          refundId: `RMREF_${rf.id.replace(/-/g, '').slice(0, 20)}`,
          refundAmountPaise: rf.amountPaise,
          refundNote: rf.reason,
        });
        if (!cfRes.ok) {
          return res.status(502).json({
            error: cfRes.message || 'Cashfree PG refund request failed.',
            gatewayResponse: cfRes,
          });
        }
        refundRef = cfRes.refundReference || cfRes.cfRefundId || refundRef;
        gatewayMsg = cfRes.message;
      }

      const [updatedRefund] = await db
        .update(refunds)
        .set({
          status: nextStatus,
          refundReference: refundRef,
          processedBy: req.authUser!.profileId,
          updatedAt: new Date(),
        })
        .where(eq(refunds.id, refundId))
        .returning();

      if (payRow) {
        await db
          .update(payments)
          .set({ status: 'refunded', updatedAt: new Date() })
          .where(eq(payments.id, payRow.id));
      }
      if (bookingRow) {
        await db
          .update(bookings)
          .set({ paymentStatus: 'refunded', updatedAt: new Date() })
          .where(eq(bookings.id, bookingRow.id));
        await db
          .update(tripCommissions)
          .set({
            status: 'reversed',
            reversedPaise: rf.commissionReversedPaise,
            updatedAt: new Date(),
          })
          .where(eq(tripCommissions.bookingId, bookingRow.id));
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: req.adminUser?.role || 'super_admin',
        action: 'REFUND_PROCESSED',
        entityType: 'refunds',
        entityId: updatedRefund.id,
        details: { refundRef, amountPaise: rf.amountPaise, method: action || 'cashfree' },
      });

      res.json({ refund: updatedRefund, message: gatewayMsg });
    } catch (err) {
      console.error('Process refund error:', err);
      res.status(500).json({ error: 'Failed to process refund' });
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
    try {
      const status = await getMailConfigPublicMeta();
      res.json(status);
    } catch (err) {
      console.error('Load email status failed:', err);
      const fallback = getMailConfigStatus();
      res.json(fallback);
    }
  });

  app.put('/api/admin/email-config', requireAuth, requireRole('super_admin'), async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        provider?: 'smtp' | 'resend';
        smtpHost?: string;
        smtpPort?: number | string;
        smtpSecure?: boolean;
        smtpUser?: string;
        smtpPass?: string;
        fromAddress?: string;
        supportSmtpHost?: string;
        supportSmtpPort?: number | string;
        supportSmtpSecure?: boolean;
        supportSmtpUser?: string;
        supportSmtpPass?: string;
        supportFromAddress?: string;
        replyTo?: string;
        resendApiKey?: string;
        skipVerify?: boolean;
      };

      const existingRows = await db
        .select()
        .from(emailGatewayConfigs)
        .orderBy(desc(emailGatewayConfigs.updatedAt))
        .limit(1);
      const existing = existingRows[0] || null;

      const provider = body.provider === 'resend' ? 'resend' : 'smtp';

      // admin@ridemitra.live (GoDaddy Email & Office default: smtpout.secureserver.net:465 SSL)
      const smtpHost = (
        body.smtpHost ??
        existing?.smtpHost ??
        (process.env.SMTP_HOST || '').trim() ??
        'smtpout.secureserver.net'
      ).trim() || 'smtpout.secureserver.net';
      const smtpPort = Number(body.smtpPort ?? existing?.smtpPort ?? 465) || 465;
      const smtpSecure =
        typeof body.smtpSecure === 'boolean'
          ? body.smtpSecure
          : smtpPort === 465 || Boolean(existing?.smtpSecure ?? true);
      const smtpUser = (body.smtpUser ?? existing?.smtpUser ?? OFFICIAL_ADMIN_EMAIL).trim() || OFFICIAL_ADMIN_EMAIL;
      const smtpPass =
        typeof body.smtpPass === 'string' && body.smtpPass.trim()
          ? body.smtpPass.trim()
          : existing?.smtpPass || (process.env.SMTP_PASS || '').trim();

      // info@ridemitra.live (Google Workspace default: smtp.gmail.com:465 SSL)
      const supportSmtpHost = (
        body.supportSmtpHost ??
        existing?.supportSmtpHost ??
        (process.env.SUPPORT_SMTP_HOST || '').trim() ??
        'smtp.gmail.com'
      ).trim() || 'smtp.gmail.com';
      const supportSmtpPort = Number(body.supportSmtpPort ?? existing?.supportSmtpPort ?? 465) || 465;
      const supportSmtpSecure =
        typeof body.supportSmtpSecure === 'boolean'
          ? body.supportSmtpSecure
          : supportSmtpPort === 465 || Boolean(existing?.supportSmtpSecure ?? true);
      const supportSmtpUser = (
        body.supportSmtpUser ??
        existing?.supportSmtpUser ??
        OFFICIAL_INFO_EMAIL
      ).trim() || OFFICIAL_INFO_EMAIL;
      const supportSmtpPass =
        typeof body.supportSmtpPass === 'string' && body.supportSmtpPass.trim()
          ? body.supportSmtpPass.trim()
          : existing?.supportSmtpPass || (process.env.SUPPORT_SMTP_PASS || '').trim();

      const fromAddress = (
        body.fromAddress ??
        existing?.fromAddress ??
        `RideMitra <${OFFICIAL_ADMIN_EMAIL}>`
      ).trim();
      const supportFromAddress = (
        body.supportFromAddress ??
        existing?.supportFromAddress ??
        `RideMitra Support <${OFFICIAL_INFO_EMAIL}>`
      ).trim();
      const replyTo = (body.replyTo ?? existing?.replyTo ?? OFFICIAL_INFO_EMAIL).trim();
      const resendApiKey =
        typeof body.resendApiKey === 'string' && body.resendApiKey.trim()
          ? body.resendApiKey.trim()
          : existing?.resendApiKey || (process.env.RESEND_API_KEY || '').trim();

      const hasAdminCreds = Boolean(smtpHost && smtpUser && smtpPass);
      const hasSupportCreds = Boolean(supportSmtpHost && supportSmtpUser && supportSmtpPass);

      if (provider === 'smtp') {
        if (!hasAdminCreds && !hasSupportCreds) {
          return res.status(400).json({
            error:
              'Enter the password / app password for at least one mailbox (admin@ridemitra.live or info@ridemitra.live) to verify and connect.',
          });
        }
        if (!body.skipVerify) {
          if (hasAdminCreds) {
            const primaryCheck = await verifySmtpCredentials({
              smtpHost,
              smtpPort,
              smtpSecure,
              smtpUser,
              smtpPass,
            });
            if (!primaryCheck.ok) {
              return res.status(400).json({
                error: `Could not connect ${smtpUser} via ${smtpHost}:${smtpPort} (${primaryCheck.error}). For GoDaddy Email & Office check smtpout.secureserver.net (port 465 SSL) or smtp.office365.com (port 587) and mailbox password.`,
              });
            }
          }
          if (hasSupportCreds) {
            const supportCheck = await verifySmtpCredentials({
              smtpHost: supportSmtpHost,
              smtpPort: supportSmtpPort,
              smtpSecure: supportSmtpSecure,
              smtpUser: supportSmtpUser,
              smtpPass: supportSmtpPass,
            });
            if (!supportCheck.ok) {
              return res.status(400).json({
                error: `Could not connect ${supportSmtpUser} via ${supportSmtpHost}:${supportSmtpPort} (${supportCheck.error}). For Google Workspace (smtp.gmail.com), use a 16-character Google App Password.`,
              });
            }
          }
        }
      } else if (!resendApiKey) {
        return res.status(400).json({ error: 'Resend API Key is required when using Resend provider.' });
      }

      if (existing) {
        await db
          .update(emailGatewayConfigs)
          .set({
            provider,
            smtpHost,
            smtpPort,
            smtpSecure,
            smtpUser,
            smtpPass,
            fromAddress,
            supportSmtpHost,
            supportSmtpPort,
            supportSmtpSecure,
            supportSmtpUser,
            supportSmtpPass,
            supportFromAddress,
            replyTo,
            resendApiKey,
            isActive: true,
            updatedBy: req.authUser!.profileId,
            updatedAt: new Date(),
          })
          .where(eq(emailGatewayConfigs.id, existing.id));
      } else {
        await db.insert(emailGatewayConfigs).values({
          provider,
          smtpHost,
          smtpPort,
          smtpSecure,
          smtpUser,
          smtpPass,
          fromAddress,
          supportSmtpHost,
          supportSmtpPort,
          supportSmtpSecure,
          supportSmtpUser,
          supportSmtpPass,
          supportFromAddress,
          replyTo,
          resendApiKey,
          isActive: true,
          updatedBy: req.authUser!.profileId,
        });
      }

      invalidateMailConfigCache();
      const status = await getMailConfigPublicMeta();

      await writeAuditLog({
        actorProfileId: req.authUser!.profileId,
        actorEmail: req.authUser!.email,
        actorRole: 'super_admin',
        action: 'EMAIL_CONFIG_UPDATED',
        entityType: 'email_gateway_configs',
        entityId: existing?.id || 'default',
        details: {
          provider,
          smtpHost,
          smtpPort,
          smtpUser,
          hasSmtpPass: Boolean(smtpPass),
          supportSmtpHost,
          supportSmtpPort,
          supportSmtpUser,
          hasSupportPass: Boolean(supportSmtpPass),
        },
      });

      const connectedNames = [
        hasAdminCreds ? `${smtpUser} (${smtpHost})` : null,
        hasSupportCreds ? `${supportSmtpUser} (${supportSmtpHost})` : null,
      ]
        .filter(Boolean)
        .join(' & ');

      res.json({
        ok: true,
        message: `Verified & connected: ${connectedNames}.`,
        status,
      });
    } catch (err) {
      console.error('Save email config failed:', err);
      res.status(500).json({ error: 'Failed to save email configuration.' });
    }
  });

  app.post('/api/admin/email-test', requireAuth, requireRole('super_admin'), rateLimit(10, 60000), async (req: AuthRequest, res) => {
    try {
      const body = req.body as { to?: string; mailbox?: 'admin' | 'info' };
      const mailbox: 'admin' | 'info' = body.mailbox === 'info' ? 'info' : 'admin';
      const defaultTarget = mailbox === 'info' ? OFFICIAL_INFO_EMAIL : OFFICIAL_ADMIN_EMAIL;
      const targetEmail = String(body.to || req.authUser?.email || defaultTarget)
        .trim()
        .toLowerCase();
      if (!targetEmail || !targetEmail.includes('@')) {
        return res.status(400).json({ error: 'Valid recipient email address is required.' });
      }
      const mailCfg = await getResolvedMailConfig();
      if (!mailCfg.configured) {
        return res.status(503).json({
          ok: false,
          mailConfigured: false,
          fromAddress: mailbox === 'info' ? mailCfg.supportFromAddress : mailCfg.fromAddress,
          error: 'SMTP / Resend credentials are not configured yet. Enter your SMTP host & password below.',
        });
      }
      const senderIdentity = mailbox === 'info' ? OFFICIAL_INFO_EMAIL : OFFICIAL_ADMIN_EMAIL;
      const content = buildBroadcastAnnouncementEmailContent({
        recipientName: req.authUser?.fullName || 'RideMitra Administrator',
        title: `Test Email from ${senderIdentity} (${OFFICIAL_MAIL_DOMAIN})`,
        body: `Your RideMitra domain (${OFFICIAL_MAIL_DOMAIN}) and mailbox (${senderIdentity}) are verified and actively delivering support tickets, resolutions, and trip emails.`,
      });
      const sent = await sendTransactionalEmail({
        to: targetEmail,
        mailbox,
        replyTo: mailbox === 'info' ? OFFICIAL_INFO_EMAIL : OFFICIAL_ADMIN_EMAIL,
        ...content,
      });
      if (!sent.ok) {
        return res.status(502).json({
          ok: false,
          mailConfigured: true,
          fromAddress: sent.fromAddress || (mailbox === 'info' ? mailCfg.supportFromAddress : mailCfg.fromAddress),
          error: sent.error || 'Email delivery failed.',
        });
      }
      res.json({
        ok: true,
        mailConfigured: true,
        mailbox,
        fromAddress: sent.fromAddress || (mailbox === 'info' ? mailCfg.supportFromAddress : mailCfg.fromAddress),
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

      for (const p of realProfiles) {
        if (p.accountStatus !== 'active') continue;
        await db.insert(notifications).values({
          profileId: p.id,
          title: cleanTitle,
          body: cleanBody,
          category: 'system',
        });
      }

      const recipientMap = new Map<string, string>();
      for (const p of realProfiles) {
        if (p.accountStatus !== 'active') continue;
        const em = (p.email || '').trim().toLowerCase();
        if (em && em.includes('@') && !em.endsWith('@demo.ridemitra.in')) {
          recipientMap.set(em, p.fullName || 'RideMitra Member');
        }
      }

      const mailCfg = await getResolvedMailConfig();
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

  // Search Engine Crawler Routes: robots.txt & dynamic XML sitemap
  const resolveSeoBaseUrl = (req: express.Request): string => {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'https';
    const host = req.get('host') || 'ridemitra.live';
    return `${proto}://${host}`;
  };

  app.get('/ads.txt', (_req, res) => {
    const rawPubId = (
      process.env.ADSENSE_PUBLISHER_ID ||
      process.env.VITE_ADSENSE_PUBLISHER_ID ||
      ''
    ).trim();
    const match = rawPubId.match(/^(?:ca-)?(pub-\d{10,20})$/);
    if (match?.[1]) {
      res
        .type('text/plain')
        .set('Cache-Control', 'public, max-age=3600')
        .send(`google.com, ${match[1]}, DIRECT, f08c47fec0942fa0\n`);
      return;
    }

    const publicAdsTxt = path.resolve(__dirname, 'public', 'ads.txt');
    const distAdsTxt = path.resolve(__dirname, 'dist', 'ads.txt');
    const candidate = fs.existsSync(distAdsTxt) ? distAdsTxt : publicAdsTxt;
    if (fs.existsSync(candidate)) {
      res
        .type('text/plain')
        .set('Cache-Control', 'public, max-age=300')
        .send(fs.readFileSync(candidate, 'utf8'));
      return;
    }

    res
      .type('text/plain')
      .send('# google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0\n');
  });

  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveSeoBaseUrl(req);
    const lines = [
      'User-agent: Mediapartners-Google',
      'Allow: /',
      '',
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /?page=admin',
      'Disallow: /?page=dashboard',
      'Disallow: /?page=passenger',
      'Disallow: /?page=driver',
      'Disallow: /?page=login',
      'Disallow: /?page=register',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ];
    res.type('text/plain').send(lines.join('\n'));
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolveSeoBaseUrl(req);
    const lastmod = new Date().toISOString().slice(0, 10);
    const staticEntries = [
      { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${baseUrl}/?page=find`, changefreq: 'hourly', priority: '0.95' },
      { loc: `${baseUrl}/?page=offer`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?page=how-it-works`, changefreq: 'weekly', priority: '0.85' },
      { loc: `${baseUrl}/?page=safety`, changefreq: 'weekly', priority: '0.8' },
      { loc: `${baseUrl}/?page=about`, changefreq: 'monthly', priority: '0.7' },
      { loc: `${baseUrl}/?page=contact`, changefreq: 'monthly', priority: '0.6' },
      { loc: `${baseUrl}/?page=terms`, changefreq: 'monthly', priority: '0.4' },
      { loc: `${baseUrl}/?page=privacy`, changefreq: 'monthly', priority: '0.4' },
      { loc: `${baseUrl}/?page=refund-policy`, changefreq: 'monthly', priority: '0.4' },
    ];
    const urlTags = staticEntries
      .map(
        (u) =>
          `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      )
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlTags}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  app.get('/googleeb327e7b720b7cd9.html', (_req, res) => {
    res.type('text/html').send('google-site-verification: googleeb327e7b720b7cd9.html');
  });

  // Vite dev middleware or static dist serving (skipped in Vercel serverless mode)
  const includeFrontendMiddleware = options?.includeFrontendMiddleware !== false;
  if (includeFrontendMiddleware) {
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const hmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ...(hmrDisabled
            ? { hmr: false, ws: false }
            : options?.httpServer
              ? { ws: { server: options.httpServer } }
              : {}),
        },
        plugins: hmrDisabled
          ? [
              {
                name: 'disable-hmr-client-ws',
                transform(code, id) {
                  if (id.includes('vite/dist/client/client.mjs')) {
                    return code.replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '/* HMR disabled via DISABLE_HMR */'
                    );
                  }
                },
              },
            ]
          : [],
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      const indexHtmlPath = path.join(distPath, 'index.html');
      const escapeHtmlAttr = (val: string): string =>
        val
          .replace(/&/g, '&amp;')
          .replace(/"/g, '&quot;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');

      const SEO_PAGE_DEFAULTS: Record<string, { title: string; description: string; indexable: boolean }> = {
        home: {
          title: 'RideMitra – Carpooling & Intercity Ride Share India',
          description:
            'Book verified intercity carpooling and daily shared rides across India starting from Hyderabad & all 28 states and 8 union territories. Split fuel costs transparently in INR.',
          indexable: true,
        },
        find: {
          title: 'Find Carpool Rides in India – Search Seats | RideMitra',
          description:
            'Search verified intercity carpooling seats by city, travel date, and INR fare. Compare driver ratings, pickup stops, and book shared car rides cleanly.',
          indexable: true,
        },
        offer: {
          title: 'Offer a Carpool Ride – Split Fuel & Toll Costs | RideMitra',
          description:
            'Share empty car seats on Indian highways or daily office commutes. Set per-seat INR fare, add stopovers, and earn 90% directly to your bank or UPI.',
          indexable: true,
        },
        'how-it-works': {
          title: 'How Carpooling Works on RideMitra – Step-by-Step Guide',
          description:
            'Learn how RideMitra works for passengers and car owners: zero upfront booking fee, verified driver contact, live GPS sharing, and post-trip payout.',
          indexable: true,
        },
        safety: {
          title: 'Carpool Safety & Driver Verification Standards | RideMitra',
          description:
            'Explore RideMitra safety standards: driving licence & vehicle RC checks, private phone masking, live GPS trip sharing, and 112 emergency SOS support.',
          indexable: true,
        },
        about: {
          title: 'About RideMitra – Pan-India Shared Mobility Platform',
          description:
            'RideMitra connects verified drivers and co-travellers across all 28 Indian states and 8 union territories to make highway and daily carpooling affordable.',
          indexable: true,
        },
        contact: {
          title: 'Contact RideMitra – Pan-India Carpool Support Desk',
          description:
            'Reach RideMitra Technical Support at info@ridemitra.live and Operations at admin@ridemitra.live for ride assistance, ticket resolution, and safety reporting.',
          indexable: true,
        },
        terms: {
          title: 'Terms & Conditions – RideMitra Carpooling India',
          description:
            'Read RideMitra terms of service covering verified drivers, passenger seat sharing, INR cost-splitting rules, and platform policies.',
          indexable: true,
        },
        privacy: {
          title: 'Privacy Policy – Data & Location Protection | RideMitra',
          description:
            'Learn how RideMitra protects user contact privacy, driving licence records, and consent-based live GPS trip sharing across India.',
          indexable: true,
        },
        'refund-policy': {
          title: 'Cancellation & Refund Policy – RideMitra Carpooling',
          description:
            'Review RideMitra zero-upfront booking policy, driver/passenger ride cancellation windows, and refund rules for shared trips.',
          indexable: true,
        },
      };

      // Perf: cache index.html template + rendered variants in memory.
      // Was fs.readFileSync + ~10 regex replaces on EVERY page request.
      // Template reloads when dist/index.html mtime changes (redeploy);
      // rendered cache is bounded and keyed by page/from/to/baseUrl.
      let indexTemplate: { html: string; mtimeMs: number } | null = null;
      const renderedHtmlCache = new Map<string, string>();
      const loadIndexTemplate = (): string | null => {
        try {
          const stat = fs.statSync(indexHtmlPath);
          if (!indexTemplate || indexTemplate.mtimeMs !== stat.mtimeMs) {
            indexTemplate = { html: fs.readFileSync(indexHtmlPath, 'utf8'), mtimeMs: stat.mtimeMs };
            renderedHtmlCache.clear();
          }
          return indexTemplate.html;
        } catch {
          return null;
        }
      };

      app.use(
        express.static(distPath, {
          index: false,
          maxAge: '30d',
          immutable: true,
          setHeaders: (res, filePath) => {
            // HTML must revalidate; only hashed /assets/ are immutable,
            // other static files (ads.txt, verification) cache briefly.
            if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
            else if (!filePath.includes(`${path.sep}assets${path.sep}`))
              res.setHeader('Cache-Control', 'public, max-age=86400');
          },
        })
      );
      app.get('*', (req, res) => {
        const templateHtml = loadIndexTemplate();
        if (!templateHtml) {
          res.status(404).send('Frontend build not found.');
          return;
        }
        const baseUrl = resolveSeoBaseUrl(req);
        const rawPage = String(req.query.page || 'home').trim();
        const cleanFrom = String(req.query.from || '').trim().slice(0, 60);
        const cleanTo = String(req.query.to || '').trim().slice(0, 60);
        const entry = SEO_PAGE_DEFAULTS[rawPage];
        const isPublic = rawPage === 'home' || Boolean(entry);
        let pageTitle = entry?.title || SEO_PAGE_DEFAULTS.home.title;
        let pageDescription = entry?.description || SEO_PAGE_DEFAULTS.home.description;

        if (rawPage === 'find' && (cleanFrom || cleanTo)) {
          if (cleanFrom && cleanTo) {
            pageTitle = `${cleanFrom} to ${cleanTo} Carpool & Shared Rides | RideMitra`;
            pageDescription = `Find affordable ${cleanFrom} to ${cleanTo} carpooling rides on RideMitra. Compare verified drivers, seat prices in INR, pickup points, and book safely.`;
          } else {
            const city = cleanFrom || cleanTo;
            pageTitle = `Carpooling Rides ${cleanFrom ? `from ${city}` : `to ${city}`} | RideMitra`;
            pageDescription = `Browse verified carpooling seats ${cleanFrom ? `departing ${city}` : `arriving in ${city}`} across India with transparent INR cost-sharing.`;
          }
        }

        let canonicalUrl = `${baseUrl}/`;
        if (rawPage !== 'home' && isPublic) {
          const qp = new URLSearchParams({ page: rawPage });
          if (rawPage === 'find' && cleanFrom) qp.set('from', cleanFrom);
          if (rawPage === 'find' && cleanTo) qp.set('to', cleanTo);
          canonicalUrl = `${baseUrl}/?${qp.toString()}`;
        }

        const safeTitle = escapeHtmlAttr(pageTitle);
        const safeDesc = escapeHtmlAttr(pageDescription);
        const safeCanonical = escapeHtmlAttr(canonicalUrl);
        const robotsContent = isPublic
          ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
          : 'noindex, nofollow';

        const htmlCacheKey = [baseUrl, rawPage, cleanFrom, cleanTo].join('|');
        const cachedHtml = renderedHtmlCache.get(htmlCacheKey);
        if (cachedHtml) {
          res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
          res.type('text/html').send(cachedHtml);
          return;
        }
        let html = templateHtml;
        html = html.replace(/https:\/\/ridemitra\.live/g, baseUrl);
        html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${safeTitle}</title>`);
        html = html.replace(
          /<meta\s+name="description"[\s\S]*?\/>/,
          `<meta name="description" content="${safeDesc}" />`
        );
        html = html.replace(
          /<meta\s+name="robots"[\s\S]*?\/>/,
          `<meta name="robots" content="${robotsContent}" />`
        );
        html = html.replace(
          /<meta\s+property="og:title"[\s\S]*?\/>/,
          `<meta property="og:title" content="${safeTitle}" />`
        );
        html = html.replace(
          /<meta\s+property="og:description"[\s\S]*?\/>/,
          `<meta property="og:description" content="${safeDesc}" />`
        );
        html = html.replace(
          /<meta\s+property="og:url"[\s\S]*?\/>/,
          `<meta property="og:url" content="${safeCanonical}" />`
        );
        html = html.replace(
          /<meta\s+name="twitter:title"[\s\S]*?\/>/,
          `<meta name="twitter:title" content="${safeTitle}" />`
        );
        html = html.replace(
          /<meta\s+name="twitter:description"[\s\S]*?\/>/,
          `<meta name="twitter:description" content="${safeDesc}" />`
        );
        if (/<link\s+[^>]*rel="canonical"[^>]*\/?>/i.test(html)) {
          html = html.replace(
            /<link\s+[^>]*rel="canonical"[^>]*\/?>/i,
            `<link rel="canonical" href="${safeCanonical}" />`
          );
        } else {
          html = html.replace(
            '</head>',
            `  <link rel="canonical" href="${safeCanonical}" />\n  </head>`
          );
        }

        const runtimePubId = (
          process.env.ADSENSE_PUBLISHER_ID ||
          process.env.VITE_ADSENSE_PUBLISHER_ID ||
          ''
        ).trim();
        if (/^ca-pub-\d{10,20}$/.test(runtimePubId)) {
          const uncommented = html.replace(/<!--[\s\S]*?-->/g, '');
          const injectTags: string[] = [];
          if (!/<meta\s+[^>]*name=["']google-adsense-account["']/i.test(uncommented)) {
            injectTags.push(
              `  <meta name="google-adsense-account" content="${escapeHtmlAttr(runtimePubId)}" />`
            );
          }
          if (
            !/<script\s+[^>]*src=["']https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/i.test(
              uncommented
            )
          ) {
            injectTags.push(
              `  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${escapeHtmlAttr(
                runtimePubId
              )}" crossorigin="anonymous"></script>`
            );
          }
          if (injectTags.length > 0) {
            html = html.replace('</head>', `${injectTags.join('\n')}\n  </head>`);
          }
        }
        if (renderedHtmlCache.size >= 200) renderedHtmlCache.clear();
        renderedHtmlCache.set(htmlCacheKey, html);
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
        res.type('text/html').send(html);
      });
    }
  }

  return app;
}

if (!process.env.VERCEL) {
  const httpServer = http.createServer();
  createExpressApp({ includeFrontendMiddleware: true, httpServer })
    .then((app) => {
      httpServer.on('request', app);
      const PORT = Number(process.env.PORT || 3000);
      httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`RideMitra server listening on http://0.0.0.0:${PORT}`);
        setTimeout(() => {
          void processEndOfDayDriverPayouts({ forceAllReady: false }).catch((e) =>
            console.warn('Initial EOD payout sweep skipped:', e instanceof Error ? e.message : e)
          );
        }, 20_000);
        setInterval(() => {
          void processEndOfDayDriverPayouts({ forceAllReady: false }).catch((e) =>
            console.warn('Scheduled EOD payout sweep warning:', e instanceof Error ? e.message : e)
          );
        }, 15 * 60 * 1000);
      });
    })
    .catch((err) => {
      console.error('Failed to start RideMitra server:', err);
      process.exit(1);
    });
}
