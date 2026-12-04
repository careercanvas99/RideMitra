-- ============================================================================
-- RideMitra: Complete Migration to Supabase Auth (auth.users + public.profiles)
-- Removes legacy custom password/session/Aadhaar auth tables and configures
-- Supabase Auth profile sync triggers, strict RLS policies, and privilege guards.
-- Safe & idempotent for Supabase SQL Editor & PostgreSQL migrations.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Remove legacy custom auth triggers, functions, and tables
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS on_auth_user_mobile_sync ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_email_sync ON auth.users;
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

-- ----------------------------------------------------------------------------
-- 2. Team Roles table (for Admin / Staff RBAC)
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

ALTER TABLE public.team_roles ADD COLUMN IF NOT EXISTS created_by_profile_id uuid;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_roles' AND column_name = 'created_by'
  ) THEN
    EXECUTE 'UPDATE public.team_roles SET created_by_profile_id = created_by WHERE created_by_profile_id IS NULL AND created_by IS NOT NULL';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Core public.profiles table linked to Supabase auth.users
--    Required columns: id (UUID), email, full_name, role, created_at, updated_at
--    Plus RideMitra & account governance fields (no password hashes ever stored)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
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

-- Upgrade existing profiles tables safely & drop obsolete legacy columns
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS team_role_id uuid REFERENCES public.team_roles(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS encrypted_username;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS encrypted_email;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_role_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_chk
      CHECK (char_length(btrim(role)) >= 2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_account_status_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_chk
      CHECK (account_status IN ('active', 'suspended', 'deactivated'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_email_nonempty_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_email_nonempty_chk
      CHECK (position('@' in email) > 1);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_uidx ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS profiles_role_idx ON public.profiles (role);
CREATE INDEX IF NOT EXISTS profiles_status_idx ON public.profiles (account_status);

UPDATE public.profiles
SET uid = regexp_replace(uid, '^supabase-', '')
WHERE uid LIKE 'supabase-%';

-- Ensure RideMitra secondary role & passenger tables exist
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_profile_role_uidx ON public.user_roles (profile_id, role);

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

-- ----------------------------------------------------------------------------
-- 4. Trusted Admin Check & Privilege-Escalation Protection
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE (p.id = auth.uid() OR p.uid = auth.uid()::text)
      AND p.account_status = 'active'
      AND (
        p.role IN ('admin', 'super_admin')
        OR p.team_role_id IS NOT NULL
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := COALESCE(auth.role(), '');
BEGIN
  -- Allow trusted database owners, service_role, or verified active admins
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR v_jwt_role = 'service_role'
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Profile ID cannot be modified.';
  END IF;
  IF NEW.uid IS DISTINCT FROM OLD.uid THEN
    RAISE EXCEPTION 'Profile UID cannot be modified.';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Email changes must go through Supabase Auth verification.';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Unauthorized: Users cannot modify their own role.';
  END IF;
  IF NEW.team_role_id IS DISTINCT FROM OLD.team_role_id THEN
    RAISE EXCEPTION 'Unauthorized: Users cannot assign team roles.';
  END IF;
  IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    RAISE EXCEPTION 'Unauthorized: Users cannot alter account status.';
  END IF;
  IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
    RAISE EXCEPTION 'Unauthorized: Email verification is managed by Supabase Auth.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ----------------------------------------------------------------------------
-- 5. Automatic Profile Creation & Email Verification Sync on auth.users
--    Strictly assigns role = 'user' on sign-up (never trusts client metadata)
-- ----------------------------------------------------------------------------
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
  v_full_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(v_email, '@', 1)
  );
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'RideMitra User';
  END IF;
  v_city := COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'city'), ''), 'Hyderabad');
  v_phone := COALESCE(btrim(NEW.raw_user_meta_data->>'phone'), '');
  v_verified := (NEW.email_confirmed_at IS NOT NULL);

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE id = NEW.id
     OR uid = NEW.id::text
     OR lower(email) = v_email
  LIMIT 1;

  IF v_profile_id IS NOT NULL THEN
    UPDATE public.profiles
    SET
      uid = NEW.id::text,
      email = v_email,
      full_name = COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), public.profiles.full_name),
      email_verified = (public.profiles.email_verified OR v_verified),
      updated_at = now()
    WHERE id = v_profile_id;
  ELSE
    INSERT INTO public.profiles (
      id,
      uid,
      email,
      full_name,
      role,
      account_status,
      phone,
      city,
      email_verified,
      created_at,
      updated_at
    )
    VALUES (
      NEW.id,
      NEW.id::text,
      v_email,
      v_full_name,
      'user',
      'active',
      v_phone,
      v_city,
      v_verified,
      COALESCE(NEW.created_at, now()),
      now()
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
-- 6. Row-Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passenger_profiles ENABLE ROW LEVEL SECURITY;

-- Profiles: users only access & update their own non-privileged profile; admins can read/manage
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR uid = auth.uid()::text);

DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin
  ON public.profiles FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND uid = auth.uid()::text
    AND role = 'user'
    AND team_role_id IS NULL
    AND account_status = 'active'
  );

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR uid = auth.uid()::text)
  WITH CHECK (id = auth.uid() OR uid = auth.uid()::text);

DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- User Roles: read own or admin; only admins / triggers grant roles
DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
CREATE POLICY user_roles_select_own
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (
    profile_id IN (SELECT id FROM public.profiles WHERE id = auth.uid() OR uid = auth.uid()::text)
    OR public.is_admin()
  );

-- Passenger Profiles: read/update own or admin
DROP POLICY IF EXISTS passenger_profiles_select_own ON public.passenger_profiles;
CREATE POLICY passenger_profiles_select_own
  ON public.passenger_profiles FOR SELECT
  TO authenticated
  USING (
    profile_id IN (SELECT id FROM public.profiles WHERE id = auth.uid() OR uid = auth.uid()::text)
    OR public.is_admin()
  );

-- Team Roles: readable by admins only
DROP POLICY IF EXISTS team_roles_select_admin ON public.team_roles;
CREATE POLICY team_roles_select_admin
  ON public.team_roles FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Column-level privilege hardening against direct client escalation
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE UPDATE (role, team_role_id, account_status, email, email_verified) ON public.profiles FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.profiles FROM anon;
    REVOKE ALL ON public.team_roles FROM anon;
    REVOKE ALL ON public.user_roles FROM anon;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Seed default Team Roles & optionally elevate owner email if already in auth.users
-- ----------------------------------------------------------------------------
INSERT INTO public.team_roles (name, slug, description, permissions, is_system, is_active)
VALUES
  ('Super Administrator', 'super_admin', 'Unrestricted full access across the entire RideMitra platform, user management, finance, and team roles.', '["all"]'::jsonb, true, true),
  ('Operations & Ride Manager', 'operations_manager', 'Manage drivers, vehicles, rides, bookings, passengers, reviews, and support tickets.', '["dashboard","drivers","rides","bookings","passengers","reviews","tickets","notifications"]'::jsonb, false, true),
  ('Finance & Settlements Lead', 'finance_lead', 'Manage tripwise PayU payments, driver UPI settlements, commission rules, wallets, and revenue reports.', '["dashboard","tripwise_payments","payment_verification","commissions","upi_settings","reports"]'::jsonb, false, true),
  ('User & Compliance Moderator', 'compliance_officer', 'Manage registered users, account statuses, and security audit logs.', '["dashboard","users","audit"]'::jsonb, false, true)
ON CONFLICT (slug) DO NOTHING;

-- If basam.abhishek9@gmail.com already exists in auth.users / public.profiles, promote safely
UPDATE public.profiles
SET role = 'super_admin',
    account_status = 'active',
    updated_at = now()
WHERE lower(email) = 'basam.abhishek9@gmail.com';
