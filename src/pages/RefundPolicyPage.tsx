import { Shield } from 'lucide-react';
import { AppPage } from '../types/ridemitra';

export function RefundPolicyPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">Cancellation and Refund Policy</h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        <p>
          <strong className="text-[#14213D]">Driver Cancellation:</strong> If a driver cancels a scheduled ride prior to completion, seats are released cleanly and zero platform commission is charged.
        </p>
        <p>
          <strong className="text-[#14213D]">Passenger Cancellation:</strong> Passengers may cancel pending or confirmed bookings prior to trip departure from their Passenger Dashboard with full audit logging and ₹0 commission applied.
        </p>
        <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated November 2026 · RideMitra India</span>
        </div>
      </div>
    </div>
  );
}
