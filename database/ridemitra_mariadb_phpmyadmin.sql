-- ============================================================================
-- RideMitra — Complete MariaDB / MySQL Schema for phpMyAdmin
-- Compatible with MariaDB 10.2+ / 10.x / 11.x and MySQL 5.7+ / 8.x
-- Paste directly into phpMyAdmin -> SQL tab -> Go
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------------------------------------------------------------
-- 1. Team Roles (RBAC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `team_roles` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `description` TEXT NULL,
  `permissions` LONGTEXT NULL COMMENT 'JSON array of permission strings',
  `is_system` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by_profile_id` CHAR(36) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `team_roles_name_uidx` (`name`),
  UNIQUE KEY `team_roles_slug_uidx` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Core User Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `profiles` (
  `id` CHAR(36) NOT NULL,
  `uid` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `password_hash` TEXT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `role` VARCHAR(64) NOT NULL DEFAULT 'user',
  `team_role_id` CHAR(36) NULL,
  `account_status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `department` VARCHAR(191) NOT NULL DEFAULT '',
  `phone` VARCHAR(32) NULL DEFAULT '',
  `date_of_birth` VARCHAR(32) NULL DEFAULT '',
  `address` TEXT NULL,
  `gender` VARCHAR(32) NULL DEFAULT '',
  `city` VARCHAR(128) NULL DEFAULT 'Hyderabad',
  `state` VARCHAR(128) NULL DEFAULT 'Telangana',
  `avatar_url` LONGTEXT NULL,
  `bio` TEXT NULL,
  `mobile_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `email_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `emergency_contact_name` VARCHAR(191) NULL DEFAULT '',
  `emergency_contact_phone` VARCHAR(32) NULL DEFAULT '',
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `last_login_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `profiles_uid_uidx` (`uid`),
  UNIQUE KEY `profiles_email_uidx` (`email`),
  KEY `profiles_email_idx` (`email`),
  KEY `profiles_role_idx` (`role`),
  KEY `profiles_status_idx` (`account_status`),
  CONSTRAINT `profiles_team_role_fk`
    FOREIGN KEY (`team_role_id`) REFERENCES `team_roles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `remember_me` TINYINT(1) NOT NULL DEFAULT 0,
  `ip_address` VARCHAR(120) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(400) NOT NULL DEFAULT '',
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_sessions_token_hash_uidx` (`token_hash`),
  KEY `user_sessions_profile_idx` (`profile_id`),
  KEY `user_sessions_expires_idx` (`expires_at`),
  CONSTRAINT `user_sessions_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_resets` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `password_resets_token_hash_uidx` (`token_hash`),
  KEY `password_resets_profile_idx` (`profile_id`),
  CONSTRAINT `password_resets_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Multi-Role RBAC, Driver Profiles & Passenger Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `user_roles` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `role` VARCHAR(64) NOT NULL,
  `granted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_roles_profile_role_uidx` (`profile_id`, `role`),
  CONSTRAINT `user_roles_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `driver_profiles` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `license_number` VARCHAR(100) NOT NULL,
  `license_status` VARCHAR(32) NOT NULL DEFAULT 'verified',
  `license_doc_url` LONGTEXT NULL,
  `aadhaar_last4` VARCHAR(16) NULL DEFAULT '',
  `total_trips` INT NOT NULL DEFAULT 0,
  `rating_avg` INT NOT NULL DEFAULT 480,
  `rating_count` INT NOT NULL DEFAULT 0,
  `instant_book_default` TINYINT(1) NOT NULL DEFAULT 0,
  `account_status` VARCHAR(48) NOT NULL DEFAULT 'active',
  `unpaid_completed_rides_count` INT NOT NULL DEFAULT 0,
  `pending_commission_paise` INT NOT NULL DEFAULT 0,
  `paid_commission_paise` INT NOT NULL DEFAULT 0,
  `restriction_reason` TEXT NULL,
  `last_payment_verified_at` DATETIME NULL,
  `bank_account_holder_name` VARCHAR(191) NOT NULL DEFAULT '',
  `bank_account_number` VARCHAR(64) NOT NULL DEFAULT '',
  `bank_ifsc_code` VARCHAR(32) NOT NULL DEFAULT '',
  `bank_name` VARCHAR(191) NOT NULL DEFAULT '',
  `upi_id` VARCHAR(191) NOT NULL DEFAULT '',
  `bank_details_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `driver_profiles_profile_uidx` (`profile_id`),
  CONSTRAINT `driver_profiles_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `passenger_profiles` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `preferred_city` VARCHAR(128) NULL DEFAULT 'Hyderabad',
  `rating_avg` INT NOT NULL DEFAULT 490,
  `rating_count` INT NOT NULL DEFAULT 0,
  `trips_completed` INT NOT NULL DEFAULT 0,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `passenger_profiles_profile_uidx` (`profile_id`),
  CONSTRAINT `passenger_profiles_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Vehicles & Documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `vehicles` (
  `id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NOT NULL,
  `registration_number` VARCHAR(64) NOT NULL,
  `make_model` VARCHAR(191) NOT NULL,
  `vehicle_type` VARCHAR(32) NOT NULL,
  `color` VARCHAR(64) NOT NULL DEFAULT 'Pearl White',
  `seat_capacity` INT NOT NULL DEFAULT 4,
  `ac_available` TINYINT(1) NOT NULL DEFAULT 1,
  `photo_url` LONGTEXT NULL,
  `verification_status` VARCHAR(32) NOT NULL DEFAULT 'verified',
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `vehicles_reg_num_uidx` (`registration_number`),
  KEY `vehicles_driver_idx` (`driver_profile_id`),
  CONSTRAINT `vehicles_driver_profile_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vehicle_documents` (
  `id` CHAR(36) NOT NULL,
  `vehicle_id` CHAR(36) NOT NULL,
  `doc_type` VARCHAR(64) NOT NULL,
  `doc_number` VARCHAR(128) NOT NULL,
  `doc_url` LONGTEXT NULL,
  `expiry_date` VARCHAR(32) NULL DEFAULT '',
  `verification_status` VARCHAR(32) NOT NULL DEFAULT 'verified',
  `reviewed_by` CHAR(36) NULL,
  `reviewed_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `vehicle_documents_status_idx` (`verification_status`, `created_at`),
  CONSTRAINT `vehicle_documents_vehicle_fk`
    FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Rides, Intermediate Stops & Individual Seats
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `rides` (
  `id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NOT NULL,
  `vehicle_id` CHAR(36) NOT NULL,
  `origin_city` VARCHAR(128) NOT NULL,
  `origin_address` TEXT NOT NULL,
  `origin_lat` DOUBLE NOT NULL,
  `origin_lng` DOUBLE NOT NULL,
  `destination_city` VARCHAR(128) NOT NULL,
  `destination_address` TEXT NOT NULL,
  `destination_lat` DOUBLE NOT NULL,
  `destination_lng` DOUBLE NOT NULL,
  `departure_time` DATETIME NOT NULL,
  `estimated_arrival_time` DATETIME NOT NULL,
  `distance_km` INT NOT NULL DEFAULT 0,
  `duration_minutes` INT NOT NULL DEFAULT 0,
  `route_polyline` LONGTEXT NULL,
  `total_seats` INT NOT NULL,
  `available_seats` INT NOT NULL,
  `price_per_seat_paise` INT NOT NULL,
  `total_trip_cost_paise` INT NOT NULL,
  `luggage_allowance` VARCHAR(128) NOT NULL DEFAULT 'Medium cabin bag',
  `music_preference` VARCHAR(128) NOT NULL DEFAULT 'Soft / Hindi & Telugu',
  `smoking_allowed` TINYINT(1) NOT NULL DEFAULT 0,
  `pets_allowed` TINYINT(1) NOT NULL DEFAULT 0,
  `women_only` TINYINT(1) NOT NULL DEFAULT 0,
  `instant_book` TINYINT(1) NOT NULL DEFAULT 0,
  `instructions` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'scheduled',
  `started_at` DATETIME NULL,
  `completed_at` DATETIME NULL,
  `recurrence_group_id` CHAR(36) NULL,
  `recurrence_rule` VARCHAR(32) NOT NULL DEFAULT 'none',
  `commission_override_type` VARCHAR(32) NULL,
  `commission_override_value` INT NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `rides_route_idx` (`origin_city`, `destination_city`, `departure_time`),
  KEY `rides_status_idx` (`status`),
  KEY `rides_recurrence_idx` (`recurrence_group_id`),
  KEY `rides_active_cities_idx` (`is_demo`, `status`, `origin_city`, `destination_city`),
  CONSTRAINT `rides_driver_profile_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `rides_vehicle_fk`
    FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_stops` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `stop_order` INT NOT NULL,
  `city` VARCHAR(128) NOT NULL,
  `address` TEXT NOT NULL,
  `lat` DOUBLE NOT NULL,
  `lng` DOUBLE NOT NULL,
  `estimated_arrival_offset_mins` INT NOT NULL DEFAULT 0,
  `segment_price_paise` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `ride_stops_ride_idx` (`ride_id`, `stop_order`),
  CONSTRAINT `ride_stops_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_seats` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `seat_number` INT NOT NULL,
  `seat_label` VARCHAR(32) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'available',
  `booking_id` CHAR(36) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ride_seats_ride_num_uidx` (`ride_id`, `seat_number`),
  CONSTRAINT `ride_seats_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Bookings & Co-Passenger Onboarding
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bookings` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `passenger_profile_id` CHAR(36) NOT NULL,
  `pickup_stop` VARCHAR(255) NOT NULL,
  `dropoff_stop` VARCHAR(255) NOT NULL,
  `seats_booked` INT NOT NULL,
  `subtotal_paise` INT NOT NULL,
  `admin_commission_paise` INT NOT NULL,
  `driver_net_paise` INT NOT NULL,
  `total_payable_paise` INT NOT NULL,
  `payment_method` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `booking_status` VARCHAR(32) NOT NULL DEFAULT 'requested',
  `payment_status` VARCHAR(48) NOT NULL DEFAULT 'pending_trip_start',
  `cancellation_reason` TEXT NULL,
  `cancelled_by` VARCHAR(64) NULL DEFAULT '',
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bookings_ride_idx` (`ride_id`),
  KEY `bookings_passenger_idx` (`passenger_profile_id`),
  KEY `bookings_status_idx` (`is_demo`, `booking_status`, `created_at`),
  CONSTRAINT `bookings_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE,
  CONSTRAINT `bookings_passenger_profile_fk`
    FOREIGN KEY (`passenger_profile_id`) REFERENCES `passenger_profiles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_passengers` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `age` INT NOT NULL DEFAULT 28,
  `gender` VARCHAR(32) NOT NULL DEFAULT 'Prefer not to say',
  `seat_number` INT NOT NULL,
  `emergency_phone` VARCHAR(32) NULL DEFAULT '',
  `onboarding_status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `onboarded_at` DATETIME NULL,
  `dropped_off_at` DATETIME NULL,
  `onboarded_by_profile_id` CHAR(36) NULL,
  `dropped_off_by_profile_id` CHAR(36) NULL,
  PRIMARY KEY (`id`),
  KEY `booking_passengers_onboarding_idx` (`booking_id`, `onboarding_status`),
  CONSTRAINT `booking_passengers_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Commissions, Settlements, Cashfree PG/Payouts & Email Config
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `commission_settings` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `commission_type` VARCHAR(32) NOT NULL,
  `fixed_amount_paise` INT NOT NULL DEFAULT 0,
  `percentage_bps` INT NOT NULL DEFAULT 1000,
  `min_commission_paise` INT NOT NULL DEFAULT 0,
  `max_commission_paise` INT NOT NULL DEFAULT 0,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `effective_from` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_by` CHAR(36) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `platform_payment_settings` (
  `id` CHAR(36) NOT NULL,
  `upi_id` VARCHAR(191) NOT NULL,
  `account_holder_name` VARCHAR(191) NOT NULL,
  `bank_name` VARCHAR(191) NOT NULL DEFAULT '',
  `bank_account_number` VARCHAR(64) NOT NULL DEFAULT '',
  `bank_ifsc` VARCHAR(32) NOT NULL DEFAULT '',
  `payment_instructions` TEXT NOT NULL,
  `qr_code_data_url` LONGTEXT NULL,
  `updated_by` CHAR(36) NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `commission_settlements` (
  `id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NOT NULL,
  `amount_paise` INT NOT NULL,
  `utr_number` VARCHAR(128) NOT NULL,
  `screenshot_data_url` LONGTEXT NOT NULL,
  `commission_ids_json` LONGTEXT NULL COMMENT 'JSON array of commission IDs',
  `ride_count` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(48) NOT NULL DEFAULT 'payment_verification',
  `admin_notes` TEXT NULL,
  `reviewed_by` CHAR(36) NULL,
  `reviewed_at` DATETIME NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `commission_settlements_driver_idx` (`driver_profile_id`),
  CONSTRAINT `commission_settlements_driver_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `trip_commissions` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NULL,
  `passenger_profile_id` CHAR(36) NULL,
  `commission_setting_id` CHAR(36) NULL,
  `applied_source` VARCHAR(64) NOT NULL,
  `commission_type` VARCHAR(32) NOT NULL,
  `commission_percentage` INT NOT NULL DEFAULT 10,
  `commission_rate_snapshot_bps` INT NOT NULL DEFAULT 1000,
  `commission_fixed_snapshot_paise` INT NOT NULL DEFAULT 0,
  `commissionable_amount_paise` INT NOT NULL,
  `admin_commission_paise` INT NOT NULL,
  `driver_net_paise` INT NOT NULL,
  `payment_method` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `payment_reference` VARCHAR(191) NOT NULL DEFAULT '',
  `settlement_id` CHAR(36) NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `reversed_paise` INT NOT NULL DEFAULT 0,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `trip_commissions_booking_uidx` (`booking_id`),
  CONSTRAINT `trip_commissions_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `trip_commissions_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`),
  CONSTRAINT `trip_commissions_driver_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`),
  CONSTRAINT `trip_commissions_passenger_fk`
    FOREIGN KEY (`passenger_profile_id`) REFERENCES `passenger_profiles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payments` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `payment_ref` VARCHAR(191) NOT NULL,
  `utr_reference` VARCHAR(191) NOT NULL DEFAULT '',
  `payment_method` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `amount_paise` INT NOT NULL,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'INR',
  `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `collected_by_driver` TINYINT(1) NOT NULL DEFAULT 0,
  `verified_server_side` TINYINT(1) NOT NULL DEFAULT 0,
  `raw_payload` LONGTEXT NULL COMMENT 'JSON object',
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payments_ref_uidx` (`payment_ref`),
  KEY `payments_booking_idx` (`booking_id`),
  CONSTRAINT `payments_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `refunds` (
  `id` CHAR(36) NOT NULL,
  `payment_id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `amount_paise` INT NOT NULL,
  `commission_reversed_paise` INT NOT NULL DEFAULT 0,
  `reason` TEXT NOT NULL,
  `refund_reference` VARCHAR(191) NOT NULL DEFAULT '',
  `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `processed_by` CHAR(36) NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `refunds_status_idx` (`status`, `created_at`),
  KEY `refunds_booking_idx` (`booking_id`),
  CONSTRAINT `refunds_payment_fk`
    FOREIGN KEY (`payment_id`) REFERENCES `payments` (`id`),
  CONSTRAINT `refunds_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `driver_payouts` (
  `id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `gross_paise` INT NOT NULL,
  `commission_deducted_paise` INT NOT NULL,
  `net_payout_paise` INT NOT NULL,
  `payout_status` VARCHAR(48) NOT NULL DEFAULT 'released',
  `payout_due_at` DATETIME NULL,
  `payout_method` VARCHAR(64) NOT NULL DEFAULT 'bank_transfer',
  `transfer_mode` VARCHAR(32) NOT NULL DEFAULT 'neft',
  `immediate_sweep` TINYINT(1) NOT NULL DEFAULT 0,
  `beneficiary_name` VARCHAR(191) NOT NULL DEFAULT '',
  `bank_account_masked` VARCHAR(64) NOT NULL DEFAULT '',
  `bank_ifsc_code` VARCHAR(32) NOT NULL DEFAULT '',
  `upi_or_bank_ref` VARCHAR(191) NULL DEFAULT '',
  `gateway_provider` VARCHAR(64) NOT NULL DEFAULT 'ledger',
  `gateway_transfer_id` VARCHAR(191) NOT NULL DEFAULT '',
  `gateway_transfer_status` VARCHAR(64) NOT NULL DEFAULT '',
  `failure_reason` TEXT NULL,
  `settled_at` DATETIME NULL,
  `eod_processed_at` DATETIME NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `driver_payouts_booking_uidx` (`booking_id`),
  KEY `driver_payouts_status_due_idx` (`payout_status`, `payout_due_at`),
  KEY `driver_payouts_gateway_idx` (`gateway_provider`, `gateway_transfer_id`),
  CONSTRAINT `driver_payouts_driver_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`),
  CONSTRAINT `driver_payouts_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`),
  CONSTRAINT `driver_payouts_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admin_commission_payouts` (
  `id` CHAR(36) NOT NULL,
  `transfer_method` VARCHAR(32) NOT NULL,
  `amount_paise` INT NOT NULL,
  `beneficiary_name` VARCHAR(191) NOT NULL,
  `bank_name` VARCHAR(191) NOT NULL DEFAULT '',
  `bank_account_number` VARCHAR(64) NOT NULL DEFAULT '',
  `bank_account_masked` VARCHAR(64) NOT NULL DEFAULT '',
  `bank_ifsc` VARCHAR(32) NOT NULL DEFAULT '',
  `upi_id` VARCHAR(191) NOT NULL DEFAULT '',
  `transfer_reference` VARCHAR(191) NOT NULL,
  `gateway_provider` VARCHAR(64) NOT NULL DEFAULT 'ledger',
  `gateway_transfer_id` VARCHAR(191) NOT NULL DEFAULT '',
  `gateway_transfer_status` VARCHAR(64) NOT NULL DEFAULT '',
  `status` VARCHAR(32) NOT NULL DEFAULT 'released',
  `notes` TEXT NULL,
  `initiated_by_profile_id` CHAR(36) NULL,
  `initiated_by_email` VARCHAR(191) NOT NULL DEFAULT '',
  `settled_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `admin_commission_payouts_ref_uidx` (`transfer_reference`),
  KEY `admin_commission_payouts_settled_idx` (`settled_at`),
  KEY `admin_commission_payouts_method_idx` (`transfer_method`),
  CONSTRAINT `admin_commission_payouts_actor_fk`
    FOREIGN KEY (`initiated_by_profile_id`) REFERENCES `profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_gateway_configs` (
  `id` CHAR(36) NOT NULL,
  `provider` VARCHAR(64) NOT NULL,
  `display_name` VARCHAR(128) NOT NULL DEFAULT 'Online Payment',
  `environment` VARCHAR(32) NOT NULL DEFAULT 'production',
  `app_id` TEXT NOT NULL,
  `secret_key` TEXT NOT NULL,
  `api_version` VARCHAR(32) NOT NULL DEFAULT '2023-08-01',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payment_gateway_configs_provider_uidx` (`provider`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_gateway_configs` (
  `id` CHAR(36) NOT NULL,
  `provider` VARCHAR(64) NOT NULL DEFAULT 'smtp',
  `smtp_host` VARCHAR(191) NOT NULL DEFAULT 'smtpout.secureserver.net',
  `smtp_port` INT NOT NULL DEFAULT 465,
  `smtp_secure` TINYINT(1) NOT NULL DEFAULT 1,
  `smtp_user` VARCHAR(191) NOT NULL DEFAULT 'admin@ridemitra.live',
  `smtp_pass` TEXT NULL,
  `from_address` VARCHAR(255) NOT NULL DEFAULT 'RideMitra <admin@ridemitra.live>',
  `support_smtp_host` VARCHAR(191) NOT NULL DEFAULT 'smtp.gmail.com',
  `support_smtp_port` INT NOT NULL DEFAULT 465,
  `support_smtp_secure` TINYINT(1) NOT NULL DEFAULT 1,
  `support_smtp_user` VARCHAR(191) NOT NULL DEFAULT 'info@ridemitra.live',
  `support_smtp_pass` TEXT NULL,
  `support_from_address` VARCHAR(255) NOT NULL DEFAULT 'RideMitra Support <info@ridemitra.live>',
  `reply_to` VARCHAR(191) NOT NULL DEFAULT 'info@ridemitra.live',
  `resend_api_key` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by` CHAR(36) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_gateway_configs_provider_uidx` (`provider`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Reviews, Messages, Notifications, Support Tickets & Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `reviews` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `reviewer_profile_id` CHAR(36) NOT NULL,
  `reviewee_profile_id` CHAR(36) NOT NULL,
  `rating` INT NOT NULL,
  `comment` TEXT NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `reviews_ride_idx` (`ride_id`),
  CONSTRAINT `reviews_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `reviews_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`),
  CONSTRAINT `reviews_reviewer_fk`
    FOREIGN KEY (`reviewer_profile_id`) REFERENCES `profiles` (`id`),
  CONSTRAINT `reviews_reviewee_fk`
    FOREIGN KEY (`reviewee_profile_id`) REFERENCES `profiles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `messages` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NULL,
  `sender_profile_id` CHAR(36) NOT NULL,
  `receiver_profile_id` CHAR(36) NOT NULL,
  `body` TEXT NOT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `messages_ride_idx` (`ride_id`),
  CONSTRAINT `messages_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE,
  CONSTRAINT `messages_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`),
  CONSTRAINT `messages_sender_fk`
    FOREIGN KEY (`sender_profile_id`) REFERENCES `profiles` (`id`),
  CONSTRAINT `messages_receiver_fk`
    FOREIGN KEY (`receiver_profile_id`) REFERENCES `profiles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notifications` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `body` TEXT NOT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'booking',
  `link` VARCHAR(512) NULL DEFAULT '',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `notifications_profile_idx` (`profile_id`, `is_read`, `created_at`),
  CONSTRAINT `notifications_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `support_tickets` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NULL,
  `booking_id` CHAR(36) NULL,
  `reported_profile_id` CHAR(36) NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'general',
  `subject` VARCHAR(255) NOT NULL,
  `description` TEXT NOT NULL,
  `priority` VARCHAR(32) NOT NULL DEFAULT 'medium',
  `status` VARCHAR(32) NOT NULL DEFAULT 'open',
  `admin_notes` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `support_tickets_status_idx` (`status`, `created_at`),
  CONSTRAINT `support_tickets_profile_fk`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` CHAR(36) NOT NULL,
  `actor_profile_id` CHAR(36) NULL,
  `actor_email` VARCHAR(191) NOT NULL DEFAULT 'system',
  `actor_role` VARCHAR(64) NOT NULL DEFAULT 'system',
  `action` VARCHAR(191) NOT NULL,
  `entity_type` VARCHAR(128) NOT NULL,
  `entity_id` VARCHAR(191) NOT NULL,
  `details` LONGTEXT NULL COMMENT 'JSON object',
  `ip_address` VARCHAR(64) NULL DEFAULT '',
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `audit_logs_created_idx` (`created_at`),
  KEY `audit_logs_actor_idx` (`actor_profile_id`),
  CONSTRAINT `audit_logs_actor_fk`
    FOREIGN KEY (`actor_profile_id`) REFERENCES `profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Safety & Live GPS Telemetry
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sos_alerts` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NULL,
  `booking_id` CHAR(36) NULL,
  `triggered_by_profile_id` CHAR(36) NOT NULL,
  `reporter_role` VARCHAR(32) NOT NULL DEFAULT 'passenger',
  `lat` DOUBLE NULL,
  `lng` DOUBLE NULL,
  `location_label` VARCHAR(255) NOT NULL DEFAULT '',
  `notes` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `acknowledged_by` CHAR(36) NULL,
  `admin_notes` TEXT NULL,
  `resolved_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `sos_alerts_status_idx` (`status`, `created_at`),
  KEY `sos_alerts_profile_idx` (`triggered_by_profile_id`),
  CONSTRAINT `sos_alerts_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE SET NULL,
  CONSTRAINT `sos_alerts_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL,
  CONSTRAINT `sos_alerts_profile_fk`
    FOREIGN KEY (`triggered_by_profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_live_locations` (
  `id` CHAR(36) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `driver_profile_id` CHAR(36) NOT NULL,
  `lat` DOUBLE NOT NULL,
  `lng` DOUBLE NOT NULL,
  `heading` DOUBLE NULL,
  `speed_kmh` DOUBLE NULL,
  `accuracy_meters` DOUBLE NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `recorded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ride_live_locations_ride_uidx` (`ride_id`),
  KEY `ride_live_locations_driver_idx` (`driver_profile_id`, `recorded_at`),
  CONSTRAINT `ride_live_locations_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE,
  CONSTRAINT `ride_live_locations_driver_fk`
    FOREIGN KEY (`driver_profile_id`) REFERENCES `driver_profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `trip_share_links` (
  `id` CHAR(36) NOT NULL,
  `share_token` VARCHAR(191) NOT NULL,
  `ride_id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NULL,
  `created_by_profile_id` CHAR(36) NOT NULL,
  `recipient_name` VARCHAR(191) NOT NULL DEFAULT '',
  `recipient_phone` VARCHAR(32) NOT NULL DEFAULT '',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `trip_share_links_token_uidx` (`share_token`),
  KEY `trip_share_links_ride_idx` (`ride_id`, `is_active`),
  CONSTRAINT `trip_share_links_ride_fk`
    FOREIGN KEY (`ride_id`) REFERENCES `rides` (`id`) ON DELETE CASCADE,
  CONSTRAINT `trip_share_links_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `trip_share_links_profile_fk`
    FOREIGN KEY (`created_by_profile_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Post-Trip Ride Payments, Notifications, Webhooks & Audit Trail
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `ride_payments` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `passenger_id` CHAR(36) NOT NULL,
  `driver_id` CHAR(36) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'INR',
  `payment_method` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `payment_status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `gateway_name` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `gateway_order_id` VARCHAR(191) NULL,
  `gateway_payment_id` VARCHAR(191) NULL,
  `gateway_transaction_id` VARCHAR(191) NULL,
  `receipt_number` VARCHAR(191) NULL,
  `paid_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ride_payments_booking_uidx` (`booking_id`),
  UNIQUE KEY `ride_payments_receipt_uidx` (`receipt_number`),
  UNIQUE KEY `ride_payments_gateway_order_uidx` (`gateway_order_id`),
  KEY `ride_payments_passenger_idx` (`passenger_id`, `created_at`),
  KEY `ride_payments_driver_idx` (`driver_id`, `created_at`),
  KEY `ride_payments_status_idx` (`payment_status`, `created_at`),
  CONSTRAINT `ride_payments_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_payment_notifications` (
  `id` CHAR(36) NOT NULL,
  `payment_id` CHAR(36) NULL,
  `booking_id` CHAR(36) NOT NULL,
  `recipient_id` CHAR(36) NOT NULL,
  `sender_id` CHAR(36) NULL,
  `notification_title` VARCHAR(255) NOT NULL,
  `notification_message` TEXT NOT NULL,
  `notification_type` VARCHAR(64) NOT NULL DEFAULT 'payment_pending',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ride_payment_notifications_recipient_idx` (`recipient_id`, `is_read`, `created_at`),
  KEY `ride_payment_notifications_booking_idx` (`booking_id`, `created_at`),
  CONSTRAINT `ride_payment_notifications_payment_fk`
    FOREIGN KEY (`payment_id`) REFERENCES `ride_payments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `ride_payment_notifications_booking_fk`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_payment_webhook_events` (
  `id` CHAR(36) NOT NULL,
  `gateway_name` VARCHAR(64) NOT NULL DEFAULT 'cashfree',
  `gateway_event_id` VARCHAR(191) NOT NULL,
  `gateway_payment_id` VARCHAR(191) NULL,
  `event_type` VARCHAR(128) NOT NULL,
  `processing_status` VARCHAR(32) NOT NULL DEFAULT 'received',
  `payload` LONGTEXT NULL COMMENT 'JSON object',
  `processed_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ride_payment_webhook_events_event_uidx` (`gateway_event_id`),
  KEY `ride_payment_webhook_events_status_idx` (`processing_status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ride_payment_audit_logs` (
  `id` CHAR(36) NOT NULL,
  `payment_id` CHAR(36) NOT NULL,
  `action` VARCHAR(128) NOT NULL,
  `previous_status` VARCHAR(32) NULL,
  `new_status` VARCHAR(32) NOT NULL,
  `performed_by` CHAR(36) NULL,
  `metadata` LONGTEXT NULL COMMENT 'JSON object',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ride_payment_audit_logs_payment_idx` (`payment_id`, `created_at`),
  CONSTRAINT `ride_payment_audit_logs_payment_fk`
    FOREIGN KEY (`payment_id`) REFERENCES `ride_payments` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 11. Seed Defaults (Safe to re-run)
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO `team_roles` (`id`, `name`, `slug`, `description`, `permissions`, `is_system`, `is_active`)
VALUES
  (UUID(), 'Super Admin', 'super_admin', 'Full unrestricted platform access across all RideMitra modules', '["*"]', 1, 1),
  (UUID(), 'Operations Admin', 'operations_admin', 'Manage rides, bookings, verifications, drivers, and passengers', '["rides","bookings","verifications","drivers","passengers","reports"]', 1, 1),
  (UUID(), 'Finance & Payouts Lead', 'finance_lead', 'Manage Cashfree PG, Cashfree Payouts, refunds, and commissions', '["payments","payouts","refunds","commissions","reports"]', 1, 1),
  (UUID(), 'Trust & Safety Officer', 'safety_officer', 'Monitor SOS alerts, live trips, reviews, and support tickets', '["sos","verifications","tickets","reviews"]', 1, 1);

INSERT INTO `commission_settings` (
  `id`, `name`, `commission_type`, `fixed_amount_paise`, `percentage_bps`,
  `min_commission_paise`, `max_commission_paise`, `is_default`, `is_active`
)
SELECT
  UUID(), 'Standard 10% Commission Plan', 'percentage', 0, 1000, 0, 0, 1, 1
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `commission_settings` WHERE `is_default` = 1);

INSERT INTO `email_gateway_configs` (
  `id`, `provider`, `smtp_host`, `smtp_port`, `smtp_secure`, `smtp_user`, `from_address`,
  `support_smtp_host`, `support_smtp_port`, `support_smtp_secure`, `support_smtp_user`,
  `support_from_address`, `reply_to`, `is_active`
)
VALUES (
  UUID(), 'smtp', 'smtpout.secureserver.net', 465, 1, 'admin@ridemitra.live', 'RideMitra <admin@ridemitra.live>',
  'smtp.gmail.com', 465, 1, 'info@ridemitra.live', 'RideMitra Support <info@ridemitra.live>', 'info@ridemitra.live', 1
)
ON DUPLICATE KEY UPDATE
  `smtp_host` = IF(TRIM(`smtp_host`) = '', VALUES(`smtp_host`), `smtp_host`),
  `smtp_port` = IF(`smtp_port` = 0, VALUES(`smtp_port`), `smtp_port`),
  `smtp_user` = IF(TRIM(`smtp_user`) = '', VALUES(`smtp_user`), `smtp_user`),
  `from_address` = IF(TRIM(`from_address`) = '', VALUES(`from_address`), `from_address`),
  `support_smtp_host` = IF(TRIM(`support_smtp_host`) = '', VALUES(`support_smtp_host`), `support_smtp_host`),
  `support_smtp_port` = IF(`support_smtp_port` = 0, VALUES(`support_smtp_port`), `support_smtp_port`),
  `support_smtp_user` = IF(TRIM(`support_smtp_user`) = '', VALUES(`support_smtp_user`), `support_smtp_user`),
  `support_from_address` = IF(TRIM(`support_from_address`) = '', VALUES(`support_from_address`), `support_from_address`),
  `reply_to` = IF(TRIM(`reply_to`) = '', VALUES(`reply_to`), `reply_to`),
  `updated_at` = CURRENT_TIMESTAMP;

-- Promote basam.abhishek9@gmail.com to active Super Admin if already registered
UPDATE `profiles` p
LEFT JOIN `team_roles` tr ON tr.`slug` = 'super_admin'
SET
  p.`role` = 'super_admin',
  p.`team_role_id` = COALESCE(tr.`id`, p.`team_role_id`),
  p.`account_status` = 'active',
  p.`email_verified` = 1,
  p.`updated_at` = CURRENT_TIMESTAMP
WHERE LOWER(p.`email`) = 'basam.abhishek9@gmail.com';

-- Ensure every non-demo profile has a passenger role and passenger profile
INSERT IGNORE INTO `user_roles` (`id`, `profile_id`, `role`)
SELECT UUID(), p.`id`, 'passenger'
FROM `profiles` p
WHERE p.`is_demo` = 0;

INSERT IGNORE INTO `passenger_profiles` (`id`, `profile_id`, `preferred_city`)
SELECT UUID(), p.`id`, IF(TRIM(COALESCE(p.`city`, '')) = '', 'Hyderabad', p.`city`)
FROM `profiles` p
WHERE p.`is_demo` = 0;

-- Verify driver bank details where UPI or Account + IFSC are present
UPDATE `driver_profiles`
SET `bank_details_verified` = 1, `updated_at` = CURRENT_TIMESTAMP
WHERE `bank_details_verified` = 0
  AND (
    TRIM(`upi_id`) <> ''
    OR (TRIM(`bank_account_number`) <> '' AND TRIM(`bank_ifsc_code`) <> '')
  );

SET FOREIGN_KEY_CHECKS = 1;
