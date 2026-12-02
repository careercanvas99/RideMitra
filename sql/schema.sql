-- ============================================================================
-- RideMitra Secure Authentication, Registration & Aadhaar Verification Schema
-- Target Database: PostgreSQL 15+
-- Normalized tables: users, email_verifications, aadhaar_verifications,
-- password_reset_tokens, admin_users, user_sessions, audit_logs
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 1. Normalized Users table (Email as username, Argon2id password hash)
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  mobile_number text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  date_of_birth text NOT NULL,
  gender text NOT NULL DEFAULT '',
  address text NOT NULL,
  state text NOT NULL,
  city text NOT NULL,
  pin_code text NOT NULL,
  terms_accepted_at timestamptz NOT NULL DEFAULT now(),
  privacy_accepted_at timestamptz NOT NULL DEFAULT now(),
  email_verified boolean NOT NULL DEFAULT false,
  email_verified_at timestamptz,
  aadhaar_status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (aadhaar_status IN ('NOT_STARTED', 'PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED')),
  verification_method text NOT NULL DEFAULT 'aadhaar_provider'
    CHECK (verification_method IN ('aadhaar_provider', 'alternative_kyc')),
  account_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (account_status IN ('pending_verification', 'active', 'suspended')),
  suspension_reason text NOT NULL DEFAULT '',
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format_chk CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_pin_code_chk CHECK (pin_code ~ '^\d{6}$'),
  CONSTRAINT users_gender_chk CHECK (gender IN ('', 'male', 'female', 'other', 'prefer_not_to_say'))
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_uidx ON public.users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_mobile_uidx ON public.users (mobile_number);
CREATE INDEX IF NOT EXISTS users_aadhaar_status_idx ON public.users (aadhaar_status);
CREATE INDEX IF NOT EXISTS users_account_status_idx ON public.users (account_status);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Administrator Users table (separate admin auth store, Argon2id password hash)
CREATE TABLE IF NOT EXISTS public.admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'super_admin',
  team_role_id uuid,
  department text NOT NULL DEFAULT 'Platform Administration',
  phone text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_uidx ON public.admin_users (lower(email));

DROP TRIGGER IF EXISTS trg_admin_users_updated_at ON public.admin_users;
CREATE TRIGGER trg_admin_users_updated_at
  BEFORE UPDATE ON public.admin_users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Email Verifications table (hashed OTP & hashed link token + expiry)
CREATE TABLE IF NOT EXISTS public.email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  otp_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_verifications_user_idx ON public.email_verifications (user_id);
CREATE INDEX IF NOT EXISTS email_verifications_expires_idx ON public.email_verifications (expires_at);

-- 4. Aadhaar & Alternative Identity Verifications table
--    Strictly stores provider transaction/reference IDs & masked last-4 only;
--    NEVER stores full 12-digit Aadhaar numbers, Aadhaar OTPs, or Aadhaar passwords.
CREATE TABLE IF NOT EXISTS public.aadhaar_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider_name text NOT NULL DEFAULT '',
  provider_transaction_id text NOT NULL UNIQUE,
  provider_reference_id text NOT NULL DEFAULT '',
  verification_method text NOT NULL DEFAULT 'aadhaar_provider'
    CHECK (verification_method IN ('aadhaar_provider', 'alternative_kyc')),
  status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (status IN ('NOT_STARTED', 'PENDING', 'VERIFIED', 'FAILED', 'REJECTED', 'EXPIRED')),
  consent_accepted boolean NOT NULL DEFAULT false,
  consent_text_version text NOT NULL DEFAULT 'v1.0-uidai-compliant',
  consent_timestamp timestamptz,
  masked_aadhaar text NOT NULL DEFAULT ''
    CHECK (masked_aadhaar = '' OR masked_aadhaar ~ '^XXXX-XXXX-\d{4}$'),
  alternative_id_type text NOT NULL DEFAULT ''
    CHECK (alternative_id_type IN ('', 'driving_licence', 'passport', 'voter_id', 'pan_card')),
  alternative_id_last4 text NOT NULL DEFAULT '',
  alternative_reason text NOT NULL DEFAULT '',
  failure_reason text NOT NULL DEFAULT '',
  reviewed_by_admin_id uuid REFERENCES public.admin_users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS aadhaar_verifications_user_idx ON public.aadhaar_verifications (user_id);
CREATE INDEX IF NOT EXISTS aadhaar_verifications_status_idx ON public.aadhaar_verifications (status);

DROP TRIGGER IF EXISTS trg_aadhaar_verifications_updated_at ON public.aadhaar_verifications;
CREATE TRIGGER trg_aadhaar_verifications_updated_at
  BEFORE UPDATE ON public.aadhaar_verifications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Password Reset Tokens table (SHA-256 token hash, single-use, time-limited)
CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  requested_ip text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_user_idx ON public.password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS password_reset_expires_idx ON public.password_reset_tokens (expires_at);

-- 6. User & Admin Sessions table (HttpOnly cookie session hash + CSRF hash)
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  admin_user_id uuid REFERENCES public.admin_users(id) ON DELETE CASCADE,
  session_type text NOT NULL DEFAULT 'user' CHECK (session_type IN ('user', 'admin')),
  session_token_hash text NOT NULL UNIQUE,
  csrf_token_hash text NOT NULL,
  remember_me boolean NOT NULL DEFAULT false,
  ip_address text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_sessions_owner_chk CHECK (
    (session_type = 'user' AND user_id IS NOT NULL AND admin_user_id IS NULL) OR
    (session_type = 'admin' AND admin_user_id IS NOT NULL AND user_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON public.user_sessions (user_id);
CREATE INDEX IF NOT EXISTS user_sessions_admin_idx ON public.user_sessions (admin_user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expires_idx ON public.user_sessions (expires_at);

-- 7. Security Audit Logs table
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  admin_user_id uuid REFERENCES public.admin_users(id) ON DELETE SET NULL,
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

CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON public.audit_logs (user_id);
CREATE INDEX IF NOT EXISTS audit_logs_admin_idx ON public.audit_logs (admin_user_id);
