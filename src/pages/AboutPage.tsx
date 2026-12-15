import { AppPage } from '../types/ridemitra';

export function AboutPage(_props: { onNavigate?: (p: AppPage) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">About RideMitra</h1>
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
        <p>
          <strong className="text-[#14213D]">RideMitra</strong> (Your Journey. Your People. Your Savings.) is an All-India
          intercity and daily carpooling platform connecting commuters across <strong className="text-[#14213D]">all 28 Indian states and 8 union territories</strong>, including Hyderabad, Bengaluru, Mumbai, Pune, Delhi NCR, Chennai, Kolkata, Ahmedabad, and Jaipur.
        </p>
        <p>
          Thousands of personal cars travel India&apos;s national highways with empty seats every day. RideMitra helps verified car owners offset fuel and FASTag toll costs while giving passengers a comfortable, affordable, and community-vetted alternative to crowded buses and last-minute surge fares.
        </p>
      </div>
    </div>
  );
}
