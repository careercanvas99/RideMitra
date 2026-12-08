-- ============================================================================
-- RideMitra Post-Trip Completion Passenger-to-Driver Payment System
-- Migration: 20261209_ride_payments_post_trip.sql
--
-- Features:
--   1. public.ride_payments (strict post-completion passenger->driver payments)
--   2. public.ride_payment_notifications (instant passenger & driver alerts)
--   3. public.ride_payment_webhook_events (idempotent webhook deduplication)
--   4. public.ride_payment_audit_logs (immutable payment status audit trail)
--   5. Authoritative PostgreSQL triggers & functions:
--      - Auto-create pending ride_payments when trip marks 'completed'
--      - Enforce post-completion rule (block payments before trip completes)
--      - Prevent duplicate successful payments & unauthorized status tampering
--      - Auto-write audit logs & notifications on verified status transitions
--   6. Enable Supabase Realtime on ride_payments & ride_payment_notifications
--   7. Strict RLS policies for Passenger, Driver, Admin, and Service Role
-- Safe & idempotent: preserves all existing tables, users, rides, & bookings.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Helper: Resolve auth.users UUID for any public.profiles row
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_auth_uid_for_profile(p_profile_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid_text text;
  v_auth_id uuid;
BEGIN
  IF p_profile_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT NULLIF(btrim(p.uid), '') INTO v_uid_text
  FROM public.profiles p
  WHERE p.id = p_profile_id
  LIMIT 1;

  IF v_uid_text IS NOT NULL AND v_uid_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT u.id INTO v_auth_id FROM auth.users u WHERE u.id = v_uid_text::uuid LIMIT 1;
    IF v_auth_id IS NOT NULL THEN
      RETURN v_auth_id;
    END IF;
  END IF;

  SELECT u.id INTO v_auth_id FROM auth.users u WHERE u.id = p_profile_id LIMIT 1;
  RETURN v_auth_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_ride_payment_receipt_number()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_candidate text;
BEGIN
  v_candidate :=
    'RM-RCPT-' ||
    to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  RETURN v_candidate;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. public.ride_payments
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

CREATE INDEX IF NOT EXISTS ride_payments_passenger_idx
  ON public.ride_payments (passenger_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ride_payments_driver_idx
  ON public.ride_payments (driver_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ride_payments_status_idx
  ON public.ride_payments (payment_status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS ride_payments_gateway_order_uidx
  ON public.ride_payments (gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ride_payments_one_success_per_booking_uidx
  ON public.ride_payments (booking_id)
  WHERE payment_status = 'successful';

-- ----------------------------------------------------------------------------
-- 2. public.ride_payment_notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ride_payment_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES public.ride_payments(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notification_title text NOT NULL,
  notification_message text NOT NULL,
  notification_type text NOT NULL DEFAULT 'payment_pending'
    CHECK (notification_type IN (
      'payment_pending',
      'payment_processing',
      'payment_received',
      'payment_confirmed',
      'payment_failed',
      'payment_refunded'
    )),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ride_payment_notifications_recipient_idx
  ON public.ride_payment_notifications (recipient_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS ride_payment_notifications_booking_idx
  ON public.ride_payment_notifications (booking_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. public.ride_payment_webhook_events
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS ride_payment_webhook_events_status_idx
  ON public.ride_payment_webhook_events (processing_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. public.ride_payment_audit_logs
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS ride_payment_audit_logs_payment_idx
  ON public.ride_payment_audit_logs (payment_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Authoritative Triggers & Business-Rule Enforcement Functions
-- ----------------------------------------------------------------------------

-- 5A. BEFORE INSERT OR UPDATE guard on public.ride_payments
--     - Blocks payment creation/processing unless the trip is marked 'completed'
--     - Enforces authoritative booking amount (total_payable_paise / 100.0)
--     - Prevents non-service-role clients from altering payment_status/amounts
--     - Prevents duplicate successful payments or reverting a successful payment
--     - Generates receipt_number & paid_at ONLY when verified backend sets 'successful'
CREATE OR REPLACE FUNCTION public.fn_guard_ride_payment_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_jwt_role text := COALESCE(auth.role(), '');
  v_is_trusted boolean := (
    current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR v_jwt_role = 'service_role'
  );
  v_ride_status text;
  v_booking_status text;
  v_expected_amount numeric(12,2);
  v_existing_success uuid;
BEGIN
  IF NOT v_is_trusted THEN
    RAISE EXCEPTION 'Unauthorized: Payment records and statuses can only be modified by verified backend services.';
  END IF;

  SELECT
    r.status,
    b.booking_status,
    ROUND((COALESCE(b.total_payable_paise, b.subtotal_paise)::numeric / 100.0), 2)
  INTO v_ride_status, v_booking_status, v_expected_amount
  FROM public.bookings b
  JOIN public.rides r ON r.id = b.ride_id
  WHERE b.id = NEW.booking_id;

  IF v_ride_status IS NULL THEN
    RAISE EXCEPTION 'Booking or associated ride not found.';
  END IF;

  IF v_ride_status <> 'completed' THEN
    RAISE EXCEPTION 'Payment cannot be initiated or processed before the trip is completed (current ride status: %).', v_ride_status;
  END IF;

  IF v_booking_status IN ('cancelled', 'rejected', 'requested') THEN
    RAISE EXCEPTION 'Payment is not allowed for booking status: %.', v_booking_status;
  END IF;

  IF v_expected_amount IS NULL OR v_expected_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid booking payable amount.';
  END IF;

  -- Enforce exact confirmed booking amount (never trust client-supplied values)
  NEW.amount := v_expected_amount;
  NEW.currency := COALESCE(NULLIF(btrim(NEW.currency), ''), 'INR');
  NEW.gateway_name := COALESCE(NULLIF(btrim(NEW.gateway_name), ''), 'cashfree');
  NEW.updated_at := now();

  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_status = 'successful' AND (COALESCE(btrim(NEW.gateway_transaction_id), '') = '' AND COALESCE(btrim(NEW.gateway_payment_id), '') = '') THEN
      RAISE EXCEPTION 'Payment cannot be marked successful without a verified gateway transaction reference.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.payment_status = 'successful' AND NEW.payment_status <> 'successful' AND NEW.payment_status <> 'refunded' THEN
      RAISE EXCEPTION 'A successful payment cannot revert to %.', NEW.payment_status;
    END IF;

    IF OLD.payment_status <> 'successful' AND NEW.payment_status = 'successful' THEN
      IF COALESCE(btrim(NEW.gateway_transaction_id), '') = '' AND COALESCE(btrim(NEW.gateway_payment_id), '') = '' THEN
        RAISE EXCEPTION 'Payment cannot be marked successful without verified gateway confirmation.';
      END IF;
    END IF;
  END IF;

  IF NEW.payment_status = 'successful' THEN
    SELECT id INTO v_existing_success
    FROM public.ride_payments
    WHERE booking_id = NEW.booking_id
      AND payment_status = 'successful'
      AND id <> NEW.id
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

-- 5B. AFTER INSERT OR UPDATE trigger on public.ride_payments
--     - Writes immutable audit log entry on creation & every status transition
--     - Sends instant Supabase Realtime notifications when payment is verified 'successful'
CREATE OR REPLACE FUNCTION public.fn_ride_payment_audit_and_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_passenger_name text;
  v_driver_name text;
  v_booking_ref text;
  v_amount_label text;
  v_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'PAYMENT_RECORD_CREATED';
  ELSIF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    v_action := 'STATUS_' || upper(NEW.payment_status);
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.ride_payment_audit_logs (
    payment_id,
    action,
    previous_status,
    new_status,
    performed_by,
    metadata
  )
  VALUES (
    NEW.id,
    v_action,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.payment_status ELSE NULL END,
    NEW.payment_status,
    auth.uid(),
    jsonb_build_object(
      'booking_id', NEW.booking_id,
      'amount', NEW.amount,
      'gateway_name', NEW.gateway_name,
      'gateway_order_id', NEW.gateway_order_id,
      'gateway_payment_id', NEW.gateway_payment_id,
      'gateway_transaction_id', NEW.gateway_transaction_id,
      'payment_method', NEW.payment_method
    )
  );

  -- Only fire completion notifications when verified backend sets status = 'successful'
  IF NEW.payment_status = 'successful' AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM 'successful') THEN
    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Passenger')
    INTO v_passenger_name
    FROM public.profiles p
    WHERE public.resolve_auth_uid_for_profile(p.id) = NEW.passenger_id
    LIMIT 1;

    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Driver')
    INTO v_driver_name
    FROM public.profiles p
    WHERE public.resolve_auth_uid_for_profile(p.id) = NEW.driver_id
    LIMIT 1;

    v_passenger_name := COALESCE(v_passenger_name, 'Passenger');
    v_driver_name := COALESCE(v_driver_name, 'Driver');
    v_booking_ref := upper(left(NEW.booking_id::text, 8));
    v_amount_label := trim(to_char(NEW.amount, 'FM999999990.##'));

    -- Driver Realtime Notification
    INSERT INTO public.ride_payment_notifications (
      payment_id,
      booking_id,
      recipient_id,
      sender_id,
      notification_title,
      notification_message,
      notification_type
    )
    VALUES (
      NEW.id,
      NEW.booking_id,
      NEW.driver_id,
      NEW.passenger_id,
      'Payment Received Successfully!',
      '₹' || v_amount_label || ' received from ' || v_passenger_name || ' for booking #' || v_booking_ref || '.',
      'payment_received'
    );

    -- Passenger Realtime Confirmation Notification
    INSERT INTO public.ride_payment_notifications (
      payment_id,
      booking_id,
      recipient_id,
      sender_id,
      notification_title,
      notification_message,
      notification_type
    )
    VALUES (
      NEW.id,
      NEW.booking_id,
      NEW.passenger_id,
      NEW.driver_id,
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

-- 5C. Auto-create pending ride_payments row & notification when trip marks 'completed'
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

  SELECT public.resolve_auth_uid_for_profile(dp.profile_id)
  INTO v_driver_uid
  FROM public.driver_profiles dp
  WHERE dp.id = NEW.driver_profile_id
  LIMIT 1;

  IF v_driver_uid IS NULL THEN
    RETURN NEW;
  END IF;

  FOR v_booking IN
    SELECT
      b.id,
      b.booking_status,
      b.total_payable_paise,
      b.subtotal_paise,
      pp.profile_id AS passenger_profile_uuid
    FROM public.bookings b
    JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id
    WHERE b.ride_id = NEW.id
      AND b.booking_status IN ('confirmed', 'completed')
  LOOP
    v_passenger_uid := public.resolve_auth_uid_for_profile(v_booking.passenger_profile_uuid);
    v_amount := ROUND((COALESCE(v_booking.total_payable_paise, v_booking.subtotal_paise)::numeric / 100.0), 2);

    IF v_passenger_uid IS NULL OR v_amount <= 0 THEN
      CONTINUE;
    END IF;

    INSERT INTO public.ride_payments (
      booking_id,
      passenger_id,
      driver_id,
      amount,
      currency,
      payment_method,
      payment_status,
      gateway_name
    )
    VALUES (
      v_booking.id,
      v_passenger_uid,
      v_driver_uid,
      v_amount,
      'INR',
      'cashfree',
      'pending',
      'cashfree'
    )
    ON CONFLICT (booking_id) DO NOTHING
    RETURNING id INTO v_payment_id;

    IF v_payment_id IS NOT NULL THEN
      v_booking_ref := upper(left(v_booking.id::text, 8));
      v_amount_label := trim(to_char(v_amount, 'FM999999990.##'));

      INSERT INTO public.ride_payment_notifications (
        payment_id,
        booking_id,
        recipient_id,
        sender_id,
        notification_title,
        notification_message,
        notification_type
      )
      VALUES (
        v_payment_id,
        v_booking.id,
        v_passenger_uid,
        v_driver_uid,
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
-- 6. Safe Backfill for Any Existing Completed Rides (Preserves Verified Data)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_rec record;
  v_pax_uid uuid;
  v_drv_uid uuid;
  v_amt numeric(12,2);
  v_already_verified_paid boolean;
  v_pay_row record;
BEGIN
  FOR v_rec IN
    SELECT
      b.id AS booking_id,
      b.total_payable_paise,
      b.subtotal_paise,
      b.payment_status AS booking_payment_status,
      pp.profile_id AS pax_profile_id,
      dp.profile_id AS drv_profile_id
    FROM public.bookings b
    JOIN public.rides r ON r.id = b.ride_id
    JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id
    JOIN public.driver_profiles dp ON dp.id = r.driver_profile_id
    WHERE r.status = 'completed'
      AND b.booking_status IN ('confirmed', 'completed')
  LOOP
    v_pax_uid := public.resolve_auth_uid_for_profile(v_rec.pax_profile_id);
    v_drv_uid := public.resolve_auth_uid_for_profile(v_rec.drv_profile_id);
    v_amt := ROUND((COALESCE(v_rec.total_payable_paise, v_rec.subtotal_paise)::numeric / 100.0), 2);

    IF v_pax_uid IS NULL OR v_drv_uid IS NULL OR v_amt <= 0 THEN
      CONTINUE;
    END IF;

    SELECT p.* INTO v_pay_row
    FROM public.payments p
    WHERE p.booking_id = v_rec.booking_id
    ORDER BY p.created_at DESC
    LIMIT 1;

    v_already_verified_paid := (
      v_rec.booking_payment_status = 'cashfree_paid'
      AND v_pay_row.id IS NOT NULL
      AND v_pay_row.verified_server_side = true
      AND COALESCE(NULLIF(v_pay_row.utr_reference, ''), NULLIF(v_pay_row.payment_ref, '')) IS NOT NULL
    );

    INSERT INTO public.ride_payments (
      booking_id,
      passenger_id,
      driver_id,
      amount,
      currency,
      payment_method,
      payment_status,
      gateway_name,
      gateway_order_id,
      gateway_payment_id,
      gateway_transaction_id,
      paid_at
    )
    VALUES (
      v_rec.booking_id,
      v_pax_uid,
      v_drv_uid,
      v_amt,
      'INR',
      COALESCE(NULLIF(v_pay_row.payment_method, ''), 'cashfree'),
      CASE WHEN v_already_verified_paid THEN 'successful' ELSE 'pending' END,
      'cashfree',
      v_pay_row.payment_ref,
      v_pay_row.utr_reference,
      COALESCE(NULLIF(v_pay_row.utr_reference, ''), v_pay_row.payment_ref),
      CASE WHEN v_already_verified_paid THEN COALESCE(v_pay_row.updated_at, now()) ELSE NULL END
    )
    ON CONFLICT (booking_id) DO NOTHING;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Enable Supabase Realtime Publication
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ride_payments'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ride_payments;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ride_payment_notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ride_payment_notifications;
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 8. Strict Row-Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.ride_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_payment_audit_logs ENABLE ROW LEVEL SECURITY;

-- ride_payments: Passenger, Driver, and Admins can SELECT their own records only.
-- Client roles CANNOT insert, update, or delete ride_payments directly.
DROP POLICY IF EXISTS ride_payments_select_own_or_admin ON public.ride_payments;
CREATE POLICY ride_payments_select_own_or_admin
  ON public.ride_payments FOR SELECT
  TO authenticated
  USING (
    passenger_id = auth.uid()
    OR driver_id = auth.uid()
    OR public.is_admin()
  );

-- ride_payment_notifications: Recipients can read and mark their own notifications read.
DROP POLICY IF EXISTS ride_payment_notifications_select_own_or_admin ON public.ride_payment_notifications;
CREATE POLICY ride_payment_notifications_select_own_or_admin
  ON public.ride_payment_notifications FOR SELECT
  TO authenticated
  USING (
    recipient_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS ride_payment_notifications_update_read_own ON public.ride_payment_notifications;
CREATE POLICY ride_payment_notifications_update_read_own
  ON public.ride_payment_notifications FOR UPDATE
  TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

-- ride_payment_webhook_events: Strictly server/service_role only
DROP POLICY IF EXISTS ride_payment_webhook_events_deny_clients ON public.ride_payment_webhook_events;
CREATE POLICY ride_payment_webhook_events_deny_clients
  ON public.ride_payment_webhook_events FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ride_payment_audit_logs: Read-only for admins or owning passenger/driver
DROP POLICY IF EXISTS ride_payment_audit_logs_select_own_or_admin ON public.ride_payment_audit_logs;
CREATE POLICY ride_payment_audit_logs_select_own_or_admin
  ON public.ride_payment_audit_logs FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.ride_payments rp
      WHERE rp.id = ride_payment_audit_logs.payment_id
        AND (rp.passenger_id = auth.uid() OR rp.driver_id = auth.uid())
    )
  );

-- Grant/Revoke privilege hardening
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.ride_payments FROM anon;
    REVOKE ALL ON public.ride_payment_notifications FROM anon;
    REVOKE ALL ON public.ride_payment_webhook_events FROM anon;
    REVOKE ALL ON public.ride_payment_audit_logs FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON public.ride_payments FROM authenticated;
    GRANT SELECT ON public.ride_payments TO authenticated;

    REVOKE INSERT, UPDATE, DELETE ON public.ride_payment_notifications FROM authenticated;
    GRANT SELECT ON public.ride_payment_notifications TO authenticated;
    GRANT UPDATE (is_read) ON public.ride_payment_notifications TO authenticated;

    REVOKE ALL ON public.ride_payment_webhook_events FROM authenticated;

    REVOKE INSERT, UPDATE, DELETE ON public.ride_payment_audit_logs FROM authenticated;
    GRANT SELECT ON public.ride_payment_audit_logs TO authenticated;
  END IF;
END $$;
