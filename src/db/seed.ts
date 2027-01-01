import { count, eq, inArray, like, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db } from './index.ts';
import {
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
  userRoles,
  vehicleDocuments,
  vehicles,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;

export async function generatePlatformUpiQr(
  upiId: string,
  accountHolderName: string,
  amountInr?: number,
  note?: string
): Promise<string> {
  const params = new URLSearchParams({
    pa: upiId,
    pn: accountHolderName,
    cu: 'INR',
  });
  if (amountInr && amountInr > 0) {
    params.set('am', amountInr.toFixed(2));
  }
  if (note) {
    params.set('tn', note);
  }
  const upiUri = `upi://pay?${params.toString()}`;
  return QRCode.toDataURL(upiUri, {
    width: 260,
    margin: 2,
    color: { dark: '#14213D', light: '#FFFFFF' },
  });
}

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedIfEmpty().catch((err) => {
    seedPromise = null;
    console.error('Initialization failed:', err);
  });
  return seedPromise;
}

/**
 * Purges any legacy demo passengers, demo drivers, demo rides, and demo records
 * from MySQL while keeping real registered users, live rides, and platform rules intact.
 */
export async function purgeAllDemoData(): Promise<void> {
  const demoProfiles = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.isDemo, true));

  const legacyEmailDemoProfiles = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(like(profiles.email, '%@demo.ridemitra.in'));

  const demoProfileIds = Array.from(
    new Set([...demoProfiles.map((p) => p.id), ...legacyEmailDemoProfiles.map((p) => p.id)])
  );

  const demoRides = await db
    .select({ id: rides.id })
    .from(rides)
    .where(eq(rides.isDemo, true));
  const demoRideIds = demoRides.map((r) => r.id);

  const demoBookings = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(eq(bookings.isDemo, true));
  const demoBookingIds = demoBookings.map((b) => b.id);

  const hasAnyDemo =
    demoProfileIds.length > 0 || demoRideIds.length > 0 || demoBookingIds.length > 0;

  if (!hasAnyDemo) {
    // Also ensure stray demo logs/payouts/reviews/settlements are cleaned up
    await db.delete(auditLogs).where(eq(auditLogs.isDemo, true));
    await db.delete(refunds).where(eq(refunds.isDemo, true));
    await db.delete(driverPayouts).where(eq(driverPayouts.isDemo, true));
    await db.delete(tripCommissions).where(eq(tripCommissions.isDemo, true));
    await db.delete(commissionSettlements).where(eq(commissionSettlements.isDemo, true));
    await db.delete(payments).where(eq(payments.isDemo, true));
    await db.delete(reviews).where(eq(reviews.isDemo, true));
    return;
  }

  console.log(
    `Cleaning up legacy demo dataset (${demoProfileIds.length} profiles, ${demoRideIds.length} rides)...`
  );

  await db.transaction(async (tx) => {
    await tx.delete(auditLogs).where(eq(auditLogs.isDemo, true));
    await tx.delete(refunds).where(eq(refunds.isDemo, true));
    await tx.delete(driverPayouts).where(eq(driverPayouts.isDemo, true));
    await tx.delete(tripCommissions).where(eq(tripCommissions.isDemo, true));
    await tx.delete(commissionSettlements).where(eq(commissionSettlements.isDemo, true));
    await tx.delete(payments).where(eq(payments.isDemo, true));
    await tx.delete(reviews).where(eq(reviews.isDemo, true));

    if (demoBookingIds.length > 0) {
      await tx.delete(refunds).where(inArray(refunds.bookingId, demoBookingIds));
      await tx.delete(driverPayouts).where(inArray(driverPayouts.bookingId, demoBookingIds));
      await tx.delete(tripCommissions).where(inArray(tripCommissions.bookingId, demoBookingIds));
      await tx.delete(payments).where(inArray(payments.bookingId, demoBookingIds));
      await tx.delete(reviews).where(inArray(reviews.bookingId, demoBookingIds));
      await tx.delete(messages).where(inArray(messages.bookingId, demoBookingIds));
      await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, demoBookingIds));
      await tx.delete(bookings).where(inArray(bookings.id, demoBookingIds));
    }

    if (demoRideIds.length > 0) {
      await tx.delete(driverPayouts).where(inArray(driverPayouts.rideId, demoRideIds));
      await tx.delete(tripCommissions).where(inArray(tripCommissions.rideId, demoRideIds));
      await tx.delete(reviews).where(inArray(reviews.rideId, demoRideIds));
      await tx.delete(messages).where(inArray(messages.rideId, demoRideIds));
      await tx.delete(rideSeats).where(inArray(rideSeats.rideId, demoRideIds));
      await tx.delete(rideStops).where(inArray(rideStops.rideId, demoRideIds));
      await tx.delete(rides).where(inArray(rides.id, demoRideIds));
    }

    if (demoProfileIds.length > 0) {
      const demoDriverRows = await tx
        .select({ id: driverProfiles.id })
        .from(driverProfiles)
        .where(inArray(driverProfiles.profileId, demoProfileIds));
      const demoDriverIds = demoDriverRows.map((d) => d.id);

      const demoPassengerRows = await tx
        .select({ id: passengerProfiles.id })
        .from(passengerProfiles)
        .where(inArray(passengerProfiles.profileId, demoProfileIds));
      const demoPassengerIds = demoPassengerRows.map((p) => p.id);

      if (demoPassengerIds.length > 0) {
        await tx
          .delete(bookings)
          .where(inArray(bookings.passengerProfileId, demoPassengerIds));
      }

      if (demoDriverIds.length > 0) {
        const demoVehRows = await tx
          .select({ id: vehicles.id })
          .from(vehicles)
          .where(inArray(vehicles.driverProfileId, demoDriverIds));
        const demoVehIds = demoVehRows.map((v) => v.id);

        await tx
          .delete(driverPayouts)
          .where(inArray(driverPayouts.driverProfileId, demoDriverIds));
        await tx
          .delete(commissionSettlements)
          .where(inArray(commissionSettlements.driverProfileId, demoDriverIds));
        await tx
          .delete(tripCommissions)
          .where(inArray(tripCommissions.driverProfileId, demoDriverIds));
        await tx.delete(rides).where(inArray(rides.driverProfileId, demoDriverIds));

        if (demoVehIds.length > 0) {
          await tx
            .delete(vehicleDocuments)
            .where(inArray(vehicleDocuments.vehicleId, demoVehIds));
          await tx.delete(vehicles).where(inArray(vehicles.id, demoVehIds));
        }
        await tx.delete(driverProfiles).where(inArray(driverProfiles.id, demoDriverIds));
      }

      await tx.delete(supportTickets).where(inArray(supportTickets.profileId, demoProfileIds));
      await tx.delete(notifications).where(inArray(notifications.profileId, demoProfileIds));
      await tx.delete(messages).where(inArray(messages.senderProfileId, demoProfileIds));
      await tx.delete(messages).where(inArray(messages.receiverProfileId, demoProfileIds));
      await tx.delete(reviews).where(inArray(reviews.reviewerProfileId, demoProfileIds));
      await tx.delete(reviews).where(inArray(reviews.revieweeProfileId, demoProfileIds));
      await tx.delete(userRoles).where(inArray(userRoles.profileId, demoProfileIds));
      await tx.delete(passengerProfiles).where(inArray(passengerProfiles.profileId, demoProfileIds));
      await tx.delete(profiles).where(inArray(profiles.id, demoProfileIds));
    }
  });
}

