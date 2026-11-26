import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, LifeBuoy, Phone, ShieldAlert, Star, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../lib/commission';
import { AppPage } from '../types/ridemitra';

interface PassengerBookingItem {
  id: string;
  rideId: string;
  pickupStop: string;
  dropoffStop: string;
  seatsBooked: number;
  subtotalPaise: number;
  adminCommissionPaise: number;
  driverNetPaise: number;
  totalPayablePaise: number;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
  ride: {
    id: string;
    originCity: string;
    destinationCity: string;
    originAddress: string;
    destinationAddress: string;
    departureTime: string;
    status: string;
    driverName: string;
    driverPhone: string;
    vehicle: {
      makeModel: string;
      vehicleType: string;
      color: string;
      registrationNumber: string;
    };
  };
  payment: {
    paymentRef: string;
    utrReference: string;
    paymentMethod: string;
    status: string;
    collectedByDriver: boolean;
  } | null;
}

export function PassengerDashboard({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  const { profile, roles, notifications, authFetch, refreshProfile, logout, showToast } = useAuth();
  const [bookings, setBookings] = useState<PassengerBookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'upcoming' | 'history' | 'profile' | 'support'>('upcoming');

  // Profile form state
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.city || 'Hyderabad');
  const [emergencyName, setEmergencyName] = useState(profile?.emergencyContactName || '');
  const [emergencyPhone, setEmergencyPhone] = useState(profile?.emergencyContactPhone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Review state
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Support / Report user form
  const [ticketCategory, setTicketCategory] = useState('safety');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [tickets, setTickets] = useState<Array<{ id: string; subject: string; status: string; category: string; createdAt: string }>>([]);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [bRes, tRes] = await Promise.all([
        authFetch('/api/bookings/my'),
        authFetch('/api/support-tickets'),
      ]);
      if (bRes.ok) {
        const d = await bRes.json();
        setBookings(d.bookings || []);
      }
      if (tRes.ok) {
        const d = await tRes.json();
        setTickets(d.tickets || []);
      }
    } catch (err) {
      console.error('Failed to load passenger data:', err);
    } finally {
      setLoading(false);
    }
  }, [authFetch, profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (profile) {
      setPhone(profile.phone || '');
      setCity(profile.city || 'Hyderabad');
      setEmergencyName(profile.emergencyContactName || '');
      setEmergencyPhone(profile.emergencyContactPhone || '');
    }
  }, [profile]);

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <h1 className="text-xl font-bold text-[#14213D]">Sign In Required</h1>
          <p className="text-sm text-slate-600">Sign in to view your upcoming journeys, booking requests, and profile.</p>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="px-6 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
          >
            Go to Sign In
          </button>
        </div>
      </div>
    );
  }

  const handleCancelBooking = async (bookingId: string) => {
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by passenger from dashboard' }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Cancellation failed.', 'error');
        return;
      }
      showToast('Booking cancelled cleanly.', 'success');
      loadData();
    } catch {
      showToast('Network error cancelling booking.', 'error');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: reviewBookingId,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to submit review.', 'error');
        return;
      }
      showToast('Review submitted. Thank you!', 'success');
      setReviewBookingId(null);
      setReviewComment('');
    } catch {
      showToast('Network error submitting review.', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent, verifyOtp = false) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          phone,
          city,
          emergencyContactName: emergencyName,
          emergencyContactPhone: emergencyPhone,
          verifyMobileOtp: verifyOtp,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Could not update profile.', 'error');
        return;
      }
      await refreshProfile();
      showToast(verifyOtp ? 'Mobile number verified!' : 'Profile updated.', 'success');
    } catch {
      showToast('Network error saving profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/support-tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          subject: ticketSubject,
          description: ticketDesc,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast(d.error || 'Failed to submit ticket.', 'error');
        return;
      }
      setTicketSubject('');
      setTicketDesc('');
      showToast('Support ticket submitted to Trust & Safety team.', 'success');
      loadData();
    } catch {
      showToast('Error submitting ticket.', 'error');
    }
  };

  const upcomingBookings = bookings.filter((b) =>
    ['requested', 'accepted', 'confirmed'].includes(b.bookingStatus)
  );
  const pastBookings = bookings.filter((b) =>
    ['completed', 'cancelled', 'rejected'].includes(b.bookingStatus)
  );

  const isAdmin = roles.includes('super_admin');
  const isDriver = roles.includes('driver');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      {/* Header & Role Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14213D]">Passenger Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {profile.fullName} · {profile.email} · {profile.city}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('find')}
            className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
          >
            Find a Ride
          </button>
          <button
            type="button"
            onClick={() => onNavigate(isDriver ? 'driver' : 'offer')}
            className="px-4 py-2 rounded-xl border border-slate-200 text-[#14213D] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            {isDriver ? 'Switch to Driver Hub' : 'Become a Driver'}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
            >
              Super Admin Console
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit overflow-x-auto max-w-full">
        {[
          { id: 'upcoming', label: `Upcoming (${upcomingBookings.length})` },
          { id: 'history', label: `History (${pastBookings.length})` },
          { id: 'profile', label: 'Safety & Profile' },
          { id: 'support', label: `Support (${tickets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              tab === t.id ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600 hover:text-[#14213D]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          {(tab === 'upcoming' || tab === 'history') && (
            <>
              {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                  Loading journeys...
                </div>
              ) : (tab === 'upcoming' ? upcomingBookings : pastBookings).length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#14213D]">
                    {tab === 'upcoming' ? 'No upcoming journeys yet.' : 'No past bookings yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('find')}
                    className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
                  >
                    Search Shared Rides
                  </button>
                </div>
              ) : (
                (tab === 'upcoming' ? upcomingBookings : pastBookings).map((b) => (
                  <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-bold text-[#14213D]">
                          {b.ride.originCity} to {b.ride.destinationCity}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {new Date(b.ride.departureTime).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}{' '}
                          · {b.seatsBooked} seat(s) · Pickup: {b.pickupStop}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-extrabold font-mono tabular-nums text-[#20A66A]">
                          {formatINR(b.totalPayablePaise)}
                        </div>
                        <div className="text-xs text-slate-500">
                          Booking: <span className="font-semibold capitalize text-[#14213D]">{b.bookingStatus}</span> ·{' '}
                          <span className="font-semibold">
                            {b.paymentStatus === 'cash_collected'
                              ? 'Cash Collected'
                              : b.paymentStatus === 'cash_pending'
                              ? 'Pay Cash to Driver'
                              : b.paymentStatus === 'upi_paid'
                              ? 'Direct UPI Paid'
                              : b.paymentStatus === 'upi_pending'
                              ? 'Direct UPI on Pickup'
                              : b.paymentStatus}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        Driver: <span className="font-semibold text-[#14213D]">{b.ride.driverName}</span> ·{' '}
                        {b.ride.vehicle.makeModel} ({b.ride.vehicle.registrationNumber}) ·{' '}
                        <Phone className="w-3 h-3 inline text-[#20A66A]" /> {b.ride.driverPhone}
                        {b.payment?.paymentRef ? ` · Ref: ${b.payment.paymentRef}` : ''}
                      </div>
                      <div className="flex items-center gap-2">
                        {['requested', 'accepted', 'confirmed'].includes(b.bookingStatus) && (
                          <button
                            type="button"
                            onClick={() => handleCancelBooking(b.id)}
                            className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Cancel
                          </button>
                        )}
                        {b.bookingStatus === 'completed' && (
                          <button
                            type="button"
                            onClick={() => setReviewBookingId(b.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 text-[#FFB703]" /> Rate Driver
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === 'profile' && (
            <form onSubmit={(e) => handleSaveProfile(e, false)} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-lg font-bold text-[#14213D]">Account & Emergency Contact</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number (+91)</label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98480 12345"
                      className="flex-1 h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                    {!profile.mobileVerified && (
                      <button
                        type="button"
                        onClick={(e) => handleSaveProfile(e, true)}
                        className="px-3 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Verify Mobile
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {profile.mobileVerified ? (
                      <span className="text-[#20A66A] font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mobile Verified
                      </span>
                    ) : (
                      'Verify your number for trip coordination.'
                    )}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Home City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Name</label>
                  <input
                    type="text"
                    value={emergencyName}
                    onChange={(e) => setEmergencyName(e.target.value)}
                    placeholder="Parent / Spouse / Sibling"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Phone</label>
                  <input
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    placeholder="+91 98480 99999"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Safety Settings'}
              </button>
            </form>
          )}

          {tab === 'support' && (
            <div className="space-y-4">
              <form onSubmit={handleCreateTicket} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-lg font-bold text-[#14213D] flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-[#20A66A]" />
                  <span>Report Safety Issue or Raise Support Ticket</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                    <select
                      value={ticketCategory}
                      onChange={(e) => setTicketCategory(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                    >
                      <option value="safety">Safety / Report User</option>
                      <option value="payment">Payment Issue</option>
                      <option value="refund">Refund Request</option>
                      <option value="driver_issue">Driver / Ride Concern</option>
                      <option value="general">General Support</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                    <input
                      type="text"
                      required
                      value={ticketSubject}
                      onChange={(e) => setTicketSubject(e.target.value)}
                      placeholder="Brief summary of the issue"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
                  <textarea
                    rows={3}
                    required
                    value={ticketDesc}
                    onChange={(e) => setTicketDesc(e.target.value)}
                    placeholder="Provide trip details, booking ID, or user concern..."
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold cursor-pointer"
                >
                  Submit Ticket
                </button>
              </form>

              {tickets.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#14213D]">Your Tickets</h3>
                  <div className="divide-y divide-slate-100">
                    {tickets.map((t) => (
                      <div key={t.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-[#172033]">{t.subject}</div>
                          <div className="text-slate-500 capitalize">
                            {t.category} · {new Date(t.createdAt).toLocaleDateString('en-IN')}
                          </div>
                        </div>
                        <span className="font-semibold capitalize text-[#20A66A]">{t.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notifications Sidebar */}
        <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#20A66A]" />
              <span>Notifications</span>
            </h2>
            {notifications.some((n) => !n.isRead) && (
              <button
                type="button"
                onClick={async () => {
                  await authFetch('/api/notifications/read-all', { method: 'POST' });
                  refreshProfile();
                }}
                className="text-xs font-semibold text-[#20A66A] cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No new alerts right now.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 space-y-1">
                  <div className={`text-xs font-semibold ${n.isRead ? 'text-slate-600' : 'text-[#14213D]'}`}>
                    {n.title}
                  </div>
                  <p className="text-xs text-slate-500">{n.body}</p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-[#14213D] shrink-0" />
            <span>Need urgent highway assistance? Call 112 or raise a Safety Ticket.</span>
          </div>
        </aside>
      </div>

      {/* Review Modal */}
      {reviewBookingId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReview}
            className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14213D]">Rate Your Journey</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Rating (1–5 Stars)</label>
              <select
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Comment</label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share punctuality, driving comfort, and pickup experience..."
                className="w-full p-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setReviewBookingId(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
              >
                Submit Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
