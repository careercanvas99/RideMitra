export interface UserProfile {
  id: string;
  uid: string;
  fullName: string;
  email: string;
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

export interface PaytmDetails {
  orderId: string;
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
  paymentUrl?: string;
  oauthVerified?: boolean;
}

export type PayuDetails = PaytmDetails;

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
  paytmDetails: PaytmDetails;
  payuDetails?: PayuDetails;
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

export type AadhaarStatus =
  | 'NOT_STARTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REJECTED'
  | 'EXPIRED';

export interface AuthUserAccount {
  id: string;
  email: string;
  mobileNumber: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  state: string;
  city: string;
  pinCode: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  aadhaarStatus: AadhaarStatus;
  verificationMethod: 'aadhaar_provider' | 'alternative_kyc' | string;
  accountStatus: 'pending_verification' | 'active' | 'suspended' | string;
  profileId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AppPage =
  | 'home'
  | 'find'
  | 'offer'
  | 'passenger'
  | 'driver'
  | 'admin'
  | 'admin-login'
  | 'dashboard'
  | 'aadhaar-verify'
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


