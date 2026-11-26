export interface UserProfile {
  id: string;
  uid: string;
  fullName: string;
  email: string;
  phone: string;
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

export type AppPage =
  | 'home'
  | 'find'
  | 'offer'
  | 'passenger'
  | 'driver'
  | 'admin'
  | 'how-it-works'
  | 'safety'
  | 'about'
  | 'contact'
  | 'login'
  | 'register'
  | 'terms'
  | 'privacy'
  | 'refund-policy';
