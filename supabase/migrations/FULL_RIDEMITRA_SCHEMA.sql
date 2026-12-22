-- ============================================================================
-- RideMitra — Complete Unified & Idempotent PostgreSQL / Supabase SQL Schema
-- Consolidates all schema, migrations, triggers, functions, RLS & seeds to date
-- Safe to run on both fresh databases and existing live RideMitra databases
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Cleanup Legacy Custom-Auth & Deprecated Gateway Tables (if any)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS on_auth_user_mobile_sync ON auth.users';
    EXECUTE 'DROP TRIGGER IF EXISTS on_auth_user_email_sync ON auth.users';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.handle_supabase_mobile_user();
DROP FUNCTION IF EXISTS public.handle_supabase_email_user();
DROP FUNCTION IF EXISTS public.validate_and_register_mobile_user(text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.validate_and_register_email_user(text, text, text, text, text, text, text, text, boolean);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'audit_logs'
  ) THEN
    ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_user_id_users_id_fk;
    ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_admin_user_id_admin_users_id_fk;
  END IF;
END $$;

DROP TABLE IF EXISTS public.user_sessions CASCADE;
DROP TABLE IF EXISTS public.password_reset_tokens CASCADE;
DROP TABLE IF EXISTS public.aadhaar_verifications CASCADE;
DROP TABLE IF EXISTS public.email_verifications CASCADE;
DROP TABLE IF EXISTS public.user_credentials CASCADE;
DROP TABLE IF EXISTS public.admin_users CASCADE;
DROP TABLE IF EXISTS public.users CASCADE;
DROP TABLE IF EXISTS public.payu_configs CASCADE;
DROP TABLE IF EXISTS public.paytm_configs CASCADE;

-- ----------------------------------------------------------------------------
-- 1. Team Roles (RBAC)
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

