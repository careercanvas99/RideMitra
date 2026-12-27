import { AppPage } from '../types/ridemitra';

/**
 * Valid Google AdSense publisher ID format: "ca-pub-" followed by 10 to 20 digits.
 * Placeholders such as "ca-pub-XXXXXXXXXXXXXXXX" intentionally fail validation so
 * invalid scripts or console errors are never emitted before live configuration.
 */
const PUBLISHER_ID_REGEX = /^ca-pub-\d{10,20}$/;
const SLOT_ID_REGEX = /^\d{6,20}$/;

/**
 * Strict allowlist of public, content-rich pages eligible to display Google AdSense ads.
 * Excluded by policy: login, register, password reset, dashboards, ride publishing,
 * checkout/payments, live trip tracking, identity verification, and admin console.
 */
export const AD_ELIGIBLE_PAGES: ReadonlySet<AppPage> = new Set<AppPage>([
  'home',
  'find',
  'how-it-works',
  'safety',
  'about',
  'contact',
  'terms',
  'privacy',
  'refund-policy',
]);

export const ADSENSE_SLOTS = {
  homeContent: ((import.meta.env.VITE_ADSENSE_SLOT_HOME as string | undefined) || '').trim(),
  findResults: ((import.meta.env.VITE_ADSENSE_SLOT_SEARCH as string | undefined) || '').trim(),
  infoPage: ((import.meta.env.VITE_ADSENSE_SLOT_INFO as string | undefined) || '').trim(),
  footer: ((import.meta.env.VITE_ADSENSE_SLOT_FOOTER as string | undefined) || '').trim(),
} as const;

export function isValidAdSensePublisherId(value: string): boolean {
  return PUBLISHER_ID_REGEX.test(value.trim());
}

export function isValidAdSenseSlotId(value: string): boolean {
  return SLOT_ID_REGEX.test(value.trim());
}

export function isAdEligiblePage(page: AppPage): boolean {
  return AD_ELIGIBLE_PAGES.has(page);
}

/**
 * Resolves the configured Google AdSense Publisher ID from:
 * 1. Vite environment variable (`VITE_ADSENSE_PUBLISHER_ID`), or
 * 2. Official `<meta name="google-adsense-account" content="ca-pub-...">` in index.html, or
 * 3. Existing `<script src="...adsbygoogle.js?client=ca-pub-...">` in index.html.
 * Returns empty string if unconfigured or still using a placeholder.
 */
export function getAdSensePublisherId(): string {
  const envId = (
    (import.meta.env.VITE_ADSENSE_PUBLISHER_ID as string | undefined) || ''
  ).trim();
  if (isValidAdSensePublisherId(envId)) {
    return envId;
  }

  if (typeof document !== 'undefined') {
    const meta = document.head.querySelector<HTMLMetaElement>(
      'meta[name="google-adsense-account"]'
    );
    const metaVal = (meta?.getAttribute('content') || '').trim();
    if (isValidAdSensePublisherId(metaVal)) {
      return metaVal;
    }

    const script = document.head.querySelector<HTMLScriptElement>(
      'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
    );
    const src = script?.getAttribute('src') || '';
    const match = src.match(/[?&]client=(ca-pub-\d{10,20})/);
    if (match?.[1] && isValidAdSensePublisherId(match[1])) {
      return match[1];
    }
  }

  return '';
}

/**
 * Safely ensures the official Google AdSense library is loaded at most once.
 * No-ops when running with a placeholder ID or if the script is already present in HTML `<head>`.
 */
export function ensureAdSenseScriptLoaded(publisherId: string): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!isValidAdSensePublisherId(publisherId)) return false;

  const existing = document.querySelector<HTMLScriptElement>(
    'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
  );
  if (existing) return true;

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
    publisherId
  )}`;
  script.dataset.ridemitraAdsense = 'true';
  document.head.appendChild(script);
  return true;
}
