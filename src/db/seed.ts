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
 * from PostgreSQL while keeping real registered users, live rides, and platform rules intact.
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
  try {
    const tableRows = await db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('team_roles', 'profiles', 'driver_profiles', 'driver_payouts', 'admin_commission_payouts', 'payment_gateway_configs', 'rides', 'booking_passengers')
    `);
    const existingTables = new Set(
      (tableRows.rows || []).map((r: any) => String(r.table_name || ''))
    );

    if (!existingTables.has('team_roles')) {
      await runOptionalDdl(sql`
        CREATE TABLE IF NOT EXISTS public.team_roles (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          name text NOT NULL UNIQUE,
          slug text NOT NULL UNIQUE,
          description text NOT NULL DEFAULT '',
          permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
          is_system boolean NOT NULL DEFAULT false,
          is_active boolean NOT NULL DEFAULT true,
          created_by_profile_id uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
    }

    if (!existingTables.has('payment_gateway_configs')) {
      await runOptionalDdl(sql`
        CREATE TABLE IF NOT EXISTS public.payment_gateway_configs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          provider text NOT NULL UNIQUE,
          display_name text NOT NULL DEFAULT 'Online Payment',
          environment text NOT NULL DEFAULT 'production',
          app_id text NOT NULL,
          secret_key text NOT NULL,
          api_version text NOT NULL DEFAULT '2025-01-01',
          is_active boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
    } else {
      const pgColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'payment_gateway_configs'
      `);
      const pgCols = new Set(
        (pgColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!pgCols.has('display_name')) {
        await runOptionalDdl(sql`ALTER TABLE public.payment_gateway_configs ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT 'Online Payment'`);
      }
    }

    if (existingTables.has('profiles')) {
      const profColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles'
      `);
      const profCols = new Set(
        (profColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!profCols.has('role')) {
        await runOptionalDdl(sql`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'`);
      }
      if (!profCols.has('team_role_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS team_role_id uuid`);
      }
      if (!profCols.has('account_status')) {
        await runOptionalDdl(sql`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'`);
      }
      if (!profCols.has('department')) {
        await runOptionalDdl(sql`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT ''`);
      }
      if (!profCols.has('last_login_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_login_at timestamptz`);
      }
    }

    if (existingTables.has('driver_profiles')) {
      const drvColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'driver_profiles'
      `);
      const drvCols = new Set(
        (drvColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!drvCols.has('bank_account_holder_name')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS bank_account_holder_name text NOT NULL DEFAULT ''`);
      }
      if (!drvCols.has('bank_account_number')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS bank_account_number text NOT NULL DEFAULT ''`);
      }
      if (!drvCols.has('bank_ifsc_code')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT ''`);
      }
      if (!drvCols.has('bank_name')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT ''`);
      }
      if (!drvCols.has('upi_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT ''`);
      }
      if (!drvCols.has('bank_details_verified')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_profiles ADD COLUMN IF NOT EXISTS bank_details_verified boolean NOT NULL DEFAULT false`);
      }
      // Driver bank & UPI details are self-service and active immediately without admin approval
      await runOptionalDdl(sql`
        UPDATE public.driver_profiles
        SET bank_details_verified = true
        WHERE bank_details_verified = false
          AND (
            NULLIF(TRIM(upi_id), '') IS NOT NULL
            OR (
              NULLIF(TRIM(bank_account_number), '') IS NOT NULL
              AND NULLIF(TRIM(bank_ifsc_code), '') IS NOT NULL
            )
          )
      `);
    }

    if (existingTables.has('driver_payouts')) {
      const dpColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'driver_payouts'
      `);
      const dpCols = new Set(
        (dpColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!dpCols.has('payout_due_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS payout_due_at timestamptz`);
      }
      if (!dpCols.has('payout_method')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS payout_method text NOT NULL DEFAULT 'bank_transfer'`);
      }
      if (!dpCols.has('beneficiary_name')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS beneficiary_name text NOT NULL DEFAULT ''`);
      }
      if (!dpCols.has('bank_account_masked')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS bank_account_masked text NOT NULL DEFAULT ''`);
      }
      if (!dpCols.has('bank_ifsc_code')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT ''`);
      }
      if (!dpCols.has('failure_reason')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS failure_reason text NOT NULL DEFAULT ''`);
      }
      if (!dpCols.has('eod_processed_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS eod_processed_at timestamptz`);
      }
      if (!dpCols.has('transfer_mode')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS transfer_mode text NOT NULL DEFAULT 'neft'`);
      }
      if (!dpCols.has('immediate_sweep')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS immediate_sweep boolean NOT NULL DEFAULT false`);
      }
      if (!dpCols.has('gateway_provider')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS gateway_provider text NOT NULL DEFAULT 'ledger'`);
      }
      if (!dpCols.has('gateway_transfer_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS gateway_transfer_id text NOT NULL DEFAULT ''`);
      }
      if (!dpCols.has('gateway_transfer_status')) {
        await runOptionalDdl(sql`ALTER TABLE public.driver_payouts ADD COLUMN IF NOT EXISTS gateway_transfer_status text NOT NULL DEFAULT ''`);
      }
    }

    if (!existingTables.has('admin_commission_payouts')) {
      await runOptionalDdl(sql`
        CREATE TABLE IF NOT EXISTS public.admin_commission_payouts (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          transfer_method text NOT NULL,
          amount_paise integer NOT NULL CHECK (amount_paise > 0),
          beneficiary_name text NOT NULL,
          bank_name text NOT NULL DEFAULT '',
          bank_account_number text NOT NULL DEFAULT '',
          bank_account_masked text NOT NULL DEFAULT '',
          bank_ifsc text NOT NULL DEFAULT '',
          upi_id text NOT NULL DEFAULT '',
          transfer_reference text NOT NULL UNIQUE,
          gateway_provider text NOT NULL DEFAULT 'ledger',
          gateway_transfer_id text NOT NULL DEFAULT '',
          gateway_transfer_status text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'released',
          notes text NOT NULL DEFAULT '',
          initiated_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
          initiated_by_email text NOT NULL DEFAULT '',
          settled_at timestamptz NOT NULL DEFAULT now(),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await runOptionalDdl(sql`
        CREATE INDEX IF NOT EXISTS admin_commission_payouts_settled_idx
        ON public.admin_commission_payouts (settled_at DESC)
      `);
      await runOptionalDdl(sql`
        CREATE INDEX IF NOT EXISTS admin_commission_payouts_method_idx
        ON public.admin_commission_payouts (transfer_method)
      `);
    } else {
      const acpColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'admin_commission_payouts'
      `);
      const acpCols = new Set(
        (acpColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!acpCols.has('gateway_provider')) {
        await runOptionalDdl(sql`ALTER TABLE public.admin_commission_payouts ADD COLUMN IF NOT EXISTS gateway_provider text NOT NULL DEFAULT 'ledger'`);
      }
      if (!acpCols.has('gateway_transfer_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.admin_commission_payouts ADD COLUMN IF NOT EXISTS gateway_transfer_id text NOT NULL DEFAULT ''`);
      }
      if (!acpCols.has('gateway_transfer_status')) {
        await runOptionalDdl(sql`ALTER TABLE public.admin_commission_payouts ADD COLUMN IF NOT EXISTS gateway_transfer_status text NOT NULL DEFAULT ''`);
      }
    }

    if (existingTables.has('rides')) {
      const rideColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'rides'
      `);
      const rideCols = new Set(
        (rideColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!rideCols.has('recurrence_group_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS recurrence_group_id uuid`);
      }
      if (!rideCols.has('recurrence_rule')) {
        await runOptionalDdl(sql`ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS recurrence_rule text NOT NULL DEFAULT 'none'`);
      }
      if (!rideCols.has('started_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS started_at timestamptz`);
      }
      if (!rideCols.has('completed_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS completed_at timestamptz`);
      }
    }

    if (existingTables.has('booking_passengers')) {
      const bpColsRes = await db.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'booking_passengers'
      `);
      const bpCols = new Set(
        (bpColsRes.rows || []).map((r: any) => String(r.column_name || ''))
      );
      if (!bpCols.has('onboarding_status')) {
        await runOptionalDdl(sql`ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'pending'`);
      }
      if (!bpCols.has('onboarded_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS onboarded_at timestamptz`);
      }
      if (!bpCols.has('dropped_off_at')) {
        await runOptionalDdl(sql`ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS dropped_off_at timestamptz`);
      }
      if (!bpCols.has('onboarded_by_profile_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS onboarded_by_profile_id uuid`);
      }
      if (!bpCols.has('dropped_off_by_profile_id')) {
        await runOptionalDdl(sql`ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS dropped_off_by_profile_id uuid`);
      }
    }

    await runOptionalDdl(sql`
      CREATE TABLE IF NOT EXISTS public.sos_alerts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ride_id uuid REFERENCES public.rides(id) ON DELETE SET NULL,
        booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
        triggered_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        reporter_role text NOT NULL DEFAULT 'passenger',
        lat double precision,
        lng double precision,
        location_label text NOT NULL DEFAULT '',
        notes text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'active',
        acknowledged_by uuid,
        admin_notes text NOT NULL DEFAULT '',
        resolved_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runOptionalDdl(sql`
      CREATE TABLE IF NOT EXISTS public.ride_live_locations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ride_id uuid NOT NULL UNIQUE REFERENCES public.rides(id) ON DELETE CASCADE,
        driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id) ON DELETE CASCADE,
        lat double precision NOT NULL,
        lng double precision NOT NULL,
        heading double precision,
        speed_kmh double precision,
        accuracy_meters double precision,
        is_active boolean NOT NULL DEFAULT true,
        recorded_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runOptionalDdl(sql`
      CREATE TABLE IF NOT EXISTS public.trip_share_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        share_token text NOT NULL UNIQUE,
        ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
        booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
        created_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        recipient_name text NOT NULL DEFAULT '',
        recipient_phone text NOT NULL DEFAULT '',
        is_active boolean NOT NULL DEFAULT true,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runOptionalDdl(sql`
      CREATE TABLE IF NOT EXISTS public.email_gateway_configs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        provider text NOT NULL UNIQUE DEFAULT 'smtp',
        smtp_host text NOT NULL DEFAULT 'smtpout.secureserver.net',
        smtp_port integer NOT NULL DEFAULT 465,
        smtp_secure boolean NOT NULL DEFAULT true,
        smtp_user text NOT NULL DEFAULT 'admin@ridemitra.live',
        smtp_pass text NOT NULL DEFAULT '',
        from_address text NOT NULL DEFAULT 'RideMitra <admin@ridemitra.live>',
        support_smtp_host text NOT NULL DEFAULT 'smtp.gmail.com',
        support_smtp_port integer NOT NULL DEFAULT 465,
        support_smtp_secure boolean NOT NULL DEFAULT true,
        support_smtp_user text NOT NULL DEFAULT 'info@ridemitra.live',
        support_smtp_pass text NOT NULL DEFAULT '',
        support_from_address text NOT NULL DEFAULT 'RideMitra Support <info@ridemitra.live>',
        reply_to text NOT NULL DEFAULT 'info@ridemitra.live',
        resend_api_key text NOT NULL DEFAULT '',
        is_active boolean NOT NULL DEFAULT true,
        updated_by uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_smtp_host text NOT NULL DEFAULT 'smtp.gmail.com'`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_smtp_port integer NOT NULL DEFAULT 465`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_smtp_secure boolean NOT NULL DEFAULT true`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_smtp_user text NOT NULL DEFAULT 'info@ridemitra.live'`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_smtp_pass text NOT NULL DEFAULT ''`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS support_from_address text NOT NULL DEFAULT 'RideMitra Support <info@ridemitra.live>'`);
    await runOptionalDdl(sql`ALTER TABLE public.email_gateway_configs ADD COLUMN IF NOT EXISTS reply_to text NOT NULL DEFAULT 'info@ridemitra.live'`);
    await runOptionalDdl(sql`ALTER TABLE public.profiles ALTER COLUMN city SET DEFAULT 'Hyderabad'`);
    await runOptionalDdl(sql`ALTER TABLE public.profiles ALTER COLUMN state SET DEFAULT 'Telangana'`);
    await runOptionalDdl(sql`ALTER TABLE public.passenger_profiles ALTER COLUMN preferred_city SET DEFAULT 'Hyderabad'`);
  } catch (err) {
    console.warn('ensureCoreAuthSchema warning:', err instanceof Error ? err.message : err);
  }
}

export async function runSeedIfEmpty(): Promise<void> {
  // 0. Self-heal core Supabase RBAC columns on live databases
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
