import { count, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db } from './index.ts';
import {
  auditLogs,
  bookingPassengers,
  bookings,
  commissionSettings,
  commissionSettlements,
  driverPayouts,
  driverProfiles,
  notifications,
  passengerProfiles,
  payments,
  platformPaymentSettings,
  profiles,
  refunds,
  reviews,
  rideSeats,
  rideStops,
  rides,
  supportTickets,
  tripCommissions,
  userRoles,
  vehicleDocuments,
  vehicles,
} from './schema.ts';
import {
  calculateTripCommission,
  DEFAULT_PLATFORM_COMMISSION_RULE,
  DRIVER_RESTRICTION_MESSAGE,
} from '../lib/commission.ts';
import { findCityCoordinates } from '../lib/indianCities.ts';
import { encryptCredentialField } from '../lib/security.ts';

let seedPromise: Promise<void> | null = null;

function createSampleReceiptSvgDataUrl(utr: string, amountInr: number, driverName: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">
    <rect width="480" height="320" rx="16" fill="#F8FAFC"/>
    <rect x="24" y="24" width="432" height="272" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
    <rect x="24" y="24" width="432" height="64" rx="14" fill="#14213D"/>
    <text x="44" y="62" font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="#FFFFFF">UPI Payment Receipt (Sample Proof)</text>
    <text x="44" y="122" font-family="Arial, sans-serif" font-size="14" fill="#64748B">Paid To: RideMitra Mobility India</text>
    <text x="44" y="146" font-family="Arial, sans-serif" font-size="14" fill="#64748B">UPI ID: ridemitra.settlements@upi</text>
    <text x="44" y="186" font-family="Arial, sans-serif" font-size="28" font-weight="bold" fill="#20A66A">₹${amountInr}</text>
    <text x="44" y="220" font-family="Arial, sans-serif" font-size="13" fill="#172033">UTR Ref: ${utr}</text>
    <text x="44" y="244" font-family="Arial, sans-serif" font-size="13" fill="#172033">Sender: ${driverName}</text>
    <text x="44" y="272" font-family="Arial, sans-serif" font-size="12" fill="#20A66A">Status: Debited via UPI App · Awaiting Admin Review</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

export async function generatePlatformUpiQr(
  upiId: string,
  accountHolderName: string,
  amountInr?: number,
  note?: string
): Promise<string> {
  const params = new URLSearchParams({
    pa: upiId,
    pn: accountHolderName,
    cu: 'INR',
  });
  if (amountInr && amountInr > 0) {
    params.set('am', amountInr.toFixed(2));
  }
  if (note) {
    params.set('tn', note);
  }
  const upiUri = `upi://pay?${params.toString()}`;
  return QRCode.toDataURL(upiUri, {
    width: 260,
    margin: 2,
    color: { dark: '#14213D', light: '#FFFFFF' },
  });
}

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedIfEmpty().catch((err) => {
    seedPromise = null;
    console.error('Seed failed:', err);
  });
  return seedPromise;
}

async function migrateDemoPaymentsToPaytmIfNeeded(): Promise<void> {
  try {
    const legacyDemoPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.isDemo, true));

    const payModes = ['UPI', 'PAYTM_WALLET', 'DEBIT_CARD', 'NET_BANKING'];
    const gateways: Record<string, string> = {
      UPI: 'PPBL_UPI',
      PAYTM_WALLET: 'PPI_PAYTM',
      DEBIT_CARD: 'HDFC_DC',
      NET_BANKING: 'SBI_NB',
    };

    for (let idx = 0; idx < legacyDemoPayments.length; idx++) {
      const p = legacyDemoPayments[idx];
      const existingRaw = (p.rawPayload || {}) as Record<string, unknown>;
      if (p.paymentMethod === 'paytm' && existingRaw.orderId && existingRaw.txnId) {
        continue;
      }
      const mode = payModes[idx % payModes.length];
      const isPaid =
        p.status === 'cash_collected' ||
        p.status === 'upi_paid' ||
        p.status === 'paytm_paid';
      const nextStatus =
        p.status === 'failed'
          ? 'failed'
          : p.status === 'refunded'
          ? 'refunded'
          : isPaid
          ? 'paytm_paid'
          : 'pending';
      const orderId = p.paymentRef.startsWith('RM-PTM-')
        ? p.paymentRef
        : `RM-PTM-DEMO-${1001 + idx}`;
      const txnId =
        typeof existingRaw.txnId === 'string' && existingRaw.txnId
          ? existingRaw.txnId
          : `2026PTMDEMO${1001 + idx}`;
      const bankTxnId =
        nextStatus === 'paytm_paid'
          ? p.utrReference || `91827364${String(1001 + idx)}`
          : '';

      await db
        .update(payments)
        .set({
          paymentMethod: 'paytm',
          paymentRef: orderId,
          utrReference: bankTxnId || txnId,
          status: nextStatus,
          collectedByDriver: false,
          verifiedServerSide: nextStatus === 'paytm_paid',
          rawPayload: {
            orderId,
            txnId,
            bankTxnId,
            paymentMode: mode,
            gatewayName: gateways[mode],
            respCode: nextStatus === 'failed' ? '227' : nextStatus === 'paytm_paid' ? '01' : '02',
            respMsg:
              nextStatus === 'failed'
                ? 'Txn Cancelled'
                : nextStatus === 'paytm_paid'
                ? 'Txn Success'
                : 'Awaiting Paytm Checkout',
            txnAmountPaise: p.amountPaise,
            txnDate: new Date(p.createdAt).toISOString(),
            mid: 'RM_PAYTM_SANDBOX',
            checksumVerified: true,
            mode: 'sandbox',
          },
          updatedAt: new Date(),
        })
        .where(eq(payments.id, p.id));

      await db
        .update(bookings)
        .set({
          paymentMethod: 'paytm',
          paymentStatus:
            nextStatus === 'paytm_paid'
              ? 'paytm_paid'
              : nextStatus === 'failed'
              ? 'failed'
              : 'paytm_pending',
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, p.bookingId));
    }

    const legacyDemoComms = await db
      .select()
      .from(tripCommissions)
      .where(eq(tripCommissions.isDemo, true));
    for (const tc of legacyDemoComms) {
      if (tc.paymentMethod !== 'paytm') {
        await db
          .update(tripCommissions)
          .set({ paymentMethod: 'paytm', updatedAt: new Date() })
          .where(eq(tripCommissions.id, tc.id));
      }
    }
  } catch (err) {
    console.error('Demo Paytm migration check error:', err);
  }
}

