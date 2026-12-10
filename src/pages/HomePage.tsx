import React, { useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2, MapPin, Navigation, Shield, Users } from 'lucide-react';
import { LocationInput } from '../components/LocationInput';
import { MapsView } from '../components/MapsView';
import { useAuth } from '../context/AuthContext';
import { findCityCoordinates, matchCityCoordinates, POPULAR_CORRIDORS } from '../lib/indianCities';
import { AppPage } from '../types/ridemitra';

interface HomePageProps {
  mapsEnabled: boolean;
  quotaExceeded: boolean;
  onSearch: (params: { from: string; to: string; date: string; seats: number }) => void;
  onNavigate: (page: AppPage) => void;
}

export function HomePage({ mapsEnabled, quotaExceeded, onSearch, onNavigate }: HomePageProps) {
  const { systemStatus } = useAuth();
  const gwName = systemStatus?.paymentGatewayName || 'Online Payment';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [fromCoords, setFromCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [toCoords, setToCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [showRouteInHero, setShowRouteInHero] = useState(false);
  const [date, setDate] = useState('');
  const [seats, setSeats] = useState(1);
  const [previewCorridor, setPreviewCorridor] = useState(POPULAR_CORRIDORS[0]);

  const handleFromChange = (val: string) => {
    setFrom(val);
    const matched = matchCityCoordinates(val);
    if (matched) {
      setFromCoords({ lat: matched.lat, lng: matched.lng, label: matched.name });
      setShowRouteInHero(true);
    } else if (!val.trim()) {
      setFromCoords(null);
    }
  };

  const handleToChange = (val: string) => {
    setTo(val);
    const matched = matchCityCoordinates(val);
    if (matched) {
      setToCoords({ lat: matched.lat, lng: matched.lng, label: matched.name });
      setShowRouteInHero(true);
    } else if (!val.trim()) {
      setToCoords(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch({ from, to, date, seats });
  };

  const fallbackOrigCity = findCityCoordinates(previewCorridor.from);
  const fallbackDestCity = findCityCoordinates(previewCorridor.to);
  const orig = fromCoords || {
    lat: fallbackOrigCity.lat,
    lng: fallbackOrigCity.lng,
    label: fallbackOrigCity.name,
  };
  const dest =
    toCoords ||
    (fromCoords
      ? undefined
      : {
          lat: fallbackDestCity.lat,
          lng: fallbackDestCity.lng,
          label: fallbackDestCity.name,
        });
  const hasUserRouteSelection = Boolean(fromCoords || toCoords);

  return (
    <div className="space-y-16 pb-20">
      {/* Hero Section */}
      <section className="bg-[#14213D] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold tracking-wide text-[#FFB703]">
              Pan-India Carpooling · Verified Drivers &amp; Co-Travellers
            </p>
            <h1
              className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              India&apos;s Trusted Intercity Carpooling &amp; Shared Ride Platform.
            </h1>
            <p className="text-base sm:text-lg text-slate-200 max-w-xl leading-relaxed">
              Share empty car seats across Hyderabad, Bengaluru, Mumbai, Pune, Delhi &amp; all Indian highways. Split fuel and toll costs transparently in INR.
            </p>

            {/* Primary Search Form */}
            <form
              onSubmit={handleSubmit}
              className="bg-white text-[#172033] rounded-2xl p-4 sm:p-5 shadow-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-6 min-w-0">
                <LocationInput
                  label="Leaving From"
                  placeholder="Hyderabad"
                  value={from}
                  onChange={handleFromChange}
                  onSelectLocation={(loc) => {
                    setFromCoords({ lat: loc.lat, lng: loc.lng, label: loc.city });
                    setShowRouteInHero(true);
                  }}
                  allowCurrentLocation
                  mapsEnabled={mapsEnabled}
                />
              </div>
              <div className="sm:col-span-6 min-w-0">
                <LocationInput
                  label="Going To"
                  placeholder="Bengaluru"
                  value={to}
                  onChange={handleToChange}
                  onSelectLocation={(loc) => {
                    setToCoords({ lat: loc.lat, lng: loc.lng, label: loc.city });
                    setShowRouteInHero(true);
                  }}
                  mapsEnabled={mapsEnabled}
                />
              </div>
              <div className="sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Travel Date
                </label>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-11 pl-9 pr-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#172033]"
                  />
                </div>
              </div>
              <div className="sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Passengers
                </label>
                <div className="relative flex items-center">
                  <Users className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                  <select
                    value={seats}
                    onChange={(e) => setSeats(Number(e.target.value))}
                    className="w-full h-11 pl-9 pr-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#172033]"
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'Seat' : 'Seats'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="sm:col-span-4 min-w-0">
                <button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap px-4 flex items-center justify-center"
                >
                  Search Rides
                </button>
              </div>
            </form>
          </div>

          {/* Right Hero Visual / Live Route Navigation Map */}
          <div className="lg:col-span-5 flex flex-col gap-2">
            {showRouteInHero || hasUserRouteSelection ? (
              <div className="bg-white rounded-2xl p-3 text-[#172033] shadow-lg flex-1 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-xs font-bold text-[#14213D] inline-flex items-center gap-1.5 truncate">
                    <Navigation className="w-3.5 h-3.5 text-[#20A66A] shrink-0" />
                    <span className="truncate">
                      {fromCoords?.label || 'Origin'} {toCoords ? `→ ${toCoords.label}` : 'Route Navigation'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRouteInHero(false)}
                    className="text-[11px] font-semibold text-slate-500 hover:text-[#14213D] shrink-0 cursor-pointer"
                  >
                    Photo View
                  </button>
                </div>
                <MapsView
                  origin={fromCoords || toCoords || orig}
                  destination={fromCoords && toCoords ? toCoords : undefined}
                  heightClass="h-[260px]"
                  quotaExceeded={quotaExceeded}
                />
              </div>
            ) : (
              <div className="relative w-full min-h-[260px] lg:h-full rounded-2xl overflow-hidden bg-[#1b2b4e] border border-white/10">
                <img
                  src="/src/assets/images/hero_indian_highway_1795674178190.jpg"
                  alt="Modern SUV travelling on an Indian expressway at golden hour"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#14213D]/95 via-[#14213D]/70 to-transparent p-5 flex items-end justify-between gap-3">
                  <p className="text-xs font-medium text-slate-200">
                    Pan-India Intercity &amp; Daily Commutes · Transparent INR Pricing
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRouteInHero(true)}
                    className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer backdrop-blur-sm"
                  >
                    <Navigation className="w-3 h-3 text-[#20A66A]" />
                    Map Preview
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Popular Indian Corridors + Interactive Route Map Preview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
              Popular Indian Highway Corridors
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Click a corridor to preview the route on the map or search active rides immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('find')}
            className="text-sm font-semibold text-[#20A66A] hover:text-[#14213D] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>Browse all available rides</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-2.5">
            {POPULAR_CORRIDORS.map((c) => {
              const isSelected = previewCorridor.from === c.from && previewCorridor.to === c.to;
              return (
                <div
                  key={`${c.from}-${c.to}`}
                  className={`rounded-xl border p-4 transition-colors bg-white flex items-center justify-between gap-4 ${
                    isSelected ? 'border-[#20A66A]' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewCorridor(c);
                      setFrom(c.from);
                      setTo(c.to);
                      const o = findCityCoordinates(c.from);
                      const d = findCityCoordinates(c.to);
                      setFromCoords({ lat: o.lat, lng: o.lng, label: o.name });
                      setToCoords({ lat: d.lat, lng: d.lng, label: d.name });
                    }}
                    className="text-left flex-1 cursor-pointer"
                  >
                    <div className="font-bold text-[#14213D] text-sm sm:text-base">
                      {c.from} to {c.to}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {c.distanceKm} km · {c.durationHours} · {c.corridor}
                    </div>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-[#20A66A]">
                      ~₹{c.typicalPriceInr}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSearch({ from: c.from, to: c.to, date: '', seats: 1 })}
                      className="px-3 py-1.5 rounded-lg bg-[#14213D] hover:bg-[#1e2f54] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Find
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-7">
            <MapsView
              origin={orig}
              destination={dest}
              heightClass="h-[420px]"
              quotaExceeded={quotaExceeded}
            />
          </div>
        </div>
      </section>

      {/* Safety & Value Proposition */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-slate-200 bg-white">
          <img
            src="/src/assets/images/safety_verified_car_1795674179064.jpg"
            alt="Clean Indian SUV cabin with live highway navigation"
            referrerPolicy="no-referrer"
            className="w-full h-72 sm:h-80 object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
        <div className="lg:col-span-6 space-y-5">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
            Built for Indian Highways & Daily Commutes
          </h2>
          <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
            Every RideMitra driver completes driving licence and vehicle registration verification before hosting seats.
            Split fuel and toll costs fairly in INR while keeping your phone number private until booking confirmation.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
              <Shield className="w-5 h-5 text-[#20A66A]" />
              <div className="font-semibold text-sm text-[#14213D]">Verified Drivers & Vehicles</div>
              <p className="text-xs text-slate-500">
                Licence, RC book, and emergency contact checks reviewed by RideMitra Trust & Safety.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1">
              <CheckCircle2 className="w-5 h-5 text-[#20A66A]" />
              <div className="font-semibold text-sm text-[#14213D]">{gwName}</div>
              <p className="text-xs text-slate-500">
                Pay full fare via {gwName} only after the trip is completed, with 10% per-person commission and direct driver bank payouts.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="/?page=offer"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigate('offer');
                }
              }}
              className="px-5 py-2.5 rounded-xl bg-[#14213D] text-white text-sm font-semibold hover:bg-[#1e2f54] transition-colors cursor-pointer inline-block"
            >
              Offer Empty Seats
            </a>
            <a
              href="/?page=safety"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigate('safety');
                }
              }}
              className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-[#14213D] text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer inline-block"
            >
              Safety Standards
            </a>
          </div>
        </div>
      </section>

      {/* Carpooling FAQ & Popular City Routes (Aligned with FAQPage Schema.org) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8" aria-labelledby="carpool-faq-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 id="carpool-faq-heading" className="text-2xl sm:text-3xl font-bold text-[#14213D] tracking-tight">
              Carpooling in India — Frequently Asked Questions
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Everything passengers and car owners need to know about safe intercity and daily ride sharing.
            </p>
          </div>
          <a
            href="/?page=how-it-works"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('how-it-works');
              }
            }}
            className="text-sm font-semibold text-[#20A66A] hover:text-[#14213D] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>See how RideMitra works</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              q: 'How does carpooling on RideMitra work?',
              a: 'Search your starting city and destination across India, pick a verified driver with open seats, and reserve your seat with zero upfront payment. Driver contact unlocks on acceptance, and fare payment opens after trip completion.',
            },
            {
              q: 'Are RideMitra carpooling drivers and vehicles verified?',
              a: 'Yes. Every driver completes email verification and submits driving licence and vehicle RC registration details before receiving verified badges, plus live GPS trip sharing and 112 SOS support.',
            },
            {
              q: 'Which Indian routes and cities are supported for carpooling?',
              a: 'RideMitra supports intercity highway corridors and daily commutes across all 28 Indian states and 8 union territories, including Hyderabad–Bengaluru, Mumbai–Pune, Delhi–Jaipur, Bengaluru–Chennai, Ahmedabad–Surat, and Kolkata–Bhubaneswar.',
            },
            {
              q: 'When do passengers pay for a shared ride on RideMitra?',
              a: 'Passengers reserve seats with ₹0 upfront charge and pay the transparent INR fare online via UPI, cards, netbanking, or wallets only after the driver completes the trip.',
            },
            {
              q: 'How can car owners offer empty seats and split fuel costs?',
              a: 'Car owners can sign in, register their vehicle and driving licence in minutes, publish one-time or recurring carpooling rides with stopovers, and receive direct bank or UPI payouts for completed trips.',
            },
          ].map((item) => (
            <article key={item.q} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
              <h3 className="text-sm sm:text-base font-bold text-[#14213D]">{item.q}</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.a}</p>
            </article>
          ))}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#14213D]">
            Direct Carpooling Search by Indian City Corridor
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              ['Hyderabad', 'Bengaluru'],
              ['Mumbai', 'Pune'],
              ['Delhi', 'Jaipur'],
              ['Bengaluru', 'Chennai'],
              ['Ahmedabad', 'Surat'],
              ['Kolkata', 'Bhubaneswar'],
            ].map(([origCity, destCity]) => (
              <a
                key={`${origCity}-${destCity}`}
                href={`/?page=find&from=${encodeURIComponent(origCity)}&to=${encodeURIComponent(destCity)}`}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onSearch({ from: origCity, to: destCity, date: '', seats: 1 });
                  }
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:border-[#20A66A] hover:bg-emerald-50/40 text-left text-xs font-semibold text-[#14213D] transition-colors cursor-pointer block"
              >
                {origCity} → {destCity}
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-2 sm:grid-cols-4 gap-8 text-sm">
          <div className="col-span-2 sm:col-span-1 space-y-2">
            <div className="font-extrabold text-lg text-[#14213D]">RideMitra</div>
            <p className="text-xs text-slate-500">
              Your Journey. Your People. Your Savings. Pan-India Shared Mobility Across All States &amp; Union Territories.
            </p>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-[#14213D] text-xs">Platform</div>
            <ul className="space-y-1.5 text-xs text-slate-600">
              <li><a href="/?page=find" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('find'); } }} className="hover:text-[#14213D] cursor-pointer">Find a Ride</a></li>
              <li><a href="/?page=offer" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('offer'); } }} className="hover:text-[#14213D] cursor-pointer">Offer a Ride</a></li>
              <li><a href="/?page=how-it-works" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('how-it-works'); } }} className="hover:text-[#14213D] cursor-pointer">How It Works</a></li>
              <li><a href="/?page=safety" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('safety'); } }} className="hover:text-[#14213D] cursor-pointer">Safety</a></li>
            </ul>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-[#14213D] text-xs">Company</div>
            <ul className="space-y-1.5 text-xs text-slate-600">
              <li><a href="/?page=about" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('about'); } }} className="hover:text-[#14213D] cursor-pointer">About Us</a></li>
              <li><a href="/?page=contact" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('contact'); } }} className="hover:text-[#14213D] cursor-pointer">Contact Us</a></li>
              <li><a href="/?page=login" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('login'); } }} className="hover:text-[#14213D] cursor-pointer">Email Sign In</a></li>
            </ul>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-[#14213D] text-xs">Policies</div>
            <ul className="space-y-1.5 text-xs text-slate-600">
              <li><a href="/?page=terms" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('terms'); } }} className="hover:text-[#14213D] cursor-pointer">Terms & Conditions</a></li>
              <li><a href="/?page=privacy" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('privacy'); } }} className="hover:text-[#14213D] cursor-pointer">Privacy Policy</a></li>
              <li><a href="/?page=refund-policy" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate('refund-policy'); } }} className="hover:text-[#14213D] cursor-pointer">Cancellation & Refund</a></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-100 py-4 px-4 sm:px-6 max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} RideMitra (ridemitra.live) · admin@ridemitra.live · All prices in INR (₹).</span>
          <span>
            <MapPin className="w-3.5 h-3.5 inline mr-1 text-[#20A66A]" />
            Delhi NCR · Mumbai · Bengaluru · Hyderabad · Chennai · Kolkata · Pune · Ahmedabad &amp; All India
          </span>
        </div>
      </footer>
    </div>
  );
}
