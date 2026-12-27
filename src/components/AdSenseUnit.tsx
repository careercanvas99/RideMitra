import React, { useEffect, useRef } from 'react';
import { AppPage } from '../types/ridemitra';
import {
  ensureAdSenseScriptLoaded,
  getAdSensePublisherId,
  isAdEligiblePage,
  isValidAdSenseSlotId,
} from '../lib/adsense';

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

interface AdSenseUnitProps {
  page: AppPage;
  slotId?: string;
  format?: 'auto' | 'rectangle' | 'horizontal';
  className?: string;
  variant?: 'light' | 'dark';
  label?: string;
}

/**
 * Policy-compliant, responsive Google AdSense display unit.
 * - Renders only on explicitly allowed public content pages.
 * - Never renders blank boxes or broken requests before a valid Publisher ID
 *   and numeric Ad Slot ID are configured.
 * - Guards against duplicate script loading and ad-blocker runtime errors.
 */
export function AdSenseUnit({
  page,
  slotId = '',
  format = 'auto',
  className = '',
  variant = 'light',
  label = 'Advertisement',
}: AdSenseUnitProps) {
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedRef = useRef(false);

  const publisherId = getAdSensePublisherId();
  const cleanSlotId = slotId.trim();
  const eligible =
    isAdEligiblePage(page) &&
    Boolean(publisherId) &&
    isValidAdSenseSlotId(cleanSlotId);

  useEffect(() => {
    if (!eligible || pushedRef.current) return;
    const loaded = ensureAdSenseScriptLoaded(publisherId);
    if (!loaded || !insRef.current) return;

    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushedRef.current = true;
    } catch {
      // Ad-blockers or unapproved domains may reject push(); ignore silently to protect UX.
    }
  }, [eligible, publisherId, cleanSlotId]);

  if (!eligible) return null;

  const isDark = variant === 'dark';

  return (
    <aside
      aria-label={label}
      className={`w-full overflow-hidden rounded-xl border ${
        isDark
          ? 'border-slate-700/80 bg-slate-900/40'
          : 'border-slate-200/80 bg-slate-50/70'
      } px-3 py-2.5 ${className}`}
    >
      <div
        className={`mb-1.5 text-center text-[10px] font-medium uppercase tracking-wider ${
          isDark ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        {label}
      </div>
      <div className="w-full min-h-[90px] flex items-center justify-center overflow-hidden">
        <ins
          ref={insRef}
          className="adsbygoogle block w-full"
          style={{ display: 'block', minHeight: '90px' }}
          data-ad-client={publisherId}
          data-ad-slot={cleanSlotId}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
}
