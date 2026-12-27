import { Shield } from 'lucide-react';
import { AppPage } from '../types/ridemitra';

export function PrivacyPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-extrabold text-[#14213D]">Privacy Policy</h1>
        <p className="text-sm text-slate-600">
          How RideMitra (ridemitra.live) collects, uses, protects, and discloses information across India.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 text-sm text-slate-600 leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">1. Information We Collect</h2>
          <p>
            When you create a RideMitra account or publish/book a shared ride, we collect your registered email address, display name, and optional mobile number, city, and emergency contact details strictly for trip coordination, account security, and safety compliance.
          </p>
          <p>
            For car owners offering rides, driving licence and vehicle registration (RC) details are collected for verification purposes and are never displayed publicly on search listings.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">2. Contact Privacy &amp; Location Data</h2>
          <p>
            Phone numbers and identity verification identifiers are protected by server-side access control and are never exposed on public ride cards. Contact sharing unlocks only after booking acceptance between matched participants. Location permission is requested solely with your explicit browser consent for map routing and live trip sharing.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">3. Cookies, Local Storage &amp; Essential Technologies</h2>
          <p>
            RideMitra uses browser cookies and local storage to maintain authenticated sessions, remember route preferences, cache temporary route estimates to improve responsiveness, and deliver core platform functionality. You can disable cookies in your browser settings, though some signed-in features may not work properly without them.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">4. Google AdSense &amp; Third-Party Advertising</h2>
          <p>
            On eligible public informational pages (never on login, payment, checkout, dashboard, verification, or admin pages), RideMitra may display advertisements served by <strong className="text-[#14213D]">Google AdSense</strong> and third-party ad vendors.
          </p>
          <p>
            Third-party vendors, including Google, use cookies to serve ads based on a user&apos;s prior visits to RideMitra or other websites. Google&apos;s use of advertising cookies enables it and its partners to serve ads to users based on their visit to this site and/or other sites on the Internet.
          </p>
          <p>
            You may opt out of personalized advertising by visiting{' '}
            <a
              href="https://adssettings.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-[#14213D] font-medium"
            >
              Google Ads Settings
            </a>
            . Alternatively, you can opt out of a third-party vendor&apos;s use of cookies for personalized advertising by visiting{' '}
            <a
              href="https://www.aboutads.info/choices/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-[#14213D] font-medium"
            >
              www.aboutads.info/choices
            </a>
            . To learn more about how Google handles data, review the{' '}
            <a
              href="https://policies.google.com/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-[#14213D] font-medium"
            >
              Google Privacy Policy
            </a>
            .
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">5. Third-Party Services</h2>
          <p>
            RideMitra integrates trusted third-party infrastructure for mapping and routing (Google Maps Platform), authentication, transactional email delivery, and online payment processing. These providers process data strictly in accordance with their respective privacy policies. RideMitra never sells your personal mobile number, identity documents, or private trip history to advertisers.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#14213D]">6. Privacy Inquiries &amp; Contact</h2>
          <p>
            If you have questions about this Privacy Policy, cookies, or your personal account data, contact us at{' '}
            <a
              href="mailto:info@ridemitra.live"
              className="font-mono font-semibold text-[#20A66A] hover:underline"
            >
              info@ridemitra.live
            </a>{' '}
            or{' '}
            <a
              href="mailto:admin@ridemitra.live"
              className="font-mono font-semibold text-[#14213D] hover:underline"
            >
              admin@ridemitra.live
            </a>
            .
          </p>
        </section>

        <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
          <Shield className="w-4 h-4 text-[#20A66A]" />
          <span>Last updated December 2026 · RideMitra India (ridemitra.live)</span>
        </div>
      </div>
    </div>
  );
}
