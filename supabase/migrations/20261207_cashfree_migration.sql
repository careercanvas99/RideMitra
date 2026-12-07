-- ============================================================================
-- RideMitra Migration: Remove PayU & Enable Cashfree PG + Driver Bank Payouts
-- ============================================================================

-- 1. Remove any legacy PayU gateway config tables or columns if present
DROP TABLE IF EXISTS public.payu_configs CASCADE;
DROP TABLE IF EXISTS public.paytm_configs CASCADE;

-- 2. Normalize all existing PayU / legacy payment references to Cashfree PG
UPDATE public.bookings
SET
  payment_method = 'cashfree',
  payment_status = CASE
    WHEN payment_status IN ('payu_paid', 'paytm_paid') THEN 'cashfree_paid'
    WHEN payment_status IN ('payu_pending', 'paytm_pending') THEN 'pending_trip_start'
    ELSE payment_status
  END,
  updated_at = now()
WHERE payment_method IN ('payu', 'paytm')
   OR payment_status IN ('payu_paid', 'paytm_paid', 'payu_pending', 'paytm_pending');

UPDATE public.payments
SET
  payment_method = 'cashfree',
  status = CASE
    WHEN status IN ('payu_paid', 'paytm_paid') THEN 'cashfree_paid'
    ELSE status
  END,
  updated_at = now()
WHERE payment_method IN ('payu', 'paytm')
   OR status IN ('payu_paid', 'paytm_paid');

UPDATE public.trip_commissions
SET
  payment_method = 'cashfree',
  updated_at = now()
WHERE payment_method IN ('payu', 'paytm');

UPDATE public.platform_payment_settings
SET
  payment_instructions = 'All RideMitra passenger fares (paid only after trip start) and driver settlements are processed via Cashfree Payment Gateway.',
  updated_at = now()
WHERE payment_instructions ILIKE '%payu%'
   OR payment_instructions ILIKE '%paytm%';

UPDATE public.team_roles
SET
  description = 'Manage tripwise Cashfree payments, driver bank payouts & EOD settlements, commission rules, wallets, and revenue reports.',
  updated_at = now()
WHERE slug = 'finance_lead';

-- 3. Update defaults so new bookings/payments default to Cashfree & post-trip-start flow
ALTER TABLE public.bookings
  ALTER COLUMN payment_method SET DEFAULT 'cashfree',
  ALTER COLUMN payment_status SET DEFAULT 'pending_trip_start';

ALTER TABLE public.payments
  ALTER COLUMN payment_method SET DEFAULT 'cashfree';

ALTER TABLE public.trip_commissions
  ALTER COLUMN payment_method SET DEFAULT 'cashfree';

-- 4. Create server-only Cashfree Payment Gateway credentials table
-- Protected by strict RLS so browser/anon/authenticated roles can NEVER read secret_key.
CREATE TABLE IF NOT EXISTS public.payment_gateway_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL UNIQUE,
  environment text NOT NULL DEFAULT 'production',
  app_id text NOT NULL,
  secret_key text NOT NULL,
  api_version text NOT NULL DEFAULT '2023-08-01',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_gateway_configs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_gateway_configs FROM anon, authenticated;

DROP POLICY IF EXISTS "Deny client access to payment_gateway_configs" ON public.payment_gateway_configs;
CREATE POLICY "Deny client access to payment_gateway_configs"
  ON public.payment_gateway_configs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- 5. Add Driver Bank Account details to driver_profiles for post-trip & EOD payouts
ALTER TABLE public.driver_profiles
  ADD COLUMN IF NOT EXISTS bank_account_holder_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS upi_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_details_verified boolean NOT NULL DEFAULT false;

-- 6. Add Bank & End-of-Day (EOD) settlement tracking columns to driver_payouts
ALTER TABLE public.driver_payouts
  ADD COLUMN IF NOT EXISTS payout_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_method text NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN IF NOT EXISTS beneficiary_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_masked text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_ifsc_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS failure_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS eod_processed_at timestamptz;

CREATE INDEX IF NOT EXISTS driver_payouts_status_due_idx
  ON public.driver_payouts (payout_status, payout_due_at);

-- 7. Seed/Update Cashfree Production Gateway Config (supply real credentials via parameterized SQL or Secrets)
-- INSERT INTO public.payment_gateway_configs (provider, environment, app_id, secret_key, api_version, is_active)
-- VALUES ('cashfree', 'production', '<CASHFREE_APP_ID>', '<CASHFREE_SECRET_KEY>', '2023-08-01', true)
-- ON CONFLICT (provider) DO UPDATE
-- SET environment = EXCLUDED.environment,
--     app_id = EXCLUDED.app_id,
--     secret_key = EXCLUDED.secret_key,
--     is_active = EXCLUDED.is_active,
--     updated_at = now();
