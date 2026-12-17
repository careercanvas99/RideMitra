-- ============================================================================
-- RideMitra — Incremental SQL Updates for Supabase SQL Editor (2026-12-17)
-- Safe & Idempotent: Run this on top of an existing RideMitra database
--
-- Includes all recent updates:
--   1. No Admin Approval Required for New Accounts, Passengers & Drivers:
--      - `public.profiles.account_status` defaults to 'active'
--      - `public.driver_profiles.license_status` defaults to 'verified' (+ 'active' account_status)
--      - `public.vehicles.verification_status` defaults to 'verified'
--      - `public.vehicle_documents.verification_status` defaults to 'verified'
--      - Converts any existing 'pending' driver/vehicle/document rows to 'verified'
--      - Updates `public.handle_new_auth_user()` + `on_auth_user_created` trigger so
--        all new signups activate immediately with passenger profile + role
--   2. Super Admin Setup (`basam.abhishek9@gmail.com`):
--      - Confirms Auth user email if already registered
--      - Promotes profile to active `super_admin` and links `team_roles`
--      - Grants `super_admin` & `passenger` in `public.user_roles` + `passenger_profiles`
--   3. Hyderabad 1st-Priority Defaults & India Map Overview Performance Indexes:
--      - Ensures `profiles` (Hyderabad / Telangana) & `passenger_profiles` (Hyderabad) defaults
--      - Ensures partial index on `public.rides` for fast Find Ride + India Cities Map overview
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Instant Account, Passenger & Driver Activation (No Admin Approval Needed)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'user',
  ALTER COLUMN account_status SET DEFAULT 'active',
  ALTER COLUMN city SET DEFAULT 'Hyderabad',
  ALTER COLUMN state SET DEFAULT 'Telangana';

ALTER TABLE public.passenger_profiles
  ALTER COLUMN preferred_city SET DEFAULT 'Hyderabad';

ALTER TABLE public.driver_profiles
  ALTER COLUMN license_status SET DEFAULT 'verified',
  ALTER COLUMN account_status SET DEFAULT 'active';

UPDATE public.driver_profiles
SET license_status = 'verified',
    updated_at = now()
WHERE license_status = 'pending';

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

ALTER TABLE public.vehicles
  ALTER COLUMN verification_status SET DEFAULT 'verified';

UPDATE public.vehicles
SET verification_status = 'verified',
    updated_at = now()
WHERE verification_status = 'pending';

ALTER TABLE public.vehicle_documents
  ALTER COLUMN verification_status SET DEFAULT 'verified';

UPDATE public.vehicle_documents
SET verification_status = 'verified'
WHERE verification_status = 'pending';

-- Ensure every active profile gets instant passenger role + passenger profile if missing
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

-- Update auth.users sync trigger so new signups are immediately active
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
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'RideMitra User';
  END IF;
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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT OR UPDATE OF email, email_confirmed_at, raw_user_meta_data
  ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 2. Super Admin Setup for basam.abhishek9@gmail.com
-- ----------------------------------------------------------------------------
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

  -- Confirm auth user if registered
  SELECT id INTO v_auth_id
  FROM auth.users
  WHERE lower(email) = v_admin_email
  LIMIT 1;

  IF v_auth_id IS NOT NULL THEN
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, now()),
        updated_at = now()
    WHERE id = v_auth_id;
  END IF;

  -- Upsert / promote profile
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

-- ----------------------------------------------------------------------------
-- 3. Home Page, Find Ride & India Cities Map Overview Schema + Indexes
-- ----------------------------------------------------------------------------
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS recurrence_group_id uuid,
  ADD COLUMN IF NOT EXISTS recurrence_rule text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

CREATE INDEX IF NOT EXISTS rides_active_non_demo_idx
  ON public.rides (departure_time, origin_city, destination_city)
  WHERE is_demo = false AND status IN ('scheduled', 'active');

CREATE INDEX IF NOT EXISTS rides_active_cities_coords_idx
  ON public.rides (status, origin_city, destination_city, origin_lat, origin_lng, destination_lat, destination_lng)
  WHERE is_demo = false AND status IN ('scheduled', 'active');

CREATE INDEX IF NOT EXISTS bookings_active_non_demo_idx
  ON public.bookings (passenger_profile_id, created_at DESC)
  WHERE is_demo = false AND booking_status IN ('requested', 'accepted', 'confirmed');
