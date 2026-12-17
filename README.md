# Business Dialer

A web-based sales dialer and lightweight CRM for a business-consultation and funding-advisory team, built on your existing **Vonage Business Communications** APIs. Functionality is modelled on cloud dialers such as Tata Smartflo; the interface is original. The name and branding are configurable (Settings → Company & branding).

**Stack:** React 18 + Vite + Tailwind CSS + React Router + Axios + Recharts + Socket.IO client + React Hook Form · Node.js + Express + Socket.IO + Sequelize + mysql2 + JWT + bcrypt + Multer + Zod + node-cron · MySQL 8 · Vitest + Supertest + Testing Library.

> **Runs without Vonage credentials.** `TELEPHONY_MODE=mock` (the default) simulates calls, incoming calls and recordings with data that is clearly labelled as demo. Switch to `live` after following `docs/VONAGE_SETUP.md`; live mode never falls back to simulation.

## Features at a glance

* **Dialer** — global floating dialer, keypad with +91 default, contact search, recent calls/redial, click-to-call on every list, incoming-call popup, call controls enabled only when the telephony capability allows them, three-column active-call workspace (customer · call, notes, scripts, FAQs, objections · business, funding, follow-up, lead update) with auto-saved drafts.
* **Calling modes** — manual, preview and power dialing with campaign sessions (start/pause/resume/stop/skip/next/retry), lead queues with exclusive reservation, retry limits and intervals, calling hours, opt-out and DNC enforcement. Auto-dial is off by default; predictive dialing is not implemented.
* **CRM** — leads with CSV/Excel import (preview, column mapping, duplicate & phone validation), manual/round-robin/workload assignment, tags, notes, archive, export, full activity timeline; customisable 17-stage pipeline with Kanban and table views.
* **Dispositions** — 17 defaults with sub-dispositions, admin CRUD, campaign-specific sets, undisposed-calls queue, required before the next campaign lead.
* **Call history & recordings** — filters, export, event trail; recordings streamed through the backend with speed control, audited downloads, supervisor reviews and quality ratings.
* **Follow-ups** — list and calendar views, server-generated reminders and overdue alerts.
* **Consultations & funding** — business profile, requirements, document checklist & uploads, application tracking, admin-maintained scheme knowledge base (no schemes are invented or pre-loaded) and an EMI calculator with stated assumptions.
* **Management** — agent and company/team dashboards from real data, live monitoring over Socket.IO, 12 reports with CSV/Excel export, employees/teams/extension mapping, editable role permissions, notifications and announcements, settings incl. a test page for all six Vonage APIs, audit logs.

See `docs/FEATURE_MATRIX.md` for exact status and Vonage limitations.

## Quick start (local, VS Code)

### 1. Install Node.js and MySQL
* Node.js **20.19+ LTS** (required for the current Vite/Vitest development and test toolchain) — https://nodejs.org
* MySQL **8.0** — https://dev.mysql.com/downloads/ (Windows/macOS installers) or `sudo apt install mysql-server` / `brew install mysql`. Docker alternative below.

### 2. Create the MySQL database
```sql
CREATE DATABASE business_dialer CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE business_dialer_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;  -- for tests
CREATE USER 'dialer'@'localhost' IDENTIFIED BY 'dialer_dev_pw';
GRANT ALL PRIVILEGES ON business_dialer.* TO 'dialer'@'localhost';
GRANT ALL PRIVILEGES ON business_dialer_test.* TO 'dialer'@'localhost';
```

### 3. Configure environment variables
```bash
cp server/.env.example server/.env     # Windows: copy server\.env.example server\.env
cp client/.env.example client/.env
```
In `server/.env` set `DB_USER=dialer` and `DB_PASSWORD=dialer_dev_pw` (development secrets have safe dev defaults; production requires real ones).

### 4–5. Install dependencies (frontend and backend)
```bash
npm run install:all          # root tools + server + client (lock files included)
```

### 6. Run database migrations
```bash
npm run db:migrate
```

