import { ShieldCheck } from 'lucide-react';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { AppPage } from '../types/ridemitra';

export function SafetyPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold text-[#14213D]">Trust &amp; Safety at RideMitra</h1>
        <p className="text-slate-600 text-sm sm:text-base">
          Every journey is backed by identity verification, masked contact privacy, and admin moderation.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {[
          {
            title: 'Driver Licence & Vehicle RC Verification',
            body: 'Drivers submit driving licence numbers and vehicle RC registration details reviewed by our Trust & Safety team before verification badges appear.',
          },
          {
            title: 'Zero Public Phone Exposure',
            body: 'Private mobile numbers and identity document numbers are never shown on public search listings. Contact details unlock only after booking confirmation.',
          },
          {
            title: 'Consent-Based Location & Emergency Contacts',
            body: 'Passengers and drivers can save emergency contacts and share live route milestones only with explicit permission.',
          },
          {
            title: 'Two-Way Ratings & Incident Reporting',
            body: 'Report unsafe behaviour or payment disputes directly from your Passenger Dashboard for rapid Super Admin review.',
          },
        ].map((item) => (
          <div key={item.title} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
            <ShieldCheck className="w-6 h-6 text-[#20A66A]" />
            <h2 className="text-base font-bold text-[#14213D]">{item.title}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{item.body}</p>
          </div>
        ))}
      </div>

      <AdSenseUnit page="safety" slotId={ADSENSE_SLOTS.infoPage} format="auto" />
    </div>
  );
}
