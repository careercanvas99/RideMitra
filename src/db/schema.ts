import { relations } from 'drizzle-orm';
import {
  boolean,
  char,
  decimal,
  double,
  index,
  int,
  json,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/mysql-core';

export const teamRoles = mysqlTable(
  'team_roles',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    name: text('name').notNull().unique(),
    slug: text('slug').notNull().unique(),
    description: text('description').default('').notNull(),
    permissions: json('permissions').$type<string[]>().default([]).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdByProfileId: char('created_by_profile_id', { length: 36 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('team_roles_slug_uidx').on(t.slug)]
);

export const profiles = mysqlTable(
  'profiles',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    role: text('role').default('user').notNull(), // 'user' | 'passenger' | 'driver' | 'admin' | 'super_admin' | team_roles.slug
    teamRoleId: char('team_role_id', { length: 36 }).references(() => teamRoles.id, { onDelete: 'set null' }),
    accountStatus: text('account_status').default('active').notNull(), // 'active' | 'suspended' | 'deactivated'
    department: text('department').default('').notNull(),
    phone: text('phone').default(''),
    dateOfBirth: text('date_of_birth').default(''),
    address: text('address').default(''),
    gender: text('gender').default(''),
    city: text('city').default('Hyderabad'),
    state: text('state').default('Telangana'),
    avatarUrl: text('avatar_url').default(''),
    bio: text('bio').default(''),
    mobileVerified: boolean('mobile_verified').default(false).notNull(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    emergencyContactName: text('emergency_contact_name').default(''),
    emergencyContactPhone: text('emergency_contact_phone').default(''),
    isDemo: boolean('is_demo').default(false).notNull(),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('profiles_email_idx').on(t.email),
    index('profiles_role_idx').on(t.role),
    index('profiles_status_idx').on(t.accountStatus),
  ]
);

export const userSessions = mysqlTable(
  'user_sessions',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    profileId: char('profile_id', { length: 36 })
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    rememberMe: boolean('remember_me').default(false).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('user_sessions_token_hash_uidx').on(t.tokenHash),
    index('user_sessions_profile_idx').on(t.profileId),
    index('user_sessions_expires_idx').on(t.expiresAt),
  ]
);

export const passwordResets = mysqlTable(
  'password_resets',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    profileId: char('profile_id', { length: 36 })
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('password_resets_token_hash_uidx').on(t.tokenHash),
    index('password_resets_profile_idx').on(t.profileId),
  ]
);

export const userRoles = mysqlTable(
  'user_roles',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    profileId: char('profile_id', { length: 36 })
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'passenger' | 'driver' | 'admin' | 'super_admin'
    grantedAt: timestamp('granted_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_roles_profile_role_uidx').on(t.profileId, t.role)]
);

