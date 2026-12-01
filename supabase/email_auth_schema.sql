-- ============================================================================
-- RideMitra: Supabase Email Authorization & Validated User Registration SQL
-- Removes legacy mobile-login triggers/functions and configures email auth
-- profile syncing, validation constraints, registration RPC, and RLS policies.
-- Safe & idempotent: can be run repeatedly in Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. Remove legacy mobile-login SQL triggers & functions
DROP TRIGGER IF EXISTS on_auth_user_mobile_sync ON auth.users;
DROP FUNCTION IF EXISTS public.handle_supabase_mobile_user();
DROP FUNCTION IF EXISTS public.validate_and_register_mobile_user(text, text, text, text, text, text, text);

-- 1. Core profiles table (email-first auth + registration fields)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uid text NOT NULL UNIQUE,
  full_name text NOT NULL,
  email text NOT NULL,
  encrypted_username text NOT NULL DEFAULT '',
  encrypted_email text NOT NULL DEFAULT '',
  phone text DEFAULT '',
  date_of_birth text DEFAULT '',
  address text DEFAULT '',
  gender text DEFAULT '',
  city text DEFAULT 'Hyderabad',
  state text DEFAULT 'Telangana',
  avatar_url text DEFAULT '',
  bio text DEFAULT '',
  mobile_verified boolean NOT NULL DEFAULT false,
  email_verified boolean NOT NULL DEFAULT true,
  emergency_contact_name text DEFAULT '',
  emergency_contact_phone text DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Upgrade existing installations cleanly
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS date_of_birth text DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS address text DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS gender text DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

