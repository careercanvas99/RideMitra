# RideMitra — India's Smart Carpooling Platform

**Your Journey. Your People. Your Savings.**

RideMitra is a full-stack Indian intercity and daily carpooling web application launching in **Hyderabad, Telangana** and supporting corridors nationwide in **INR (₹)**.

---

## Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS, Lucide Icons, `@vis.gl/react-google-maps`
- **Backend:** Express (`server.ts`) serving both API endpoints and Vite/static frontend on port `3000`
- **Database:** PostgreSQL (Cloud SQL) via `drizzle-orm` & `pg` (23 normalized tables with UUID primary keys and integer paise monetary columns)
- **Authentication:** Encrypted username/email + `scrypt` password authentication (AES-256-GCM field encryption & HMAC blind indexing in `user_credentials`) alongside Firebase Google Sign-In (`firebase-admin` verification) and server-enforced RBAC (`passenger`, `driver`, `super_admin`)
- **Maps:** Google Maps JavaScript API, Places API (New) `AutocompleteSuggestion`, Routes API `Route.computeRoutes`, `AdvancedMarker` + Fallback Corridor Preview Map when unprovisioned or quota-limited
- **Payments & Commission Compliance:** Cash Payment (primary) & Direct UPI to driver at pickup, paired with a strict **10% Platform Commission Wallet**, **2-Unpaid-Ride Automatic Driver Restriction**, and **Manual Super Admin UPI UTR & Screenshot Verification**.

---

## Environment Variables

Configure secrets in `.env` or the platform Secrets panel (never commit real secrets; see `.env.example`):

- `GEMINI_API_KEY` — Server-side Gemini key (if AI helpers are enabled)
- `APP_URL` — Hosted application base URL
- `VITE_GOOGLE_MAPS_API_KEY` — Google Maps Platform browser key (restricted to HTTP referrers and Maps JS, Places New, Routes API)
- `ADMIN_EMAIL` — Super Admin email address allowed to claim `super_admin` permissions
- `ADMIN_PASSCODE` — Optional first-run password for `ADMIN_EMAIL` (alternatively set interactively via First-Run Admin Setup on `/login`)
- `CREDENTIAL_ENCRYPTION_KEY` — Server-side encryption secret for AES-256-GCM credential protection and signed session tokens
- `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` — PostgreSQL / Cloud SQL connection variables

---

## Commission, Driver Wallet & Manual UPI Settlement Flow

- **10% Commission on Completed Rides Only:** Drivers retain **90%** of every completed booking; **10%** is added to the driver's pending commission wallet strictly when a ride transitions to `completed`. Cancelled or incomplete rides generate **₹0** commission.
- **Cash & Direct UPI Separation:** When a passenger pays in cash, the trip payment is marked `cash_collected`, while the driver's 10% platform commission stays `pending` until paid to the platform and manually verified by Super Admin.
- **Two-Unpaid-Rides Blocking:** At **1** unpaid completed ride, the driver receives a warning (`payment_pending`). At **2+** unpaid completed rides, the driver account automatically switches to `temporarily_restricted`, blocking new ride publishing, booking acceptance, and passenger bookings while preserving profile, history, and earnings.
- **Manual UPI Settlement:** Drivers scan the platform's UPI QR code (`qrcode`), transfer the pending balance, and upload the UTR reference + screenshot proof (PNG/JPG/WebP ≤ 2 MB). Status stays `payment_verification` until Super Admin approves or rejects. Upon approval, commission ledgers mark `paid` and driver eligibility restores automatically.

---

## Local Development & Deployment

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start development server on port `3000`:
   ```bash
   npm run dev
   ```
3. Type-check and build frontend bundle:
   ```bash
   npm run lint
   npm run build
   ```
4. Start production server:
   ```bash
   npm start
   ```
