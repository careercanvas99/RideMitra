import { AdSenseUnit } from '../components/AdSenseUnit';
import { useAuth } from '../context/AuthContext';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { AppPage } from '../types/ridemitra';

export function HowItWorksPage(_props: { onNavigate?: (p: AppPage) => void }) {
  const { systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-10">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold text-[#14213D]">How RideMitra Works</h1>
        <p className="text-slate-600 text-sm sm:text-base">
          Simple, transparent cost-sharing for intercity highways and daily office commutes in India.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          {
            step: '01. Search or Publish',
            desc: 'Enter your origin, destination, and travel date in INR. Drivers publish spare seats along their planned route with optional intermediate stops.',
          },
          {
            step: '02. Reserve Seat & Unlock Driver Contact',
            desc: `Reserve your seat with zero upfront charge. As soon as the driver accepts your request, the driver mobile number unlocks. Full fare payment via ${gwName} opens only once the driver marks the trip completed.`,
          },
          {
            step: '03. Complete & Auto-Settle Bank Payout',
            desc: `Pay securely through ${gwName} after trip completion. Instant Realtime confirmation notifies the driver, 10% platform commission per person is reconciled, and 90% net earnings are released to the driver bank account (or by End of Day).`,
          },
        ].map((s) => (
          <div key={s.step} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
            <h2 className="text-lg font-bold text-[#14213D]">{s.step}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{s.desc}</p>
          </div>
        ))}
      </div>

      {/* Hosted Checkout Payment Process Documentation */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-[#14213D]">
            {gwName} Process Documentation (Web Integration)
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            RideMitra integrates prebuilt PCI-compliant Hosted Checkout via {gwName} supporting 120+ payment methods across UPI, UPI QR, Credit/Debit Cards, NetBanking, and Wallets. Payments are unlocked strictly after trip completion and verified server-side.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A]">
              Step 1 · Server-Side
            </div>
            <h3 className="text-sm font-bold text-[#14213D]">Create Order</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              After the driver marks the trip completed, the RideMitra backend creates a gateway order using server-side credentials, generating an order_id, payment_session_id, and hosted checkout session URL with signed return_url and webhook notify_url.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A]">
              Step 2 · Client-Side
            </div>
            <h3 className="text-sm font-bold text-[#14213D]">Open {gwName} Checkout</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Clicking PAY NOW opens the Hosted Checkout page (supporting _blank / _self redirect checkout and _modal on whitelisted domains) so passengers never enter sensitive card or UPI PIN details inside RideMitra.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A]">
              Step 3 · Server-Side
            </div>
            <h3 className="text-sm font-bold text-[#14213D]">Confirm &amp; Reconcile Payment</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Frontend button clicks never mark a ride paid. Backend verification (GET /pg/orders/:id, /payments, and HMAC-SHA256 webhooks) confirms order_status = PAID, issues a receipt (RM-RCPT-*), notifies the driver via Supabase Realtime, and triggers the 90% driver bank payout.
            </p>
          </div>
        </div>
      </section>

      <AdSenseUnit page="how-it-works" slotId={ADSENSE_SLOTS.infoPage} format="auto" />
    </div>
  );
}
