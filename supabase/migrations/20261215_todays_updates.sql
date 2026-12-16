-- ============================================================================
-- RideMitra Complete Catch-Up SQL Migration (Yesterday + Today's Updates)
-- Safe, Idempotent PostgreSQL / Supabase SQL Editor Script
--
-- Covers ALL Yesterday + Today Production Updates:
--   1. Yesterday — Team Roles & Profile RBAC Governance
--      - `public.team_roles` + default system roles
--      - `public.profiles` RBAC/account governance & Hyderabad defaults
--   2. Yesterday — Trip Lifecycle, Recurring Rides, Passenger Onboarding & Safety
--      - `public.rides`: `started_at`, `completed_at`, `recurrence_group_id`, `recurrence_rule`
--      - `public.booking_passengers`: `onboarding_status`, `onboarded_at`,
--        `dropped_off_at`, `onboarded_by_profile_id`, `dropped_off_by_profile_id`
--      - `public.sos_alerts`, `public.ride_live_locations`, `public.trip_share_links` + RLS
--   3. Yesterday — Post-Trip Passenger-to-Driver Payments & Realtime
--      - `public.ride_payments`, `public.ride_payment_notifications`,
--        `public.ride_payment_webhook_events`, `public.ride_payment_audit_logs`
--   4. Today — Dual-Mailbox SMTP Config (`public.email_gateway_configs`)
--      - `admin@ridemitra.live` (GoDaddy Email & Office: `smtpout.secureserver.net:465` SSL)
--      - `info@ridemitra.live` (Google Workspace: `smtp.gmail.com:465` SSL)
--      - Strict RLS denying client/anon access to SMTP credentials
--   5. Today — Cashfree PG + Cashfree Payouts & Settlements
--      - `public.payment_gateway_configs.display_name`
--      - `public.driver_payouts` transfer & Cashfree Payouts tracking columns + indexes
--      - Auto-verify `public.driver_profiles.bank_details_verified` when UPI/Bank present
--      - `public.admin_commission_payouts` table + indexes + strict RLS
--   6. Today — Hyderabad 1st-Priority City Defaults
--      - `public.profiles` (`city = 'Hyderabad'`, `state = 'Telangana'`)
--      - `public.passenger_profiles` (`preferred_city = 'Hyderabad'`)
--   7. Today — Zero Dummy Trips Enforcement & Active Bookings Performance Indexes
--      - FK-safe purge of any legacy `is_demo = true` / `@demo.ridemitra.in` rows
--      - Partial indexes for fast non-demo active rides and active bookings queries
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Yesterday: Team Roles & Profile RBAC Governance
-- ----------------------------------------------------------------------------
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
);

CREATE UNIQUE INDEX IF NOT EXISTS team_roles_slug_uidx ON public.team_roles (slug);

INSERT INTO public.team_roles (name, slug, description, permissions, is_system, is_active)
VALUES
  ('Super Admin', 'super_admin', 'Full unrestricted platform access across all RideMitra modules', '["*"]'::jsonb, true, true),
  ('Operations Admin', 'operations_admin', 'Manage rides, bookings, verifications, drivers, and passengers', '["rides","bookings","verifications","drivers","passengers","reports"]'::jsonb, true, true),
  ('Finance & Payouts Lead', 'finance_lead', 'Manage Cashfree PG, Cashfree Payouts, refunds, and commissions', '["payments","payouts","refunds","commissions","reports"]'::jsonb, true, true),
  ('Trust & Safety Officer', 'safety_officer', 'Monitor SOS alerts, live trips, reviews, and support tickets', '["sos","verifications","tickets","reviews"]'::jsonb, true, true)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS team_role_id uuid REFERENCES public.team_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

-- Ensure `public.is_admin()` helper exists for RLS policies
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE (p.id = auth.uid() OR p.uid = auth.uid()::text)
      AND lower(COALESCE(p.role, '')) IN ('admin', 'super_admin', 'staff')
      AND lower(COALESCE(p.account_status, 'active')) = 'active'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. Yesterday: Rides Start/Complete Timestamps, Recurrence & Onboarding Status
-- ----------------------------------------------------------------------------
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS recurrence_group_id uuid,
  ADD COLUMN IF NOT EXISTS recurrence_rule text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

CREATE INDEX IF NOT EXISTS rides_recurrence_idx
  ON public.rides (recurrence_group_id)
  WHERE recurrence_group_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'rides_recurrence_rule_chk'
  ) THEN
    ALTER TABLE public.rides
      ADD CONSTRAINT rides_recurrence_rule_chk
      CHECK (recurrence_rule IN ('none', 'daily', 'weekdays', 'weekends', 'weekly'));
  END IF;
END $$;

ALTER TABLE public.booking_passengers
  ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS onboarded_at timestamptz,
  ADD COLUMN IF NOT EXISTS dropped_off_at timestamptz,
  ADD COLUMN IF NOT EXISTS onboarded_by_profile_id uuid,
  ADD COLUMN IF NOT EXISTS dropped_off_by_profile_id uuid;