-- ----------------------------------------------------------------------------
-- 2. Core User Profiles (Linked to Supabase auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uid text NOT NULL UNIQUE,
  email text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'user',
  team_role_id uuid REFERENCES public.team_roles(id) ON DELETE SET NULL,
  account_status text NOT NULL DEFAULT 'active',
  department text NOT NULL DEFAULT '',
  phone text DEFAULT '',
  date_of_birth text DEFAULT '',
  address text DEFAULT '',
  gender text DEFAULT '',
  city text DEFAULT 'Hyderabad',
  state text DEFAULT 'Telangana',
  avatar_url text DEFAULT '',
  bio text DEFAULT '',
  mobile_verified boolean NOT NULL DEFAULT false,
  email_verified boolean NOT NULL DEFAULT false,
  emergency_contact_name text DEFAULT '',
  emergency_contact_phone text DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS team_role_id uuid REFERENCES public.team_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS date_of_birth text DEFAULT '',
  ADD COLUMN IF NOT EXISTS address text DEFAULT '',
  ADD COLUMN IF NOT EXISTS gender text DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS encrypted_username,
  DROP COLUMN IF EXISTS encrypted_email;

ALTER TABLE public.profiles
  ALTER COLUMN city SET DEFAULT 'Hyderabad',
  ALTER COLUMN state SET DEFAULT 'Telangana';

UPDATE public.profiles
SET uid = regexp_replace(uid, '^supabase-', '')
WHERE uid LIKE 'supabase-%';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_role_chk') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_chk CHECK (char_length(btrim(role)) >= 2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_account_status_chk') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_chk CHECK (account_status IN ('active', 'suspended', 'deactivated'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_email_nonempty_chk') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_email_nonempty_chk CHECK (position('@' in email) > 1);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_uidx ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS profiles_email_idx ON public.profiles (email);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON public.profiles (role);
CREATE INDEX IF NOT EXISTS profiles_status_idx ON public.profiles (account_status);

-- ----------------------------------------------------------------------------
-- 3. Multi-Role RBAC, Driver Profiles & Passenger Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_profile_role_uidx ON public.user_roles (profile_id, role);

CREATE TABLE IF NOT EXISTS public.driver_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  license_number text NOT NULL,
  license_status text NOT NULL DEFAULT 'verified',
  license_doc_url text DEFAULT '',
  aadhaar_last4 text DEFAULT '',
  total_trips integer NOT NULL DEFAULT 0,
  rating_avg integer NOT NULL DEFAULT 480,
  rating_count integer NOT NULL DEFAULT 0,
  instant_book_default boolean NOT NULL DEFAULT false,
  account_status text NOT NULL DEFAULT 'active',
  unpaid_completed_rides_count integer NOT NULL DEFAULT 0,
  pending_commission_paise integer NOT NULL DEFAULT 0,
  paid_commission_paise integer NOT NULL DEFAULT 0,
  restriction_reason text NOT NULL DEFAULT '',
  last_payment_verified_at timestamptz,
  bank_account_holder_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_ifsc_code text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  upi_id text NOT NULL DEFAULT '',
  bank_details_verified boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.driver_profiles
  ADD COLUMN IF NOT EXISTS bank_account_holder_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_details_verified boolean NOT NULL DEFAULT false;

ALTER TABLE public.driver_profiles
  ALTER COLUMN license_status SET DEFAULT 'verified';

UPDATE public.driver_profiles
SET license_status = 'verified', updated_at = now()
WHERE license_status = 'pending';

CREATE TABLE IF NOT EXISTS public.passenger_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  preferred_city text DEFAULT 'Hyderabad',
  rating_avg integer NOT NULL DEFAULT 490,
  rating_count integer NOT NULL DEFAULT 0,
  trips_completed integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.passenger_profiles
  ALTER COLUMN preferred_city SET DEFAULT 'Hyderabad';

-- ----------------------------------------------------------------------------
-- 4. Vehicles & Documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id) ON DELETE CASCADE,
  registration_number text NOT NULL UNIQUE,
  make_model text NOT NULL,
  vehicle_type text NOT NULL,
  color text NOT NULL DEFAULT 'Pearl White',
  seat_capacity integer NOT NULL DEFAULT 4,
  ac_available boolean NOT NULL DEFAULT true,
  photo_url text DEFAULT '',
  verification_status text NOT NULL DEFAULT 'verified',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vehicles
  ALTER COLUMN verification_status SET DEFAULT 'verified';

UPDATE public.vehicles
SET verification_status = 'verified', updated_at = now()
WHERE verification_status = 'pending';

CREATE TABLE IF NOT EXISTS public.vehicle_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  doc_number text NOT NULL,
  doc_url text DEFAULT '',
  expiry_date text DEFAULT '',
  verification_status text NOT NULL DEFAULT 'verified',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vehicle_documents
  ALTER COLUMN verification_status SET DEFAULT 'verified';

UPDATE public.vehicle_documents
SET verification_status = 'verified'
WHERE verification_status = 'pending';

CREATE INDEX IF NOT EXISTS vehicle_documents_status_idx ON public.vehicle_documents (verification_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Rides, Intermediate Stops & Individual Seats
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id),
  origin_city text NOT NULL,
  origin_address text NOT NULL,
  origin_lat double precision NOT NULL,
  origin_lng double precision NOT NULL,
  destination_city text NOT NULL,
  destination_address text NOT NULL,
  destination_lat double precision NOT NULL,
  destination_lng double precision NOT NULL,
  departure_time timestamptz NOT NULL,
  estimated_arrival_time timestamptz NOT NULL,
  distance_km integer NOT NULL DEFAULT 0,
  duration_minutes integer NOT NULL DEFAULT 0,
  route_polyline text DEFAULT '',
  total_seats integer NOT NULL,
  available_seats integer NOT NULL,
  price_per_seat_paise integer NOT NULL,
  total_trip_cost_paise integer NOT NULL,
  luggage_allowance text NOT NULL DEFAULT 'Medium cabin bag',
  music_preference text NOT NULL DEFAULT 'Soft / Hindi & Telugu',
  smoking_allowed boolean NOT NULL DEFAULT false,
  pets_allowed boolean NOT NULL DEFAULT false,
  women_only boolean NOT NULL DEFAULT false,
  instant_book boolean NOT NULL DEFAULT false,
  instructions text DEFAULT '',
  status text NOT NULL DEFAULT 'scheduled',
  started_at timestamptz,
  completed_at timestamptz,
  recurrence_group_id uuid,
  recurrence_rule text NOT NULL DEFAULT 'none',
  commission_override_type text,
  commission_override_value integer,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS recurrence_group_id uuid,
  ADD COLUMN IF NOT EXISTS recurrence_rule text NOT NULL DEFAULT 'none';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rides_recurrence_rule_chk') THEN
    ALTER TABLE public.rides
      ADD CONSTRAINT rides_recurrence_rule_chk
      CHECK (recurrence_rule IN ('none', 'daily', 'weekdays', 'weekends', 'weekly'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS rides_route_idx ON public.rides (origin_city, destination_city, departure_time);
CREATE INDEX IF NOT EXISTS rides_status_idx ON public.rides (status);
CREATE INDEX IF NOT EXISTS rides_recurrence_idx ON public.rides (recurrence_group_id) WHERE recurrence_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS rides_active_non_demo_idx
  ON public.rides (departure_time, origin_city, destination_city)
  WHERE is_demo = false AND status IN ('scheduled', 'active');
CREATE INDEX IF NOT EXISTS rides_active_cities_coords_idx
  ON public.rides (status, origin_city, destination_city, origin_lat, origin_lng, destination_lat, destination_lng)
  WHERE is_demo = false AND status IN ('scheduled', 'active');

CREATE TABLE IF NOT EXISTS public.ride_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  stop_order integer NOT NULL,
  city text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  estimated_arrival_offset_mins integer NOT NULL DEFAULT 0,
  segment_price_paise integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.ride_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  seat_number integer NOT NULL,
  seat_label text NOT NULL,
  status text NOT NULL DEFAULT 'available',
  booking_id uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS ride_seats_ride_num_uidx ON public.ride_seats (ride_id, seat_number);

-- ----------------------------------------------------------------------------
-- 6. Bookings & Co-Passenger Onboarding
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  passenger_profile_id uuid NOT NULL REFERENCES public.passenger_profiles(id),
  pickup_stop text NOT NULL,
  dropoff_stop text NOT NULL,
  seats_booked integer NOT NULL,
  subtotal_paise integer NOT NULL,
  admin_commission_paise integer NOT NULL,
  driver_net_paise integer NOT NULL,
  total_payable_paise integer NOT NULL,
  payment_method text NOT NULL DEFAULT 'cashfree',
  booking_status text NOT NULL DEFAULT 'requested',
  payment_status text NOT NULL DEFAULT 'pending_trip_start',
  cancellation_reason text DEFAULT '',
  cancelled_by text DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bookings
  ALTER COLUMN payment_method SET DEFAULT 'cashfree',
  ALTER COLUMN payment_status SET DEFAULT 'pending_trip_start';

CREATE INDEX IF NOT EXISTS bookings_ride_idx ON public.bookings (ride_id);
CREATE INDEX IF NOT EXISTS bookings_passenger_idx ON public.bookings (passenger_profile_id);
CREATE INDEX IF NOT EXISTS bookings_active_non_demo_idx
  ON public.bookings (passenger_profile_id, created_at DESC)
  WHERE is_demo = false AND booking_status IN ('requested', 'accepted', 'confirmed');

CREATE TABLE IF NOT EXISTS public.booking_passengers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  age integer NOT NULL DEFAULT 28,
  gender text NOT NULL DEFAULT 'Prefer not to say',
  seat_number integer NOT NULL,
  emergency_phone text DEFAULT '',
  onboarding_status text NOT NULL DEFAULT 'pending',
  onboarded_at timestamptz,
  dropped_off_at timestamptz,
  onboarded_by_profile_id uuid,
  dropped_off_by_profile_id uuid
);

ALTER TABLE public.booking_passengers
  ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS onboarded_at timestamptz,
  ADD COLUMN IF NOT EXISTS dropped_off_at timestamptz,
  ADD COLUMN IF NOT EXISTS onboarded_by_profile_id uuid,
  ADD COLUMN IF NOT EXISTS dropped_off_by_profile_id uuid;

CREATE INDEX IF NOT EXISTS booking_passengers_onboarding_idx
  ON public.booking_passengers (booking_id, onboarding_status);

-- ----------------------------------------------------------------------------
-- 7. Commissions, Settlements, Cashfree PG/Payouts & Email Config
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commission_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  commission_type text NOT NULL,
  fixed_amount_paise integer NOT NULL DEFAULT 0,
  percentage_bps integer NOT NULL DEFAULT 1000,
  min_commission_paise integer NOT NULL DEFAULT 0,
  max_commission_paise integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_payment_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  upi_id text NOT NULL,
  account_holder_name text NOT NULL,
  bank_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  payment_instructions text NOT NULL,
  qr_code_data_url text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commission_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id) ON DELETE CASCADE,
  amount_paise integer NOT NULL,
  utr_number text NOT NULL,
  screenshot_data_url text NOT NULL,
  commission_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ride_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'payment_verification',
  admin_notes text NOT NULL DEFAULT '',
  reviewed_by uuid,
  reviewed_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.trip_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  ride_id uuid NOT NULL REFERENCES public.rides(id),
  driver_profile_id uuid REFERENCES public.driver_profiles(id),
  passenger_profile_id uuid REFERENCES public.passenger_profiles(id),
  commission_setting_id uuid,
  applied_source text NOT NULL,
  commission_type text NOT NULL,
  commission_percentage integer NOT NULL DEFAULT 10,
  commission_rate_snapshot_bps integer NOT NULL DEFAULT 1000,
  commission_fixed_snapshot_paise integer NOT NULL DEFAULT 0,
  commissionable_amount_paise integer NOT NULL,
  admin_commission_paise integer NOT NULL,
  driver_net_paise integer NOT NULL,
  payment_method text NOT NULL DEFAULT 'cashfree',
  payment_reference text NOT NULL DEFAULT '',
  settlement_id uuid,
  status text NOT NULL DEFAULT 'pending',
  reversed_paise integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.trip_commissions ALTER COLUMN payment_method SET DEFAULT 'cashfree';

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  payment_ref text NOT NULL UNIQUE,
  utr_reference text NOT NULL DEFAULT '',
  payment_method text NOT NULL DEFAULT 'cashfree',
  amount_paise integer NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'pending',
  collected_by_driver boolean NOT NULL DEFAULT false,
  verified_server_side boolean NOT NULL DEFAULT false,
  raw_payload jsonb DEFAULT '{}'::jsonb,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.payments ALTER COLUMN payment_method SET DEFAULT 'cashfree';

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  amount_paise integer NOT NULL,
  commission_reversed_paise integer NOT NULL DEFAULT 0,
  reason text NOT NULL,
  refund_reference text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  processed_by uuid,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refunds_status_idx ON public.refunds (status, created_at DESC);
CREATE INDEX IF NOT EXISTS refunds_booking_idx ON public.refunds (booking_id);

CREATE TABLE IF NOT EXISTS public.driver_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id),
  ride_id uuid NOT NULL REFERENCES public.rides(id),
  gross_paise integer NOT NULL,
  commission_deducted_paise integer NOT NULL,
  net_payout_paise integer NOT NULL,
  payout_status text NOT NULL DEFAULT 'released',
  payout_due_at timestamptz,
  payout_method text NOT NULL DEFAULT 'bank_transfer',
  transfer_mode text NOT NULL DEFAULT 'neft',
  immediate_sweep boolean NOT NULL DEFAULT false,
  beneficiary_name text NOT NULL DEFAULT '',
  bank_account_masked text NOT NULL DEFAULT '',
  bank_ifsc_code text NOT NULL DEFAULT '',
  upi_or_bank_ref text DEFAULT '',
  gateway_provider text NOT NULL DEFAULT 'ledger',
  gateway_transfer_id text NOT NULL DEFAULT '',
  gateway_transfer_status text NOT NULL DEFAULT '',
  failure_reason text NOT NULL DEFAULT '',
  settled_at timestamptz,
  eod_processed_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE INDEX IF NOT EXISTS driver_payouts_status_due_idx ON public.driver_payouts (payout_status, payout_due_at);
