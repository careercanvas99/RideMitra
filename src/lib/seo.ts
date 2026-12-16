import { AppPage } from '../types/ridemitra';

interface SeoMetaEntry {
  title: string;
  description: string;
  indexable: boolean;
}

const PUBLIC_PAGE_META: Record<string, SeoMetaEntry> = {
  home: {
    title: 'RideMitra – Carpooling & Intercity Ride Share India',
    description:
      'Book verified intercity carpooling and daily shared rides across India starting from Hyderabad & all 28 states and 8 union territories. Split fuel costs transparently in INR.',
    indexable: true,
  },
  find: {
    title: 'Find Carpool Rides in India – Search Seats | RideMitra',
    description:
      'Search verified intercity carpooling seats by city, travel date, and INR fare. Compare driver ratings, pickup stops, and book shared car rides cleanly.',
    indexable: true,
  },
  offer: {
    title: 'Offer a Carpool Ride – Split Fuel & Toll Costs | RideMitra',
    description:
      'Share empty car seats on Indian highways or daily office commutes. Set per-seat INR fare, add stopovers, and earn 90% directly to your bank or UPI.',
    indexable: true,
  },
  'how-it-works': {
    title: 'How Carpooling Works on RideMitra – Step-by-Step Guide',
    description:
      'Learn how RideMitra works for passengers and car owners: zero upfront booking fee, verified driver contact, live GPS sharing, and post-trip payout.',
    indexable: true,
  },
  safety: {
    title: 'Carpool Safety & Driver Verification Standards | RideMitra',
    description:
      'Explore RideMitra safety standards: driving licence & vehicle RC checks, private phone masking, live GPS trip sharing, and 112 emergency SOS support.',
    indexable: true,
  },
  about: {
    title: 'About RideMitra – Pan-India Shared Mobility Platform',
    description:
      'RideMitra connects verified drivers and co-travellers across all 28 Indian states and 8 union territories to make highway and daily carpooling affordable.',
    indexable: true,
  },
  contact: {
    title: 'Contact RideMitra – Pan-India Carpool Support Desk',
    description:
      'Reach RideMitra Technical Support at info@ridemitra.live and Operations at admin@ridemitra.live for ride assistance, ticket resolution, and safety reporting.',
    indexable: true,
  },
  terms: {
    title: 'Terms & Conditions – RideMitra Carpooling India',
    description:
      'Read RideMitra terms of service covering verified drivers, passenger seat sharing, INR cost-splitting rules, and platform policies.',
    indexable: true,
  },
  privacy: {
    title: 'Privacy Policy – Data & Location Protection | RideMitra',
    description:
      'Learn how RideMitra protects user contact privacy, driving licence records, and consent-based live GPS trip sharing across India.',
    indexable: true,
  },
  'refund-policy': {
    title: 'Cancellation & Refund Policy – RideMitra Carpooling',
    description:
      'Review RideMitra zero-upfront booking policy, driver/passenger ride cancellation windows, and refund rules for shared trips.',
    indexable: true,
  },
  'live-trip': {
    title: 'Live Shared Trip Tracker | RideMitra',
    description:
      'Follow real-time shared ride GPS location and verified trip status securely on RideMitra.',
    indexable: false,
  },
  login: {
    title: 'Sign In to RideMitra – Carpooling Account',
    description: 'Sign in with your RideMitra account to manage carpool rides and bookings.',
    indexable: false,
  },
  register: {
    title: 'Create Account – Join RideMitra Carpooling India',
    description: 'Create your free RideMitra account to find or offer shared rides across India.',
    indexable: false,
  },
  'forgot-password': {
    title: 'Reset Password | RideMitra',
    description: 'Recover access to your RideMitra carpooling account.',
    indexable: false,
  },
  'reset-password': {
    title: 'Set New Password | RideMitra',
    description: 'Update your RideMitra carpooling account password.',
    indexable: false,
  },
  dashboard: {
    title: 'User Dashboard | RideMitra',
    description: 'Manage your RideMitra passenger and driver carpooling activity.',
    indexable: false,
  },
  passenger: {
    title: 'Passenger Dashboard | RideMitra',
    description: 'Manage upcoming carpool bookings, live GPS tracking, and trip payments.',
    indexable: false,
  },
  'passenger-upcoming': {
    title: 'Upcoming & Active Bookings | RideMitra',
    description: 'Track upcoming and active carpool bookings, OTPs, and Google Maps navigation.',
    indexable: false,
  },
  'passenger-payments': {
    title: 'Passenger Payments & Receipts | RideMitra',
    description: 'Review trip fares, online payments, and downloadable payment receipts.',
    indexable: false,
  },
  'passenger-history': {
    title: 'Passenger Trip History | RideMitra',
    description: 'View completed and cancelled carpooling journeys and ratings.',
    indexable: false,
  },
  'passenger-profile': {
    title: 'Passenger Profile & Emergency Contacts | RideMitra',
    description: 'Update passenger profile, emergency contact details, and verification status.',
    indexable: false,
  },
  'passenger-support': {
    title: 'Passenger Support Tickets | RideMitra',
    description: 'Submit and track technical support tickets with info@ridemitra.live.',
    indexable: false,
  },
  driver: {
    title: 'Driver Hub & Payouts | RideMitra',
    description: 'Manage published carpool rides, seat requests, and direct bank or UPI payouts.',
    indexable: false,
  },
  'driver-earnings': {
    title: 'Driver Earnings & Requests | RideMitra',
    description: 'Review driver earnings, incoming seat requests, and passenger onboarding.',
    indexable: false,
  },
  'driver-wallet': {
    title: 'Driver Bank Payouts & Commission Wallet | RideMitra',
    description: 'Track driver net bank payouts, settlements, and platform commission wallet.',
    indexable: false,
  },
  'driver-tripwise': {
    title: 'Driver Tripwise Payment Ledger | RideMitra',
    description: 'Inspect trip-by-trip passenger payments, net earnings, and commission reconciliation.',
    indexable: false,
  },
  'driver-rides': {
    title: 'Driver Published Rides | RideMitra',
    description: 'Start, navigate via Google Maps, and complete your published carpool rides.',
    indexable: false,
  },
  'driver-documents': {
    title: 'Driver Licence, Vehicle RC & Bank Details | RideMitra',
    description: 'Manage driver licence, vehicle RC verification, and bank/UPI payout details.',
    indexable: false,
  },
  admin: {
    title: 'Admin Console | RideMitra',
    description: 'RideMitra platform administration.',
    indexable: false,
  },
  'admin-dashboard': { title: 'Admin Overview | RideMitra', description: 'RideMitra platform overview.', indexable: false },
  'admin-team-roles': { title: 'Admin Team Roles | RideMitra', description: 'Manage staff roles and access control.', indexable: false },
  'admin-tripwise-payments': { title: 'Admin Tripwise Payments | RideMitra', description: 'Trip-by-trip payment ledger.', indexable: false },
  'admin-verifications': { title: 'Admin Verifications | RideMitra', description: 'Driver licence and vehicle verification queue.', indexable: false },
  'admin-refunds': { title: 'Admin Refunds | RideMitra', description: 'Manage passenger refunds and reversals.', indexable: false },
  'admin-commissions': { title: 'Admin Commissions & Settlements | RideMitra', description: 'Commission settlements and live bank payouts.', indexable: false },
  'admin-upi-settings': { title: 'Admin Platform UPI & Gateway Settings | RideMitra', description: 'Configure UPI, QR, and payout gateway settings.', indexable: false },
  'admin-drivers': { title: 'Admin Drivers Directory | RideMitra', description: 'Manage registered drivers and status.', indexable: false },
  'admin-rides': { title: 'Admin Rides Directory | RideMitra', description: 'Manage active and scheduled rides.', indexable: false },
  'admin-bookings': { title: 'Admin Bookings Ledger | RideMitra', description: 'Manage passenger bookings.', indexable: false },
  'admin-reports': { title: 'Admin Reports & Exports | RideMitra', description: 'Platform reports and financial summaries.', indexable: false },
  'admin-users': { title: 'Admin Users Directory | RideMitra', description: 'Manage platform user accounts.', indexable: false },
  'admin-passengers': { title: 'Admin Passengers Directory | RideMitra', description: 'Manage passenger profiles.', indexable: false },
  'admin-reviews': { title: 'Admin Reviews Moderation | RideMitra', description: 'Moderate trip reviews.', indexable: false },
  'admin-sos-safety': { title: 'Admin SOS & Safety Escalations | RideMitra', description: 'Monitor SOS alerts and safety incidents.', indexable: false },
  'admin-tickets': { title: 'Admin Support Tickets | RideMitra', description: 'Resolve support tickets routed to info@ridemitra.live.', indexable: false },
  'admin-notifications': { title: 'Admin Broadcast Notifications | RideMitra', description: 'Send platform notifications.', indexable: false },
  'admin-settings': { title: 'Admin Platform Settings | RideMitra', description: 'Manage global commission and platform settings.', indexable: false },
  'admin-audit': { title: 'Admin Audit Logs | RideMitra', description: 'Review security and admin audit trail.', indexable: false },
};

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applyPageSeo(
  page: AppPage,
  routeParams?: { from?: string; to?: string }
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const base = PUBLIC_PAGE_META[page] || PUBLIC_PAGE_META.home;
  let title = base.title;
  let description = base.description;

  const cleanFrom = (routeParams?.from || '').trim();
  const cleanTo = (routeParams?.to || '').trim();
  if (page === 'find' && (cleanFrom || cleanTo)) {
    if (cleanFrom && cleanTo) {
      title = `${cleanFrom} to ${cleanTo} Carpool & Shared Rides | RideMitra`;
      description = `Find affordable ${cleanFrom} to ${cleanTo} carpooling rides on RideMitra. Compare verified drivers, seat prices in INR, pickup points, and book safely.`;
    } else {
      const city = cleanFrom || cleanTo;
      title = `Carpooling Rides ${cleanFrom ? `from ${city}` : `to ${city}`} | RideMitra`;
      description = `Browse verified carpooling seats ${cleanFrom ? `departing ${city}` : `arriving in ${city}`} across India with transparent INR cost-sharing.`;
    }
  }

  document.title = title;

  const origin = window.location.origin;
  const pathname = window.location.pathname || '/';
  let canonicalUrl = `${origin}${pathname}`;
  if (page !== 'home' && base.indexable) {
    const qp = new URLSearchParams({ page });
    if (page === 'find' && cleanFrom) qp.set('from', cleanFrom);
    if (page === 'find' && cleanTo) qp.set('to', cleanTo);
    canonicalUrl = `${origin}/?${qp.toString()}`;
  }

  upsertCanonicalLink(canonicalUrl);
  upsertMetaTag('name', 'description', description);
  upsertMetaTag(
    'name',
    'robots',
    base.indexable
      ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      : 'noindex, nofollow'
  );
  upsertMetaTag('property', 'og:type', 'website');
  upsertMetaTag('property', 'og:site_name', 'RideMitra');
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag(
    'property',
    'og:image',
    `${origin}/assets/aistudio/Gemini_Generated_Image_8vvvwg8vvvwg8vvv_15bf78bf.png`
  );
  upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag(
    'name',
    'twitter:image',
    `${origin}/assets/aistudio/Gemini_Generated_Image_8vvvwg8vvvwg8vvv_15bf78bf.png`
  );
}
