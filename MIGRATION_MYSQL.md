# RideMitra PostgreSQL → MySQL (GoDaddy) Migration

The app previously used PostgreSQL (`pg` + Drizzle `node-postgres`) while
GoDaddy provides MySQL, which caused the live errors:

- `Ignoring DATABASE_URL: expected a postgresql:// or postgres:// URI`
- `Database connection check failed ... Connection terminated unexpectedly`

This branch (`mysql-migration`) switches the app to MySQL/MariaDB.

## What changed in code

- `src/db/index.ts` — `mysql2/promise` pool + `drizzle-orm/mysql2`.
  Accepts a `mysql://` `DATABASE_URL`/`MYSQL_URL`, otherwise
  `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_DATABASE` (or `DB_NAME`).
  Includes a compatibility wrapper so the existing
  `.returning()`, `.onConflictDoNothing()` and
  `.onConflictDoUpdate({ target, set })` call sites (~100) keep working:
  insert/update/delete + select-back, `ON DUPLICATE KEY UPDATE`.
  Every inserted row gets an app-generated UUID id if it doesn't have one.
- `src/db/schema.ts` — `drizzle-orm/mysql-core`: `mysqlTable`,
  `char(36)` ids with `crypto.randomUUID()` defaults, `json`, `double`,
  `decimal`, `int`, `boolean` (TINYINT(1)), `timestamp`.
- `src/db/drizzle.config.ts` — `dialect: 'mysql'`.
- `src/lib/customAuth.ts` — MySQL DDL for `user_sessions`/`password_resets`
  (`CHAR(36)`, `DATETIME(3)`, `TINYINT(1)`), `table_schema = DATABASE()`.
  Legacy Supabase `auth.users` password verification is removed (not
  available on MySQL): users without `profiles.password_hash` must use
  password reset.
- `src/db/seed.ts` — schema self-heal now checks
  `information_schema` with `table_schema = DATABASE()` and adds missing
  upgrade columns with MySQL types; warns if base tables are missing.
- `server.ts` — `ilike` → `like` (MySQL collation is case-insensitive).
- `package.json` — added `mysql2`, removed `pg` and `@types/pg`.

Verified locally: `tsc --noEmit` passes, `vite build` passes.
Not verified against a live MySQL (no credentials used).

## Deploy steps (Abhishek)

1. **Database tables** — in GoDaddy phpMyAdmin for `Ridemitra_DB`, confirm
   **36 tables**. Hosted MySQL showed 34, so if `user_sessions` and
   `password_resets` are missing, run
   `database/godaddy_auth_upgrade_mariadb.sql`. If tables are missing
   entirely, first run `database/ridemitra_mariadb_phpmyadmin.sql`.
   Confirm the app secrets point at this same database (cPanel
   `Ridemitra_DB` vs Node Hosted MySQL may be two different databases).
2. **Remote access** — cPanel MySQL Remote Access currently allows one IP
   (`184.168.107.47`). It must match the Node.js app's outgoing IP,
   otherwise connections are blocked even with correct credentials.
   Add the correct IP if needed; avoid `%` wildcard if possible.
3. **GoDaddy Node.js secrets** (Publish, and Preview if used) — set either:
   - `DATABASE_URL=mysql://Ridemitra:<password>@<remote-mysql-host>:3306/Ridemitra_DB`
   - or `DB_HOST=<remote-mysql-host>` (NOT `localhost`),
     `DB_PORT=3306`, `DB_DATABASE=Ridemitra_DB`, `DB_USER=Ridemitra`,
     `DB_PASSWORD=<password>`
   Remove/replace any old `postgresql://` `DATABASE_URL`.
   `Ridemitra` user already has ALL PRIVILEGES on `Ridemitra_DB` (fixed
   2027-01-01).
4. **Push code** — push branch `mysql-migration` to GitHub
   (`careercanvas99/RideMitra`) and merge/deploy to GoDaddy Node.js
   hosting, then **Restart Published App**.
5. **Verify** — open https://ridemitra.live and the login page, try a real
   login, and check Publish logs: the `Ignoring DATABASE_URL` and
   `Connection terminated unexpectedly` errors should be gone.

## Remaining risks

- `.returning()` is emulated (insert-then-select). For upserts that hit an
  existing row with a different id, the row is matched by its other fields.
- Existing data: this migration changes code only. Data in Supabase/Postgres
  is not copied to MySQL; users without a MySQL `password_hash` need
  password reset.
- Boolean/JSON/datetime round-tripping should be spot-checked after deploy
  (login, create ride, booking, payment config screens).
- If the remote-access IP does not match the Node app egress IP, the app
  will still fail to connect — check logs for access-denied/host errors.