CREATE INDEX IF NOT EXISTS driver_payouts_gateway_transfer_idx
  ON public.driver_payouts (gateway_provider, gateway_transfer_id) WHERE gateway_transfer_id <> '';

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

CREATE INDEX IF NOT EXISTS admin_commission_payouts_settled_idx ON public.admin_commission_payouts (settled_at DESC);
CREATE INDEX IF NOT EXISTS admin_commission_payouts_method_idx ON public.admin_commission_payouts (transfer_method);

CREATE TABLE IF NOT EXISTS public.payment_gateway_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL UNIQUE,
  display_name text NOT NULL DEFAULT 'Online Payment',
  environment text NOT NULL DEFAULT 'production',
  app_id text NOT NULL,
  secret_key text NOT NULL,
  api_version text NOT NULL DEFAULT '2023-08-01',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.payment_gateway_configs
  ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT 'Online Payment';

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

-- ----------------------------------------------------------------------------
-- 8. Reviews, Messages, Notifications, Support Tickets, Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  ride_id uuid NOT NULL REFERENCES public.rides(id),
  reviewer_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  reviewee_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  rating integer NOT NULL,
  comment text DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id),
  sender_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  receiver_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  body text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL DEFAULT 'booking',
  link text DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id),
  ride_id uuid,
  booking_id uuid,
  reported_profile_id uuid,
  category text NOT NULL DEFAULT 'general',
  subject text NOT NULL,
  description text NOT NULL,
  priority text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'open',
  admin_notes text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT 'system',
  actor_role text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb DEFAULT '{}'::jsonb,
  ip_address text DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs (created_at);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON public.audit_logs (actor_profile_id);

-- ----------------------------------------------------------------------------
-- 9. Safety & Live GPS Telemetry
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
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sos_alerts_status_chk') THEN
    ALTER TABLE public.sos_alerts ADD CONSTRAINT sos_alerts_status_chk CHECK (status IN ('active', 'acknowledged', 'resolved'));
  END IF;
END $$;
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
CREATE INDEX IF NOT EXISTS ride_live_locations_driver_idx ON public.ride_live_locations (driver_profile_id, recorded_at DESC);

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
CREATE UNIQUE INDEX IF NOT EXISTS trip_share_links_token_uidx ON public.trip_share_links (share_token);
CREATE INDEX IF NOT EXISTS trip_share_links_ride_idx ON public.trip_share_links (ride_id, is_active);

-- ----------------------------------------------------------------------------
-- 10. Post-Trip Ride Payments, Notifications, Webhooks & Audit Trail
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ride_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  passenger_id uuid NOT NULL,
  driver_id uuid NOT NULL,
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
CREATE UNIQUE INDEX IF NOT EXISTS ride_payments_gateway_order_uidx ON public.ride_payments (gateway_order_id) WHERE gateway_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ride_payments_one_success_per_booking_uidx ON public.ride_payments (booking_id) WHERE payment_status = 'successful';

