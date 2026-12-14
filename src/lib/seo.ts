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
      'Book verified intercity carpooling and daily shared rides across India. Split fuel costs on Hyderabad–Bengaluru, Mumbai–Pune & Delhi–Jaipur routes.',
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
  driver: {
    title: 'Driver Hub & Payouts | RideMitra',
    description: 'Manage published carpool rides, seat requests, and direct bank or UPI payouts.',
    indexable: false,
  },
  admin: {
    title: 'Admin Console | RideMitra',
    description: 'RideMitra platform administration.',
    indexable: false,
  },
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
