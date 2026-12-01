# RideMitra Secure Authentication, Registration & Aadhaar Verification — Architecture, Migration & Deployment Guide

## 1. Architecture Overview

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`src/pages/AuthFlowPages.tsx`, `src/pages/AadhaarVerificationPage.tsx`, `src/pages/UserDashboardPage.tsx`, `src/pages/ComplianceAdminPage.tsx`, `src/context/AuthContext.tsx`).
- **Backend**: Express + TypeScript (`server.ts`, `src/middleware/auth.ts`, `src/lib/security.ts`, `src/lib/mailer.ts`, `src/lib/aadhaarProvider.ts`).
- **Database**: PostgreSQL with normalized schema in `src/db/schema.ts` and standalone idempotent SQL DDL in `sql/schema.sql`.
- **Password Hashing**: Argon2id (`@node-rs/argon2`) with 64 MiB memory cost, time cost `3`, parallelism `1`.
- **Session Security**: Cryptographically random session tokens stored hashed (SHA-256) in `user_sessions`, delivered via `HttpOnly; Secure; SameSite=None; Partitioned` cookies over HTTPS (`SameSite=Lax` fallback on plain HTTP localhost), paired with DB-backed `X-CSRF-Token` validation and `Origin` header verification on mutating requests.

---

## 2. Database Tables & Migration Instructions

### Normalized PostgreSQL Tables (`sql/schema.sql` & `src/db/schema.ts`)
1. `users` — Primary identity record, unique `email`, unique normalized `mobile_number`, Argon2id `password_hash`, personal address/DOB/gender, `email_verified`, `aadhaar_status`, `account_status`, brute-force tracking (`failed_login_attempts`, `locked_until`), terms/privacy consent timestamps.
2. `admin_users` — Separate administrator accounts with `role`, `is_active`, `failed_login_attempts`, `locked_until`.
3. `email_verifications` — Time-limited SHA-256 hashed OTP + link tokens with `attempt_count` and single-use `consumed_at`.
4. `aadhaar_verifications` — Consent tracking, authorized provider session/transaction IDs, HMAC verification metadata, masked reference (`XXXX-XXXX-1234` max), or `alternative_kyc` reference (`id_type`, `id_last4`, `reason`, reviewer ID). **Never stores Aadhaar OTPs, Aadhaar passwords, full 12-digit numbers, or Aadhaar images.**
5. `password_reset_tokens` — Time-limited SHA-256 hashed single-use reset tokens (`expires_at`, `used_at`).
6. `user_sessions` — Hashed user & admin session tokens, hashed CSRF tokens, `remember_me`, expiry, revocation (`revoked_at`), IP/user-agent audit fields.
7. `audit_logs` — Security and compliance audit trail (login attempts, lockouts, email verification, Aadhaar callback outcomes, profile updates, password changes, admin suspensions, CSV exports).

### Running Migrations
Using the standalone SQL script:
```bash
psql "$DATABASE_URL" -f sql/schema.sql
```
Or using Drizzle Kit with `src/db/drizzle.config.ts`:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

---

