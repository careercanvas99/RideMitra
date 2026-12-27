import { Car, IndianRupee, MapPin, ShieldCheck } from 'lucide-react';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { AppPage } from '../types/ridemitra';

export function AboutPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold text-[#14213D]">About RideMitra</h1>
        <p className="text-sm sm:text-base text-slate-600">
          Your Journey. Your People. Your Savings.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        <p>
          <strong className="text-[#14213D]">RideMitra</strong> (ridemitra.live) is an All-India
          intercity and daily carpooling platform connecting commuters across <strong className="text-[#14213D]">all 28 Indian states and 8 union territories</strong>, including Hyderabad, Bengaluru, Mumbai, Pune, Delhi NCR, Chennai, Kolkata, Ahmedabad, and Jaipur.
        </p>
        <p>
          Thousands of personal cars travel India&apos;s national highways with empty seats every day. RideMitra helps verified car owners offset fuel and FASTag toll costs while giving passengers a comfortable, affordable, and community-vetted alternative to crowded buses and last-minute surge fares.
        </p>
        <p>
          Our platform is designed specifically around transparent INR (₹) cost-sharing, zero upfront seat-reservation fees, consent-based GPS route sharing, and straightforward booking management for both passengers and car owners.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <Car className="w-5 h-5 text-[#20A66A]" />
          <h2 className="text-sm font-bold text-[#14213D]">Intercity &amp; Daily Commutes</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Publish one-time highway journeys or recurring office commutes with optional intermediate pickup and drop-off stopovers.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <ShieldCheck className="w-5 h-5 text-[#20A66A]" />
          <h2 className="text-sm font-bold text-[#14213D]">Verification &amp; Privacy</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Email verification, driving licence and RC checks, masked phone numbers until booking acceptance, and 112 emergency SOS access.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <IndianRupee className="w-5 h-5 text-[#20A66A]" />
          <h2 className="text-sm font-bold text-[#14213D]">Transparent Cost Sharing</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            All fares are displayed upfront in INR (₹) with ₹0 booking charge before travel and post-trip payment confirmation.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <MapPin className="w-5 h-5 text-[#20A66A]" />
          <h2 className="text-sm font-bold text-[#14213D]">Pan-India Coverage</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Built for Indian highway corridors with city-to-city route discovery powered by Google Maps Platform.
          </p>
        </div>
      </div>

      <AdSenseUnit page="about" slotId={ADSENSE_SLOTS.infoPage} format="auto" />
    </div>
  );
}
