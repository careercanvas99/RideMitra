import React, { useState } from 'react';
import { CheckCircle2, Mail, MapPin, Shield } from 'lucide-react';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { useAuth } from '../context/AuthContext';
import { ADSENSE_SLOTS } from '../lib/adsense';
import { AppPage } from '../types/ridemitra';

export function ContactPage(_props: { onNavigate?: (p: AppPage) => void }) {
  const { profile, showToast, authFetch } = useAuth();

  const [contactName, setContactName] = useState(profile?.fullName || '');
  const [contactEmail, setContactEmail] = useState(profile?.email || '');
  const [contactCategory, setContactCategory] = useState('technical');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactRefId, setContactRefId] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactSending(true);
    try {
      const res = await (profile
        ? authFetch('/api/contact', {
            method: 'POST',
            body: JSON.stringify({
              name: contactName,
              email: contactEmail,
              category: contactCategory,
              subject: contactSubject,
              message: contactMessage,
            }),
          })
        : fetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: contactName,
              email: contactEmail,
              category: contactCategory,
              subject: contactSubject,
              message: contactMessage,
            }),
          }));
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not send your message. Please try again.', 'error');
        return;
      }
      setContactRefId(d.referenceId || '');
      setContactSent(true);
      showToast(
        'Inquiry logged! Routed to info@ridemitra.live & admin@ridemitra.live.',
        'success'
      );
    } catch {
      showToast('Network error submitting inquiry. Please try again.', 'error');
    } finally {
      setContactSending(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 pb-20 space-y-6">
      <h1 className="text-3xl font-extrabold text-[#14213D]">Contact RideMitra</h1>
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        <div className="md:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 text-sm">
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
              <div className="font-bold text-[#14213D]">Technical Support &amp; Ticket Resolution</div>
              <a
                href="mailto:info@ridemitra.live"
                className="text-xs font-mono font-semibold text-[#20A66A] hover:underline mt-0.5 inline-block"
              >
                info@ridemitra.live
              </a>
              <p className="text-[11px] text-slate-500 mt-0.5">
                App troubleshooting, booking help, and support ticket resolutions
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-[#14213D] shrink-0" />
            <div>
              <div className="font-bold text-[#14213D]">Operations, Admin &amp; Safety Desk</div>
              <a
                href="mailto:admin@ridemitra.live"
                className="text-xs font-mono font-semibold text-[#14213D] hover:underline mt-0.5 inline-block"
              >
                admin@ridemitra.live
              </a>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Driver verification, payment settlements, safety escalations &amp; compliance
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleContactSubmit} className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          {contactSent ? (
            <div className="py-6 text-center space-y-2.5">
              <CheckCircle2 className="w-10 h-10 text-[#20A66A] mx-auto" />
              <h2 className="font-bold text-[#14213D]">Support Request Logged</h2>
              {contactRefId && (
                <p className="text-xs font-mono text-slate-600">Reference: {contactRefId}</p>
              )}
              <p className="text-xs text-slate-500">
                Sent to <strong>info@ridemitra.live</strong> &amp; <strong>admin@ridemitra.live</strong>. Our support desk will reply shortly.
              </p>
              <button
                type="button"
                onClick={() => {
                  setContactSent(false);
                  setContactSubject('');
                  setContactMessage('');
                }}
                className="mt-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#14213D] cursor-pointer"
              >
                Send Another Message
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Issue Category</label>
                  <select
                    value={contactCategory}
                    onChange={(e) => setContactCategory(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    <option value="technical">Technical / App Issue</option>
                    <option value="payment">Online Payment / Settlement</option>
                    <option value="refund">Refund Request</option>
                    <option value="safety">Safety Escalation</option>
                    <option value="general">General Inquiry</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={contactSubject}
                    onChange={(e) => setContactSubject(e.target.value)}
                    placeholder="Short summary of your issue"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Message</label>
                <textarea
                  rows={3}
                  required
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder="Describe the issue, booking ID, or technical error..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={contactSending}
                className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {contactSending ? 'Sending...' : 'Send to Support Desk'}
              </button>
            </>
          )}
        </form>
      </div>

      <AdSenseUnit page="contact" slotId={ADSENSE_SLOTS.infoPage} format="auto" />
    </div>
  );
}
