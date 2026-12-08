import React, { useState } from 'react';
import {
  CheckCircle2,
  Mail,
  MapPin,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppPage } from '../types/ridemitra';

export function InfoPage({ page }: { page: AppPage; onNavigate?: (p: AppPage) => void }) {
  const {
    profile,
    showToast,
    authFetch,
  } = useAuth();

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSent, setContactSent] = useState(false);

  if (page === 'how-it-works') {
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
              desc: 'Reserve your seat with zero upfront charge. As soon as the driver accepts your request, the driver mobile number unlocks. Full fare payment via Cashfree PG opens only once the driver marks the trip completed.',
            },
            {
              step: '03. Complete & Auto-Settle Bank Payout',
              desc: 'Pay securely through Cashfree Payment Gateway after trip completion. Instant Realtime confirmation notifies the driver, 10% platform commission per person is reconciled, and 90% net earnings are released to the driver bank account (or by End of Day).',
            },
          ].map((s) => (
            <div key={s.step} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
              <h2 className="text-lg font-bold text-[#14213D]">{s.step}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* Cashfree Hosted Checkout Payment Process Documentation */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#14213D]">
              Cashfree Payment Process Documentation (Web Integration)
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              RideMitra integrates Cashfree&apos;s prebuilt PCI-compliant Hosted Checkout supporting 120+ payment methods across UPI, UPI QR, Credit/Debit Cards, NetBanking, and Wallets. Payments are unlocked strictly after trip completion and verified server-side.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A]">
                Step 1 · Server-Side
              </div>
              <h3 className="text-sm font-bold text-[#14213D]">Create Order</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                After the driver marks the trip completed, the RideMitra backend creates a Cashfree order (POST /pg/orders, API v2025-01-01) using server-side credentials, generating an order_id, payment_session_id, and hosted checkout session URL with signed return_url and webhook notify_url.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#20A66A]">
                Step 2 · Client-Side
              </div>
              <h3 className="text-sm font-bold text-[#14213D]">Open Cashfree Checkout</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Clicking PAY NOW opens Cashfree&apos;s Hosted Checkout page (supporting _blank / _self redirect checkout and _modal on whitelisted domains) via cashfree.js v3 so passengers never enter sensitive card or UPI PIN details inside RideMitra.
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
      </div>
    );
  }

  if (page === 'safety') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-8">
        <div className="space-y-2">
          <h1 className="text-3xl font-extrabold text-[#14213D]">Trust & Safety at RideMitra</h1>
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
      </div>
    );
  }

  if (page === 'about') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
        <h1 className="text-3xl font-extrabold text-[#14213D]">About RideMitra</h1>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
          <p>
            <strong className="text-[#14213D]">RideMitra</strong> (Your Journey. Your People. Your Savings.) is an All-India
            intercity and daily carpooling platform connecting commuters across <strong className="text-[#14213D]">all 28 Indian states and 8 union territories</strong>, including Delhi NCR, Mumbai, Bengaluru, Hyderabad, Chennai, Kolkata, Pune, Ahmedabad, and Jaipur.
          </p>
          <p>
            Thousands of personal cars travel India's national highways with empty seats every day. RideMitra helps verified car owners offset fuel and FASTag toll costs while giving passengers a comfortable, affordable, and community-vetted alternative to crowded buses and last-minute surge fares.
          </p>
        </div>
      </div>
    );
  }

  if (page === 'contact') {
    const handleContactSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (profile) {
        await authFetch('/api/support-tickets', {
          method: 'POST',
          body: JSON.stringify({
            category: 'general',
            subject: `Contact Inquiry from ${contactName}`,
            description: `${contactMessage} (Reply to: ${contactEmail})`,
          }),
        });
      }
      setContactSent(true);
      showToast('Inquiry received! Our Pan-India support team will respond shortly.', 'success');
    };

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
        <h1 className="text-3xl font-extrabold text-[#14213D]">Contact RideMitra</h1>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-[#20A66A] shrink-0" />
              <div>
                <div className="font-bold text-[#14213D]">Pan-India Operations</div>
                <p className="text-xs text-slate-500 mt-0.5">Available across all Indian States &amp; Union Territories</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-5 h-5 text-[#20A66A] shrink-0" />
              <div>
                <div className="font-bold text-[#14213D]">Official Support Desk (ridemitra.live)</div>
                <p className="text-xs text-slate-500 mt-0.5">admin@ridemitra.live</p>
              </div>
            </div>
          </div>

          <form onSubmit={handleContactSubmit} className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            {contactSent ? (
              <div className="py-6 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-[#20A66A] mx-auto" />
                <h2 className="font-bold text-[#14213D]">Message Sent</h2>
                <p className="text-xs text-slate-500">Thank you for contacting RideMitra.</p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Your Name</label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Message</label>
                  <textarea
                    rows={3}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#20A66A] text-white text-sm font-semibold cursor-pointer"
                >
                  Send Message
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    );
  }

  // Legal Policies
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">
        {page === 'terms'
          ? 'Terms and Conditions'
          : page === 'privacy'
          ? 'Privacy Policy'
          : 'Cancellation and Refund Policy'}
      </h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        {page === 'terms' && (
          <>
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
          </>
        )}
        {page === 'privacy' && (
          <>
            <p>
              We collect your registered account email, display name, and optional mobile number &amp; emergency contact strictly for trip coordination and safety compliance.
            </p>
            <p>
              Phone numbers and identity verification identifiers (driving licence number, vehicle RC) are never exposed on public ride cards and are protected by server-side access control. Location permission is requested only with explicit user consent.
            </p>
          </>
        )}
        {page === 'refund-policy' && (
          <>
            <p>
              <strong className="text-[#14213D]">Driver Cancellation:</strong> If a driver cancels a scheduled ride prior to completion, seats are released cleanly and zero platform commission is charged.
            </p>
            <p>
              <strong className="text-[#14213D]">Passenger Cancellation:</strong> Passengers may cancel pending or confirmed bookings prior to trip departure from their Passenger Dashboard with full audit logging and ₹0 commission applied.
            </p>
          </>
        )}
        <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated November 2026 · RideMitra India</span>
        </div>
      </div>
    </div>
  );
}