-- Safe CHECK constraints for registration fields (allow '' on optional/legacy rows)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_full_name_nonempty_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_full_name_nonempty_chk
      CHECK (char_length(btrim(full_name)) >= 2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_email_nonempty_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_email_nonempty_chk
      CHECK (position('@' in email) > 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_dob_format_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_dob_format_chk
      CHECK (date_of_birth = '' OR date_of_birth ~ '^\d{4}-\d{2}-\d{2}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_gender_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_gender_chk
      CHECK (gender IN ('', 'male', 'female', 'other', 'prefer_not_to_say'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS profiles_email_idx ON public.profiles (lower(email));

-- 2. User Roles table
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('passenger', 'driver', 'super_admin')),
  granted_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_profile_role_uidx
  ON public.user_roles (profile_id, role);

-- 3. Passenger Profiles table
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

-- 4. Driver Profiles table
CREATE TABLE IF NOT EXISTS public.driver_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  license_number text NOT NULL,
  license_status text NOT NULL DEFAULT 'pending',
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
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Audit Logs table for Supabase Email logins & registrations
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT 'system',
  actor_role text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text NOT NULL DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Validated SQL email registration helper (validates Email, Full Name, DOB age 13-110, Address, Gender)
CREATE OR REPLACE FUNCTION public.validate_and_register_email_user(
  p_uid text,
  p_email text,
  p_full_name text,
  p_date_of_birth text,
  p_address text,
  p_gender text,
  p_city text DEFAULT 'Hyderabad',
  p_phone text DEFAULT '',
  p_email_verified boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_name text := btrim(COALESCE(p_full_name, ''));
  v_dob_text text := btrim(COALESCE(p_date_of_birth, ''));
  v_dob date;
  v_age integer;
  v_address text := btrim(COALESCE(p_address, ''));
  v_gender text := lower(btrim(COALESCE(p_gender, '')));
  v_city text := COALESCE(NULLIF(btrim(COALESCE(p_city, '')), ''), 'Hyderabad');
  v_phone text := btrim(COALESCE(p_phone, ''));
  v_profile_id uuid;
BEGIN
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please provide a valid email address.';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Full name must contain at least 2 characters.';
  END IF;

  IF v_dob_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'Date of birth must be in YYYY-MM-DD format.';
  END IF;

  v_dob := to_date(v_dob_text, 'YYYY-MM-DD');
  IF to_char(v_dob, 'YYYY-MM-DD') <> v_dob_text OR v_dob > CURRENT_DATE THEN
    RAISE EXCEPTION 'Please provide a valid past calendar date of birth.';
  END IF;

  v_age := date_part('year', age(CURRENT_DATE, v_dob))::integer;
  IF v_age < 13 OR v_age > 110 THEN
    RAISE EXCEPTION 'User age must be between 13 and 110 years (computed age: %).', v_age;
  END IF;

  IF v_gender NOT IN ('male', 'female', 'other', 'prefer_not_to_say') THEN
    RAISE EXCEPTION 'Gender must be one of: male, female, other, prefer_not_to_say.';
  END IF;

  IF char_length(v_address) < 4 THEN
    RAISE EXCEPTION 'Residential address must contain at least 4 characters.';
  END IF;

  INSERT INTO public.profiles (
    uid, full_name, email, phone, date_of_birth, address, gender, city, email_verified, updated_at
  )
  VALUES (
    p_uid, v_name, v_email, v_phone, v_dob_text, v_address, v_gender, v_city, COALESCE(p_email_verified, false), now()
  )
  ON CONFLICT (uid) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = CASE WHEN EXCLUDED.phone <> '' THEN EXCLUDED.phone ELSE public.profiles.phone END,
    date_of_birth = EXCLUDED.date_of_birth,
    address = EXCLUDED.address,
    gender = EXCLUDED.gender,
    city = EXCLUDED.city,
    email_verified = (public.profiles.email_verified OR EXCLUDED.email_verified),
    updated_at = now()
  RETURNING id INTO v_profile_id;

  INSERT INTO public.user_roles (profile_id, role)
  VALUES (v_profile_id, 'passenger')
  ON CONFLICT (profile_id, role) DO NOTHING;

  INSERT INTO public.passenger_profiles (profile_id, preferred_city)
  VALUES (v_profile_id, v_city)
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN v_profile_id;
END;
$$;

-- 7. Automatic sync trigger from Supabase Email Auth (auth.users) -> public.profiles
--    Syncs email confirmation status + registration metadata (full_name, date_of_birth, address, gender, city)
CREATE OR REPLACE FUNCTION public.handle_supabase_email_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text;
  v_email text;
  v_full_name text;
  v_dob text;
  v_address text;
  v_gender text;
  v_city text;
  v_phone text;
  v_profile_id uuid;
BEGIN
  IF COALESCE(btrim(NEW.email), '') = '' THEN
    RETURN NEW;
  END IF;

  v_uid := 'supabase-' || NEW.id::text;
  v_email := lower(btrim(NEW.email));
  v_full_name := COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(v_email, '@', 1));
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'RideMitra User';
  END IF;

  v_dob := COALESCE(btrim(NEW.raw_user_meta_data->>'date_of_birth'), '');
  IF v_dob !~ '^\d{4}-\d{2}-\d{2}$' THEN
    v_dob := '';
  END IF;

  v_address := COALESCE(btrim(NEW.raw_user_meta_data->>'address'), '');
  v_gender := COALESCE(lower(btrim(NEW.raw_user_meta_data->>'gender')), '');
  IF v_gender NOT IN ('male', 'female', 'other', 'prefer_not_to_say') THEN
    v_gender := '';
  END IF;

  v_city := COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'city'), ''), 'Hyderabad');
  v_phone := COALESCE(btrim(NEW.raw_user_meta_data->>'phone'), '');

  INSERT INTO public.profiles (
    uid,
    full_name,
    email,
    phone,
    date_of_birth,
    address,
    gender,
    city,
    email_verified,
    updated_at
  )
  VALUES (
    v_uid,
    v_full_name,
    v_email,
    v_phone,
    v_dob,
    v_address,
    v_gender,
    v_city,
    (NEW.email_confirmed_at IS NOT NULL),
    now()
  )
  ON CONFLICT (uid) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), public.profiles.full_name),
    phone = COALESCE(NULLIF(EXCLUDED.phone, ''), public.profiles.phone),
    date_of_birth = COALESCE(NULLIF(EXCLUDED.date_of_birth, ''), public.profiles.date_of_birth),
    address = COALESCE(NULLIF(EXCLUDED.address, ''), public.profiles.address),
    gender = COALESCE(NULLIF(EXCLUDED.gender, ''), public.profiles.gender),
    city = COALESCE(NULLIF(EXCLUDED.city, ''), public.profiles.city),
    email_verified = (public.profiles.email_verified OR EXCLUDED.email_verified),
    updated_at = now()
  RETURNING id INTO v_profile_id;

  INSERT INTO public.user_roles (profile_id, role)
  VALUES (v_profile_id, 'passenger')
  ON CONFLICT (profile_id, role) DO NOTHING;

  INSERT INTO public.passenger_profiles (profile_id, preferred_city)
  VALUES (v_profile_id, v_city)
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_sync ON auth.users;
CREATE TRIGGER on_auth_user_email_sync
  AFTER INSERT OR UPDATE OF email, email_confirmed_at, raw_user_meta_data
  ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_supabase_email_user();

-- 8. Row-Level Security (RLS) policies for Supabase client safety
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passenger_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT
  USING (uid = 'supabase-' || auth.uid()::text);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  USING (uid = 'supabase-' || auth.uid()::text)
  WITH CHECK (uid = 'supabase-' || auth.uid()::text);

DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
CREATE POLICY user_roles_select_own
  ON public.user_roles FOR SELECT
  USING (
    profile_id IN (
      SELECT id FROM public.profiles WHERE uid = 'supabase-' || auth.uid()::text
    )
  );

DROP POLICY IF EXISTS passenger_profiles_select_own ON public.passenger_profiles;
CREATE POLICY passenger_profiles_select_own
  ON public.passenger_profiles FOR SELECT
  USING (
    profile_id IN (
      SELECT id FROM public.profiles WHERE uid = 'supabase-' || auth.uid()::text
    )
  );