### 7. Seed development data
```bash
npm run db:seed:demo         # core reference data + demo users, leads, campaigns, 14 days of calls
```
(`npm run db:reset` rebuilds the development database from scratch. Alternatively load `database/schema.sql` then `database/seed.sql`.)

### 8–9. Start the backend and frontend
```bash
npm run dev                  # API on http://localhost:4000, web app on http://localhost:5173
```
(or separately: `npm --prefix server run dev` and `npm --prefix client run dev`). API docs: http://localhost:4000/api/docs

### 10. Log in with demo accounts (development only) — password `Demo@12345`

| Role | Email |
|---|---|
| Super Admin | superadmin@demo.local |
| Admin | admin@demo.local |
| Team Leader | leader1@demo.local (Team Alpha), leader2@demo.local (Team Beta) |
| Sales Agent | agent1@demo.local … agent6@demo.local |

### 11. Test mock calls
* **Dialer → Manual dialer**: dial any valid Indian number. Outcomes are deterministic by the last four digits: `…0000` busy, `…1111` no answer, `…2222` failed, anything else is answered after ~3 s. End the call and submit the disposition.
* **Simulate incoming call** (Dialer page, or Live Monitoring for supervisors): accept or let it ring out to create a missed call.
* **Preview / Power dialer**: start a session in an active campaign (e.g. *MSME Business Loans* as agent1).
* Try calling a lead marked *DNC* to see compliance blocking.

### 12–16. Vonage, extensions, webhooks, live calls, production
Follow `docs/VONAGE_SETUP.md` (credentials, connection test, extension mapping, webhooks, live call test) and `docs/DEPLOYMENT.md` (production mode, HTTPS, process manager, Docker).

### Optional: Docker Compose
```bash
cp server/.env.example server/.env
docker compose up --build    # http://localhost:8080 (MySQL, API, web)
```

## Tests
```bash
npm test                     # server (Vitest + Supertest against the MySQL test DB) and client (Vitest + Testing Library)
```
The server suite rebuilds `business_dialer_test` from migrations and seeders before running. Results: `docs/TEST_REPORT.md`.

## Project structure
```
business-dialer/
  client/      React app (pages, components, contexts, services)
  server/      Express API (routes, controllers, services, models, migrations, seeders, integrations/vonage, jobs, sockets, tests)
  database/    schema.sql, seed.sql (generated from the migration and seeders)
  docs/        API_DOCUMENTATION, ARCHITECTURE, DATABASE_DESIGN (+ DATABASE_TABLES, erd.mmd), VONAGE_SETUP, FEATURE_MATRIX, SECURITY, DEPLOYMENT, TEST_REPORT
  scripts/     generate-db-docs.js
  docker-compose.yml  package.json  .gitignore
```

## Useful scripts
| Command | Purpose |
|---|---|
| `npm run dev` | API + web with reload |
| `npm run build` / `npm start` | Production build / start (API serves `client/dist` when `NODE_ENV=production`) |
| `npm run db:migrate` · `db:seed` · `db:seed:demo` · `db:reset` | Database lifecycle |
| `npm run create-admin -- --email … --name "…"` | First Super Admin for production |
| `npm run docs:schema` | Regenerate the table reference and ER diagram |
| `npm test` | All tests |

## Troubleshooting
* **`caching_sha2_password … RSA public key`** — MySQL 8 without TLS: the server enables key retrieval automatically for `localhost`/`127.0.0.1`. For remote databases use `DB_SSL=true` (or set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` on a trusted private network).
* **`ER_ACCESS_DENIED` / `Unknown database`** — check `DB_*` in `server/.env` and step 2.
* **Port in use** — change `PORT` (server) or `client/vite.config.js` port.
* **Blank page after login in production** — set `CLIENT_URL`/`CORS_ORIGINS` to the exact HTTPS origin and `COOKIE_SECURE=true` only when served over HTTPS.

## Compliance note
The DNC list, contact-permission history, calling hours, retry caps and recording disclosure are tools, not a guarantee of compliance. Verify Indian telemarketing, data-protection, call-recording and financial-services requirements with qualified advisers before production use (see `docs/SECURITY.md`).
# Pitchline-Dialer-web-App
