import { Shield } from 'lucide-react';
import { AppPage } from '../types/ridemitra';

export function PrivacyPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">Privacy Policy</h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        <p>
          We collect your registered account email, display name, and optional mobile number &amp; emergency contact strictly for trip coordination and safety compliance.
        </p>
        <p>
          Phone numbers and identity verification identifiers (driving licence number, vehicle RC) are never exposed on public ride cards and are protected by server-side access control. Location permission is requested only with explicit user consent.
        </p>
        <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated November 2026 · RideMitra India</span>
        </div>
      </div>
    </div>
  );
}