## 3. Installation & Environment Configuration

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and populate secrets (never commit `.env` or secret values to Git):
   - `DATABASE_URL` — PostgreSQL connection string (`sslmode=require` in production).
   - `CREDENTIAL_ENCRYPTION_KEY` — 64-hex-character secret used for AES-256-GCM / session derivation.
   - `APP_PUBLIC_URL` — Public HTTPS origin (used for email verification & password reset links and Aadhaar callback redirects).
   - **Transactional Email** (choose SMTP or Resend):
     - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`
     - or `RESEND_API_KEY`, `MAIL_FROM`
   - **Authorized UIDAI / Aadhaar Provider**:
     - `AADHAAR_PROVIDER_NAME` (e.g., `Authorized UIDAI KUA / DigiLocker Provider`)
     - `AADHAAR_PROVIDER_INIT_URL` (server-to-server session initiation URL)
     - `AADHAAR_PROVIDER_CLIENT_ID`
     - `AADHAAR_PROVIDER_API_KEY`
     - `AADHAAR_WEBHOOK_SECRET` (HMAC-SHA256 secret shared with provider)
   - **Administrator Bootstrap** (optional):
     - `ADMIN_INITIAL_EMAIL` and `ADMIN_INITIAL_PASSWORD` (or initialize once in the UI when `admin_users` is empty).

---

## 4. API Endpoints Reference

### Public & Session Auth
- `GET /api/auth/system-status` — Non-secret configuration readiness (`mailConfigured`, `aadhaarProviderConfigured`, `adminBootstrapped`).
- `GET /api/auth/session` — Current authenticated user session + rotated CSRF token.
- `POST /api/auth/register` — Validates registration fields, enforces unique email/mobile, hashes password with Argon2id, creates user account and session cookie, and redirects directly to Aadhaar verification.
- `POST /api/auth/login` — Checks account existence (`404 ACCOUNT_NOT_FOUND` with `"Your account is not registered. Please create a new account."`), verifies Argon2id password, enforces brute-force lockout, directs pending Aadhaar users to Aadhaar verification and verified users to dashboard.
- `POST /api/auth/logout` — Revokes active session in DB and clears cookie.
- `POST /api/auth/forgot-password` — Generates time-limited single-use reset token and sends reset email.
- `POST /api/auth/reset-password` — Validates password strength, updates Argon2id hash, invalidates token, revokes existing sessions, sends security notification email.

### Aadhaar Verification & Alternative KYC
- `GET /api/aadhaar/status` — Returns latest Aadhaar/KYC workflow status and consent summary.
- `POST /api/aadhaar/initiate` — Requires explicit consent + verified email; calls authorized provider endpoint (`AADHAAR_PROVIDER_INIT_URL`) with callback metadata and returns provider redirect URL. Never simulates success if unconfigured.
- `POST /api/aadhaar/callback` — Server-to-server webhook verified via HMAC-SHA256 (`X-Aadhaar-Signature`) and timestamp replay check (`X-Aadhaar-Timestamp`). Stores only masked reference (`XXXX-XXXX-1234`) and status (`VERIFIED`, `FAILED`, `REJECTED`, `EXPIRED`).
- `POST /api/aadhaar/alternative` — Submits non-Aadhaar government ID reference (`idType`, last 4 chars only, `reason`) for manual compliance admin review.

### Protected User Dashboard (`requireVerifiedUser` — requires authenticated session + verified email + `aadhaar_status = 'VERIFIED'`)
- `GET /api/user/dashboard`
- `PATCH /api/user/profile`
- `POST /api/user/change-password`

### Separate Administrator Endpoints
- `GET /api/admin/auth/status`
- `POST /api/admin/auth/bootstrap`
- `POST /api/admin/auth/login`
- `POST /api/admin/auth/logout`
- `GET /api/admin/compliance/overview`
- `GET /api/admin/compliance/users`
- `PATCH /api/admin/compliance/users/:id/status`
- `POST /api/admin/compliance/users/:id/kyc-review`
- `GET /api/admin/compliance/users/export.csv`

---

## 5. Aadhaar Provider Integration Architecture

1. **Consent & Initiation**: The backend enforces verified email and explicit user consent (`consent_accepted = true`, timestamped in `aadhaar_verifications`), then calls `AADHAAR_PROVIDER_INIT_URL` server-to-server with `transactionId`, `userReferenceId` (UUID), `callbackUrl` (`/api/aadhaar/callback`), and `redirectUrl` (`/api/aadhaar/redirect-callback`).
2. **Provider Redirect**: The browser redirects to the authorized UIDAI-compliant KUA/DigiLocker hosted flow. Users never enter Aadhaar OTPs or Aadhaar numbers into this application.
3. **Signed Webhook Callback**: The provider POSTs the result to `/api/aadhaar/callback`. `verifyAadhaarCallbackSignature()` checks HMAC-SHA256 over `${timestamp}.${rawBody}` using `crypto.timingSafeEqual` and enforces a 5-minute replay window.
4. **Data Minimization**: Only `status`, `provider_transaction_id`, `provider_reference_id`, `verified_name_match`, and optionally masked `XXXX-XXXX-1234` are persisted. Full 12-digit numbers, OTPs, and biometric/image data are rejected/discarded.
5. **Alternative Workflow**: Users without Aadhaar or where legally inapplicable can submit an alternative verification request (last 4 characters of Driving Licence / Passport / Voter ID / PAN + reason) for manual review in the Admin Compliance Dashboard.

---

## 6. Security Testing & Production Deployment Checklist

### Pre-Deployment Verification Tests
1. **Unregistered Login**: `POST /api/auth/login` with an unknown email returns HTTP `404` and `"Your account is not registered. Please create a new account."`.
2. **Protected Dashboard Access**: `GET /api/user/dashboard` without a valid verified session returns HTTP `401` (or `403` if email/Aadhaar is incomplete).
3. **Admin Boundary**: `GET /api/admin/compliance/overview` with user cookies or no cookie returns HTTP `401`.
4. **Webhook Signature Verification**: `POST /api/aadhaar/callback` without a valid `X-Aadhaar-Signature` HMAC returns HTTP `401`/`503`.
5. **CSRF Protection**: State-changing authenticated endpoints require valid `X-CSRF-Token` matching the session's hashed token and same-origin headers.
6. **Brute-Force Lockout**: 5 consecutive failed logins trigger temporary account lock (`423 Locked`) and audit log recording.

### Production Configuration
- Build frontend & bundle: `npm run build`
- Start server: `npm run start` (`node server.ts` or compiled entrypoint on port `3000` behind HTTPS TLS termination with `app.set('trust proxy', 1)` enabled).
- Verify `NODE_ENV=production`, `HTTPS` reverse proxy headers (`X-Forwarded-Proto: https`), strong unique `CREDENTIAL_ENCRYPTION_KEY`, live PostgreSQL SSL, and valid `SMTP_*` / `AADHAAR_PROVIDER_*` secrets.
