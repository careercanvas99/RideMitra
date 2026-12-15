-- ============================================================================
-- RideMitra Migration: Today's Production Updates (2026-12-15)
-- Idempotent PostgreSQL / Supabase SQL Migration
--
-- Covers:
--   1. Dual-Mailbox SMTP Config (`public.email_gateway_configs`)
--      - admin@ridemitra.live (GoDaddy Email & Office: smtpout.secureserver.net:465 SSL)
--      - info@ridemitra.live (Google Workspace: smtp.gmail.com:465 SSL)
--      - Strict RLS denying client/anon access to SMTP secrets
--   2. Cashfree PG + Cashfree Payouts & Settlements
--      - `payment_gateway_configs.display_name`
--      - `driver_payouts` payout transfer & Cashfree Payouts tracking columns + indexes
--      - `admin_commission_payouts` table + indexes + strict RLS
--   3. Hyderabad 1st-Priority City Defaults
--      - `profiles.city = 'Hyderabad'`, `profiles.state = 'Telangana'`
--      - `passenger_profiles.preferred_city = 'Hyderabad'`
--   4. Zero Dummy Trips Enforcement & Active Bookings Performance Indexes
--      - FK-safe purge of any legacy `is_demo = true` / `@demo.ridemitra.in` rows
--      - Partial indexes for fast non-demo active rides and active bookings queries
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Dual-Mailbox SMTP Configuration (admin@ridemitra.live + info@ridemitra.live)
-- ----------------------------------------------------------------------------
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
);

ALTER TABLE public.email_gateway_configs
  ADD COLUMN IF NOT EXISTS support_smtp_host text NOT NULL DEFAULT 'smtp.gmail.com',
  ADD COLUMN IF NOT EXISTS support_smtp_port integer NOT NULL DEFAULT 465,
  ADD COLUMN IF NOT EXISTS support_smtp_secure boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS support_smtp_user text NOT NULL DEFAULT 'info@ridemitra.live',
  ADD COLUMN IF NOT EXISTS support_smtp_pass text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS support_from_address text NOT NULL DEFAULT 'RideMitra Support <info@ridemitra.live>',
  ADD COLUMN IF NOT EXISTS reply_to text NOT NULL DEFAULT 'info@ridemitra.live';

ALTER TABLE public.email_gateway_configs
  ALTER COLUMN provider SET DEFAULT 'smtp',
  ALTER COLUMN smtp_host SET DEFAULT 'smtpout.secureserver.net',
  ALTER COLUMN smtp_port SET DEFAULT 465,
  ALTER COLUMN smtp_secure SET DEFAULT true,
  ALTER COLUMN smtp_user SET DEFAULT 'admin@ridemitra.live',
  ALTER COLUMN from_address SET DEFAULT 'RideMitra <admin@ridemitra.live>',
  ALTER COLUMN support_smtp_host SET DEFAULT 'smtp.gmail.com',
  ALTER COLUMN support_smtp_port SET DEFAULT 465,
  ALTER COLUMN support_smtp_secure SET DEFAULT true,
  ALTER COLUMN support_smtp_user SET DEFAULT 'info@ridemitra.live',
  ALTER COLUMN support_from_address SET DEFAULT 'RideMitra Support <info@ridemitra.live>',
  ALTER COLUMN reply_to SET DEFAULT 'info@ridemitra.live';

ALTER TABLE public.email_gateway_configs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_gateway_configs FROM anon, authenticated;

DROP POLICY IF EXISTS "Deny client access to email_gateway_configs" ON public.email_gateway_configs;
CREATE POLICY "Deny client access to email_gateway_configs"
  ON public.email_gateway_configs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