CREATE TABLE IF NOT EXISTS public.ride_payment_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES public.ride_payments(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL,
  sender_id uuid,
  notification_title text NOT NULL,
  notification_message text NOT NULL,
  notification_type text NOT NULL DEFAULT 'payment_pending'
    CHECK (notification_type IN ('payment_pending','payment_processing','payment_received','payment_confirmed','payment_failed','payment_refunded')),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ride_payment_notifications_recipient_idx ON public.ride_payment_notifications (recipient_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS ride_payment_notifications_booking_idx ON public.ride_payment_notifications (booking_id, created_at DESC);

DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ride_payments_passenger_id_fkey' AND conrelid = 'public.ride_payments'::regclass) THEN
      ALTER TABLE public.ride_payments
        ADD CONSTRAINT ride_payments_passenger_id_fkey FOREIGN KEY (passenger_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ride_payments_driver_id_fkey' AND conrelid = 'public.ride_payments'::regclass) THEN
      ALTER TABLE public.ride_payments
        ADD CONSTRAINT ride_payments_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ride_payment_notifications_recipient_id_fkey' AND conrelid = 'public.ride_payment_notifications'::regclass) THEN
      ALTER TABLE public.ride_payment_notifications
        ADD CONSTRAINT ride_payment_notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ride_payment_notifications_sender_id_fkey' AND conrelid = 'public.ride_payment_notifications'::regclass) THEN
      ALTER TABLE public.ride_payment_notifications
        ADD CONSTRAINT ride_payment_notifications_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.ride_payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_name text NOT NULL DEFAULT 'cashfree',
  gateway_event_id text NOT NULL UNIQUE,
  gateway_payment_id text,
  event_type text NOT NULL,
  processing_status text NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ride_payment_webhook_events_status_idx ON public.ride_payment_webhook_events (processing_status, created_at DESC);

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
CREATE INDEX IF NOT EXISTS ride_payment_audit_logs_payment_idx ON public.ride_payment_audit_logs (payment_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. Database Functions & Triggers (Auth Sync, Escalation Guard, Post-Trip Payments)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_admin()
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, auth
      AS $body$
        SELECT EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE (p.id = auth.uid() OR p.uid = auth.uid()::text)
            AND lower(COALESCE(p.account_status, 'active')) = 'active'
            AND (
              lower(COALESCE(p.role, '')) IN ('admin', 'super_admin', 'staff')
              OR p.team_role_id IS NOT NULL
            )
        );
      $body$;
    $fn$;
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_admin()
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $body$
        SELECT current_user IN ('postgres', 'supabase_admin', 'service_role');
      $body$;
    $fn$;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := '';
BEGIN
  IF to_regprocedure('auth.role()') IS NOT NULL THEN
    EXECUTE 'SELECT COALESCE(auth.role(), '''')' INTO v_jwt_role;
  END IF;
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR v_jwt_role = 'service_role'
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Profile ID cannot be modified.'; END IF;
  IF NEW.uid IS DISTINCT FROM OLD.uid THEN RAISE EXCEPTION 'Profile UID cannot be modified.'; END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN RAISE EXCEPTION 'Email changes must go through Supabase Auth verification.'; END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN RAISE EXCEPTION 'Unauthorized: Users cannot modify their own role.'; END IF;
  IF NEW.team_role_id IS DISTINCT FROM OLD.team_role_id THEN RAISE EXCEPTION 'Unauthorized: Users cannot assign team roles.'; END IF;
  IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN RAISE EXCEPTION 'Unauthorized: Users cannot alter account status.'; END IF;
  IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN RAISE EXCEPTION 'Unauthorized: Email verification is managed by Supabase Auth.'; END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_full_name text;
  v_city text;
  v_phone text;
  v_verified boolean;
  v_profile_id uuid;
BEGIN
  IF COALESCE(btrim(NEW.email), '') = '' THEN
    RETURN NEW;
  END IF;

  v_email := lower(btrim(NEW.email));
  v_full_name := COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(v_email, '@', 1));
  IF char_length(v_full_name) < 2 THEN v_full_name := 'RideMitra User'; END IF;
  v_city := COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'city'), ''), 'Hyderabad');
  v_phone := COALESCE(btrim(NEW.raw_user_meta_data->>'phone'), '');
  v_verified := (NEW.email_confirmed_at IS NOT NULL);

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE id = NEW.id OR uid = NEW.id::text OR lower(email) = v_email
  LIMIT 1;

  IF v_profile_id IS NOT NULL THEN
    UPDATE public.profiles
    SET uid = NEW.id::text,
        email = v_email,
        full_name = COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), public.profiles.full_name),
        account_status = CASE
          WHEN public.profiles.account_status IN ('suspended', 'deactivated') THEN public.profiles.account_status
          ELSE 'active'
        END,
        email_verified = (public.profiles.email_verified OR v_verified),
        updated_at = now()
    WHERE id = v_profile_id;
  ELSE
    INSERT INTO public.profiles (
      id, uid, email, full_name, role, account_status, phone, city, state, email_verified, created_at, updated_at
    )
    VALUES (
      NEW.id, NEW.id::text, v_email, v_full_name, 'user', 'active', v_phone, v_city, 'Telangana', v_verified,
      COALESCE(NEW.created_at, now()), now()
    )
    RETURNING id INTO v_profile_id;
  END IF;

  INSERT INTO public.user_roles (profile_id, role)
  VALUES (v_profile_id, 'passenger')
  ON CONFLICT (profile_id, role) DO NOTHING;

  INSERT INTO public.passenger_profiles (profile_id, preferred_city)
  VALUES (v_profile_id, v_city)
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users';
    EXECUTE '
      CREATE TRIGGER on_auth_user_created
        AFTER INSERT OR UPDATE OF email, email_confirmed_at, raw_user_meta_data
        ON auth.users
        FOR EACH ROW
        EXECUTE FUNCTION public.handle_new_auth_user()
    ';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_auth_uid_for_profile(p_profile_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid_text text;
  v_auth_id uuid;
BEGIN
  IF p_profile_id IS NULL THEN RETURN NULL; END IF;
  SELECT NULLIF(btrim(p.uid), '') INTO v_uid_text FROM public.profiles p WHERE p.id = p_profile_id LIMIT 1;
  IF to_regclass('auth.users') IS NOT NULL THEN
    IF v_uid_text IS NOT NULL AND v_uid_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      EXECUTE 'SELECT u.id FROM auth.users u WHERE u.id = $1::uuid LIMIT 1' INTO v_auth_id USING v_uid_text;
      IF v_auth_id IS NOT NULL THEN RETURN v_auth_id; END IF;
    END IF;
    EXECUTE 'SELECT u.id FROM auth.users u WHERE u.id = $1 LIMIT 1' INTO v_auth_id USING p_profile_id;
    RETURN v_auth_id;
  END IF;
  RETURN p_profile_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_ride_payment_receipt_number()
RETURNS text
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN 'RM-RCPT-' ||
    to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_guard_ride_payment_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := '';
  v_is_trusted boolean;
  v_ride_status text;
  v_booking_status text;
  v_expected_amount numeric(12,2);
  v_existing_success uuid;
BEGIN
  IF to_regprocedure('auth.role()') IS NOT NULL THEN
    EXECUTE 'SELECT COALESCE(auth.role(), '''')' INTO v_jwt_role;
  END IF;
  v_is_trusted := (current_user IN ('postgres', 'supabase_admin', 'service_role') OR v_jwt_role = 'service_role');
  IF NOT v_is_trusted THEN
    RAISE EXCEPTION 'Unauthorized: Payment records and statuses can only be modified by verified backend services.';
  END IF;

  SELECT r.status, b.booking_status, ROUND((COALESCE(b.total_payable_paise, b.subtotal_paise)::numeric / 100.0), 2)
  INTO v_ride_status, v_booking_status, v_expected_amount
  FROM public.bookings b
  JOIN public.rides r ON r.id = b.ride_id
  WHERE b.id = NEW.booking_id;

  IF v_ride_status IS NULL THEN RAISE EXCEPTION 'Booking or associated ride not found.'; END IF;
  IF v_ride_status <> 'completed' THEN RAISE EXCEPTION 'Payment cannot be initiated or processed before the trip is completed (current ride status: %).', v_ride_status; END IF;
  IF v_booking_status IN ('cancelled', 'rejected', 'requested') THEN RAISE EXCEPTION 'Payment is not allowed for booking status: %.', v_booking_status; END IF;
  IF v_expected_amount IS NULL OR v_expected_amount <= 0 THEN RAISE EXCEPTION 'Invalid booking payable amount.'; END IF;

  NEW.amount := v_expected_amount;
  NEW.currency := COALESCE(NULLIF(btrim(NEW.currency), ''), 'INR');
  NEW.gateway_name := COALESCE(NULLIF(btrim(NEW.gateway_name), ''), 'cashfree');
  NEW.updated_at := now();

  IF TG_OP = 'INSERT' AND NEW.payment_status = 'successful'
     AND COALESCE(btrim(NEW.gateway_transaction_id), '') = '' AND COALESCE(btrim(NEW.gateway_payment_id), '') = '' THEN
    RAISE EXCEPTION 'Payment cannot be marked successful without a verified gateway transaction reference.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.payment_status = 'successful' AND NEW.payment_status NOT IN ('successful', 'refunded') THEN
      RAISE EXCEPTION 'A successful payment cannot revert to %.', NEW.payment_status;
    END IF;
    IF OLD.payment_status <> 'successful' AND NEW.payment_status = 'successful'
       AND COALESCE(btrim(NEW.gateway_transaction_id), '') = '' AND COALESCE(btrim(NEW.gateway_payment_id), '') = '' THEN
      RAISE EXCEPTION 'Payment cannot be marked successful without verified gateway confirmation.';
    END IF;
  END IF;

  IF NEW.payment_status = 'successful' THEN
    SELECT id INTO v_existing_success
    FROM public.ride_payments
    WHERE booking_id = NEW.booking_id AND payment_status = 'successful' AND id <> NEW.id
    LIMIT 1;
    IF v_existing_success IS NOT NULL THEN
      RAISE EXCEPTION 'Duplicate payment blocked: booking % already has a successful payment.', NEW.booking_id;
    END IF;
    NEW.paid_at := COALESCE(NEW.paid_at, now());
    IF COALESCE(btrim(NEW.receipt_number), '') = '' THEN
      NEW.receipt_number := public.generate_ride_payment_receipt_number();
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_ride_payment_rules ON public.ride_payments;
CREATE TRIGGER trg_guard_ride_payment_rules
  BEFORE INSERT OR UPDATE ON public.ride_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_ride_payment_rules();

CREATE OR REPLACE FUNCTION public.fn_ride_payment_audit_and_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_passenger_name text;
  v_driver_name text;
  v_booking_ref text;
  v_amount_label text;
  v_action text;
  v_actor_uid uuid := NULL;
BEGIN
  IF TG_OP = 'INSERT' THEN v_action := 'PAYMENT_RECORD_CREATED';
  ELSIF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN v_action := 'STATUS_' || upper(NEW.payment_status);
  ELSE RETURN NEW;
  END IF;

  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE 'SELECT auth.uid()' INTO v_actor_uid;
  END IF;

  INSERT INTO public.ride_payment_audit_logs (payment_id, action, previous_status, new_status, performed_by, metadata)
  VALUES (
    NEW.id, v_action, CASE WHEN TG_OP = 'UPDATE' THEN OLD.payment_status ELSE NULL END, NEW.payment_status, v_actor_uid,
    jsonb_build_object(
      'booking_id', NEW.booking_id, 'amount', NEW.amount, 'gateway_name', NEW.gateway_name,
      'gateway_order_id', NEW.gateway_order_id, 'gateway_payment_id', NEW.gateway_payment_id,
      'gateway_transaction_id', NEW.gateway_transaction_id, 'payment_method', NEW.payment_method
    )
  );

  IF NEW.payment_status = 'successful' AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM 'successful') THEN
    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Passenger') INTO v_passenger_name
    FROM public.profiles p WHERE public.resolve_auth_uid_for_profile(p.id) = NEW.passenger_id LIMIT 1;
    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Driver') INTO v_driver_name
    FROM public.profiles p WHERE public.resolve_auth_uid_for_profile(p.id) = NEW.driver_id LIMIT 1;

    v_passenger_name := COALESCE(v_passenger_name, 'Passenger');
    v_driver_name := COALESCE(v_driver_name, 'Driver');
    v_booking_ref := upper(left(NEW.booking_id::text, 8));
    v_amount_label := trim(to_char(NEW.amount, 'FM999999990.##'));

    INSERT INTO public.ride_payment_notifications (payment_id, booking_id, recipient_id, sender_id, notification_title, notification_message, notification_type)
    VALUES (
      NEW.id, NEW.booking_id, NEW.driver_id, NEW.passenger_id,
      'Payment Received Successfully!',
      '₹' || v_amount_label || ' received from ' || v_passenger_name || ' for booking #' || v_booking_ref || '.',
      'payment_received'
    );

    INSERT INTO public.ride_payment_notifications (payment_id, booking_id, recipient_id, sender_id, notification_title, notification_message, notification_type)
    VALUES (
      NEW.id, NEW.booking_id, NEW.passenger_id, NEW.driver_id,
      'Payment Successful',
      'Paid ₹' || v_amount_label || ' to ' || v_driver_name || ' for booking #' || v_booking_ref || '. Receipt #' || COALESCE(NEW.receipt_number, v_booking_ref) || '.',
      'payment_confirmed'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ride_payment_audit_and_notify ON public.ride_payments;
CREATE TRIGGER trg_ride_payment_audit_and_notify
  AFTER INSERT OR UPDATE OF payment_status ON public.ride_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_ride_payment_audit_and_notify();

CREATE OR REPLACE FUNCTION public.fn_create_ride_payments_on_trip_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_booking record;
  v_passenger_uid uuid;
  v_driver_uid uuid;
  v_amount numeric(12,2);
  v_payment_id uuid;
  v_booking_ref text;
  v_amount_label text;
BEGIN
  IF NEW.status <> 'completed' OR OLD.status IS NOT DISTINCT FROM 'completed' THEN
    RETURN NEW;
  END IF;

  SELECT public.resolve_auth_uid_for_profile(dp.profile_id) INTO v_driver_uid
  FROM public.driver_profiles dp WHERE dp.id = NEW.driver_profile_id LIMIT 1;
  IF v_driver_uid IS NULL THEN RETURN NEW; END IF;

  FOR v_booking IN
    SELECT b.id, b.booking_status, b.total_payable_paise, b.subtotal_paise, pp.profile_id AS passenger_profile_uuid
    FROM public.bookings b
    JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id
    WHERE b.ride_id = NEW.id AND b.booking_status IN ('confirmed', 'completed')
  LOOP
    v_passenger_uid := public.resolve_auth_uid_for_profile(v_booking.passenger_profile_uuid);
    v_amount := ROUND((COALESCE(v_booking.total_payable_paise, v_booking.subtotal_paise)::numeric / 100.0), 2);
    IF v_passenger_uid IS NULL OR v_amount <= 0 THEN CONTINUE; END IF;

    INSERT INTO public.ride_payments (booking_id, passenger_id, driver_id, amount, currency, payment_method, payment_status, gateway_name)
    VALUES (v_booking.id, v_passenger_uid, v_driver_uid, v_amount, 'INR', 'cashfree', 'pending', 'cashfree')
    ON CONFLICT (booking_id) DO NOTHING
    RETURNING id INTO v_payment_id;

    IF v_payment_id IS NOT NULL THEN
      v_booking_ref := upper(left(v_booking.id::text, 8));
      v_amount_label := trim(to_char(v_amount, 'FM999999990.##'));
      INSERT INTO public.ride_payment_notifications (payment_id, booking_id, recipient_id, sender_id, notification_title, notification_message, notification_type)
      VALUES (
        v_payment_id, v_booking.id, v_passenger_uid, v_driver_uid,
        'Trip Completed — Payment Due',
        'Your trip ' || NEW.origin_city || ' → ' || NEW.destination_city || ' is completed. Please pay ₹' || v_amount_label || ' for booking #' || v_booking_ref || '.',
        'payment_pending'
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_create_ride_payments_on_trip_complete ON public.rides;
CREATE TRIGGER trg_create_ride_payments_on_trip_complete
  AFTER UPDATE OF status ON public.rides
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_create_ride_payments_on_trip_complete();

-- ----------------------------------------------------------------------------
-- 12. Enable Supabase Realtime Publication
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ride_payments') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ride_payments;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ride_payment_notifications') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ride_payment_notifications;
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 13. Row-Level Security (RLS) & Privilege Hardening
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passenger_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_commission_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_gateway_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_gateway_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sos_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_live_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN

    EXECUTE $policies$
      DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
      CREATE POLICY profiles_select_own ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR uid = auth.uid()::text);
      DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
      CREATE POLICY profiles_select_admin ON public.profiles FOR SELECT TO authenticated USING (public.is_admin());
      DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
      CREATE POLICY profiles_insert_own ON public.profiles FOR INSERT TO authenticated
        WITH CHECK (id = auth.uid() AND uid = auth.uid()::text AND role = 'user' AND team_role_id IS NULL AND account_status = 'active');
      DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
      CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated
        USING (id = auth.uid() OR uid = auth.uid()::text) WITH CHECK (id = auth.uid() OR uid = auth.uid()::text);
      DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
      CREATE POLICY profiles_update_admin ON public.profiles FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

      DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
      CREATE POLICY user_roles_select_own ON public.user_roles FOR SELECT TO authenticated
        USING (profile_id IN (SELECT id FROM public.profiles WHERE id = auth.uid() OR uid = auth.uid()::text) OR public.is_admin());

      DROP POLICY IF EXISTS passenger_profiles_select_own ON public.passenger_profiles;
      CREATE POLICY passenger_profiles_select_own ON public.passenger_profiles FOR SELECT TO authenticated
        USING (profile_id IN (SELECT id FROM public.profiles WHERE id = auth.uid() OR uid = auth.uid()::text) OR public.is_admin());

      DROP POLICY IF EXISTS team_roles_select_admin ON public.team_roles;
      CREATE POLICY team_roles_select_admin ON public.team_roles FOR SELECT TO authenticated USING (public.is_admin());

      DROP POLICY IF EXISTS vehicles_select_own_or_admin ON public.vehicles;
      CREATE POLICY vehicles_select_own_or_admin ON public.vehicles FOR SELECT TO authenticated
        USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.driver_profiles dp WHERE dp.id = vehicles.driver_profile_id AND dp.profile_id = auth.uid()));

      DROP POLICY IF EXISTS vehicle_docs_select_own_or_admin ON public.vehicle_documents;
      CREATE POLICY vehicle_docs_select_own_or_admin ON public.vehicle_documents FOR SELECT TO authenticated
        USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.vehicles v JOIN public.driver_profiles dp ON dp.id = v.driver_profile_id WHERE v.id = vehicle_documents.vehicle_id AND dp.profile_id = auth.uid()));

      DROP POLICY IF EXISTS driver_payouts_select_own_or_admin ON public.driver_payouts;
      CREATE POLICY driver_payouts_select_own_or_admin ON public.driver_payouts FOR SELECT TO authenticated
        USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.driver_profiles dp WHERE dp.id = driver_payouts.driver_profile_id AND dp.profile_id = auth.uid()));

      DROP POLICY IF EXISTS admin_commission_payouts_select_admin ON public.admin_commission_payouts;
      CREATE POLICY admin_commission_payouts_select_admin ON public.admin_commission_payouts FOR SELECT TO authenticated USING (public.is_admin());

      DROP POLICY IF EXISTS "Deny client access to payment_gateway_configs" ON public.payment_gateway_configs;
      CREATE POLICY "Deny client access to payment_gateway_configs" ON public.payment_gateway_configs FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

      DROP POLICY IF EXISTS "Deny client access to email_gateway_configs" ON public.email_gateway_configs;
      CREATE POLICY "Deny client access to email_gateway_configs" ON public.email_gateway_configs FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

      DROP POLICY IF EXISTS refunds_select_own_or_admin ON public.refunds;
      CREATE POLICY refunds_select_own_or_admin ON public.refunds FOR SELECT TO authenticated
        USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.bookings b JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id WHERE b.id = refunds.booking_id AND pp.profile_id = auth.uid()));

      DROP POLICY IF EXISTS support_tickets_select_own_or_admin ON public.support_tickets;
      CREATE POLICY support_tickets_select_own_or_admin ON public.support_tickets FOR SELECT TO authenticated USING (profile_id = auth.uid() OR public.is_admin());
      DROP POLICY IF EXISTS support_tickets_insert_own ON public.support_tickets;
      CREATE POLICY support_tickets_insert_own ON public.support_tickets FOR INSERT TO authenticated WITH CHECK (profile_id = auth.uid());

      DROP POLICY IF EXISTS sos_alerts_select_own_or_admin ON public.sos_alerts;
      CREATE POLICY sos_alerts_select_own_or_admin ON public.sos_alerts FOR SELECT TO authenticated USING (triggered_by_profile_id = auth.uid() OR public.is_admin());
      DROP POLICY IF EXISTS sos_alerts_insert_own ON public.sos_alerts;
      CREATE POLICY sos_alerts_insert_own ON public.sos_alerts FOR INSERT TO authenticated WITH CHECK (triggered_by_profile_id = auth.uid());
      DROP POLICY IF EXISTS sos_alerts_update_admin ON public.sos_alerts;
      CREATE POLICY sos_alerts_update_admin ON public.sos_alerts FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

      DROP POLICY IF EXISTS ride_live_locations_select_participants ON public.ride_live_locations;
      CREATE POLICY ride_live_locations_select_participants ON public.ride_live_locations FOR SELECT TO authenticated
        USING (
          public.is_admin()
          OR EXISTS (SELECT 1 FROM public.driver_profiles dp WHERE dp.id = driver_profile_id AND dp.profile_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.bookings b JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id WHERE b.ride_id = ride_live_locations.ride_id AND pp.profile_id = auth.uid() AND b.booking_status IN ('accepted', 'confirmed', 'completed'))
        );

      DROP POLICY IF EXISTS trip_share_links_select_own_or_admin ON public.trip_share_links;
      CREATE POLICY trip_share_links_select_own_or_admin ON public.trip_share_links FOR SELECT TO authenticated USING (created_by_profile_id = auth.uid() OR public.is_admin());

      DROP POLICY IF EXISTS ride_payments_select_own_or_admin ON public.ride_payments;
      CREATE POLICY ride_payments_select_own_or_admin ON public.ride_payments FOR SELECT TO authenticated USING (passenger_id = auth.uid() OR driver_id = auth.uid() OR public.is_admin());

      DROP POLICY IF EXISTS ride_payment_notifications_select_own_or_admin ON public.ride_payment_notifications;
      CREATE POLICY ride_payment_notifications_select_own_or_admin ON public.ride_payment_notifications FOR SELECT TO authenticated USING (recipient_id = auth.uid() OR public.is_admin());
      DROP POLICY IF EXISTS ride_payment_notifications_update_read_own ON public.ride_payment_notifications;
      CREATE POLICY ride_payment_notifications_update_read_own ON public.ride_payment_notifications FOR UPDATE TO authenticated USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());

      DROP POLICY IF EXISTS ride_payment_webhook_events_deny_clients ON public.ride_payment_webhook_events;
      CREATE POLICY ride_payment_webhook_events_deny_clients ON public.ride_payment_webhook_events FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

      DROP POLICY IF EXISTS ride_payment_audit_logs_select_own_or_admin ON public.ride_payment_audit_logs;
      CREATE POLICY ride_payment_audit_logs_select_own_or_admin ON public.ride_payment_audit_logs FOR SELECT TO authenticated
        USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.ride_payments rp WHERE rp.id = ride_payment_audit_logs.payment_id AND (rp.passenger_id = auth.uid() OR rp.driver_id = auth.uid())));
    $policies$;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.profiles, public.team_roles, public.user_roles, public.sos_alerts,
      public.ride_live_locations, public.trip_share_links, public.refunds, public.vehicle_documents,
      public.driver_payouts, public.admin_commission_payouts, public.support_tickets,
      public.payment_gateway_configs, public.email_gateway_configs, public.ride_payments,
      public.ride_payment_notifications, public.ride_payment_webhook_events, public.ride_payment_audit_logs FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE UPDATE (role, team_role_id, account_status, email, email_verified) ON public.profiles FROM authenticated;
    REVOKE ALL ON public.payment_gateway_configs, public.email_gateway_configs, public.ride_payment_webhook_events FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.admin_commission_payouts, public.ride_payments, public.ride_payment_audit_logs FROM authenticated;
    GRANT SELECT ON public.admin_commission_payouts, public.ride_payments, public.ride_payment_audit_logs TO authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.ride_payment_notifications FROM authenticated;
    GRANT SELECT ON public.ride_payment_notifications TO authenticated;
    GRANT UPDATE (is_read) ON public.ride_payment_notifications TO authenticated;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 14. Seed Defaults, Dual-Mailbox SMTP, Demo Purge & Distance Correction
