-- ============================================================================
-- RideMitra Carpooling Platform — Full PostgreSQL Database Schema (INR / Paise)
-- Matches Drizzle ORM schema in src/db/schema.ts
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Core User Profiles
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uid TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  encrypted_username TEXT NOT NULL DEFAULT '',
  encrypted_email TEXT NOT NULL DEFAULT '',
  phone TEXT DEFAULT '',
  city TEXT DEFAULT 'Hyderabad',
  state TEXT DEFAULT 'Telangana',
  avatar_url TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  emergency_contact_name TEXT DEFAULT '',
  emergency_contact_phone TEXT DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS profiles_email_idx ON profiles (email);

-- 2. Encrypted Website Login & Admin Credentials
CREATE TABLE IF NOT EXISTS user_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  email_hash TEXT NOT NULL UNIQUE,
  username_hash TEXT NOT NULL,
  encrypted_email TEXT NOT NULL,
  encrypted_username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin_credential BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 3. Multi-Role RBAC ('passenger' | 'driver' | 'super_admin')
CREATE TABLE IF NOT EXISTS user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_profile_role_uidx ON user_roles (profile_id, role);

-- 4. Driver Verification & Commission Wallet Profiles
CREATE TABLE IF NOT EXISTS driver_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  license_number TEXT NOT NULL,
  license_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'verified' | 'rejected'
  license_doc_url TEXT DEFAULT '',
  aadhaar_last4 TEXT DEFAULT '',
  total_trips INTEGER NOT NULL DEFAULT 0,
  rating_avg INTEGER NOT NULL DEFAULT 480,
  rating_count INTEGER NOT NULL DEFAULT 0,
  instant_book_default BOOLEAN NOT NULL DEFAULT FALSE,
  account_status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification'
  unpaid_completed_rides_count INTEGER NOT NULL DEFAULT 0,
  pending_commission_paise INTEGER NOT NULL DEFAULT 0,
  paid_commission_paise INTEGER NOT NULL DEFAULT 0,
  restriction_reason TEXT NOT NULL DEFAULT '',
  last_payment_verified_at TIMESTAMP,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 5. Passenger Profiles
CREATE TABLE IF NOT EXISTS passenger_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  preferred_city TEXT DEFAULT 'Hyderabad',
  rating_avg INTEGER NOT NULL DEFAULT 490,
  rating_count INTEGER NOT NULL DEFAULT 0,
  trips_completed INTEGER NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 6. Vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
  registration_number TEXT NOT NULL UNIQUE,
  make_model TEXT NOT NULL,
  vehicle_type TEXT NOT NULL, -- 'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev'
  color TEXT NOT NULL DEFAULT 'Pearl White',
  seat_capacity INTEGER NOT NULL DEFAULT 4,
  ac_available BOOLEAN NOT NULL DEFAULT TRUE,
  photo_url TEXT DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 7. Vehicle Verification Documents
CREATE TABLE IF NOT EXISTS vehicle_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL, -- 'rc_book' | 'insurance' | 'puc' | 'driving_license'
  doc_number TEXT NOT NULL,
  doc_url TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by UUID,
  reviewed_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 8. Published Rides / Trips
CREATE TABLE IF NOT EXISTS rides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id),
  origin_city TEXT NOT NULL,
  origin_address TEXT NOT NULL,
  origin_lat DOUBLE PRECISION NOT NULL,
  origin_lng DOUBLE PRECISION NOT NULL,
  destination_city TEXT NOT NULL,
  destination_address TEXT NOT NULL,
  destination_lat DOUBLE PRECISION NOT NULL,
  destination_lng DOUBLE PRECISION NOT NULL,
  departure_time TIMESTAMP NOT NULL,
  estimated_arrival_time TIMESTAMP NOT NULL,
  distance_km INTEGER NOT NULL DEFAULT 0,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  route_polyline TEXT DEFAULT '',
  total_seats INTEGER NOT NULL,
  available_seats INTEGER NOT NULL,
  price_per_seat_paise INTEGER NOT NULL,
  total_trip_cost_paise INTEGER NOT NULL,
  luggage_allowance TEXT NOT NULL DEFAULT 'Medium cabin bag',
  music_preference TEXT NOT NULL DEFAULT 'Soft / Hindi & Telugu',
  smoking_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  pets_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  women_only BOOLEAN NOT NULL DEFAULT FALSE,
  instant_book BOOLEAN NOT NULL DEFAULT FALSE,
  instructions TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled', -- 'scheduled' | 'active' | 'completed' | 'cancelled'
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  commission_override_type TEXT, -- NULL | 'fixed' | 'percentage'
  commission_override_value INTEGER,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS rides_route_idx ON rides (origin_city, destination_city, departure_time);
CREATE INDEX IF NOT EXISTS rides_status_idx ON rides (status);