INSERT INTO public.email_gateway_configs (
  provider,
  smtp_host,
  smtp_port,
  smtp_secure,
  smtp_user,
  from_address,
  support_smtp_host,
  support_smtp_port,
  support_smtp_secure,
  support_smtp_user,
  support_from_address,
  reply_to,
  is_active
)
VALUES (
  'smtp',
  'smtpout.secureserver.net',
  465,
  true,
  'admin@ridemitra.live',
  'RideMitra <admin@ridemitra.live>',
  'smtp.gmail.com',
  465,
  true,
  'info@ridemitra.live',
  'RideMitra Support <info@ridemitra.live>',
  'info@ridemitra.live',
  true
)
ON CONFLICT (provider) DO UPDATE
SET
  smtp_host = COALESCE(NULLIF(btrim(email_gateway_configs.smtp_host), ''), EXCLUDED.smtp_host),
  smtp_port = COALESCE(NULLIF(email_gateway_configs.smtp_port, 0), EXCLUDED.smtp_port),
  smtp_secure = COALESCE(email_gateway_configs.smtp_secure, EXCLUDED.smtp_secure),
  smtp_user = COALESCE(NULLIF(btrim(email_gateway_configs.smtp_user), ''), EXCLUDED.smtp_user),
  from_address = COALESCE(NULLIF(btrim(email_gateway_configs.from_address), ''), EXCLUDED.from_address),
  support_smtp_host = COALESCE(NULLIF(btrim(email_gateway_configs.support_smtp_host), ''), EXCLUDED.support_smtp_host),
  support_smtp_port = COALESCE(NULLIF(email_gateway_configs.support_smtp_port, 0), EXCLUDED.support_smtp_port),
  support_smtp_secure = COALESCE(email_gateway_configs.support_smtp_secure, EXCLUDED.support_smtp_secure),
  support_smtp_user = COALESCE(NULLIF(btrim(email_gateway_configs.support_smtp_user), ''), EXCLUDED.support_smtp_user),
  support_from_address = COALESCE(NULLIF(btrim(email_gateway_configs.support_from_address), ''), EXCLUDED.support_from_address),
  reply_to = COALESCE(NULLIF(btrim(email_gateway_configs.reply_to), ''), EXCLUDED.reply_to),
  updated_at = now();

-- ----------------------------------------------------------------------------
-- 2. Cashfree PG + Cashfree Payouts & Commission Settlements
-- ----------------------------------------------------------------------------
ALTER TABLE public.payment_gateway_configs
  ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT 'Online Payment';

ALTER TABLE public.driver_payouts
  ADD COLUMN IF NOT EXISTS payout_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_method text NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN IF NOT EXISTS transfer_mode text NOT NULL DEFAULT 'neft',
  ADD COLUMN IF NOT EXISTS immediate_sweep boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS beneficiary_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_masked text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS upi_or_bank_ref text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gateway_provider text NOT NULL DEFAULT 'ledger',
  ADD COLUMN IF NOT EXISTS gateway_transfer_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gateway_transfer_status text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS failure_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS eod_processed_at timestamptz;

CREATE INDEX IF NOT EXISTS driver_payouts_status_due_idx
  ON public.driver_payouts (payout_status, payout_due_at);

CREATE INDEX IF NOT EXISTS driver_payouts_gateway_transfer_idx
  ON public.driver_payouts (gateway_provider, gateway_transfer_id)
  WHERE gateway_transfer_id <> '';

-- Auto-mark self-service driver bank/UPI details as active when submitted
UPDATE public.driver_profiles
SET bank_details_verified = true,
    updated_at = now()
WHERE bank_details_verified = false
  AND (
    NULLIF(btrim(upi_id), '') IS NOT NULL
    OR (
      NULLIF(btrim(bank_account_number), '') IS NOT NULL
      AND NULLIF(btrim(bank_ifsc_code), '') IS NOT NULL
    )
  );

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
);

ALTER TABLE public.admin_commission_payouts
  ADD COLUMN IF NOT EXISTS gateway_provider text NOT NULL DEFAULT 'ledger',
  ADD COLUMN IF NOT EXISTS gateway_transfer_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gateway_transfer_status text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS admin_commission_payouts_settled_idx
  ON public.admin_commission_payouts (settled_at DESC);

CREATE INDEX IF NOT EXISTS admin_commission_payouts_method_idx
  ON public.admin_commission_payouts (transfer_method);

ALTER TABLE public.admin_commission_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_commission_payouts FROM anon, authenticated;

DROP POLICY IF EXISTS admin_commission_payouts_select_admin ON public.admin_commission_payouts;
CREATE POLICY admin_commission_payouts_select_admin
  ON public.admin_commission_payouts
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. Hyderabad 1st-Priority Default City & State
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ALTER COLUMN city SET DEFAULT 'Hyderabad',
  ALTER COLUMN state SET DEFAULT 'Telangana';

ALTER TABLE public.passenger_profiles
  ALTER COLUMN preferred_city SET DEFAULT 'Hyderabad';