-- ----------------------------------------------------------------------------
INSERT INTO public.team_roles (name, slug, description, permissions, is_system, is_active)
VALUES
  ('Super Admin', 'super_admin', 'Full unrestricted platform access across all RideMitra modules', '["*"]'::jsonb, true, true),
  ('Operations Admin', 'operations_admin', 'Manage rides, bookings, verifications, drivers, and passengers', '["rides","bookings","verifications","drivers","passengers","reports"]'::jsonb, true, true),
  ('Finance & Payouts Lead', 'finance_lead', 'Manage Cashfree PG, Cashfree Payouts, refunds, and commissions', '["payments","payouts","refunds","commissions","reports"]'::jsonb, true, true),
  ('Trust & Safety Officer', 'safety_officer', 'Monitor SOS alerts, live trips, reviews, and support tickets', '["sos","verifications","tickets","reviews"]'::jsonb, true, true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.commission_settings (
  name, commission_type, fixed_amount_paise, percentage_bps, min_commission_paise, max_commission_paise, is_default, is_active
)
SELECT 'Standard 10% Commission Plan', 'percentage', 0, 1000, 0, 0, true, true
WHERE NOT EXISTS (SELECT 1 FROM public.commission_settings WHERE is_default = true);

INSERT INTO public.email_gateway_configs (
  provider, smtp_host, smtp_port, smtp_secure, smtp_user, from_address,
  support_smtp_host, support_smtp_port, support_smtp_secure, support_smtp_user,
  support_from_address, reply_to, is_active
)
VALUES (
  'smtp', 'smtpout.secureserver.net', 465, true, 'admin@ridemitra.live', 'RideMitra <admin@ridemitra.live>',
  'smtp.gmail.com', 465, true, 'info@ridemitra.live',
  'RideMitra Support <info@ridemitra.live>', 'info@ridemitra.live', true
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

-- Ensure every active non-demo profile has passenger role and passenger profile
INSERT INTO public.user_roles (profile_id, role)
SELECT p.id, 'passenger'
FROM public.profiles p
WHERE p.is_demo = false
ON CONFLICT (profile_id, role) DO NOTHING;

INSERT INTO public.passenger_profiles (profile_id, preferred_city)
SELECT p.id, COALESCE(NULLIF(btrim(p.city), ''), 'Hyderabad')
FROM public.profiles p
WHERE p.is_demo = false
ON CONFLICT (profile_id) DO NOTHING;

-- Super Admin setup for basam.abhishek9@gmail.com
DO $$
DECLARE
  v_admin_email CONSTANT text := 'basam.abhishek9@gmail.com';
  v_auth_id uuid;
  v_profile_id uuid;
  v_super_role_id uuid;
BEGIN
  SELECT id INTO v_super_role_id
  FROM public.team_roles
  WHERE slug = 'super_admin'
  LIMIT 1;

  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1'
      INTO v_auth_id
      USING v_admin_email;

    IF v_auth_id IS NOT NULL THEN
      EXECUTE 'UPDATE auth.users SET email_confirmed_at = COALESCE(email_confirmed_at, now()), updated_at = now() WHERE id = $1'
        USING v_auth_id;
    END IF;
  END IF;

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE lower(email) = v_admin_email
     OR (v_auth_id IS NOT NULL AND (id = v_auth_id OR uid = v_auth_id::text))
  LIMIT 1;

  IF v_profile_id IS NOT NULL THEN
    UPDATE public.profiles
    SET uid = COALESCE(v_auth_id::text, uid),
        email = v_admin_email,
        role = 'super_admin',
        team_role_id = COALESCE(v_super_role_id, team_role_id),
        account_status = 'active',
        email_verified = true,
        updated_at = now()
    WHERE id = v_profile_id;
  ELSIF v_auth_id IS NOT NULL THEN
    INSERT INTO public.profiles (
      id, uid, email, full_name, role, team_role_id, account_status, city, state, email_verified, created_at, updated_at
    )
    VALUES (
      v_auth_id, v_auth_id::text, v_admin_email, 'Abhishek Basam', 'super_admin', v_super_role_id,
      'active', 'Hyderabad', 'Telangana', true, now(), now()
    )
    RETURNING id INTO v_profile_id;
  END IF;

  IF v_profile_id IS NOT NULL THEN
    INSERT INTO public.user_roles (profile_id, role)
    VALUES (v_profile_id, 'super_admin'), (v_profile_id, 'passenger')
    ON CONFLICT (profile_id, role) DO NOTHING;

    INSERT INTO public.passenger_profiles (profile_id, preferred_city)
    VALUES (v_profile_id, 'Hyderabad')
    ON CONFLICT (profile_id) DO NOTHING;
  END IF;
END $$;

UPDATE public.driver_profiles
SET bank_details_verified = true, updated_at = now()
WHERE bank_details_verified = false
  AND (NULLIF(btrim(upi_id), '') IS NOT NULL OR (NULLIF(btrim(bank_account_number), '') IS NOT NULL AND NULLIF(btrim(bank_ifsc_code), '') IS NOT NULL));

-- Purge any legacy demo/dummy rows safely
DO $$
DECLARE
  v_demo_profile_ids uuid[];
  v_demo_ride_ids uuid[];
  v_demo_booking_ids uuid[];
  v_demo_driver_ids uuid[];
  v_demo_passenger_ids uuid[];
BEGIN
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_demo_profile_ids FROM public.profiles WHERE is_demo = true OR email ILIKE '%@demo.ridemitra.in';
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_demo_driver_ids FROM public.driver_profiles WHERE is_demo = true OR profile_id = ANY(v_demo_profile_ids);
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_demo_passenger_ids FROM public.passenger_profiles WHERE is_demo = true OR profile_id = ANY(v_demo_profile_ids);
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_demo_ride_ids FROM public.rides WHERE is_demo = true OR driver_profile_id = ANY(v_demo_driver_ids);
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_demo_booking_ids FROM public.bookings WHERE is_demo = true OR ride_id = ANY(v_demo_ride_ids) OR passenger_profile_id = ANY(v_demo_passenger_ids);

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

-- Fix any active non-demo rides with zero intermediate stops whose stored distance_km exceeded 2.8x straight-line distance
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