-- 9. Intermediate Highway Stops
CREATE TABLE IF NOT EXISTS ride_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  estimated_arrival_offset_mins INTEGER NOT NULL DEFAULT 0,
  segment_price_paise INTEGER NOT NULL DEFAULT 0
);

-- 10. Individual Ride Seats
CREATE TABLE IF NOT EXISTS ride_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  seat_number INTEGER NOT NULL,
  seat_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available', -- 'available' | 'held' | 'booked'
  booking_id UUID
);
CREATE UNIQUE INDEX IF NOT EXISTS ride_seats_ride_num_uidx ON ride_seats (ride_id, seat_number);

-- 11. Passenger Bookings
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  passenger_profile_id UUID NOT NULL REFERENCES passenger_profiles(id),
  pickup_stop TEXT NOT NULL,
  dropoff_stop TEXT NOT NULL,
  seats_booked INTEGER NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  admin_commission_paise INTEGER NOT NULL,
  driver_net_paise INTEGER NOT NULL,
  total_payable_paise INTEGER NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'paytm', -- 'paytm' | 'cash' | 'upi'
  booking_status TEXT NOT NULL DEFAULT 'requested', -- 'requested' | 'accepted' | 'confirmed' | 'rejected' | 'cancelled' | 'completed'
  payment_status TEXT NOT NULL DEFAULT 'paytm_pending', -- 'paytm_pending' | 'paytm_paid' | 'refunded' | 'failed'
  cancellation_reason TEXT DEFAULT '',
  cancelled_by TEXT DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS bookings_ride_idx ON bookings (ride_id);
CREATE INDEX IF NOT EXISTS bookings_passenger_idx ON bookings (passenger_profile_id);

-- 12. Co-Passengers per Booking
CREATE TABLE IF NOT EXISTS booking_passengers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  age INTEGER NOT NULL DEFAULT 28,
  gender TEXT NOT NULL DEFAULT 'Prefer not to say',
  seat_number INTEGER NOT NULL,
  emergency_phone TEXT DEFAULT '',
  onboarding_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'onboarded' | 'dropped_off'
  onboarded_at TIMESTAMPTZ,
  dropped_off_at TIMESTAMPTZ,
  onboarded_by_profile_id UUID,
  dropped_off_by_profile_id UUID
);

-- 13. Platform Commission Plans
CREATE TABLE IF NOT EXISTS commission_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  commission_type TEXT NOT NULL, -- 'fixed' | 'percentage'
  fixed_amount_paise INTEGER NOT NULL DEFAULT 0,
  percentage_bps INTEGER NOT NULL DEFAULT 1000, -- 1000 bps = 10%
  min_commission_paise INTEGER NOT NULL DEFAULT 0,
  max_commission_paise INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from TIMESTAMP NOT NULL DEFAULT NOW(),
  created_by UUID,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 14. Platform Payment & Settlement Configuration
CREATE TABLE IF NOT EXISTS platform_payment_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upi_id TEXT NOT NULL,
  account_holder_name TEXT NOT NULL,
  bank_name TEXT NOT NULL DEFAULT '',
  bank_account_number TEXT NOT NULL DEFAULT '',
  bank_ifsc TEXT NOT NULL DEFAULT '',
  payment_instructions TEXT NOT NULL,
  qr_code_data_url TEXT NOT NULL DEFAULT '',
  updated_by UUID,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 15. Driver Commission Settlements (Paytm PG & Admin Verification)
CREATE TABLE IF NOT EXISTS commission_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL,
  utr_number TEXT NOT NULL,
  screenshot_data_url TEXT NOT NULL,
  commission_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ride_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'payment_verification', -- 'payment_verification' | 'approved' | 'rejected'
  admin_notes TEXT NOT NULL DEFAULT '',
  reviewed_by UUID,
  reviewed_at TIMESTAMP,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 16. Per-Booking Commission Ledger (10% Admin / 90% Driver)
CREATE TABLE IF NOT EXISTS trip_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  ride_id UUID NOT NULL REFERENCES rides(id),
  driver_profile_id UUID REFERENCES driver_profiles(id),
  passenger_profile_id UUID REFERENCES passenger_profiles(id),
  commission_setting_id UUID,
  applied_source TEXT NOT NULL, -- 'global_default' | 'ride_override'
  commission_type TEXT NOT NULL, -- 'fixed' | 'percentage'
  commission_percentage INTEGER NOT NULL DEFAULT 10,
  commission_rate_snapshot_bps INTEGER NOT NULL DEFAULT 1000,
  commission_fixed_snapshot_paise INTEGER NOT NULL DEFAULT 0,
  commissionable_amount_paise INTEGER NOT NULL,
  admin_commission_paise INTEGER NOT NULL,
  driver_net_paise INTEGER NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'paytm',
  payment_reference TEXT NOT NULL DEFAULT '',
  settlement_id UUID,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'payment_verification' | 'paid' | 'rejected' | 'reversed'
  reversed_paise INTEGER NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 17. Paytm PG Payment Records (Full Gateway Metadata in raw_payload)
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  payment_ref TEXT NOT NULL UNIQUE, -- Paytm Order ID
  utr_reference TEXT NOT NULL DEFAULT '', -- Paytm Bank Txn ID / UTR
  payment_method TEXT NOT NULL DEFAULT 'paytm',
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'paytm_paid' | 'failed' | 'refunded'
  collected_by_driver BOOLEAN NOT NULL DEFAULT FALSE,
  verified_server_side BOOLEAN NOT NULL DEFAULT FALSE,
  raw_payload JSONB DEFAULT '{}'::jsonb, -- Stores orderId, txnId, bankTxnId, paymentMode, gatewayName, respCode, respMsg, mid, checksumVerified
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 18. Refunds
CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  amount_paise INTEGER NOT NULL,
  commission_reversed_paise INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  refund_reference TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'processed' | 'rejected'
  processed_by UUID,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 19. Driver Payouts (Immediate NEFT Bank / UPI Release)
