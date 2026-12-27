import { Shield } from 'lucide-react';
import { AppPage } from '../types/ridemitra';

export function TermsPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">Terms and Conditions</h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        <p>
          RideMitra operates as an online carpooling marketplace connecting private vehicle drivers and co-travelling passengers in India to share trip expenses in INR (₹). Drivers must hold a valid Indian driving licence, RC book, and motor insurance.
        </p>
        <p>
          RideMitra integrates Google Maps Platform features for route discovery and place selection; by using map features, users are also bound by the{' '}
          <a
            href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-[#14213D] font-medium"
          >
            Google Maps/Google Earth Additional Terms of Service
          </a>{' '}
          and{' '}
          <a
            href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-[#14213D] font-medium"
          >
            Google Privacy Policy
          </a>
          .
        </p>
        <p>
          RideMitra may display third-party advertisements (such as Google AdSense) strictly on eligible public informational pages to support free platform access. Advertised products and external links belong to independent third parties, and RideMitra is not responsible for their content, offers, or privacy practices. Users are never required or encouraged to click advertisements to access any RideMitra feature.
        </p>
        <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated December 2026 · RideMitra India</span>
        </div>
      </div>
    </div>
  );
}