export const driverProfiles = mysqlTable('driver_profiles', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  profileId: char('profile_id', { length: 36 })
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  licenseNumber: text('license_number').notNull(),
  licenseStatus: text('license_status').default('verified').notNull(), // 'pending' | 'verified' | 'rejected'
  licenseDocUrl: text('license_doc_url').default(''),
  aadhaarLast4: text('aadhaar_last4').default(''),
  totalTrips: int('total_trips').default(0).notNull(),
  ratingAvg: int('rating_avg').default(480).notNull(), // x100 (e.g. 480 = 4.80)
  ratingCount: int('rating_count').default(0).notNull(),
  instantBookDefault: boolean('instant_book_default').default(false).notNull(),
  accountStatus: text('account_status').default('active').notNull(), // 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification'
  unpaidCompletedRidesCount: int('unpaid_completed_rides_count').default(0).notNull(),
  pendingCommissionPaise: int('pending_commission_paise').default(0).notNull(),
  paidCommissionPaise: int('paid_commission_paise').default(0).notNull(),
  restrictionReason: text('restriction_reason').default('').notNull(),
  lastPaymentVerifiedAt: timestamp('last_payment_verified_at'),
  bankAccountHolderName: text('bank_account_holder_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  bankIfscCode: text('bank_ifsc_code').default('').notNull(),
  bankName: text('bank_name').default('').notNull(),
  upiId: text('upi_id').default('').notNull(),
  bankDetailsVerified: boolean('bank_details_verified').default(false).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const passengerProfiles = mysqlTable('passenger_profiles', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  profileId: char('profile_id', { length: 36 })
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredCity: text('preferred_city').default('Hyderabad'),
  ratingAvg: int('rating_avg').default(490).notNull(),
  ratingCount: int('rating_count').default(0).notNull(),
  tripsCompleted: int('trips_completed').default(0).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicles = mysqlTable('vehicles', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  driverProfileId: char('driver_profile_id', { length: 36 })
    .references(() => driverProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  registrationNumber: text('registration_number').notNull().unique(),
  makeModel: text('make_model').notNull(),
  vehicleType: text('vehicle_type').notNull(), // 'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev'
  color: text('color').default('Pearl White').notNull(),
  seatCapacity: int('seat_capacity').default(4).notNull(),
  acAvailable: boolean('ac_available').default(true).notNull(),
  photoUrl: text('photo_url').default(''),
  verificationStatus: text('verification_status').default('verified').notNull(), // 'pending' | 'verified' | 'rejected'
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicleDocuments = mysqlTable('vehicle_documents', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  vehicleId: char('vehicle_id', { length: 36 })
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  docType: text('doc_type').notNull(), // 'rc_book' | 'insurance' | 'puc' | 'driving_license'
  docNumber: text('doc_number').notNull(),
  docUrl: text('doc_url').default(''),
  expiryDate: text('expiry_date').default(''),
  verificationStatus: text('verification_status').default('verified').notNull(),
  reviewedBy: char('reviewed_by', { length: 36 }),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rides = mysqlTable(
  'rides',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    driverProfileId: char('driver_profile_id', { length: 36 })
      .references(() => driverProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleId: char('vehicle_id', { length: 36 })
      .references(() => vehicles.id)
      .notNull(),
    originCity: text('origin_city').notNull(),
    originAddress: text('origin_address').notNull(),
    originLat: double('origin_lat').notNull(),
    originLng: double('origin_lng').notNull(),
    destinationCity: text('destination_city').notNull(),
    destinationAddress: text('destination_address').notNull(),
    destinationLat: double('destination_lat').notNull(),
    destinationLng: double('destination_lng').notNull(),
    departureTime: timestamp('departure_time').notNull(),
    estimatedArrivalTime: timestamp('estimated_arrival_time').notNull(),
    distanceKm: int('distance_km').default(0).notNull(),
    durationMinutes: int('duration_minutes').default(0).notNull(),
    routePolyline: text('route_polyline').default(''),
    totalSeats: int('total_seats').notNull(),
    availableSeats: int('available_seats').notNull(),
    pricePerSeatPaise: int('price_per_seat_paise').notNull(),
    totalTripCostPaise: int('total_trip_cost_paise').notNull(),
    luggageAllowance: text('luggage_allowance').default('Medium cabin bag').notNull(),
    musicPreference: text('music_preference').default('Soft / Hindi & Telugu').notNull(),
    smokingAllowed: boolean('smoking_allowed').default(false).notNull(),
    petsAllowed: boolean('pets_allowed').default(false).notNull(),
    womenOnly: boolean('women_only').default(false).notNull(),
    instantBook: boolean('instant_book').default(false).notNull(),
    instructions: text('instructions').default(''),
    status: text('status').default('scheduled').notNull(), // 'scheduled' | 'active' | 'completed' | 'cancelled'
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    recurrenceGroupId: char('recurrence_group_id', { length: 36 }),
    recurrenceRule: text('recurrence_rule').default('none').notNull(), // 'none' | 'daily' | 'weekdays' | 'weekends' | 'weekly'
    commissionOverrideType: text('commission_override_type'), // null | 'fixed' | 'percentage'
    commissionOverrideValue: int('commission_override_value'),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('rides_route_idx').on(t.originCity, t.destinationCity, t.departureTime),
    index('rides_status_idx').on(t.status),
    index('rides_recurrence_idx').on(t.recurrenceGroupId),
  ]
);

export const rideStops = mysqlTable('ride_stops', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  rideId: char('ride_id', { length: 36 })
    .references(() => rides.id, { onDelete: 'cascade' })
    .notNull(),
  stopOrder: int('stop_order').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  lat: double('lat').notNull(),
  lng: double('lng').notNull(),
  estimatedArrivalOffsetMins: int('estimated_arrival_offset_mins').default(0).notNull(),
  segmentPricePaise: int('segment_price_paise').default(0).notNull(),
});

export const rideSeats = mysqlTable(
  'ride_seats',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    rideId: char('ride_id', { length: 36 })
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    seatNumber: int('seat_number').notNull(),
    seatLabel: text('seat_label').notNull(),
    status: text('status').default('available').notNull(), // 'available' | 'held' | 'booked'
    bookingId: char('booking_id', { length: 36 }),
  },
  (t) => [uniqueIndex('ride_seats_ride_num_uidx').on(t.rideId, t.seatNumber)]
);

export const bookings = mysqlTable(
  'bookings',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    rideId: char('ride_id', { length: 36 })
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    passengerProfileId: char('passenger_profile_id', { length: 36 })
      .references(() => passengerProfiles.id)
      .notNull(),
    pickupStop: text('pickup_stop').notNull(),
    dropoffStop: text('dropoff_stop').notNull(),
    seatsBooked: int('seats_booked').notNull(),
    subtotalPaise: int('subtotal_paise').notNull(),
    adminCommissionPaise: int('admin_commission_paise').notNull(),
    driverNetPaise: int('driver_net_paise').notNull(),
    totalPayablePaise: int('total_payable_paise').notNull(),
    paymentMethod: text('payment_method').default('cashfree').notNull(),
    bookingStatus: text('booking_status').default('requested').notNull(),
    paymentStatus: text('payment_status').default('pending_trip_start').notNull(),
    cancellationReason: text('cancellation_reason').default(''),
    cancelledBy: text('cancelled_by').default(''),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('bookings_ride_idx').on(t.rideId),
    index('bookings_passenger_idx').on(t.passengerProfileId),
  ]
);

export const bookingPassengers = mysqlTable('booking_passengers', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  age: int('age').default(28).notNull(),
  gender: text('gender').default('Prefer not to say').notNull(),
  seatNumber: int('seat_number').notNull(),
  emergencyPhone: text('emergency_phone').default(''),
  onboardingStatus: text('onboarding_status').default('pending').notNull(), // 'pending' | 'onboarded' | 'dropped_off'
  onboardedAt: timestamp('onboarded_at'),
  droppedOffAt: timestamp('dropped_off_at'),
  onboardedByProfileId: char('onboarded_by_profile_id', { length: 36 }),
  droppedOffByProfileId: char('dropped_off_by_profile_id', { length: 36 }),
});

export const commissionSettings = mysqlTable('commission_settings', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  name: text('name').notNull(),
  commissionType: text('commission_type').notNull(), // 'fixed' | 'percentage'
  fixedAmountPaise: int('fixed_amount_paise').default(0).notNull(),
  percentageBps: int('percentage_bps').default(1000).notNull(),
  minCommissionPaise: int('min_commission_paise').default(0).notNull(),
  maxCommissionPaise: int('max_commission_paise').default(0).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  effectiveFrom: timestamp('effective_from').defaultNow().notNull(),
  createdBy: char('created_by', { length: 36 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const platformPaymentSettings = mysqlTable('platform_payment_settings', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  upiId: text('upi_id').notNull(),
  accountHolderName: text('account_holder_name').notNull(),
  bankName: text('bank_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  bankIfsc: text('bank_ifsc').default('').notNull(),
  paymentInstructions: text('payment_instructions').notNull(),
  qrCodeDataUrl: text('qr_code_data_url').default('').notNull(),
  updatedBy: char('updated_by', { length: 36 }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const commissionSettlements = mysqlTable('commission_settlements', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  driverProfileId: char('driver_profile_id', { length: 36 })
    .references(() => driverProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  amountPaise: int('amount_paise').notNull(),
  utrNumber: text('utr_number').notNull(),
  screenshotDataUrl: text('screenshot_data_url').notNull(),
  commissionIdsJson: json('commission_ids_json').$type<string[]>().default([]).notNull(),
  rideCount: int('ride_count').default(0).notNull(),
  status: text('status').default('payment_verification').notNull(),
  adminNotes: text('admin_notes').default('').notNull(),
  reviewedBy: char('reviewed_by', { length: 36 }),
  reviewedAt: timestamp('reviewed_at'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const tripCommissions = mysqlTable('trip_commissions', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  rideId: char('ride_id', { length: 36 })
    .references(() => rides.id)
    .notNull(),
  driverProfileId: char('driver_profile_id', { length: 36 }).references(() => driverProfiles.id),
  passengerProfileId: char('passenger_profile_id', { length: 36 }).references(() => passengerProfiles.id),
  commissionSettingId: char('commission_setting_id', { length: 36 }),
  appliedSource: text('applied_source').notNull(),
  commissionType: text('commission_type').notNull(),
  commissionPercentage: int('commission_percentage').default(10).notNull(),
  commissionRateSnapshotBps: int('commission_rate_snapshot_bps').default(1000).notNull(),
  commissionFixedSnapshotPaise: int('commission_fixed_snapshot_paise').default(0).notNull(),
  commissionableAmountPaise: int('commissionable_amount_paise').notNull(),
  adminCommissionPaise: int('admin_commission_paise').notNull(),
  driverNetPaise: int('driver_net_paise').notNull(),
  paymentMethod: text('payment_method').default('cashfree').notNull(),
  paymentReference: text('payment_reference').default('').notNull(),
  settlementId: char('settlement_id', { length: 36 }),
  status: text('status').default('pending').notNull(),
  reversedPaise: int('reversed_paise').default(0).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = mysqlTable('payments', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  paymentRef: text('payment_ref').notNull().unique(),
  utrReference: text('utr_reference').default('').notNull(),
  paymentMethod: text('payment_method').default('cashfree').notNull(),
  amountPaise: int('amount_paise').notNull(),
  currency: text('currency').default('INR').notNull(),
  status: text('status').default('pending').notNull(),
  collectedByDriver: boolean('collected_by_driver').default(false).notNull(),
  verifiedServerSide: boolean('verified_server_side').default(false).notNull(),
  rawPayload: json('raw_payload').default({}),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const refunds = mysqlTable('refunds', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  paymentId: char('payment_id', { length: 36 })
    .references(() => payments.id)
    .notNull(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id)
    .notNull(),
  amountPaise: int('amount_paise').notNull(),
  commissionReversedPaise: int('commission_reversed_paise').default(0).notNull(),
  reason: text('reason').notNull(),
  refundReference: text('refund_reference').default('').notNull(),
  status: text('status').default('pending').notNull(),
  processedBy: char('processed_by', { length: 36 }),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const driverPayouts = mysqlTable('driver_payouts', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  driverProfileId: char('driver_profile_id', { length: 36 })
    .references(() => driverProfiles.id)
    .notNull(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id)
    .notNull()
    .unique(),
  rideId: char('ride_id', { length: 36 })
    .references(() => rides.id)
    .notNull(),
  grossPaise: int('gross_paise').notNull(),
  commissionDeductedPaise: int('commission_deducted_paise').notNull(),
  netPayoutPaise: int('net_payout_paise').notNull(),
  payoutStatus: text('payout_status').default('released').notNull(), // 'released' | 'ready_for_release' | 'scheduled_eod' | 'bank_details_required' | 'awaiting_rider_payment' | 'failed'
  payoutDueAt: timestamp('payout_due_at'),
  payoutMethod: text('payout_method').default('bank_transfer').notNull(),
  transferMode: text('transfer_mode').default('neft').notNull(), // 'neft' | 'upi'
  immediateSweep: boolean('immediate_sweep').default(false).notNull(),
  beneficiaryName: text('beneficiary_name').default('').notNull(),
  bankAccountMasked: text('bank_account_masked').default('').notNull(),
  bankIfscCode: text('bank_ifsc_code').default('').notNull(),
  upiOrBankRef: text('upi_or_bank_ref').default(''),
  gatewayProvider: text('gateway_provider').default('ledger').notNull(), // 'cashfree_payouts' | 'ledger'
  gatewayTransferId: text('gateway_transfer_id').default('').notNull(),
  gatewayTransferStatus: text('gateway_transfer_status').default('').notNull(),
  failureReason: text('failure_reason').default('').notNull(),
  settledAt: timestamp('settled_at'),
  eodProcessedAt: timestamp('eod_processed_at'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminCommissionPayouts = mysqlTable(
  'admin_commission_payouts',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    transferMethod: text('transfer_method').notNull(), // 'neft' | 'upi'
    amountPaise: int('amount_paise').notNull(),
    beneficiaryName: text('beneficiary_name').notNull(),
    bankName: text('bank_name').default('').notNull(),
    bankAccountNumber: text('bank_account_number').default('').notNull(),
    bankAccountMasked: text('bank_account_masked').default('').notNull(),
    bankIfsc: text('bank_ifsc').default('').notNull(),
    upiId: text('upi_id').default('').notNull(),
    transferReference: text('transfer_reference').notNull().unique(),
    gatewayProvider: text('gateway_provider').default('ledger').notNull(), // 'cashfree_payouts' | 'ledger'
    gatewayTransferId: text('gateway_transfer_id').default('').notNull(),
    gatewayTransferStatus: text('gateway_transfer_status').default('').notNull(),
    status: text('status').default('released').notNull(), // Always 'released' immediately (zero pending/in_progress)
    notes: text('notes').default('').notNull(),
    initiatedByProfileId: char('initiated_by_profile_id', { length: 36 }).references(() => profiles.id, {
      onDelete: 'set null',
    }),
    initiatedByEmail: text('initiated_by_email').default('').notNull(),
    settledAt: timestamp('settled_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('admin_commission_payouts_settled_idx').on(t.settledAt),
    index('admin_commission_payouts_method_idx').on(t.transferMethod),
  ]
);

export const paymentGatewayConfigs = mysqlTable('payment_gateway_configs', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  provider: text('provider').notNull().unique(),
  displayName: text('display_name').default('Online Payment').notNull(),
  environment: text('environment').default('production').notNull(),
  appId: text('app_id').notNull(),
  secretKey: text('secret_key').notNull(),
  apiVersion: text('api_version').default('2023-08-01').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailGatewayConfigs = mysqlTable('email_gateway_configs', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  provider: text('provider').default('smtp').notNull().unique(), // 'smtp' | 'resend'
  smtpHost: text('smtp_host').default('smtpout.secureserver.net').notNull(), // admin@ridemitra.live (GoDaddy Email & Office)
  smtpPort: int('smtp_port').default(465).notNull(),
  smtpSecure: boolean('smtp_secure').default(true).notNull(),
  smtpUser: text('smtp_user').default('admin@ridemitra.live').notNull(),
  smtpPass: text('smtp_pass').default('').notNull(),
  fromAddress: text('from_address').default('RideMitra <admin@ridemitra.live>').notNull(),
  supportSmtpHost: text('support_smtp_host').default('smtp.gmail.com').notNull(), // info@ridemitra.live (Google Workspace)
  supportSmtpPort: int('support_smtp_port').default(465).notNull(),
  supportSmtpSecure: boolean('support_smtp_secure').default(true).notNull(),
  supportSmtpUser: text('support_smtp_user').default('info@ridemitra.live').notNull(),
  supportSmtpPass: text('support_smtp_pass').default('').notNull(),
  supportFromAddress: text('support_from_address').default('RideMitra Support <info@ridemitra.live>').notNull(),
  replyTo: text('reply_to').default('info@ridemitra.live').notNull(),
  resendApiKey: text('resend_api_key').default('').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  updatedBy: char('updated_by', { length: 36 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reviews = mysqlTable('reviews', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  bookingId: char('booking_id', { length: 36 })
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  rideId: char('ride_id', { length: 36 })
    .references(() => rides.id)
    .notNull(),
  reviewerProfileId: char('reviewer_profile_id', { length: 36 })
    .references(() => profiles.id)
    .notNull(),
  revieweeProfileId: char('reviewee_profile_id', { length: 36 })
    .references(() => profiles.id)
    .notNull(),
  rating: int('rating').notNull(),
  comment: text('comment').default(''),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messages = mysqlTable('messages', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  rideId: char('ride_id', { length: 36 })
    .references(() => rides.id, { onDelete: 'cascade' })
    .notNull(),
  bookingId: char('booking_id', { length: 36 }).references(() => bookings.id),
  senderProfileId: char('sender_profile_id', { length: 36 })
    .references(() => profiles.id)
    .notNull(),
  receiverProfileId: char('receiver_profile_id', { length: 36 })
    .references(() => profiles.id)
    .notNull(),
  body: text('body').notNull(),
  isRead: boolean('is_read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = mysqlTable('notifications', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  profileId: char('profile_id', { length: 36 })
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').default('booking').notNull(),
  link: text('link').default(''),
  isRead: boolean('is_read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = mysqlTable('support_tickets', {
  id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
  profileId: char('profile_id', { length: 36 })
    .references(() => profiles.id)
    .notNull(),
  rideId: char('ride_id', { length: 36 }),
  bookingId: char('booking_id', { length: 36 }),
  reportedProfileId: char('reported_profile_id', { length: 36 }),
  category: text('category').default('general').notNull(),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  priority: text('priority').default('medium').notNull(),
  status: text('status').default('open').notNull(),
  adminNotes: text('admin_notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    actorProfileId: char('actor_profile_id', { length: 36 }).references(() => profiles.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').default('system').notNull(),
    actorRole: text('actor_role').default('system').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: json('details').default({}),
    ipAddress: text('ip_address').default(''),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorProfileId),
  ]
);

export const sosAlerts = mysqlTable(
  'sos_alerts',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    rideId: char('ride_id', { length: 36 }).references(() => rides.id, { onDelete: 'set null' }),
    bookingId: char('booking_id', { length: 36 }).references(() => bookings.id, { onDelete: 'set null' }),
    triggeredByProfileId: char('triggered_by_profile_id', { length: 36 })
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    reporterRole: text('reporter_role').default('passenger').notNull(),
    lat: double('lat'),
    lng: double('lng'),
    locationLabel: text('location_label').default('').notNull(),
    notes: text('notes').default('').notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'acknowledged' | 'resolved'
    acknowledgedBy: char('acknowledged_by', { length: 36 }),
    adminNotes: text('admin_notes').default('').notNull(),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('sos_alerts_status_idx').on(t.status, t.createdAt),
    index('sos_alerts_profile_idx').on(t.triggeredByProfileId),
  ]
);

export const rideLiveLocations = mysqlTable(
  'ride_live_locations',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    rideId: char('ride_id', { length: 36 })
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    driverProfileId: char('driver_profile_id', { length: 36 })
      .references(() => driverProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    lat: double('lat').notNull(),
    lng: double('lng').notNull(),
    heading: double('heading'),
    speedKmh: double('speed_kmh'),
    accuracyMeters: double('accuracy_meters'),
    isActive: boolean('is_active').default(true).notNull(),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (t) => [index('ride_live_locations_driver_idx').on(t.driverProfileId, t.recordedAt)]
);

export const tripShareLinks = mysqlTable(
  'trip_share_links',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    shareToken: text('share_token').notNull().unique(),
    rideId: char('ride_id', { length: 36 })
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    bookingId: char('booking_id', { length: 36 }).references(() => bookings.id, { onDelete: 'cascade' }),
    createdByProfileId: char('created_by_profile_id', { length: 36 })
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    recipientName: text('recipient_name').default('').notNull(),
    recipientPhone: text('recipient_phone').default('').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('trip_share_links_token_uidx').on(t.shareToken),
    index('trip_share_links_ride_idx').on(t.rideId, t.isActive),
  ]
);

export const ridePayments = mysqlTable(
  'ride_payments',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    bookingId: char('booking_id', { length: 36 })
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    passengerId: char('passenger_id', { length: 36 }).notNull(), // auth.users.id
    driverId: char('driver_id', { length: 36 }).notNull(), // auth.users.id
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').default('INR').notNull(),
    paymentMethod: text('payment_method').default('cashfree').notNull(),
    paymentStatus: text('payment_status').default('pending').notNull(),
    gatewayName: text('gateway_name').default('cashfree').notNull(),
    gatewayOrderId: text('gateway_order_id'),
    gatewayPaymentId: text('gateway_payment_id'),
    gatewayTransactionId: text('gateway_transaction_id'),
    receiptNumber: text('receipt_number').unique(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('ride_payments_passenger_idx').on(t.passengerId, t.createdAt),
    index('ride_payments_driver_idx').on(t.driverId, t.createdAt),
    index('ride_payments_status_idx').on(t.paymentStatus, t.createdAt),
  ]
);

export const ridePaymentNotifications = mysqlTable(
  'ride_payment_notifications',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    paymentId: char('payment_id', { length: 36 }).references(() => ridePayments.id, { onDelete: 'cascade' }),
    bookingId: char('booking_id', { length: 36 })
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull(),
    recipientId: char('recipient_id', { length: 36 }).notNull(),
    senderId: char('sender_id', { length: 36 }),
    notificationTitle: text('notification_title').notNull(),
    notificationMessage: text('notification_message').notNull(),
    notificationType: text('notification_type').default('payment_pending').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('ride_payment_notifications_recipient_idx').on(t.recipientId, t.isRead, t.createdAt),
    index('ride_payment_notifications_booking_idx').on(t.bookingId, t.createdAt),
  ]
);

export const ridePaymentWebhookEvents = mysqlTable(
  'ride_payment_webhook_events',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    gatewayName: text('gateway_name').default('cashfree').notNull(),
    gatewayEventId: text('gateway_event_id').notNull().unique(),
    gatewayPaymentId: text('gateway_payment_id'),
    eventType: text('event_type').notNull(),
    processingStatus: text('processing_status').default('received').notNull(),
    payload: json('payload').$type<Record<string, unknown>>().default({}).notNull(),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ride_payment_webhook_events_status_idx').on(t.processingStatus, t.createdAt)]
);

export const ridePaymentAuditLogs = mysqlTable(
  'ride_payment_audit_logs',
  {
    id: char('id', { length: 36 }).$defaultFn(() => crypto.randomUUID()).primaryKey(),
    paymentId: char('payment_id', { length: 36 })
      .references(() => ridePayments.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    performedBy: char('performed_by', { length: 36 }),
    metadata: json('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ride_payment_audit_logs_payment_idx').on(t.paymentId, t.createdAt)]
);

// Relations
export const profilesRelations = relations(profiles, ({ many, one }) => ({
  roles: many(userRoles),
  driverProfile: one(driverProfiles),
  passengerProfile: one(passengerProfiles),
  teamRole: one(teamRoles, {
    fields: [profiles.teamRoleId],
    references: [teamRoles.id],
  }),
}));

export const driverProfilesRelations = relations(driverProfiles, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [driverProfiles.profileId],
    references: [profiles.id],
  }),
  vehicles: many(vehicles),
  rides: many(rides),
  settlements: many(commissionSettlements),
}));

export const ridesRelations = relations(rides, ({ one, many }) => ({
  driverProfile: one(driverProfiles, {
    fields: [rides.driverProfileId],
    references: [driverProfiles.id],
  }),
  vehicle: one(vehicles, {
    fields: [rides.vehicleId],
    references: [vehicles.id],
  }),
  stops: many(rideStops),
  seats: many(rideSeats),
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  ride: one(rides, {
    fields: [bookings.rideId],
    references: [rides.id],
  }),
  passengerProfile: one(passengerProfiles, {
    fields: [bookings.passengerProfileId],
    references: [passengerProfiles.id],
  }),
  passengers: many(bookingPassengers),
  tripCommission: one(tripCommissions),
  payments: many(payments),
}));