CREATE TABLE IF NOT EXISTS driver_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id),
  booking_id UUID NOT NULL UNIQUE REFERENCES bookings(id),
  ride_id UUID NOT NULL REFERENCES rides(id),
  gross_paise INTEGER NOT NULL,
  commission_deducted_paise INTEGER NOT NULL,
  net_payout_paise INTEGER NOT NULL,
  payout_status TEXT NOT NULL DEFAULT 'released', -- 'released' | 'ready_for_release' | 'scheduled_eod' | 'bank_details_required' | 'awaiting_rider_payment' | 'failed'
  payout_due_at TIMESTAMPTZ,
  payout_method TEXT NOT NULL DEFAULT 'bank_transfer',
  transfer_mode TEXT NOT NULL DEFAULT 'neft', -- 'neft' | 'upi'
  immediate_sweep BOOLEAN NOT NULL DEFAULT FALSE,
  beneficiary_name TEXT NOT NULL DEFAULT '',
  bank_account_masked TEXT NOT NULL DEFAULT '',
  bank_ifsc_code TEXT NOT NULL DEFAULT '',
  upi_or_bank_ref TEXT DEFAULT '',
  gateway_provider TEXT NOT NULL DEFAULT 'ledger',
  gateway_transfer_id TEXT NOT NULL DEFAULT '',
  gateway_transfer_status TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  settled_at TIMESTAMPTZ,
  eod_processed_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19B. Admin Commission Immediate Payouts (NEFT Bank Account & UPI ID)
CREATE TABLE IF NOT EXISTS admin_commission_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_method TEXT NOT NULL, -- 'neft' | 'upi'
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  beneficiary_name TEXT NOT NULL,
  bank_name TEXT NOT NULL DEFAULT '',
  bank_account_number TEXT NOT NULL DEFAULT '',
  bank_account_masked TEXT NOT NULL DEFAULT '',
  bank_ifsc TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '',
  transfer_reference TEXT NOT NULL UNIQUE,
  gateway_provider TEXT NOT NULL DEFAULT 'ledger',
  gateway_transfer_id TEXT NOT NULL DEFAULT '',
  gateway_transfer_status TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'released', -- Always 'released' immediately (zero pending/in_progress)
  notes TEXT NOT NULL DEFAULT '',
  initiated_by_profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  initiated_by_email TEXT NOT NULL DEFAULT '',
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS admin_commission_payouts_settled_idx
  ON admin_commission_payouts (settled_at DESC);
CREATE INDEX IF NOT EXISTS admin_commission_payouts_method_idx
  ON admin_commission_payouts (transfer_method);

-- 20. Reviews, Messages, Notifications, Support Tickets & Audit Logs
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  ride_id UUID NOT NULL REFERENCES rides(id),
  reviewer_profile_id UUID NOT NULL REFERENCES profiles(id),
  reviewee_profile_id UUID NOT NULL REFERENCES profiles(id),
  rating INTEGER NOT NULL,
  comment TEXT DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id),
  sender_profile_id UUID NOT NULL REFERENCES profiles(id),
  receiver_profile_id UUID NOT NULL REFERENCES profiles(id),
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'booking', -- 'booking' | 'payment' | 'trip' | 'safety' | 'system'
  link TEXT DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES profiles(id),
  ride_id UUID,
  booking_id UUID,
  reported_profile_id UUID,
  category TEXT NOT NULL DEFAULT 'general',
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  admin_notes TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id UUID,
  actor_email TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  ip_address TEXT DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at);

-- Default 10% Commission Rule Seed
INSERT INTO commission_settings (
  name, commission_type, fixed_amount_paise, percentage_bps, min_commission_paise, max_commission_paise, is_default, is_active
)
SELECT
  'Standard 10% Commission Plan', 'percentage', 0, 1000, 0, 0, TRUE, TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM commission_settings WHERE is_default = TRUE
);
