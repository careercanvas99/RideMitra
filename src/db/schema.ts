import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    encryptedUsername: text('encrypted_username').default('').notNull(),
    encryptedEmail: text('encrypted_email').default('').notNull(),
    phone: text('phone').default(''),
    dateOfBirth: text('date_of_birth').default(''),
    address: text('address').default(''),
    gender: text('gender').default(''),
    city: text('city').default('Hyderabad'),
    state: text('state').default('Telangana'),
    avatarUrl: text('avatar_url').default(''),
    bio: text('bio').default(''),
    mobileVerified: boolean('mobile_verified').default(false).notNull(),
    emailVerified: boolean('email_verified').default(true).notNull(),
    emergencyContactName: text('emergency_contact_name').default(''),
    emergencyContactPhone: text('emergency_contact_phone').default(''),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('profiles_email_idx').on(t.email)]
);

export const userCredentials = pgTable('user_credentials', {
  id: uuid('id').defaultRandom().primaryKey(),
  profileId: uuid('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  emailHash: text('email_hash').notNull().unique(),
  usernameHash: text('username_hash').notNull(),
  encryptedEmail: text('encrypted_email').notNull(),
  encryptedUsername: text('encrypted_username').notNull(),
  passwordHash: text('password_hash').notNull(),
  isAdminCredential: boolean('is_admin_credential').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    profileId: uuid('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'passenger' | 'driver' | 'super_admin'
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
  licenseStatus: text('license_status').default('pending').notNull(), // 'pending' | 'verified' | 'rejected'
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
  verificationStatus: text('verification_status').default('pending').notNull(), // 'pending' | 'verified' | 'rejected'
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
  verificationStatus: text('verification_status').default('pending').notNull(),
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
    commissionOverrideType: text('commission_override_type'), // null | 'fixed' | 'percentage'
    commissionOverrideValue: integer('commission_override_value'),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('rides_route_idx').on(t.originCity, t.destinationCity, t.departureTime),
    index('rides_status_idx').on(t.status),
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
    paymentMethod: text('payment_method').default('cash').notNull(), // 'cash' | 'upi'
    bookingStatus: text('booking_status').default('requested').notNull(), // 'requested' | 'accepted' | 'confirmed' | 'rejected' | 'cancelled' | 'completed'
    paymentStatus: text('payment_status').default('cash_pending').notNull(), // 'cash_pending' | 'cash_collected' | 'upi_pending' | 'upi_paid' | 'refunded' | 'failed'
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
});

export const commissionSettings = pgTable('commission_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  commissionType: text('commission_type').notNull(), // 'fixed' | 'percentage'
  fixedAmountPaise: integer('fixed_amount_paise').default(0).notNull(),
  percentageBps: integer('percentage_bps').default(1000).notNull(), // 1000 bps = 10.00%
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
  status: text('status').default('payment_verification').notNull(), // 'payment_verification' | 'approved' | 'rejected'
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
  appliedSource: text('applied_source').notNull(), // 'global_default' | 'ride_override'
  commissionType: text('commission_type').notNull(), // 'fixed' | 'percentage'
  commissionPercentage: integer('commission_percentage').default(10).notNull(),
  commissionRateSnapshotBps: integer('commission_rate_snapshot_bps').default(1000).notNull(),
  commissionFixedSnapshotPaise: integer('commission_fixed_snapshot_paise').default(0).notNull(),
  commissionableAmountPaise: integer('commissionable_amount_paise').notNull(),
  adminCommissionPaise: integer('admin_commission_paise').notNull(),
  driverNetPaise: integer('driver_net_paise').notNull(),
  paymentMethod: text('payment_method').default('cash').notNull(), // 'cash' | 'upi'
  paymentReference: text('payment_reference').default('').notNull(),
  settlementId: uuid('settlement_id'),
  status: text('status').default('pending').notNull(), // 'pending' | 'payment_verification' | 'paid' | 'rejected' | 'reversed'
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
  paymentMethod: text('payment_method').default('cash').notNull(), // 'cash' | 'upi'
  amountPaise: integer('amount_paise').notNull(),
  currency: text('currency').default('INR').notNull(),
  status: text('status').default('pending').notNull(), // 'pending' | 'cash_collected' | 'upi_paid' | 'failed' | 'refunded'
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
  status: text('status').default('pending').notNull(), // 'pending' | 'processed' | 'rejected'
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
  payoutStatus: text('payout_status').default('pending').notNull(), // 'pending' | 'collected_in_cash' | 'paid' | 'reversed'
  upiOrBankRef: text('upi_or_bank_ref').default(''),
  settledAt: timestamp('settled_at'),
  isDemo: boolean('is_demo').default(false).notNull(),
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
  rating: integer('rating').notNull(), // 1..5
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
  category: text('category').default('booking').notNull(), // 'booking' | 'payment' | 'trip' | 'safety' | 'system'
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

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull().unique(),
    mobileNumber: text('mobile_number').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    gender: text('gender').default('').notNull(),
    address: text('address').notNull(),
    state: text('state').notNull(),
    city: text('city').notNull(),
    pinCode: text('pin_code').notNull(),
    termsAcceptedAt: timestamp('terms_accepted_at').defaultNow().notNull(),
    privacyAcceptedAt: timestamp('privacy_accepted_at').defaultNow().notNull(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    emailVerifiedAt: timestamp('email_verified_at'),
    aadhaarStatus: text('aadhaar_status').default('NOT_STARTED').notNull(), // 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED' | 'EXPIRED'
    verificationMethod: text('verification_method').default('aadhaar_provider').notNull(), // 'aadhaar_provider' | 'alternative_kyc'
    accountStatus: text('account_status').default('pending_verification').notNull(), // 'pending_verification' | 'active' | 'suspended'
    suspensionReason: text('suspension_reason').default('').notNull(),
    failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
    lockedUntil: timestamp('locked_until'),
    lastLoginAt: timestamp('last_login_at'),
    profileId: uuid('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('users_email_uidx').on(t.email),
    uniqueIndex('users_mobile_uidx').on(t.mobileNumber),
    index('users_aadhaar_status_idx').on(t.aadhaarStatus),
    index('users_account_status_idx').on(t.accountStatus),
  ]
);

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
    createdByAdminId: uuid('created_by_admin_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('team_roles_slug_uidx').on(t.slug)]
);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').default('super_admin').notNull(), // 'super_admin' | custom team_roles.slug
    teamRoleId: uuid('team_role_id').references(() => teamRoles.id, { onDelete: 'set null' }),
    department: text('department').default('Platform Administration').notNull(),
    phone: text('phone').default('').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
    lockedUntil: timestamp('locked_until'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('admin_users_email_uidx').on(t.email)]
);

export const emailVerifications = pgTable(
  'email_verifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    otpHash: text('otp_hash').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    attempts: integer('attempts').default(0).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('email_verifications_user_idx').on(t.userId),
    index('email_verifications_expires_idx').on(t.expiresAt),
  ]
);

export const aadhaarVerifications = pgTable(
  'aadhaar_verifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    providerName: text('provider_name').default('').notNull(),
    providerTransactionId: text('provider_transaction_id').notNull().unique(),
    providerReferenceId: text('provider_reference_id').default('').notNull(),
    verificationMethod: text('verification_method').default('aadhaar_provider').notNull(), // 'aadhaar_provider' | 'alternative_kyc'
    status: text('status').default('NOT_STARTED').notNull(), // 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED' | 'EXPIRED'
    consentAccepted: boolean('consent_accepted').default(false).notNull(),
    consentTextVersion: text('consent_text_version').default('v1.0-uidai-compliant').notNull(),
    consentTimestamp: timestamp('consent_timestamp'),
    maskedAadhaar: text('masked_aadhaar').default('').notNull(),
    alternativeIdType: text('alternative_id_type').default('').notNull(),
    alternativeIdLast4: text('alternative_id_last4').default('').notNull(),
    alternativeReason: text('alternative_reason').default('').notNull(),
    failureReason: text('failure_reason').default('').notNull(),
    reviewedByAdminId: uuid('reviewed_by_admin_id').references(() => adminUsers.id, {
      onDelete: 'set null',
    }),
    verifiedAt: timestamp('verified_at'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('aadhaar_verifications_user_idx').on(t.userId),
    index('aadhaar_verifications_status_idx').on(t.status),
  ]
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    requestedIp: text('requested_ip').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('password_reset_user_idx').on(t.userId),
    index('password_reset_expires_idx').on(t.expiresAt),
  ]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'cascade' }),
    sessionType: text('session_type').default('user').notNull(), // 'user' | 'admin'
    sessionTokenHash: text('session_token_hash').notNull().unique(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    rememberMe: boolean('remember_me').default(false).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('user_sessions_user_idx').on(t.userId),
    index('user_sessions_admin_idx').on(t.adminUserId),
    index('user_sessions_expires_idx').on(t.expiresAt),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorProfileId: uuid('actor_profile_id'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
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
    index('audit_logs_user_idx').on(t.userId),
    index('audit_logs_admin_idx').on(t.adminUserId),
  ]
);

// Relations
export const usersRelations = relations(users, ({ many, one }) => ({
  emailVerifications: many(emailVerifications),
  aadhaarVerifications: many(aadhaarVerifications),
  passwordResetTokens: many(passwordResetTokens),
  sessions: many(userSessions),
  profile: one(profiles, {
    fields: [users.profileId],
    references: [profiles.id],
  }),
}));

export const profilesRelations = relations(profiles, ({ many, one }) => ({
  roles: many(userRoles),
  driverProfile: one(driverProfiles),
  passengerProfile: one(passengerProfiles),
  credential: one(userCredentials),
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