async function runOptionalDdl(statement: ReturnType<typeof sql>): Promise<void> {
  try {
    await db.execute(statement);
  } catch (err: any) {
    const code = String(err?.code || err?.cause?.code || '');
    const msg = String(err?.message || err?.cause?.message || '').toLowerCase();
    if (code === '42501' || msg.includes('must be owner') || msg.includes('permission denied')) {
      return;
    }
    throw err;
  }
}

async function ensureCoreAuthSchema(): Promise<void> {
  // MySQL/MariaDB: base tables come from
  // database/ridemitra_mariadb_phpmyadmin.sql (+ godaddy_auth_upgrade).
  // This only self-heals columns added after that schema was written.
  try {
    const tableRows: any = await db.execute(sql`
      SELECT table_name AS table_name FROM information_schema.tables
      WHERE table_schema = DATABASE()
    `);
    const existing = new Set((tableRows.rows || []).map((r: any) => String(r.table_name || r.TABLE_NAME || '')));
    const required = ['team_roles','profiles','driver_profiles','driver_payouts','admin_commission_payouts','payment_gateway_configs','email_gateway_configs','rides','booking_passengers','user_sessions','password_resets'];
    const missing = required.filter((t) => !existing.has(t));
    if (missing.length) {
      console.warn(
        'ensureCoreAuthSchema: missing tables ' + missing.join(', ') +
        ' — run database/ridemitra_mariadb_phpmyadmin.sql and database/godaddy_auth_upgrade_mariadb.sql in phpMyAdmin.'
      );
    }
    const columnUpgrades: Array<[string, string, string]> = [["payment_gateway_configs", "display_name", "VARCHAR(191) NOT NULL DEFAULT 'Online Payment'"], ["profiles", "role", "VARCHAR(191) NOT NULL DEFAULT 'user'"], ["profiles", "team_role_id", "CHAR(36) NULL"], ["profiles", "account_status", "VARCHAR(191) NOT NULL DEFAULT 'active'"], ["profiles", "department", "VARCHAR(191) NOT NULL DEFAULT ''"], ["profiles", "last_login_at", "DATETIME(3) NULL"], ["driver_profiles", "bank_account_holder_name", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_profiles", "bank_account_number", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_profiles", "bank_ifsc_code", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_profiles", "bank_name", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_profiles", "upi_id", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_profiles", "bank_details_verified", "TINYINT(1) NOT NULL DEFAULT 0"], ["driver_payouts", "payout_due_at", "DATETIME(3) NULL"], ["driver_payouts", "payout_method", "VARCHAR(191) NOT NULL DEFAULT 'bank_transfer'"], ["driver_payouts", "beneficiary_name", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_payouts", "bank_account_masked", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_payouts", "bank_ifsc_code", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_payouts", "failure_reason", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_payouts", "eod_processed_at", "DATETIME(3) NULL"], ["driver_payouts", "transfer_mode", "VARCHAR(191) NOT NULL DEFAULT 'neft'"], ["driver_payouts", "immediate_sweep", "TINYINT(1) NOT NULL DEFAULT 0"], ["driver_payouts", "gateway_provider", "VARCHAR(191) NOT NULL DEFAULT 'ledger'"], ["driver_payouts", "gateway_transfer_id", "VARCHAR(191) NOT NULL DEFAULT ''"], ["driver_payouts", "gateway_transfer_status", "VARCHAR(191) NOT NULL DEFAULT ''"], ["admin_commission_payouts", "gateway_provider", "VARCHAR(191) NOT NULL DEFAULT 'ledger'"], ["admin_commission_payouts", "gateway_transfer_id", "VARCHAR(191) NOT NULL DEFAULT ''"], ["admin_commission_payouts", "gateway_transfer_status", "VARCHAR(191) NOT NULL DEFAULT ''"], ["rides", "recurrence_group_id", "CHAR(36) NULL"], ["rides", "recurrence_rule", "VARCHAR(191) NOT NULL DEFAULT 'none'"], ["rides", "started_at", "DATETIME(3) NULL"], ["rides", "completed_at", "DATETIME(3) NULL"], ["booking_passengers", "onboarding_status", "VARCHAR(191) NOT NULL DEFAULT 'pending'"], ["booking_passengers", "onboarded_at", "DATETIME(3) NULL"], ["booking_passengers", "dropped_off_at", "DATETIME(3) NULL"], ["booking_passengers", "onboarded_by_profile_id", "CHAR(36) NULL"], ["booking_passengers", "dropped_off_by_profile_id", "CHAR(36) NULL"], ["email_gateway_configs", "support_smtp_host", "VARCHAR(191) NOT NULL DEFAULT 'smtp.gmail.com'"], ["email_gateway_configs", "support_smtp_port", "INT NOT NULL DEFAULT 465"], ["email_gateway_configs", "support_smtp_secure", "TINYINT(1) NOT NULL DEFAULT 1"], ["email_gateway_configs", "support_smtp_user", "VARCHAR(191) NOT NULL DEFAULT 'info@ridemitra.live'"], ["email_gateway_configs", "support_smtp_pass", "VARCHAR(191) NOT NULL DEFAULT ''"], ["email_gateway_configs", "support_from_address", "VARCHAR(191) NOT NULL DEFAULT 'RideMitra Support <info@ridemitra.live>'"], ["email_gateway_configs", "reply_to", "VARCHAR(191) NOT NULL DEFAULT 'info@ridemitra.live'"]];
    for (const [table, column, definition] of columnUpgrades) {
      if (!existing.has(table)) continue;
      const colRows: any = await db.execute(sql`
        SELECT column_name AS column_name FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ${table} AND column_name = ${column}
      `);
      if (!(colRows.rows || []).length) {
        await db.execute(sql.raw(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`));
      }
    }
  } catch (err) {
    console.warn('ensureCoreAuthSchema warning:', err instanceof Error ? err.message : err);
  }
}

export async function runSeedIfEmpty(): Promise<void> {
  // 0. Self-heal core RBAC columns on live MySQL database
  await ensureCoreAuthSchema();

  // 1. Remove any legacy demo passengers, demo drivers, or demo rides
  await purgeAllDemoData();

  // 2. Ensure platform payment configuration exists
  const existingPaySettings = await db.select().from(platformPaymentSettings).limit(1);
  if (existingPaySettings.length === 0) {
    const upiId = 'ridemitra.settlements@upi';
    const accountHolder = 'RideMitra Mobility India';
    const qrCodeDataUrl = await generatePlatformUpiQr(
      upiId,
      accountHolder,
      undefined,
      'RideMitra Driver Commission Settlement'
    );
    await db.insert(platformPaymentSettings).values({
      upiId,
      accountHolderName: accountHolder,
      bankName: 'HDFC Bank (Hyderabad Jubilee Hills)',
      bankAccountNumber: '50200084910234',
      bankIfsc: 'HDFC0000512',
      paymentInstructions:
        'All RideMitra passenger fares (paid only after trip completion) and driver settlements are processed securely via our Online Payment Gateway.',
      qrCodeDataUrl,
    });
  }

  // 3. Ensure default 10% platform commission rule exists (zero demo users/rides seeded)
  const [{ value: commCount }] = await db.select({ value: count() }).from(commissionSettings);
  if (commCount === 0) {
    await db.insert(commissionSettings).values([
      {
        name: 'Standard 10% Commission Plan',
        commissionType: 'percentage',
        fixedAmountPaise: 0,
        percentageBps: 1000, // 10%
        minCommissionPaise: 0,
        maxCommissionPaise: 0,
        isDefault: true,
        isActive: true,
        effectiveFrom: new Date(),
      },
      {
        name: 'Daily Commute Flat ₹40 Plan',
        commissionType: 'fixed',
        fixedAmountPaise: 4000, // ₹40
        percentageBps: 0,
        minCommissionPaise: 0,
        maxCommissionPaise: 0,
        isDefault: false,
        isActive: true,
        effectiveFrom: new Date(),
      },
    ]);
  }

  // 4. Ensure default system & template Team Roles exist
  await db
    .insert(teamRoles)
    .values([
      {
        name: 'Super Administrator',
        slug: 'super_admin',
        description:
          'Unrestricted full access across the entire RideMitra platform, compliance, finance, and team role management.',
        permissions: ['all'],
        isSystem: true,
        isActive: true,
      },
      {
        name: 'KYC Compliance Officer',
        slug: 'compliance_officer',
        description:
          'Manage user Aadhaar/Alternative KYC reviews, compliance directory, account status, and permitted CSV exports.',
        permissions: ['dashboard', 'compliance_kyc', 'users', 'audit'],
        isSystem: false,
        isActive: true,
      },
      {
        name: 'Finance & Settlements Lead',
        slug: 'finance_lead',
        description:
          'Manage tripwise online payments, driver bank & UPI payouts & EOD settlements, commission rules, wallets, and revenue reports.',
        permissions: [
          'dashboard',
          'tripwise_payments',
          'payment_verification',
          'commissions',
          'upi_settings',
          'reports',
        ],
        isSystem: false,
        isActive: true,
      },
      {
        name: 'Operations & Ride Manager',
        slug: 'operations_manager',
        description:
          'Manage drivers, vehicles, rides, bookings, passengers, reviews, and support tickets.',
        permissions: [
          'dashboard',
          'drivers',
          'rides',
          'bookings',
          'passengers',
          'reviews',
          'tickets',
          'notifications',
        ],
        isSystem: false,
        isActive: true,
      },
    ])
    .onConflictDoNothing({ target: teamRoles.slug });
}
