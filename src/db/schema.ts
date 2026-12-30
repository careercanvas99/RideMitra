import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const teamRoles = pgTable(
  'team_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull().unique(),
    slug: text('slug').notNull().unique(),
    description: text('description').default('').notNull(),
    permissions: jsonb('permissions').$type<string[]>().default([]).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdByProfileId: uuid('created_by_profile_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('team_roles_slug_uidx').on(t.slug)]
);

export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    role: text('role').default('user').notNull(), // 'user' | 'passenger' | 'driver' | 'admin' | 'super_admin' | team_roles.slug
    teamRoleId: uuid('team_role_id').references(() => teamRoles.id, { onDelete: 'set null' }),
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

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    profileId: uuid('profile_id')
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

export const passwordResets = pgTable(
  'password_resets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    profileId: uuid('profile_id')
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

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    profileId: uuid('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'passenger' | 'driver' | 'admin' | 'super_admin'
    grantedAt: timestamp('granted_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_roles_profile_role_uidx').on(t.profileId, t.role)]
);

export const driverProfiles = pgTable('driver_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  licenseNumber: text('license_number').notNull(),
  licenseStatus: text('license_status').default('verified').notNull(), // 'pending' | 'verified' | 'rejected'
  licenseDocUrl: text('license_doc_url').default(''),
  aadhaarLast4: text('aadhaar_last4').default(''),
  totalTrips: integer('total_trips').default(0).notNull(),
  ratingAvg: integer('rating_avg').default(480).notNull(), // x100 (e.g. 480 = 4.80)
  ratingCount: integer('rating_count').default(0).notNull(),
  instantBookDefault: boolean('instant_book_default').default(false).notNull(),
  accountStatus: text('account_status').default('active').notNull(), // 'active' | 'payment_pending' | 'temporarily_restricted' | 'payment_verification'
  unpaidCompletedRidesCount: integer('unpaid_completed_rides_count').default(0).notNull(),
  pendingCommissionPaise: integer('pending_commission_paise').default(0).notNull(),
  paidCommissionPaise: integer('paid_commission_paise').default(0).notNull(),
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

export const passengerProfiles = pgTable('passenger_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredCity: text('preferred_city').default('Hyderabad'),
  ratingAvg: integer('rating_avg').default(490).notNull(),
  ratingCount: integer('rating_count').default(0).notNull(),
  tripsCompleted: integer('trips_completed').default(0).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicles = pgTable('vehicles', {
  id: uuid('id').defaultRandom().primaryKey(),
  driverProfileId: uuid('driver_profile_id')
    .references(() => driverProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  registrationNumber: text('registration_number').notNull().unique(),
  makeModel: text('make_model').notNull(),
  vehicleType: text('vehicle_type').notNull(), // 'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev'
  color: text('color').default('Pearl White').notNull(),
  seatCapacity: integer('seat_capacity').default(4).notNull(),
  acAvailable: boolean('ac_available').default(true).notNull(),
  photoUrl: text('photo_url').default(''),
  verificationStatus: text('verification_status').default('verified').notNull(), // 'pending' | 'verified' | 'rejected'
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicleDocuments = pgTable('vehicle_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  vehicleId: uuid('vehicle_id')
    .references(() => vehicles.id, { onDelete: 'cascade' })
    .notNull(),
  docType: text('doc_type').notNull(), // 'rc_book' | 'insurance' | 'puc' | 'driving_license'
  docNumber: text('doc_number').notNull(),
  docUrl: text('doc_url').default(''),
  expiryDate: text('expiry_date').default(''),
  verificationStatus: text('verification_status').default('verified').notNull(),
  reviewedBy: uuid('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rides = pgTable(
  'rides',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    driverProfileId: uuid('driver_profile_id')
      .references(() => driverProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleId: uuid('vehicle_id')
      .references(() => vehicles.id)
      .notNull(),
    originCity: text('origin_city').notNull(),
    originAddress: text('origin_address').notNull(),
    originLat: doublePrecision('origin_lat').notNull(),
    originLng: doublePrecision('origin_lng').notNull(),
    destinationCity: text('destination_city').notNull(),
    destinationAddress: text('destination_address').notNull(),
    destinationLat: doublePrecision('destination_lat').notNull(),
    destinationLng: doublePrecision('destination_lng').notNull(),
    departureTime: timestamp('departure_time').notNull(),
    estimatedArrivalTime: timestamp('estimated_arrival_time').notNull(),
    distanceKm: integer('distance_km').default(0).notNull(),
    durationMinutes: integer('duration_minutes').default(0).notNull(),
    routePolyline: text('route_polyline').default(''),
    totalSeats: integer('total_seats').notNull(),
    availableSeats: integer('available_seats').notNull(),
    pricePerSeatPaise: integer('price_per_seat_paise').notNull(),
    totalTripCostPaise: integer('total_trip_cost_paise').notNull(),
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
    recurrenceGroupId: uuid('recurrence_group_id'),
    recurrenceRule: text('recurrence_rule').default('none').notNull(), // 'none' | 'daily' | 'weekdays' | 'weekends' | 'weekly'
    commissionOverrideType: text('commission_override_type'), // null | 'fixed' | 'percentage'
    commissionOverrideValue: integer('commission_override_value'),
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

export const rideStops = pgTable('ride_stops', {
  id: uuid('id').defaultRandom().primaryKey(),
  rideId: uuid('ride_id')
    .references(() => rides.id, { onDelete: 'cascade' })
    .notNull(),
  stopOrder: integer('stop_order').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  estimatedArrivalOffsetMins: integer('estimated_arrival_offset_mins').default(0).notNull(),
  segmentPricePaise: integer('segment_price_paise').default(0).notNull(),
});

export const rideSeats = pgTable(
  'ride_seats',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rideId: uuid('ride_id')
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    seatNumber: integer('seat_number').notNull(),
    seatLabel: text('seat_label').notNull(),
    status: text('status').default('available').notNull(), // 'available' | 'held' | 'booked'
    bookingId: uuid('booking_id'),
  },
  (t) => [uniqueIndex('ride_seats_ride_num_uidx').on(t.rideId, t.seatNumber)]
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rideId: uuid('ride_id')
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    passengerProfileId: uuid('passenger_profile_id')
      .references(() => passengerProfiles.id)
      .notNull(),
    pickupStop: text('pickup_stop').notNull(),
    dropoffStop: text('dropoff_stop').notNull(),
    seatsBooked: integer('seats_booked').notNull(),
    subtotalPaise: integer('subtotal_paise').notNull(),
    adminCommissionPaise: integer('admin_commission_paise').notNull(),
    driverNetPaise: integer('driver_net_paise').notNull(),
    totalPayablePaise: integer('total_payable_paise').notNull(),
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

export const bookingPassengers = pgTable('booking_passengers', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  age: integer('age').default(28).notNull(),
  gender: text('gender').default('Prefer not to say').notNull(),
  seatNumber: integer('seat_number').notNull(),
  emergencyPhone: text('emergency_phone').default(''),
  onboardingStatus: text('onboarding_status').default('pending').notNull(), // 'pending' | 'onboarded' | 'dropped_off'
  onboardedAt: timestamp('onboarded_at'),
  droppedOffAt: timestamp('dropped_off_at'),
  onboardedByProfileId: uuid('onboarded_by_profile_id'),
  droppedOffByProfileId: uuid('dropped_off_by_profile_id'),
});

export const commissionSettings = pgTable('commission_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  commissionType: text('commission_type').notNull(), // 'fixed' | 'percentage'
  fixedAmountPaise: integer('fixed_amount_paise').default(0).notNull(),
  percentageBps: integer('percentage_bps').default(1000).notNull(),
  minCommissionPaise: integer('min_commission_paise').default(0).notNull(),
  maxCommissionPaise: integer('max_commission_paise').default(0).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  effectiveFrom: timestamp('effective_from').defaultNow().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const platformPaymentSettings = pgTable('platform_payment_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  upiId: text('upi_id').notNull(),
  accountHolderName: text('account_holder_name').notNull(),
  bankName: text('bank_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  bankIfsc: text('bank_ifsc').default('').notNull(),
  paymentInstructions: text('payment_instructions').notNull(),
  qrCodeDataUrl: text('qr_code_data_url').default('').notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const commissionSettlements = pgTable('commission_settlements', {
  id: uuid('id').defaultRandom().primaryKey(),
  driverProfileId: uuid('driver_profile_id')
    .references(() => driverProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  amountPaise: integer('amount_paise').notNull(),
  utrNumber: text('utr_number').notNull(),
  screenshotDataUrl: text('screenshot_data_url').notNull(),
  commissionIdsJson: jsonb('commission_ids_json').$type<string[]>().default([]).notNull(),
  rideCount: integer('ride_count').default(0).notNull(),
  status: text('status').default('payment_verification').notNull(),
  adminNotes: text('admin_notes').default('').notNull(),
  reviewedBy: uuid('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const tripCommissions = pgTable('trip_commissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  rideId: uuid('ride_id')
    .references(() => rides.id)
    .notNull(),
  driverProfileId: uuid('driver_profile_id').references(() => driverProfiles.id),
  passengerProfileId: uuid('passenger_profile_id').references(() => passengerProfiles.id),
  commissionSettingId: uuid('commission_setting_id'),
  appliedSource: text('applied_source').notNull(),
  commissionType: text('commission_type').notNull(),
  commissionPercentage: integer('commission_percentage').default(10).notNull(),
  commissionRateSnapshotBps: integer('commission_rate_snapshot_bps').default(1000).notNull(),
  commissionFixedSnapshotPaise: integer('commission_fixed_snapshot_paise').default(0).notNull(),
  commissionableAmountPaise: integer('commissionable_amount_paise').notNull(),
  adminCommissionPaise: integer('admin_commission_paise').notNull(),
  driverNetPaise: integer('driver_net_paise').notNull(),
  paymentMethod: text('payment_method').default('cashfree').notNull(),
  paymentReference: text('payment_reference').default('').notNull(),
  settlementId: uuid('settlement_id'),
  status: text('status').default('pending').notNull(),
  reversedPaise: integer('reversed_paise').default(0).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  paymentRef: text('payment_ref').notNull().unique(),
  utrReference: text('utr_reference').default('').notNull(),
  paymentMethod: text('payment_method').default('cashfree').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  currency: text('currency').default('INR').notNull(),
  status: text('status').default('pending').notNull(),
  collectedByDriver: boolean('collected_by_driver').default(false).notNull(),
  verifiedServerSide: boolean('verified_server_side').default(false).notNull(),
  rawPayload: jsonb('raw_payload').default({}),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id')
    .references(() => payments.id)
    .notNull(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id)
    .notNull(),
  amountPaise: integer('amount_paise').notNull(),
  commissionReversedPaise: integer('commission_reversed_paise').default(0).notNull(),
  reason: text('reason').notNull(),
  refundReference: text('refund_reference').default('').notNull(),
  status: text('status').default('pending').notNull(),
  processedBy: uuid('processed_by'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const driverPayouts = pgTable('driver_payouts', {
  id: uuid('id').defaultRandom().primaryKey(),
  driverProfileId: uuid('driver_profile_id')
    .references(() => driverProfiles.id)
    .notNull(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id)
    .notNull()
    .unique(),
  rideId: uuid('ride_id')
    .references(() => rides.id)
    .notNull(),
  grossPaise: integer('gross_paise').notNull(),
  commissionDeductedPaise: integer('commission_deducted_paise').notNull(),
  netPayoutPaise: integer('net_payout_paise').notNull(),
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

export const adminCommissionPayouts = pgTable(
  'admin_commission_payouts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transferMethod: text('transfer_method').notNull(), // 'neft' | 'upi'
    amountPaise: integer('amount_paise').notNull(),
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
    initiatedByProfileId: uuid('initiated_by_profile_id').references(() => profiles.id, {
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

export const paymentGatewayConfigs = pgTable('payment_gateway_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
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

export const emailGatewayConfigs = pgTable('email_gateway_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  provider: text('provider').default('smtp').notNull().unique(), // 'smtp' | 'resend'
  smtpHost: text('smtp_host').default('smtpout.secureserver.net').notNull(), // admin@ridemitra.live (GoDaddy Email & Office)
  smtpPort: integer('smtp_port').default(465).notNull(),
  smtpSecure: boolean('smtp_secure').default(true).notNull(),
  smtpUser: text('smtp_user').default('admin@ridemitra.live').notNull(),
  smtpPass: text('smtp_pass').default('').notNull(),
  fromAddress: text('from_address').default('RideMitra <admin@ridemitra.live>').notNull(),
  supportSmtpHost: text('support_smtp_host').default('smtp.gmail.com').notNull(), // info@ridemitra.live (Google Workspace)
  supportSmtpPort: integer('support_smtp_port').default(465).notNull(),
  supportSmtpSecure: boolean('support_smtp_secure').default(true).notNull(),
  supportSmtpUser: text('support_smtp_user').default('info@ridemitra.live').notNull(),
  supportSmtpPass: text('support_smtp_pass').default('').notNull(),
  supportFromAddress: text('support_from_address').default('RideMitra Support <info@ridemitra.live>').notNull(),
  replyTo: text('reply_to').default('info@ridemitra.live').notNull(),
  resendApiKey: text('resend_api_key').default('').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  updatedBy: uuid('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reviews = pgTable('reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  rideId: uuid('ride_id')
    .references(() => rides.id)
    .notNull(),
  reviewerProfileId: uuid('reviewer_profile_id')
    .references(() => profiles.id)
    .notNull(),
  revieweeProfileId: uuid('reviewee_profile_id')
    .references(() => profiles.id)
    .notNull(),
  rating: integer('rating').notNull(),
  comment: text('comment').default(''),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  rideId: uuid('ride_id')
    .references(() => rides.id, { onDelete: 'cascade' })
    .notNull(),
  bookingId: uuid('booking_id').references(() => bookings.id),
  senderProfileId: uuid('sender_profile_id')
    .references(() => profiles.id)
    .notNull(),
  receiverProfileId: uuid('receiver_profile_id')
    .references(() => profiles.id)
    .notNull(),
  body: text('body').notNull(),
  isRead: boolean('is_read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').default('booking').notNull(),
  link: text('link').default(''),
  isRead: boolean('is_read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .references(() => profiles.id)
    .notNull(),
  rideId: uuid('ride_id'),
  bookingId: uuid('booking_id'),
  reportedProfileId: uuid('reported_profile_id'),
  category: text('category').default('general').notNull(),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  priority: text('priority').default('medium').notNull(),
  status: text('status').default('open').notNull(),
  adminNotes: text('admin_notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorProfileId: uuid('actor_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').default('system').notNull(),
    actorRole: text('actor_role').default('system').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').default({}),
    ipAddress: text('ip_address').default(''),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorProfileId),
  ]
);

export const sosAlerts = pgTable(
  'sos_alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rideId: uuid('ride_id').references(() => rides.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    triggeredByProfileId: uuid('triggered_by_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    reporterRole: text('reporter_role').default('passenger').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    locationLabel: text('location_label').default('').notNull(),
    notes: text('notes').default('').notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'acknowledged' | 'resolved'
    acknowledgedBy: uuid('acknowledged_by'),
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

export const rideLiveLocations = pgTable(
  'ride_live_locations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rideId: uuid('ride_id')
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    driverProfileId: uuid('driver_profile_id')
      .references(() => driverProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    heading: doublePrecision('heading'),
    speedKmh: doublePrecision('speed_kmh'),
    accuracyMeters: doublePrecision('accuracy_meters'),
    isActive: boolean('is_active').default(true).notNull(),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (t) => [index('ride_live_locations_driver_idx').on(t.driverProfileId, t.recordedAt)]
);

export const tripShareLinks = pgTable(
  'trip_share_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shareToken: text('share_token').notNull().unique(),
    rideId: uuid('ride_id')
      .references(() => rides.id, { onDelete: 'cascade' })
      .notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    createdByProfileId: uuid('created_by_profile_id')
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

export const ridePayments = pgTable(
  'ride_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    passengerId: uuid('passenger_id').notNull(), // auth.users.id
    driverId: uuid('driver_id').notNull(), // auth.users.id
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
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

export const ridePaymentNotifications = pgTable(
  'ride_payment_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id').references(() => ridePayments.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id')
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull(),
    recipientId: uuid('recipient_id').notNull(),
    senderId: uuid('sender_id'),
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

export const ridePaymentWebhookEvents = pgTable(
  'ride_payment_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gatewayName: text('gateway_name').default('cashfree').notNull(),
    gatewayEventId: text('gateway_event_id').notNull().unique(),
    gatewayPaymentId: text('gateway_payment_id'),
    eventType: text('event_type').notNull(),
    processingStatus: text('processing_status').default('received').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().default({}).notNull(),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ride_payment_webhook_events_status_idx').on(t.processingStatus, t.createdAt)]
);

export const ridePaymentAuditLogs = pgTable(
  'ride_payment_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .references(() => ridePayments.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    performedBy: uuid('performed_by'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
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