export async function runSeedIfEmpty(): Promise<void> {
  // Always ensure platform UPI settings exist
  const existingPaySettings = await db.select().from(platformPaymentSettings).limit(1);
  if (existingPaySettings.length === 0) {
    const upiId = 'ridemitra.settlements@upi';
    const accountHolder = 'RideMitra Mobility India';
    const qrCodeDataUrl = await generatePlatformUpiQr(
      upiId,
      accountHolder,
      undefined,
      'RideMitra Driver Commission Settlement'
    );
    await db.insert(platformPaymentSettings).values({
      upiId,
      accountHolderName: accountHolder,
      bankName: 'HDFC Bank (Hyderabad Jubilee Hills)',
      bankAccountNumber: '50200084910234',
      bankIfsc: 'HDFC0000512',
      paymentInstructions:
        'All RideMitra passenger bookings and driver commission settlements are processed via Paytm Payment Gateway.',
      qrCodeDataUrl,
    });
  }

  const [{ value: existingDemoCount }] = await db
    .select({ value: count() })
    .from(profiles)
    .where(eq(profiles.isDemo, true));

  if (existingDemoCount > 0) {
    await migrateDemoPaymentsToPaytmIfNeeded();
    return;
  }

  console.log('Seeding RideMitra demo dataset (10% cash commission model, 10 drivers, 20 passengers, 17 rides)...');

  // 1. Seed Commission Settings (Default = exact 10%, 90% driver earnings)
  const [defaultPctRule] = await db
    .insert(commissionSettings)
    .values({
      name: 'Standard 10% Commission Plan',
      commissionType: 'percentage',
      fixedAmountPaise: 0,
      percentageBps: 1000, // 10%
      minCommissionPaise: 0,
      maxCommissionPaise: 0,
      isDefault: true,
      isActive: true,
      effectiveFrom: new Date(Date.now() - 14 * 86400000),
    })
    .returning();

  await db.insert(commissionSettings).values({
    name: 'Daily Commute Flat ₹40 Plan',
    commissionType: 'fixed',
    fixedAmountPaise: 4000, // ₹40
    percentageBps: 0,
    minCommissionPaise: 0,
    maxCommissionPaise: 0,
    isDefault: false,
    isActive: true,
    effectiveFrom: new Date(Date.now() - 10 * 86400000),
  });

  // 2. Seed 10 Demo Drivers + Vehicles + Documents
  const driverSeedList = [
    {
      name: 'Arjun Reddy (Demo)',
      email: 'arjun.reddy@demo.ridemitra.in',
      phone: '+91 98480 11001',
      city: 'Hyderabad',
      state: 'Telangana',
      avatar: '/src/assets/images/avatar_driver_one_1795674178859.jpg',
      license: 'TS09-2019-0041822',
      licenseStatus: 'verified',
      ratingAvg: 492,
      ratingCount: 48,
      totalTrips: 64,
      regNo: 'TS 09 EV 4421',
      makeModel: 'Tata Nexon EV Max',
      vehicleType: 'ev',
      color: 'Glacier White',
      seats: 4,
      instantBook: true,
    },
    {
      name: 'Ananya Sharma (Demo)',
      email: 'ananya.sharma@demo.ridemitra.in',
      phone: '+91 98480 11002',
      city: 'Hyderabad',
      state: 'Telangana',
      avatar: '/src/assets/images/avatar_driver_two_1795674178518.jpg',
      license: 'TS07-2020-0081931',
      licenseStatus: 'verified',
      ratingAvg: 495,
      ratingCount: 62,
      totalTrips: 79,
      regNo: 'TS 07 HW 8812',
      makeModel: 'Hyundai Creta SX',
      vehicleType: 'suv',
      color: 'Titan Grey',
      seats: 4,
      instantBook: true,
    },
    {
      name: 'Vikram Nair (Demo)',
      email: 'vikram.nair@demo.ridemitra.in',
      phone: '+91 98450 11003',
      city: 'Bengaluru',
      state: 'Karnataka',
      avatar: '/src/assets/images/avatar_driver_three_1795674179217.jpg',
      license: 'KA03-2018-0029184',
      licenseStatus: 'verified',
      ratingAvg: 486,
      ratingCount: 39,
      totalTrips: 52,
      regNo: 'KA 03 MQ 9104',
      makeModel: 'Toyota Innova Crysta',
      vehicleType: 'mpv',
      color: 'Pearl White',
      seats: 6,
      instantBook: false,
    },
    {
      name: 'Karthik Rao (Demo)',
      email: 'karthik.rao@demo.ridemitra.in',
      phone: '+91 98480 11004',
      city: 'Hyderabad',
      state: 'Telangana',
      avatar: '/src/assets/images/avatar_driver_one_1795674178859.jpg',
      license: 'TS08-2021-0054712',
      licenseStatus: 'verified',
      ratingAvg: 478,
      ratingCount: 24,
      totalTrips: 31,
      regNo: 'TS 08 UB 3319',
      makeModel: 'Honda City ZX',
      vehicleType: 'sedan',
      color: 'Lunar Silver',
      seats: 4,
      instantBook: true,
    },
    {
      name: 'Sneha Kulkarni (Demo)',
      email: 'sneha.kulkarni@demo.ridemitra.in',
      phone: '+91 98220 11005',
      city: 'Pune',
      state: 'Maharashtra',
      avatar: '/src/assets/images/avatar_driver_two_1795674178518.jpg',
      license: 'MH12-2019-0077230',
      licenseStatus: 'verified',
      ratingAvg: 490,
      ratingCount: 41,
      totalTrips: 58,
      regNo: 'MH 12 RT 5509',
      makeModel: 'Mahindra XUV700',
      vehicleType: 'suv',
      color: 'Midnight Black',
      seats: 5,
      instantBook: true,
    },
    {
      name: 'Rohan Deshmukh (Demo)',
      email: 'rohan.deshmukh@demo.ridemitra.in',
      phone: '+91 98200 11006',
      city: 'Mumbai',
      state: 'Maharashtra',
      avatar: '/src/assets/images/avatar_driver_three_1795674179217.jpg',
      license: 'MH02-2017-0011294',
      licenseStatus: 'verified',
      ratingAvg: 472,
      ratingCount: 19,
      totalTrips: 27,
      regNo: 'MH 02 FP 7281',
      makeModel: 'Maruti Ertiga ZXi',
      vehicleType: 'mpv',
      color: 'Magma Grey',
      seats: 6,
      instantBook: false,
    },
    {
      name: 'Praveen Kumar (Demo)',
      email: 'praveen.kumar@demo.ridemitra.in',
      phone: '+91 98490 11007',
      city: 'Vijayawada',
      state: 'Andhra Pradesh',
      avatar: '/src/assets/images/avatar_driver_one_1795674178859.jpg',
      license: 'AP16-2020-0038192',
      licenseStatus: 'verified',
      ratingAvg: 484,
      ratingCount: 28,
      totalTrips: 36,
      regNo: 'AP 16 CY 1902',
      makeModel: 'Kia Carens Prestige',
      vehicleType: 'mpv',
      color: 'Imperial Blue',
      seats: 6,
      instantBook: true,
    },
    {
      name: 'Divya Iyer (Demo)',
      email: 'divya.iyer@demo.ridemitra.in',
      phone: '+91 98400 11008',
      city: 'Chennai',
      state: 'Tamil Nadu',
      avatar: '/src/assets/images/avatar_driver_two_1795674178518.jpg',
      license: 'TN09-2021-0061280',
      licenseStatus: 'verified',
      ratingAvg: 488,
      ratingCount: 33,
      totalTrips: 42,
      regNo: 'TN 09 CK 6640',
      makeModel: 'Tata Harrier XZ+',
      vehicleType: 'suv',
      color: 'Orcus White',
      seats: 4,
      instantBook: false,
    },
    {
      name: 'Sandeep Verma (Demo)',
      email: 'sandeep.verma@demo.ridemitra.in',
      phone: '+91 98480 11009',
      city: 'Hyderabad',
      state: 'Telangana',
      avatar: '/src/assets/images/avatar_driver_three_1795674179217.jpg',
      license: 'TS10-2022-0019284',
      licenseStatus: 'pending',
      ratingAvg: 465,
      ratingCount: 8,
      totalTrips: 10,
      regNo: 'TS 10 AB 2048',
      makeModel: 'Maruti Baleno Alpha',
      vehicleType: 'hatchback',
      color: 'Nexa Blue',
      seats: 3,
      instantBook: false,
    },
    {
      name: 'Manoj Goud (Demo)',
      email: 'manoj.goud@demo.ridemitra.in',
      phone: '+91 98480 11010',
      city: 'Hyderabad',
      state: 'Telangana',
      avatar: '/src/assets/images/avatar_driver_one_1795674178859.jpg',
      license: 'TS09-2020-0092817',
      licenseStatus: 'pending',
      ratingAvg: 470,
      ratingCount: 11,
      totalTrips: 14,
      regNo: 'TS 09 JK 7711',
      makeModel: 'Mahindra Scorpio-N',
      vehicleType: 'suv',
      color: 'Deep Forest',
      seats: 5,
      instantBook: true,
    },
  ];

  const createdDrivers: Array<{
    profileId: string;
    driverProfileId: string;
    vehicleId: string;
    seatCount: number;
    instantBook: boolean;
    city: string;
    name: string;
  }> = [];

  for (let i = 0; i < driverSeedList.length; i++) {
    const d = driverSeedList[i];
    const [p] = await db
      .insert(profiles)
      .values({
        uid: `demo-driver-${i + 1}`,
        fullName: d.name,
        email: d.email,
        encryptedEmail: encryptCredentialField(d.email),
        encryptedUsername: encryptCredentialField(d.name),
        phone: d.phone,
        city: d.city,
        state: d.state,
        avatarUrl: d.avatar,
        bio: `Verified RideMitra driver based in ${d.city}. Regular highway commuter.`,
        mobileVerified: true,
        emailVerified: true,
        emergencyContactName: 'Family Contact',
        emergencyContactPhone: '+91 98480 99000',
        isDemo: true,
      })
      .returning();

    await db.insert(userRoles).values([
      { profileId: p.id, role: 'driver' },
      { profileId: p.id, role: 'passenger' },
    ]);

    await db.insert(passengerProfiles).values({
      profileId: p.id,
      preferredCity: d.city,
      isDemo: true,
    });

    const [dp] = await db
      .insert(driverProfiles)
      .values({
        profileId: p.id,
        licenseNumber: d.license,
        licenseStatus: d.licenseStatus,
        aadhaarLast4: String(4100 + i),
        totalTrips: d.totalTrips,
        ratingAvg: d.ratingAvg,
        ratingCount: d.ratingCount,
        instantBookDefault: d.instantBook,
        accountStatus: 'active',
        isDemo: true,
      })
      .returning();

    const [veh] = await db
      .insert(vehicles)
      .values({
        driverProfileId: dp.id,
        registrationNumber: d.regNo,
        makeModel: d.makeModel,
        vehicleType: d.vehicleType,
        color: d.color,
        seatCapacity: d.seats,
        acAvailable: true,
        photoUrl: '/src/assets/images/safety_verified_car_1795674179064.jpg',
        verificationStatus: d.licenseStatus,
        isDemo: true,
      })
      .returning();

    await db.insert(vehicleDocuments).values([
      {
        vehicleId: veh.id,
        docType: 'rc_book',
        docNumber: `RC-${d.regNo.replace(/\s+/g, '')}`,
        expiryDate: '2032-08-15',
        verificationStatus: d.licenseStatus,
      },
      {
        vehicleId: veh.id,
        docType: 'insurance',
        docNumber: `INS-2026-${1000 + i}`,
        expiryDate: '2027-06-30',
        verificationStatus: d.licenseStatus,
      },
    ]);

    createdDrivers.push({
      profileId: p.id,
      driverProfileId: dp.id,
      vehicleId: veh.id,
      seatCount: d.seats,
      instantBook: d.instantBook,
      city: d.city,
      name: d.name,
    });
  }

  // 3. Seed 20 Demo Passengers
  const passengerNames = [
    'Aarav Mehta (Demo)', 'Priya Nair (Demo)', 'Siddharth Joshi (Demo)', 'Neha Gupta (Demo)',
    'Rahul Varma (Demo)', 'Kavya Krishnan (Demo)', 'Aditya Patel (Demo)', 'Meera Reddy (Demo)',
    'Rishabh Tiwari (Demo)', 'Pooja Kulkarni (Demo)', 'Nikhil Bansal (Demo)', 'Swati Deshpande (Demo)',
    'Varun Menon (Demo)', 'Shreya Sen (Demo)', 'Gautam Shetty (Demo)', 'Ishita Bose (Demo)',
    'Deepak Choudhary (Demo)', 'Tanvi Kapoor (Demo)', 'Harish Naidu (Demo)', 'Ritu Agarwal (Demo)',
  ];
  const passengerCities = ['Hyderabad', 'Bengaluru', 'Vijayawada', 'Mumbai', 'Chennai', 'Pune'];
  const createdPassengers: Array<{ profileId: string; passengerProfileId: string; name: string }> = [];

  for (let i = 0; i < passengerNames.length; i++) {
    const city = passengerCities[i % passengerCities.length];
    const email = `passenger${i + 1}@demo.ridemitra.in`;
    const [p] = await db
      .insert(profiles)
      .values({
        uid: `demo-passenger-${i + 1}`,
        fullName: passengerNames[i],
        email,
        encryptedEmail: encryptCredentialField(email),
        encryptedUsername: encryptCredentialField(passengerNames[i]),
        phone: `+91 97000 ${String(20001 + i)}`,
        city,
        state: city === 'Hyderabad' ? 'Telangana' : 'India',
        mobileVerified: i < 18,
        emailVerified: true,
        emergencyContactName: 'Emergency Contact',
        emergencyContactPhone: `+91 99000 ${String(30001 + i)}`,
        isDemo: true,
      })
      .returning();

    await db.insert(userRoles).values({ profileId: p.id, role: 'passenger' });

    const [pp] = await db
      .insert(passengerProfiles)
      .values({
        profileId: p.id,
        preferredCity: city,
        ratingAvg: 475 + (i % 25),
        ratingCount: 3 + (i % 12),
        tripsCompleted: 2 + (i % 10),
        isDemo: true,
      })
      .returning();

    createdPassengers.push({ profileId: p.id, passengerProfileId: pp.id, name: p.fullName });
  }

  // 4. Seed 18 Demo Rides (including completed rides across drivers 0, 1, 3 for wallet states)
  const now = Date.now();
  const hour = 3600000;
  const day = 86400000;

  const rideTemplates = [
    // Upcoming / Scheduled (0..9)
    { driverIdx: 0, from: 'Hyderabad', fromAddr: 'Gachibowli ORR Exit 1, Hyderabad', to: 'Bengaluru', toAddr: 'Hebbal Flyover, Bengaluru', offsetMs: 14 * hour, dist: 575, mins: 510, pricePaise: 95000, seats: 3, status: 'scheduled', stop: 'Kurnool' },
    { driverIdx: 2, from: 'Bengaluru', fromAddr: 'Electronic City Toll, Bengaluru', to: 'Chennai', toAddr: 'Koyambedu CMBT, Chennai', offsetMs: 20 * hour, dist: 345, mins: 330, pricePaise: 65000, seats: 4, status: 'scheduled', stop: 'Vellore' },
    { driverIdx: 4, from: 'Hyderabad', fromAddr: 'Miyapur X Roads, Hyderabad', to: 'Pune', toAddr: 'Hinjewadi Phase 1, Pune', offsetMs: 18 * hour, dist: 560, mins: 525, pricePaise: 98000, seats: 4, status: 'scheduled', stop: 'Solapur' },
    { driverIdx: 6, from: 'Hyderabad', fromAddr: 'Uppal Ring Road, Hyderabad', to: 'Vijayawada', toAddr: 'PNBS Terminal, Vijayawada', offsetMs: 36 * hour, dist: 272, mins: 260, pricePaise: 50000, seats: 4, status: 'scheduled', stop: 'Kodad' },
    { driverIdx: 5, from: 'Hyderabad', fromAddr: 'Patancheru ORR, Hyderabad', to: 'Mumbai', toAddr: 'Vashi Plaza, Navi Mumbai', offsetMs: 40 * hour, dist: 710, mins: 675, pricePaise: 125000, seats: 4, status: 'scheduled', stop: 'Pune' },
    { driverIdx: 7, from: 'Hyderabad', fromAddr: 'Shamshabad Airport Approach, Hyderabad', to: 'Chennai', toAddr: 'Guindy Kathipara, Chennai', offsetMs: 48 * hour, dist: 625, mins: 585, pricePaise: 105000, seats: 3, status: 'scheduled', stop: 'Nellore' },
    { driverIdx: 8, from: 'Hyderabad', fromAddr: 'Uppal X Roads, Hyderabad', to: 'Warangal', toAddr: 'Hanamkonda Bus Stand, Warangal', offsetMs: 8 * hour, dist: 145, mins: 165, pricePaise: 35000, seats: 3, status: 'scheduled', stop: 'Jangaon' },
    { driverIdx: 9, from: 'Hyderabad', fromAddr: 'LB Nagar Ring Road, Hyderabad', to: 'Tirupati', toAddr: 'Alipiri Gate, Tirupati', offsetMs: 60 * hour, dist: 555, mins: 540, pricePaise: 90000, seats: 4, status: 'scheduled', stop: 'Kadapa' },
    // Active (8..9)
    { driverIdx: 0, from: 'Hyderabad', fromAddr: 'Gachibowli ORR, Hyderabad', to: 'Bengaluru', toAddr: 'Hebbal, Bengaluru', offsetMs: -2 * hour, dist: 575, mins: 510, pricePaise: 90000, seats: 3, status: 'active', stop: 'Kurnool' },
    { driverIdx: 2, from: 'Bengaluru', fromAddr: 'Indiranagar 100ft Rd, Bengaluru', to: 'Mysuru', toAddr: 'Infosys Campus, Mysuru', offsetMs: -1 * hour, dist: 145, mins: 150, pricePaise: 40000, seats: 4, status: 'active', stop: 'Mandya' },
    // Completed rides for commission showcase (10..15)
    // Driver 0 (Arjun): 1 paid (idx 10), 1 pending (idx 11) -> 1 unpaid completed ride (warning)
    { driverIdx: 0, from: 'Hyderabad', fromAddr: 'Gachibowli ORR, Hyderabad', to: 'Bengaluru', toAddr: 'Electronic City, Bengaluru', offsetMs: -6 * day, dist: 575, mins: 510, pricePaise: 95000, seats: 3, status: 'completed', stop: 'Kurnool' },
    { driverIdx: 0, from: 'Hyderabad', fromAddr: 'Jubilee Hills Checkpost, Hyderabad', to: 'Vijayawada', toAddr: 'Benz Circle, Vijayawada', offsetMs: -2 * day, dist: 275, mins: 265, pricePaise: 90000, seats: 3, status: 'completed', stop: 'Suryapet' },
    // Driver 1 (Ananya): 2 unpaid completed rides (idx 12, 13) -> restricted (temporarily_restricted)
    { driverIdx: 1, from: 'Hyderabad', fromAddr: 'Madhapur, Hyderabad', to: 'Bengaluru', toAddr: 'Whitefield, Bengaluru', offsetMs: -3 * day, dist: 585, mins: 525, pricePaise: 100000, seats: 3, status: 'completed', stop: 'Anantapur' },
    { driverIdx: 1, from: 'Bengaluru', fromAddr: 'Silk Board, Bengaluru', to: 'Hyderabad', toAddr: 'HITEC City, Hyderabad', offsetMs: -1 * day, dist: 580, mins: 520, pricePaise: 50000, seats: 3, status: 'completed', stop: 'Kurnool' },
    // Driver 3 (Karthik): 2 completed rides awaiting admin verification (idx 14, 15) -> payment_verification
    { driverIdx: 3, from: 'Hyderabad', fromAddr: 'Secunderabad Jubilee, Hyderabad', to: 'Vijayawada', toAddr: 'Benz Circle, Vijayawada', offsetMs: -5 * day, dist: 275, mins: 265, pricePaise: 80000, seats: 3, status: 'completed', stop: 'Suryapet' },
    { driverIdx: 3, from: 'Vijayawada', fromAddr: 'Benz Circle, Vijayawada', to: 'Hyderabad', toAddr: 'LB Nagar, Hyderabad', offsetMs: -2 * day, dist: 275, mins: 265, pricePaise: 50000, seats: 3, status: 'completed', stop: 'Kodad' },
    // Cancelled ride (idx 16) -> zero commission generated
    { driverIdx: 4, from: 'Pune', fromAddr: 'Wakad Bridge, Pune', to: 'Mumbai', toAddr: 'BKC Bandra, Mumbai', offsetMs: -2 * day, dist: 155, mins: 185, pricePaise: 45000, seats: 3, status: 'cancelled', stop: 'Lonavala' },
  ];

  const createdRides: Array<{
    id: string;
    driverProfileId: string;
    driverUserProfileId: string;
    driverName: string;
    originCity: string;
    destinationCity: string;
    pricePerSeatPaise: number;
    status: string;
  }> = [];

  for (let i = 0; i < rideTemplates.length; i++) {
    const rt = rideTemplates[i];
    const drv = createdDrivers[rt.driverIdx];
    const orig = findCityCoordinates(rt.from);
    const dest = findCityCoordinates(rt.to);
    const stopCity = findCityCoordinates(rt.stop);
    const dep = new Date(now + rt.offsetMs);
    const arr = new Date(dep.getTime() + rt.mins * 60000);

    const [ride] = await db
      .insert(rides)
      .values({
        driverProfileId: drv.driverProfileId,
        vehicleId: drv.vehicleId,
        originCity: rt.from,
        originAddress: rt.fromAddr,
        originLat: orig.lat,
        originLng: orig.lng,
        destinationCity: rt.to,
        destinationAddress: rt.toAddr,
        destinationLat: dest.lat,
        destinationLng: dest.lng,
        departureTime: dep,
        estimatedArrivalTime: arr,
        distanceKm: rt.dist,
        durationMinutes: rt.mins,
        totalSeats: rt.seats,
        availableSeats: rt.seats,
        pricePerSeatPaise: rt.pricePaise,
        totalTripCostPaise: rt.pricePaise * rt.seats,
        luggageAllowance: '1 cabin bag + 1 small backpack per seat',
        musicPreference: 'Soft Indie / Bollywood acoustic',
        smokingAllowed: false,
        petsAllowed: i % 4 === 0,
        womenOnly: i === 12,
        instantBook: drv.instantBook,
        instructions: 'Pay securely via Paytm Payment Gateway at booking. Toll charges included.',
        status: rt.status,
        isDemo: true,
      })
      .returning();

    await db.insert(rideStops).values({
      rideId: ride.id,
      stopOrder: 1,
      city: rt.stop,
      address: `${rt.stop} Highway Bypass`,
      lat: stopCity.lat,
      lng: stopCity.lng,
      estimatedArrivalOffsetMins: Math.round(rt.mins / 2),
      segmentPricePaise: Math.round(rt.pricePaise * 0.6),
    });

    const seatLabels = ['Front Passenger', 'Rear Window Left', 'Rear Window Right', 'Rear Middle', 'Third Row Left', 'Third Row Right'];
    for (let s = 1; s <= rt.seats; s++) {
      await db.insert(rideSeats).values({
        rideId: ride.id,
        seatNumber: s,
        seatLabel: seatLabels[s - 1] || `Seat ${s}`,
        status: 'available',
      });
    }

    createdRides.push({
      id: ride.id,
      driverProfileId: drv.driverProfileId,
      driverUserProfileId: drv.profileId,
      driverName: drv.name,
      originCity: rt.from,
      destinationCity: rt.to,
      pricePerSeatPaise: rt.pricePaise,
      status: rt.status,
    });
  }

  // 5. Seed Bookings + Paytm PG Payments + Commissions ONLY for Completed Rides
  const bookingDefs = [
    { rideIdx: 0, paxIdx: 0, seats: 1, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 0, commStatus: null },
    { rideIdx: 0, paxIdx: 1, seats: 1, bStatus: 'requested', pStatus: 'paytm_pending', method: 'paytm', mode: 'UPI', daysAgo: 0, commStatus: null },
    { rideIdx: 1, paxIdx: 2, seats: 2, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'PAYTM_WALLET', daysAgo: 0, commStatus: null },
    { rideIdx: 2, paxIdx: 3, seats: 1, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'DEBIT_CARD', daysAgo: 1, commStatus: null },
    { rideIdx: 3, paxIdx: 4, seats: 2, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 1, commStatus: null },
    { rideIdx: 4, paxIdx: 5, seats: 1, bStatus: 'accepted', pStatus: 'paytm_paid', method: 'paytm', mode: 'NET_BANKING', daysAgo: 1, commStatus: null },
    { rideIdx: 5, paxIdx: 6, seats: 1, bStatus: 'requested', pStatus: 'paytm_pending', method: 'paytm', mode: 'UPI', daysAgo: 0, commStatus: null },
    { rideIdx: 6, paxIdx: 7, seats: 1, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'PAYTM_WALLET', daysAgo: 0, commStatus: null },
    { rideIdx: 8, paxIdx: 8, seats: 1, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 0, commStatus: null },
    { rideIdx: 9, paxIdx: 9, seats: 2, bStatus: 'confirmed', pStatus: 'paytm_paid', method: 'paytm', mode: 'DEBIT_CARD', daysAgo: 0, commStatus: null },
    // Completed ride commissions (ONLY completed rides create trip_commissions)
    // Driver 0: ride 10 (paid), ride 11 (pending -> 1 unpaid ride)
    { rideIdx: 10, paxIdx: 10, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 6, commStatus: 'paid', utr: 'PTM918273645101' },
    { rideIdx: 11, paxIdx: 11, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'PAYTM_WALLET', daysAgo: 2, commStatus: 'pending' },
    // Driver 1 (Ananya): ride 12 (₹1000 -> ₹100 comm pending), ride 13 (₹500 -> ₹50 comm pending) -> 2 unpaid rides -> RESTRICTED
    { rideIdx: 12, paxIdx: 12, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 3, commStatus: 'pending' },
    { rideIdx: 13, paxIdx: 13, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'DEBIT_CARD', daysAgo: 1, commStatus: 'pending' },
    // Driver 3 (Karthik): ride 14 (₹800 -> ₹80), ride 15 (₹500 -> ₹50) -> payment_verification
    { rideIdx: 14, paxIdx: 14, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'NET_BANKING', daysAgo: 5, commStatus: 'payment_verification' },
    { rideIdx: 15, paxIdx: 15, seats: 1, bStatus: 'completed', pStatus: 'paytm_paid', method: 'paytm', mode: 'UPI', daysAgo: 2, commStatus: 'payment_verification' },
    // Cancelled ride (ride 16) -> ₹0 commission
    { rideIdx: 16, paxIdx: 16, seats: 2, bStatus: 'cancelled', pStatus: 'failed', method: 'paytm', mode: 'UPI', daysAgo: 2, commStatus: null },
  ];

  const driver1SettlementCommIds: string[] = [];
  const driver3SettlementCommIds: string[] = [];
  let driver3SettlementTotalPaise = 0;

  for (let i = 0; i < bookingDefs.length; i++) {
    const bd = bookingDefs[i];
    const ride = createdRides[bd.rideIdx];
    const pax = createdPassengers[bd.paxIdx];
    const subtotalPaise = ride.pricePerSeatPaise * bd.seats;
    const calc = calculateTripCommission(subtotalPaise, {
      ...DEFAULT_PLATFORM_COMMISSION_RULE,
      commissionSettingId: defaultPctRule.id,
    });
    const createdDate = new Date(now - bd.daysAgo * day);

    const [booking] = await db
      .insert(bookings)
      .values({
        rideId: ride.id,
        passengerProfileId: pax.passengerProfileId,
        pickupStop: ride.originCity,
        dropoffStop: ride.destinationCity,
        seatsBooked: bd.seats,
        subtotalPaise,
        adminCommissionPaise: calc.adminCommissionPaise,
        driverNetPaise: calc.driverNetPaise,
        totalPayablePaise: subtotalPaise,
        paymentMethod: bd.method,
        bookingStatus: bd.bStatus,
        paymentStatus: bd.pStatus,
        cancellationReason: bd.bStatus === 'cancelled' ? 'Driver cancelled due to weather alert on ghat road' : '',
        cancelledBy: bd.bStatus === 'cancelled' ? 'driver' : '',
        isDemo: true,
        createdAt: createdDate,
        updatedAt: createdDate,
      })
      .returning();

    for (let s = 1; s <= bd.seats; s++) {
      await db.insert(bookingPassengers).values({
        bookingId: booking.id,
        fullName: s === 1 ? pax.name : `Co-traveller ${s} (${pax.name})`,
        age: 26 + ((i + s) % 14),
        gender: (i + s) % 2 === 0 ? 'Male' : 'Female',
        seatNumber: s,
        emergencyPhone: '+91 99887 76655',
      });
    }

    if ((bd.bStatus === 'confirmed' || bd.bStatus === 'accepted') && (ride.status === 'scheduled' || ride.status === 'active')) {
      const [currentRide] = await db.select().from(rides).where(eq(rides.id, ride.id));
      if (currentRide && currentRide.availableSeats >= bd.seats) {
        await db
          .update(rides)
          .set({ availableSeats: currentRide.availableSeats - bd.seats })
          .where(eq(rides.id, ride.id));
      }
    }

    const orderId = `RM-PTM-DEMO-${1001 + i}`;
    const txnId = `2026PTMDEMO${1001 + i}`;
    const bankTxnId = bd.pStatus === 'paytm_paid' ? `91827364${1001 + i}` : '';
    const gatewayMap: Record<string, string> = {
      UPI: 'PPBL_UPI',
      PAYTM_WALLET: 'PPI_PAYTM',
      DEBIT_CARD: 'HDFC_DC',
      NET_BANKING: 'SBI_NB',
    };
    await db.insert(payments).values({
      bookingId: booking.id,
      paymentRef: orderId,
      utrReference: bankTxnId || txnId,
      paymentMethod: 'paytm',
      amountPaise: subtotalPaise,
      currency: 'INR',
      status: bd.pStatus === 'paytm_paid' ? 'paytm_paid' : bd.bStatus === 'cancelled' ? 'failed' : 'pending',
      collectedByDriver: false,
      verifiedServerSide: bd.pStatus === 'paytm_paid',
      rawPayload: {
        orderId,
        txnId,
        bankTxnId,
        paymentMode: bd.mode,
        gatewayName: gatewayMap[bd.mode] || 'PPBL_UPI',
        respCode: bd.bStatus === 'cancelled' ? '227' : bd.pStatus === 'paytm_paid' ? '01' : '02',
        respMsg:
          bd.bStatus === 'cancelled'
            ? 'Txn Cancelled'
            : bd.pStatus === 'paytm_paid'
            ? 'Txn Success'
            : 'Awaiting Paytm Checkout',
        txnAmountPaise: subtotalPaise,
        txnDate: createdDate.toISOString(),
        mid: 'RM_PAYTM_SANDBOX',
        checksumVerified: true,
        mode: 'sandbox',
      },
      isDemo: true,
      createdAt: createdDate,
      updatedAt: createdDate,
    });

    // ONLY create trip_commissions for COMPLETED rides
    if (bd.bStatus === 'completed' && bd.commStatus) {
      const [tc] = await db
        .insert(tripCommissions)
        .values({
          bookingId: booking.id,
          rideId: ride.id,
          driverProfileId: ride.driverProfileId,
          passengerProfileId: pax.passengerProfileId,
          commissionSettingId: defaultPctRule.id,
          appliedSource: 'global_default',
          commissionType: 'percentage',
          commissionPercentage: 10,
          commissionRateSnapshotBps: 1000,
          commissionFixedSnapshotPaise: 0,
          commissionableAmountPaise: calc.commissionableAmountPaise,
          adminCommissionPaise: calc.adminCommissionPaise,
          driverNetPaise: calc.driverNetPaise,
          paymentMethod: bd.method,
          paymentReference: bd.utr || '',
          status: bd.commStatus,
          isDemo: true,
          createdAt: createdDate,
          updatedAt: createdDate,
        })
        .returning();

      await db.insert(driverPayouts).values({
        driverProfileId: ride.driverProfileId,
        bookingId: booking.id,
        rideId: ride.id,
        grossPaise: subtotalPaise,
        commissionDeductedPaise: calc.adminCommissionPaise,
        netPayoutPaise: calc.driverNetPaise,
        payoutStatus: 'paid',
        upiOrBankRef: bankTxnId || txnId,
        settledAt: createdDate,
        isDemo: true,
        createdAt: createdDate,
        updatedAt: createdDate,
      });

      if (bd.rideIdx === 10) driver1SettlementCommIds.push(tc.id);
      if (bd.rideIdx === 14 || bd.rideIdx === 15) {
        driver3SettlementCommIds.push(tc.id);
        driver3SettlementTotalPaise += calc.adminCommissionPaise;
      }
    }
  }

  // 6. Seed Commission Settlements & Driver Wallet Account Statuses
  // Driver 0: 1 approved historical settlement (₹95), 1 pending ride (₹90)
  const [arjunSettlement] = await db
    .insert(commissionSettlements)
    .values({
      driverProfileId: createdDrivers[0].driverProfileId,
      amountPaise: 9500,
      utrNumber: 'UTR918273645101',
      screenshotDataUrl: createSampleReceiptSvgDataUrl('UTR918273645101', 95, 'Arjun Reddy'),
      commissionIdsJson: driver1SettlementCommIds,
      rideCount: 1,
      status: 'approved',
      adminNotes: 'Verified against HDFC UPI statement.',
      reviewedAt: new Date(now - 5 * day),
      isDemo: true,
      createdAt: new Date(now - 5 * day),
    })
    .returning();

  if (driver1SettlementCommIds.length > 0) {
    await db
      .update(tripCommissions)
      .set({ settlementId: arjunSettlement.id })
      .where(eq(tripCommissions.id, driver1SettlementCommIds[0]));
  }

  await db
    .update(driverProfiles)
    .set({
      accountStatus: 'payment_pending',
      unpaidCompletedRidesCount: 1,
      pendingCommissionPaise: 9000,
      paidCommissionPaise: 9500,
      lastPaymentVerifiedAt: new Date(now - 5 * day),
    })
    .where(eq(driverProfiles.id, createdDrivers[0].driverProfileId));

  // Driver 1 (Ananya): 2 unpaid completed rides (₹100 + ₹50 = ₹150) -> temporarily_restricted
  await db
    .update(driverProfiles)
    .set({
      accountStatus: 'temporarily_restricted',
      unpaidCompletedRidesCount: 2,
      pendingCommissionPaise: 15000,
      paidCommissionPaise: 0,
      restrictionReason: DRIVER_RESTRICTION_MESSAGE,
    })
    .where(eq(driverProfiles.id, createdDrivers[1].driverProfileId));

  // Driver 3 (Karthik): 2 completed rides awaiting verification (₹80 + ₹50 = ₹130)
  const [karthikSettlement] = await db
    .insert(commissionSettlements)
    .values({
      driverProfileId: createdDrivers[3].driverProfileId,
      amountPaise: driver3SettlementTotalPaise,
      utrNumber: 'UTR429081726354',
      screenshotDataUrl: createSampleReceiptSvgDataUrl(
        'UTR429081726354',
        Math.round(driver3SettlementTotalPaise / 100),
        'Karthik Rao'
      ),
      commissionIdsJson: driver3SettlementCommIds,
      rideCount: 2,
      status: 'payment_verification',
      adminNotes: '',
      isDemo: true,
      createdAt: new Date(now - 4 * hour),
    })
    .returning();

  for (const tcId of driver3SettlementCommIds) {
    await db
      .update(tripCommissions)
      .set({ settlementId: karthikSettlement.id, paymentReference: 'UTR429081726354' })
      .where(eq(tripCommissions.id, tcId));
  }

  await db
    .update(driverProfiles)
    .set({
      accountStatus: 'payment_verification',
      unpaidCompletedRidesCount: 2,
      pendingCommissionPaise: driver3SettlementTotalPaise,
      paidCommissionPaise: 0,
      restrictionReason:
        'Your UPI commission settlement is awaiting manual Admin verification. New ride bookings stay paused until approval.',
    })
    .where(eq(driverProfiles.id, createdDrivers[3].driverProfileId));

  // 7. Reviews, Support Tickets, Notifications & Audit Logs
  await db.insert(reviews).values({
    bookingId: (await db.select().from(bookings).limit(1))[0].id,
    rideId: createdRides[10].id,
    reviewerProfileId: createdPassengers[10].profileId,
    revieweeProfileId: createdDrivers[0].profileId,
    rating: 5,
    comment: 'Smooth highway drive, punctual pickup at Gachibowli ORR, easy cash settlement.',
    isDemo: true,
  });

  await db.insert(supportTickets).values([
    {
      profileId: createdPassengers[0].profileId,
      category: 'payment',
      subject: 'Confirming cash fare payment directly to driver',
      description: 'Booked seat with cash payment option. Driver confirmed cash pickup is fine at ORR.',
      priority: 'low',
      status: 'resolved',
      adminNotes: 'Confirmed passenger pays 100% cash to driver; driver settles 10% platform commission via UPI.',
    },
    {
      profileId: createdDrivers[1].profileId,
      category: 'payment',
      subject: 'Clearing pending commission for 2 completed rides',
      description: 'Will transfer ₹150 via UPI to ridemitra.settlements@upi and upload screenshot shortly.',
      priority: 'high',
      status: 'open',
      adminNotes: '',
    },
  ]);

  await db.insert(notifications).values([
    {
      profileId: createdDrivers[0].profileId,
      title: 'Commission Payment Pending (1 Ride)',
      body: 'You have ₹90 pending platform commission for 1 completed ride. Clear dues via UPI to avoid suspension at 2 unpaid rides.',
      category: 'payment',
      link: '/driver',
      isRead: false,
    },
    {
      profileId: createdDrivers[1].profileId,
      title: 'Action Required: Ride Bookings Suspended',
      body: DRIVER_RESTRICTION_MESSAGE,
      category: 'payment',
      link: '/driver',
      isRead: false,
    },
    {
      profileId: createdPassengers[0].profileId,
      title: 'Ride Confirmed: Hyderabad to Bengaluru',
      body: 'Your seat with Arjun Reddy (Demo) is confirmed. Pay driver ₹950 in Cash at pickup.',
      category: 'booking',
      link: '/passenger',
      isRead: false,
    },
  ]);

  await db.insert(auditLogs).values([
    {
      actorEmail: 'system@ridemitra.in',
      actorRole: 'system',
      action: 'DEMO_DATASET_SEEDED',
      entityType: 'system',
      entityId: 'seed-v2-cash-upi',
      details: { drivers: 10, passengers: 20, rides: 17, commissionModel: '10%_on_completion' },
      isDemo: true,
    },
    {
      actorEmail: 'basam.abhishek9@gmail.com',
      actorRole: 'super_admin',
      action: 'COMMISSION_DEFAULT_UPDATED',
      entityType: 'commission_settings',
      entityId: defaultPctRule.id,
      details: { type: 'percentage', percentageBps: 1000, driverEarningsPct: 90 },
      isDemo: true,
    },
  ]);
}
