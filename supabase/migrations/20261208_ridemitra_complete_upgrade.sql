-- ============================================================================
-- RideMitra Complete Upgrade Migration (2026-12-08)
-- Adds:
--   1. Recurring rides metadata on public.rides
--   2. Emergency SOS alerts table (public.sos_alerts)
--   3. Live trip GPS telemetry table (public.ride_live_locations)
--   4. Shareable live-trip emergency links (public.trip_share_links)
--   5. Performance indexes & strict Row-Level Security (RLS) policies
-- Safe & idempotent for Supabase SQL Editor and automated migrations.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Recurring Rides Columns on public.rides
-- ----------------------------------------------------------------------------
ALTER TABLE public.rides
  ADD COLUMN IF NOT EXISTS recurrence_group_id uuid,
  ADD COLUMN IF NOT EXISTS recurrence_rule text NOT NULL DEFAULT 'none';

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

-- ----------------------------------------------------------------------------
-- 2. Emergency SOS Alerts Table (public.sos_alerts)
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
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sos_alerts_status_chk'
  ) THEN
    ALTER TABLE public.sos_alerts
      ADD CONSTRAINT sos_alerts_status_chk
      CHECK (status IN ('active', 'acknowledged', 'resolved'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sos_alerts_status_idx ON public.sos_alerts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS sos_alerts_profile_idx ON public.sos_alerts (triggered_by_profile_id);

-- ----------------------------------------------------------------------------
-- 3. Live Trip GPS Location Table (public.ride_live_locations)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 4. Shareable Live Trip Links (public.trip_share_links)
-- ----------------------------------------------------------------------------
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
CREATE INDEX IF NOT EXISTS trip_share_links_ride_idx
  ON public.trip_share_links (ride_id, is_active);

-- ----------------------------------------------------------------------------
-- 5. Refunds & Verification Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS refunds_status_idx ON public.refunds (status, created_at DESC);
CREATE INDEX IF NOT EXISTS refunds_booking_idx ON public.refunds (booking_id);
CREATE INDEX IF NOT EXISTS vehicle_documents_status_idx ON public.vehicle_documents (verification_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Strict Row-Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.sos_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_live_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- SOS Alerts: reporter sees own, admins manage all
DROP POLICY IF EXISTS sos_alerts_select_own_or_admin ON public.sos_alerts;
CREATE POLICY sos_alerts_select_own_or_admin
  ON public.sos_alerts FOR SELECT
  TO authenticated
  USING (
    triggered_by_profile_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS sos_alerts_insert_own ON public.sos_alerts;
CREATE POLICY sos_alerts_insert_own
  ON public.sos_alerts FOR INSERT
  TO authenticated
  WITH CHECK (triggered_by_profile_id = auth.uid());

DROP POLICY IF EXISTS sos_alerts_update_admin ON public.sos_alerts;
CREATE POLICY sos_alerts_update_admin
  ON public.sos_alerts FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Ride Live Locations: ride driver, confirmed passengers on ride, or admins
DROP POLICY IF EXISTS ride_live_locations_select_participants ON public.ride_live_locations;
CREATE POLICY ride_live_locations_select_participants
  ON public.ride_live_locations FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.driver_profiles dp
      WHERE dp.id = driver_profile_id AND dp.profile_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.bookings b
      JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id
      WHERE b.ride_id = ride_live_locations.ride_id
        AND pp.profile_id = auth.uid()
        AND b.booking_status IN ('accepted', 'confirmed', 'completed')
    )
  );

-- Trip Share Links: creator or admin
DROP POLICY IF EXISTS trip_share_links_select_own_or_admin ON public.trip_share_links;
CREATE POLICY trip_share_links_select_own_or_admin
  ON public.trip_share_links FOR SELECT
  TO authenticated
  USING (created_by_profile_id = auth.uid() OR public.is_admin());

-- Refunds: passenger owning booking or admin
DROP POLICY IF EXISTS refunds_select_own_or_admin ON public.refunds;
CREATE POLICY refunds_select_own_or_admin
  ON public.refunds FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.bookings b
      JOIN public.passenger_profiles pp ON pp.id = b.passenger_profile_id
      WHERE b.id = refunds.booking_id AND pp.profile_id = auth.uid()
    )
  );

-- Vehicles & Documents: driver owner or admin (public search goes through sanitized API)
DROP POLICY IF EXISTS vehicles_select_own_or_admin ON public.vehicles;
CREATE POLICY vehicles_select_own_or_admin
  ON public.vehicles FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.driver_profiles dp
      WHERE dp.id = vehicles.driver_profile_id AND dp.profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS vehicle_docs_select_own_or_admin ON public.vehicle_documents;
CREATE POLICY vehicle_docs_select_own_or_admin
  ON public.vehicle_documents FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.vehicles v
      JOIN public.driver_profiles dp ON dp.id = v.driver_profile_id
      WHERE v.id = vehicle_documents.vehicle_id AND dp.profile_id = auth.uid()
    )
  );

-- Driver Payouts: driver owner or admin
DROP POLICY IF EXISTS driver_payouts_select_own_or_admin ON public.driver_payouts;
CREATE POLICY driver_payouts_select_own_or_admin
  ON public.driver_payouts FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.driver_profiles dp
      WHERE dp.id = driver_payouts.driver_profile_id AND dp.profile_id = auth.uid()
    )
  );

-- Support Tickets: owner or admin
DROP POLICY IF EXISTS support_tickets_select_own_or_admin ON public.support_tickets;
CREATE POLICY support_tickets_select_own_or_admin
  ON public.support_tickets FOR SELECT
  TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS support_tickets_insert_own ON public.support_tickets;
CREATE POLICY support_tickets_insert_own
  ON public.support_tickets FOR INSERT
  TO authenticated
  WITH CHECK (profile_id = auth.uid());

-- Revoke direct anonymous access on sensitive tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.sos_alerts FROM anon;
    REVOKE ALL ON public.ride_live_locations FROM anon;
    REVOKE ALL ON public.trip_share_links FROM anon;
    REVOKE ALL ON public.refunds FROM anon;
    REVOKE ALL ON public.vehicle_documents FROM anon;
    REVOKE ALL ON public.driver_payouts FROM anon;
    REVOKE ALL ON public.support_tickets FROM anon;
  END IF;
END $$;
