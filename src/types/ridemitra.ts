export interface UserProfile {
  id: string;
  uid: string;
  fullName: string;
  email: string;
  role?: string;
  teamRoleId?: string | null;
  accountStatus?: 'active' | 'suspended' | 'deactivated' | string;
  department?: string;
  phone: string;
  dateOfBirth?: string;
  address?: string;
  gender?: string;
  city: string;
  state: string;
  avatarUrl: string;
  bio: string;
  mobileVerified: boolean;
  emailVerified: boolean;
  emergencyContactName: string;
  emergencyContactPhone: string;
  isDemo: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type DriverAccountStatus =
  | 'active'
  | 'payment_pending'
  | 'temporarily_restricted'
  | 'payment_verification';

export interface DriverProfile {
  id: string;
  profileId: string;
  licenseNumber: string;
  licenseStatus: 'pending' | 'verified' | 'rejected';
  aadhaarLast4: string;
  totalTrips: number;
  ratingAvg: number;
  ratingCount: number;
  instantBookDefault: boolean;
  accountStatus: DriverAccountStatus;
  unpaidCompletedRidesCount: number;
  pendingCommissionPaise: number;
  paidCommissionPaise: number;
  restrictionReason: string;
  lastPaymentVerifiedAt?: string | null;
  bankAccountHolderName?: string;
  bankAccountNumber?: string;
  bankAccountNumberMasked?: string;
  bankIfscCode?: string;
  bankName?: string;
  upiId?: string;
  bankDetailsVerified?: boolean;
}

export interface Vehicle {
  id: string;
  driverProfileId: string;
  registrationNumber: string;
  makeModel: string;
  vehicleType: 'hatchback' | 'sedan' | 'suv' | 'mpv' | 'ev';
  color: string;
  seatCapacity: number;
  acAvailable: boolean;
  photoUrl: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
}

export interface RideStop {
  id: string;
  rideId: string;
  stopOrder: number;
  city: string;
  address: string;
  lat: number;
  lng: number;
  estimatedArrivalOffsetMins: number;
  segmentPricePaise: number;
}

export interface RideListing {
  id: string;
  driverProfileId: string;
  vehicleId: string;
  originCity: string;
  originAddress: string;
  originLat: number;
  originLng: number;
  destinationCity: string;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  departureTime: string;
  estimatedArrivalTime: string;
  distanceKm: number;
  durationMinutes: number;
  totalSeats: number;
  availableSeats: number;
  pricePerSeatPaise: number;
  totalTripCostPaise: number;
  luggageAllowance: string;
  musicPreference: string;
  smokingAllowed: boolean;
  petsAllowed: boolean;
  womenOnly: boolean;
  instantBook: boolean;
  instructions: string;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  recurrenceGroupId?: string | null;
  recurrenceRule?: string;
  commissionOverrideType: string | null;
  commissionOverrideValue: number | null;
  isDemo: boolean;
  driver: {
    id: string;
    profileId: string;
    fullName: string;
    avatarUrl: string;
    city: string;
    bio?: string;
    licenseVerified: boolean;
    mobileVerified: boolean;
    emailVerified?: boolean;
    ratingAvg: number;
    ratingCount: number;
    totalTrips: number;
    accountStatus?: DriverAccountStatus;
    isDemo: boolean;
  };
  vehicle: {
    id: string;
    makeModel: string;
    vehicleType: string;
    color: string;
    acAvailable: boolean;
    verificationStatus: string;
    photoUrl: string;
  };
  stops: RideStop[];
  pricingPreview?: {
    commissionableAmountPaise: number;
    adminCommissionPaise: number;
    driverNetPaise: number;
    appliedSource: string;
    commissionType: string;
    effectivePercent: number;
  };
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

export type RidePaymentStatus =
  | 'pending'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'refunded'
  | 'cancelled';

export interface RidePaymentItem {
  id: string;
  bookingId: string;
  bookingShortId?: string;
  passengerId: string;
  driverId: string;
  amount: string | number;
  amountInr: number;
  currency: string;
  paymentMethod: string;
  paymentStatus: RidePaymentStatus;
  gatewayName: string;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  gatewayTransactionId?: string | null;
  receiptNumber?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
  passengerName?: string;
  passengerAvatarUrl?: string;
  passengerCity?: string;
  driverName?: string;
  driverAvatarUrl?: string;
  vehicleDetails?: string;
  pickupStop?: string;
  dropoffStop?: string;
  seatsBooked?: number;
  tripOrigin?: string;
  tripDestination?: string;
  tripCompletedAt?: string | null;
}

export interface RidePaymentHistorySummary {
  totalTransactions: number;
  successfulCount: number;
  pendingCount: number;
  totalReceivedInr?: number;
  totalPendingInr?: number;
  totalPaidInr?: number;
  totalDueInr?: number;
}

export interface RidePaymentNotificationItem {
  id: string;
  paymentId?: string | null;
  bookingId: string;
  recipientId: string;
  senderId?: string | null;
  notificationTitle: string;
  notificationMessage: string;
  title?: string;
  message?: string;
  notificationType: string;
  isRead: boolean;
  createdAt: string;
}

export interface CashfreeDetails {
  orderId: string;
  cfOrderId?: string;
  paymentSessionId?: string;
  txnId: string;
  bankTxnId: string;
  paymentMode: string;
  gatewayName: string;
  respCode: string;
  respMsg: string;
  txnDate: string;
  mid: string;
  checksumVerified: boolean;
  mode: string;
}

export interface DriverPayoutItem {
  id: string;
  driverProfileId: string;
  bookingId: string;
  rideId: string;
  grossPaise: number;
  commissionDeductedPaise: number;
  netPayoutPaise: number;
  payoutStatus: string;
  payoutDueAt?: string | null;
  payoutMethod: string;
  transferMode?: string;
  immediateSweep?: boolean;
  beneficiaryName: string;
  bankAccountMasked: string;
  bankIfscCode: string;
  upiOrBankRef: string;
  gatewayProvider?: string;
  gatewayTransferId?: string;
  gatewayTransferStatus?: string;
  failureReason: string;
  settledAt?: string | null;
  eodProcessedAt?: string | null;
  createdAt: string;
  driverName?: string;
  driverUpiId?: string;
  originCity?: string;
  destinationCity?: string;
  routeLabel?: string;
}

export interface CashfreeSettlementItem {
  paymentId: string;
  bookingId: string;
  orderId: string;
  amountPaise: number;
  paymentStatus: string;
  createdAt: string;
  ok: boolean;
  settlementAmount?: number;
  settlementCurrency?: string;
  cfSettlementId?: string | null;
  transferId?: string | null;
  transferTime?: string | null;
  transferUtr?: string | null;
  paymentTime?: string | null;
  error?: string;
}

export interface AdminCommissionPayoutItem {
  id: string;
  transferMethod: 'neft' | 'upi' | string;
  amountPaise: number;
  beneficiaryName: string;
  bankName: string;
  bankAccountMasked: string;
  bankIfsc: string;
  upiId: string;
  transferReference: string;
  gatewayProvider?: string;
  gatewayTransferId?: string;
  gatewayTransferStatus?: string;
  status: string;
  notes: string;
  initiatedByEmail: string;
  settledAt: string;
  createdAt: string;
}

export interface PayoutGatewayConfigMeta {
  provider: 'cashfree_payouts';
  configured: boolean;
  pgDirectConfigured?: boolean;
  payoutsMode?: 'payouts_v2' | 'pg_direct' | 'none';
  environment: 'production' | 'sandbox';
  apiVersion: string;
  clientIdMasked: string;
  secretKeyMasked: string;
  isActive: boolean;
  source: 'database' | 'env' | 'none';
  serverOutboundIp?: string;
  matchesPgKeys?: boolean;
  statusHint?: string;
}

export interface AdminCommissionPayoutSummary {
  totalCommissionEarnedPaise: number;
  collectedCommissionPaise: number;
  totalTransferredPaise: number;
  availableToTransferPaise: number;
  totalTransfersCount: number;
}

export interface TripwisePaymentEntry {
  bookingId: string;
  paymentId: string | null;
  passengerName: string;
  seatsBooked: number;
  pickupStop: string;
  dropoffStop: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  amountPaise: number;
  driverNetPaise: number;
  adminCommissionPaise: number;
  commissionStatus: string;
  verifiedServerSide: boolean;
  cashfreeDetails: CashfreeDetails;
  createdAt: string;
}

export interface TripwisePaymentGroup {
  rideId: string;
  originCity: string;
  destinationCity: string;
  departureTime: string;
  rideStatus: string;
  distanceKm: number;
  pricePerSeatPaise: number;
  driverName: string;
  vehicleModel: string;
  registrationNumber: string;
  isDemo: boolean;
  totalBookings: number;
  paidBookingsCount: number;
  totalFarePaise: number;
  totalPaidPaise: number;
  totalDriverNetPaise: number;
  totalCommissionPaise: number;
  commissionPaidPaise: number;
  commissionPendingPaise: number;
  payments: TripwisePaymentEntry[];
}

export interface TripwisePaymentsResponse {
  role: 'admin' | 'driver' | 'passenger';
  summary: {
    totalTrips: number;
    totalTransactions: number;
    paidTransactions: number;
    totalPaidPaise: number;
    totalDriverNetPaise: number;
    totalCommissionPaise: number;
  };
  trips: TripwisePaymentGroup[];
}

export interface SosAlertItem {
  id: string;
  rideId: string | null;
  bookingId: string | null;
  triggeredByProfileId: string;
  reporterName?: string;
  reporterEmail?: string;
  reporterPhone?: string;
  reporterRole: string;
  lat: number | null;
  lng: number | null;
  locationLabel: string;
  notes: string;
  status: 'active' | 'acknowledged' | 'resolved';
  adminNotes: string;
  resolvedAt?: string | null;
  createdAt: string;
  originCity?: string;
  destinationCity?: string;
  routeLabel?: string;
}

export interface RefundItem {
  id: string;
  paymentId: string;
  bookingId: string;
  amountPaise: number;
  commissionReversedPaise: number;
  reason: string;
  refundReference: string;
  status: 'pending' | 'processed' | 'failed';
  createdAt: string;
  updatedAt: string;
  passengerName?: string;
  passengerEmail?: string;
  originCity?: string;
  destinationCity?: string;
  totalPayablePaise?: number;
  refundMethod?: string;
  routeLabel?: string;
  paymentRef?: string;
}

export interface LiveLocationPoint {
  lat: number;
  lng: number;
  heading?: number | null;
  speedKmh?: number | null;
  recordedAt: string;
  isActive: boolean;
}

export type AppPage =
  | 'home'
  | 'find'
  | 'offer'
  | 'passenger'
  | 'passenger-upcoming'
  | 'passenger-payments'
  | 'passenger-history'
  | 'passenger-profile'
  | 'passenger-support'
  | 'driver'
  | 'driver-earnings'
  | 'driver-wallet'
  | 'driver-tripwise'
  | 'driver-rides'
  | 'driver-documents'
  | 'admin'
  | 'admin-dashboard'
  | 'admin-team-roles'
  | 'admin-tripwise-payments'
  | 'admin-verifications'
  | 'admin-refunds'
  | 'admin-commissions'
  | 'admin-upi-settings'
  | 'admin-drivers'
  | 'admin-rides'
  | 'admin-bookings'
  | 'admin-reports'
  | 'admin-users'
  | 'admin-passengers'
  | 'admin-reviews'
  | 'admin-sos-safety'
  | 'admin-tickets'
  | 'admin-notifications'
  | 'admin-settings'
  | 'admin-audit'
  | 'dashboard'
  | 'live-trip'
  | 'forgot-password'
  | 'reset-password'
  | 'how-it-works'
  | 'safety'
  | 'about'
  | 'contact'
  | 'login'
  | 'register'
  | 'terms'
  | 'privacy'
  | 'refund-policy';