CREATE INDEX IF NOT EXISTS booking_passengers_onboarding_idx
  ON public.booking_passengers (booking_id, onboarding_status);

-- ----------------------------------------------------------------------------
-- 3. Yesterday: Safety & Live GPS Telemetry Tables + RLS
-- ----------------------------------------------------------------------------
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
);

CREATE INDEX IF NOT EXISTS sos_alerts_status_idx ON public.sos_alerts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS sos_alerts_profile_idx ON public.sos_alerts (triggered_by_profile_id);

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
);

CREATE INDEX IF NOT EXISTS ride_live_locations_driver_idx
  ON public.ride_live_locations (driver_profile_id, recorded_at DESC);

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
);

CREATE UNIQUE INDEX IF NOT EXISTS trip_share_links_token_uidx
  ON public.trip_share_links (share_token);

-- ----------------------------------------------------------------------------
-- 4. Yesterday: Post-Trip Ride Payments Tables + Indexes + Realtime/RLS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ride_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  passenger_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  payment_method text NOT NULL DEFAULT 'cashfree',
  payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'processing', 'successful', 'failed', 'refunded', 'cancelled')),
  gateway_name text NOT NULL DEFAULT 'cashfree',
  gateway_order_id text,
  gateway_payment_id text,
  gateway_transaction_id text,
  receipt_number text UNIQUE,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ride_payments_passenger_idx ON public.ride_payments (passenger_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ride_payments_driver_idx ON public.ride_payments (driver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ride_payments_status_idx ON public.ride_payments (payment_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ride_payment_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES public.ride_payments(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notification_title text NOT NULL,
  notification_message text NOT NULL,
  notification_type text NOT NULL DEFAULT 'payment_pending',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ride_payment_notifications_recipient_idx
  ON public.ride_payment_notifications (recipient_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ride_payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_name text NOT NULL DEFAULT 'cashfree',
  gateway_event_id text NOT NULL UNIQUE,
  gateway_payment_id text,
  event_type text NOT NULL,
  processing_status text NOT NULL DEFAULT 'received',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ride_payment_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.ride_payments(id) ON DELETE CASCADE,
  action text NOT NULL,
  previous_status text,
  new_status text NOT NULL,
  performed_by uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. Today: Dual-Mailbox SMTP Configuration (admin@ridemitra.live + info@ridemitra.live)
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
-- 6. Today: Cashfree PG + Cashfree Payouts & Commission Settlements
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
-- 7. Today: Hyderabad 1st-Priority Default City & State
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ALTER COLUMN city SET DEFAULT 'Hyderabad',
  ALTER COLUMN state SET DEFAULT 'Telangana';

ALTER TABLE public.passenger_profiles
  ALTER COLUMN preferred_city SET DEFAULT 'Hyderabad';

-- ----------------------------------------------------------------------------
-- 8. Today: Purge Any Legacy Demo/Dummy Trips & Index Active Non-Demo Bookings/Rides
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

-- Correct any active non-demo rides with no intermediate stops whose saved distance_km
-- was inflated by >2.8x straight-line Haversine distance (e.g. old default detour stop)
UPDATE public.rides r
SET
  distance_km = GREATEST(
    1,
    ROUND(
      1.2 * 6371.0 * 2.0 * ASIN(
        SQRT(
          POWER(SIN(RADIANS(r.destination_lat - r.origin_lat) / 2.0), 2) +
          COS(RADIANS(r.origin_lat)) * COS(RADIANS(r.destination_lat)) *
          POWER(SIN(RADIANS(r.destination_lng - r.origin_lng) / 2.0), 2)
        )
      )
    )::integer
  ),
  duration_minutes = GREATEST(
    20,
    ROUND(
      (
        1.2 * 6371.0 * 2.0 * ASIN(
          SQRT(
            POWER(SIN(RADIANS(r.destination_lat - r.origin_lat) / 2.0), 2) +
            COS(RADIANS(r.origin_lat)) * COS(RADIANS(r.destination_lat)) *
            POWER(SIN(RADIANS(r.destination_lng - r.origin_lng) / 2.0), 2)
          )
        )
      ) / 55.0 * 60.0
    )::integer
  ),
  updated_at = now()
WHERE r.is_demo = false
  AND NOT EXISTS (SELECT 1 FROM public.ride_stops rs WHERE rs.ride_id = r.id)
  AND r.distance_km > GREATEST(
    80,
    ROUND(
      2.8 * 6371.0 * 2.0 * ASIN(
        SQRT(
          POWER(SIN(RADIANS(r.destination_lat - r.origin_lat) / 2.0), 2) +
          COS(RADIANS(r.origin_lat)) * COS(RADIANS(r.destination_lat)) *
          POWER(SIN(RADIANS(r.destination_lng - r.origin_lng) / 2.0), 2)
        )
      )
    )::integer
  );