-- ----------------------------------------------------------------------------
-- 4. Purge Any Legacy Demo/Dummy Trips & Index Active Non-Demo Bookings/Rides
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_demo_profile_ids uuid[];
  v_demo_ride_ids uuid[];
  v_demo_booking_ids uuid[];
  v_demo_driver_ids uuid[];
  v_demo_passenger_ids uuid[];
BEGIN
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
  INTO v_demo_profile_ids
  FROM public.profiles
  WHERE is_demo = true OR email ILIKE '%@demo.ridemitra.in';

  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
  INTO v_demo_driver_ids
  FROM public.driver_profiles
  WHERE is_demo = true OR profile_id = ANY(v_demo_profile_ids);

  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
  INTO v_demo_passenger_ids
  FROM public.passenger_profiles
  WHERE is_demo = true OR profile_id = ANY(v_demo_profile_ids);

  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
  INTO v_demo_ride_ids
  FROM public.rides
  WHERE is_demo = true OR driver_profile_id = ANY(v_demo_driver_ids);

  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
  INTO v_demo_booking_ids
  FROM public.bookings
  WHERE is_demo = true
     OR ride_id = ANY(v_demo_ride_ids)
     OR passenger_profile_id = ANY(v_demo_passenger_ids);

  DELETE FROM public.audit_logs WHERE is_demo = true OR actor_profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.refunds WHERE is_demo = true OR booking_id = ANY(v_demo_booking_ids);
  DELETE FROM public.driver_payouts WHERE is_demo = true OR booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids) OR driver_profile_id = ANY(v_demo_driver_ids);
  DELETE FROM public.trip_commissions WHERE is_demo = true OR booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids) OR driver_profile_id = ANY(v_demo_driver_ids);
  DELETE FROM public.commission_settlements WHERE is_demo = true OR driver_profile_id = ANY(v_demo_driver_ids);
  DELETE FROM public.payments WHERE is_demo = true OR booking_id = ANY(v_demo_booking_ids);
  DELETE FROM public.reviews WHERE is_demo = true OR booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids);
  DELETE FROM public.messages WHERE booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids) OR sender_profile_id = ANY(v_demo_profile_ids) OR receiver_profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.booking_passengers WHERE booking_id = ANY(v_demo_booking_ids);
  DELETE FROM public.trip_share_links WHERE booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids) OR created_by_profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.sos_alerts WHERE booking_id = ANY(v_demo_booking_ids) OR ride_id = ANY(v_demo_ride_ids) OR triggered_by_profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.ride_live_locations WHERE ride_id = ANY(v_demo_ride_ids) OR driver_profile_id = ANY(v_demo_driver_ids);
  DELETE FROM public.bookings WHERE id = ANY(v_demo_booking_ids);
  DELETE FROM public.ride_seats WHERE ride_id = ANY(v_demo_ride_ids);
  DELETE FROM public.ride_stops WHERE ride_id = ANY(v_demo_ride_ids);
  DELETE FROM public.rides WHERE id = ANY(v_demo_ride_ids);
  DELETE FROM public.vehicle_documents WHERE vehicle_id IN (SELECT id FROM public.vehicles WHERE driver_profile_id = ANY(v_demo_driver_ids));
  DELETE FROM public.vehicles WHERE is_demo = true OR driver_profile_id = ANY(v_demo_driver_ids);
  DELETE FROM public.support_tickets WHERE profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.notifications WHERE profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.user_roles WHERE profile_id = ANY(v_demo_profile_ids);
  DELETE FROM public.driver_profiles WHERE id = ANY(v_demo_driver_ids);
  DELETE FROM public.passenger_profiles WHERE id = ANY(v_demo_passenger_ids);
  DELETE FROM public.profiles WHERE id = ANY(v_demo_profile_ids);
END $$;

CREATE INDEX IF NOT EXISTS rides_active_non_demo_idx
  ON public.rides (departure_time, origin_city, destination_city)
  WHERE is_demo = false AND status IN ('scheduled', 'active');

CREATE INDEX IF NOT EXISTS bookings_active_non_demo_idx
  ON public.bookings (passenger_profile_id, created_at DESC)
  WHERE is_demo = false AND booking_status IN ('requested', 'accepted', 'confirmed');
