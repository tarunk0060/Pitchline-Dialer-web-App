# Test report

Date: 2026-12-16 · Environment: Ubuntu 24.04 (Linux x64), Node.js 22.23.5, **MySQL 8.0.46**, Google Chrome (headless) for UI checks.

## Summary

| Area | Result |
|---|---|
| Backend automated tests (Vitest + Supertest, real MySQL 8 test database) | **58 / 58 passed** (7 files; three consecutive full runs green) |
| Frontend component/unit tests (Vitest + Testing Library, jsdom) | **9 / 9 passed** |
| Frontend production build (`vite build`) | ✅ Passed |
| Database migration (down → up) and seeders | ✅ Passed (run before every test suite) |
| `database/schema.sql` + `database/seed.sql` load into an empty MySQL 8 database | ✅ Passed (44 tables + SequelizeMeta, 92 foreign keys, 10 users, 903 demo calls) |
| Production mode smoke test (`NODE_ENV=production`, API serving `client/dist`) | ✅ Passed (SPA deep links, CSP/HSTS headers, refuses weak secrets) |
| UI walkthrough in headless Chrome (agent + admin, ~25 screens) | ✅ Passed — no JavaScript errors (only the expected anonymous `401` from the silent session refresh on the login page) |
| Live Vonage integration | ⚠️ **Not executed** — no Vonage credentials available (see below) |
| Docker Compose | ⚠️ File validated with `docker compose config`; images **not built** (no Docker daemon in the build environment) |
| macOS / Windows | ⚠️ **Not executed** — only Linux was available. The code uses no OS-specific APIs (paths via `path`, scripts via `node`/`npm`, `bcrypt` v6 ships prebuilt binaries) |

Commands: `npm --prefix server test`, `npm --prefix client test`, `npm --prefix client run build`.

## Requested test areas

| Requested | Covered by | Result |
|---|---|---|
| Login and logout | auth.test.js (login, cookies, logout → offline, refresh rotation & reuse detection, lockout, reset password, deactivation) | ✅ |
| Role-based access control | leads.test.js, auth.test.js, settings-misc.test.js, recordings-reports.test.js (403s, row scope own/team/all, role editing) | ✅ |
| Database connection | every suite + `/api/health` | ✅ |
| Database migrations | globalSetup (down to 0 → up) on every run | ✅ |
| Employee creation | auth.test.js (admin-only creation, temp password, super-admin escalation blocked) | ✅ |
| Lead creation and importing | leads.test.js (validation, duplicates, CSV + XLSX preview/mapping/commit, round-robin) | ✅ |
| Lead assignment | leads.test.js (workload, team-scope restriction, notifications, history) | ✅ |
| Mock outbound calls | calls.test.js (event-driven lifecycle, hold/resume, DTMF, hang-up, busy/failed outcomes, duplicate prevention, idempotency key) | ✅ |
| Mock incoming calls | calls.test.js (accept → complete, auto-missed → notification) | ✅ |
| Call dispositions | calls.test.js, campaigns.test.js (follow-up creation, notes, stage change, required-before-next) | ✅ |
| Callback scheduling | recordings-reports.test.js (reminders, overdue alerts to owner + team leader, no duplicates, access control) | ✅ |
| Campaign lead queues | campaigns.test.js (exclusive concurrent reservation, retry interval/limit, skip, pause/stop, calling hours, paused campaign) | ✅ |
| Duplicate event handling | calls.test.js (duplicate & out-of-order provider events), vonage.test.js (webhook replay) | ✅ |
| Recording access permissions | recordings-reports.test.js (own/team/all, audio streaming, download policy, audit) | ✅ |
| Report calculations | recordings-reports.test.js (connection rate recomputed from SQL, agent dashboard counts, all 12 reports, sort, exports, scope) | ✅ |
| Frontend production build | `vite build` | ✅ |

## Backend tests (58)

| # | Test | Result |
|---|---|---|
| 1 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > uses the documented password grant (username@vbc.prod) then reuses and persists the token encrypted | ✅ Passed |
| 2 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > refreshes with the single-use refresh token when the access token expires | ✅ Passed |
| 3 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > never retries creating a call and flags uncertain outcomes; retries safe GETs on 503 | ✅ Passed |
| 4 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > re-authenticates once on 401 and maps 403 to a sanitised missing-permission error | ✅ Passed |
| 5 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > refuses to send the bearer token to untrusted hosts (e.g. a forged download_url) | ✅ Passed |
| 6 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > builds documented Reports and India recording requests and maps responses | ✅ Passed |
| 7 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > maps Telephony v3 statuses and VIS states | ✅ Passed |
| 8 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > verifies VIS webhook HMAC-SHA256 signatures | ✅ Passed |
| 9 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > live-mode capabilities only enable documented controls | ✅ Passed |
| 10 | tests/vonage.test.js > Vonage integration layer (stubbed HTTP) > live provider throws NOT_SUPPORTED for undocumented controls instead of simulating | ✅ Passed |
| 11 | tests/vonage.test.js > VIS webhook endpoint > requires the path secret, stores events idempotently and acknowledges duplicates | ✅ Passed |
| 12 | tests/vonage.test.js > VIS webhook endpoint > API connection test reports missing credentials without calling Vonage in mock mode | ✅ Passed |
| 13 | tests/calls.test.js > mock telephony call lifecycle > reports mock capabilities and recording disclosure | ✅ Passed |
| 14 | tests/calls.test.js > mock telephony call lifecycle > places an outbound call that progresses via provider events, blocks duplicates, and hangs up | ✅ Passed |
| 15 | tests/calls.test.js > mock telephony call lifecycle > submits a disposition that updates the lead, schedules a follow-up and frees the agent | ✅ Passed |
| 16 | tests/calls.test.js > mock telephony call lifecycle > maps busy / failed outcomes deterministically | ✅ Passed |
| 17 | tests/calls.test.js > mock telephony call lifecycle > blocks Do Not Call numbers and invalid numbers | ✅ Passed |
| 18 | tests/calls.test.js > mock telephony call lifecycle > honours the client idempotency key | ✅ Passed |
| 19 | tests/calls.test.js > mock telephony call lifecycle > simulates incoming calls: accept, then missed call notification when not answered | ✅ Passed |
| 20 | tests/calls.test.js > mock telephony call lifecycle > ignores duplicate and out-of-order provider events | ✅ Passed |
| 21 | tests/calls.test.js > mock telephony call lifecycle > other agents cannot control or see someone else's call | ✅ Passed |
| 22 | tests/recordings-reports.test.js > recording access permissions > agents see only their own recordings and never provider URLs | ✅ Passed |
| 23 | tests/recordings-reports.test.js > recording access permissions > streams audio only to authorised users; downloads limited by role policy; playback audited | ✅ Passed |
| 24 | tests/recordings-reports.test.js > recording access permissions > team leaders review team recordings but not other teams | ✅ Passed |
| 25 | tests/recordings-reports.test.js > reports and dashboards are calculated from database records > admin dashboard connection rate = connected outbound / outbound attempts | ✅ Passed |
| 26 | tests/recordings-reports.test.js > reports and dashboards are calculated from database records > agent dashboard counts only the agent's own records | ✅ Passed |
| 27 | tests/recordings-reports.test.js > reports and dashboards are calculated from database records > runs all 12 reports with paging, search, sorting and exports | ✅ Passed |
| 28 | tests/recordings-reports.test.js > follow-ups and reminders > creates follow-ups, sends reminders and overdue alerts once | ✅ Passed |
| 29 | tests/recordings-reports.test.js > consultation module > EMI calculator matches the standard formula | ✅ Passed |
| 30 | tests/recordings-reports.test.js > consultation module > funding schemes require an official https source; nothing is pre-seeded | ✅ Passed |
| 31 | tests/leads.test.js > leads, RBAC and data scoping > agents only see their own leads, with masked phone numbers | ✅ Passed |
| 32 | tests/leads.test.js > leads, RBAC and data scoping > team leaders see only their team; admins see everything unmasked | ✅ Passed |
| 33 | tests/leads.test.js > leads, RBAC and data scoping > enforces permissions server-side | ✅ Passed |
| 34 | tests/leads.test.js > leads, RBAC and data scoping > creates leads with validation and duplicate phone detection | ✅ Passed |
| 35 | tests/leads.test.js > leads, RBAC and data scoping > tracks stage changes with the responsible employee and builds a timeline | ✅ Passed |
| 36 | tests/leads.test.js > leads, RBAC and data scoping > imports CSV with preview, mapping, duplicate and invalid detection, and round-robin assignment | ✅ Passed |
| 37 | tests/leads.test.js > leads, RBAC and data scoping > previews Excel (.xlsx) imports with the same column mapping | ✅ Passed |
| 38 | tests/leads.test.js > leads, RBAC and data scoping > distributes by workload and audits assignment; exports CSV for admins | ✅ Passed |
| 39 | tests/leads.test.js > leads, RBAC and data scoping > archives leads and removes them from campaign queues | ✅ Passed |
| 40 | tests/campaigns.test.js > campaigns, queues and power/preview dialing > only campaign agents can start sessions; leads are reserved exclusively | ✅ Passed |
| 41 | tests/campaigns.test.js > campaigns, queues and power/preview dialing > dials the reserved lead, requires a disposition before the next lead, then schedules a retry | ✅ Passed |
| 42 | tests/campaigns.test.js > campaigns, queues and power/preview dialing > skips leads, enforces retry limits and stops sessions | ✅ Passed |
| 43 | tests/campaigns.test.js > campaigns, queues and power/preview dialing > blocks campaign calls outside permitted hours and when the campaign is paused | ✅ Passed |
| 44 | tests/auth.test.js > authentication > logs in, returns profile with permissions and sets an httpOnly refresh cookie | ✅ Passed |
| 45 | tests/auth.test.js > authentication > rejects wrong password with a generic message and tracks failed attempts | ✅ Passed |
| 46 | tests/auth.test.js > authentication > locks the account after repeated failures | ✅ Passed |
| 47 | tests/auth.test.js > authentication > refresh requires the CSRF header and rotates the refresh token; reuse ends the session | ✅ Passed |
| 48 | tests/auth.test.js > authentication > protects routes and logs out (agent goes offline) | ✅ Passed |
| 49 | tests/auth.test.js > authentication > forgot/reset password workflow enforces policy and single use | ✅ Passed |
| 50 | tests/auth.test.js > authentication > deactivated employees cannot sign in and existing tokens stop working | ✅ Passed |
| 51 | tests/auth.test.js > authentication > there is no public registration endpoint; only admins create employees | ✅ Passed |
| 52 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > settings groups are permission-gated and validated | ✅ Passed |
| 53 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > DNC propagates to leads and campaign queues and can be removed with history | ✅ Passed |
| 54 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > custom stages and dispositions can be created and deactivated | ✅ Passed |
| 55 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > role permissions can be edited by super admin only and take effect | ✅ Passed |
| 56 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > serves a complete OpenAPI document | ✅ Passed |
| 57 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > utilities: phone normalisation, masking, log redaction and formula-safe CSV | ✅ Passed |
| 58 | tests/settings-misc.test.js > settings, compliance helpers and platform utilities > health check and 404 handling | ✅ Passed |

## Frontend tests (9)

| # | Test | Result |
|---|---|---|
| 1 | tests/components.test.jsx > UI components > DataTable renders rows, sorts and paginates | ✅ Passed |
| 2 | tests/components.test.jsx > UI components > DataTable shows an empty state | ✅ Passed |
| 3 | tests/components.test.jsx > UI components > StatusBadge and call state labels | ✅ Passed |
| 4 | tests/components.test.jsx > UI components > Keypad emits digits including * and # | ✅ Passed |
| 5 | tests/components.test.jsx > UI components > confirm dialog resolves with the user choice | ✅ Passed |
| 6 | tests/components.test.jsx > UI components > Pagination hides controls for a single page | ✅ Passed |
| 7 | tests/components.test.jsx > utilities > EMI calculation matches the reducing-balance formula | ✅ Passed |
| 8 | tests/components.test.jsx > utilities > formats durations and converts IST input to UTC | ✅ Passed |
| 9 | tests/components.test.jsx > utilities > navigation has the 16 required sections | ✅ Passed |

## Not executed / limitations

* **Live Vonage APIs.** Without credentials nothing was sent to Vonage. The integration layer is covered by unit tests with a stubbed `fetch` that check request construction against the documented endpoints (paths, query names, bodies, password/refresh grants, `@vbc.prod` suffix), token caching/encryption, 401 re-auth, 403 mapping, no automatic retry of call creation, safe retries of GETs, refusal to send tokens to other hosts, response mapping (Reports, Telephony statuses, VIS states) and webhook HMAC verification. Real response shapes for active calls, create-call responses and recording ↔ call matching must be verified with your account — see `VONAGE_SETUP.md` §8. **Live integration has not been tested.**
* **Real audio.** Mock recordings are synthetic tones; live playback/download of Vonage MP3s is untested.
* **Docker images**, **macOS/Windows**, **load/performance testing** and **email delivery** (not bundled) were not executed.
* Browser checks were automated screenshots in headless Chrome at 1440×900; mobile layouts were not visually reviewed in depth.

## Issues found during QA and fixed before packaging

| Issue | Fix |
|---|---|
| Raw SQL date parameters were formatted in the server's local time zone (wrong IST day boundaries) | All raw-SQL dates are now passed as explicit UTC strings (`sqlDates`) |
| Sorted `SELECT … FOR UPDATE SKIP LOCKED` locked every candidate, so a second agent got no lead | Replaced with candidate selection + atomic compare-and-set reservation |
| Campaign "ready now" counter ignored the agent filter | Combined filters with `Op.and` |
| Campaign calls required lead-level access instead of campaign membership | Campaign membership now authorises dialling the reserved lead |
| Settings accepted `25:00` as a calling hour | Strict `HH:mm` validation |
| Token persistence ran unawaited (deadlock risk) | Persist awaited inside the single-flight refresh |
| Seeded past follow-ups flooded agents with overdue toasts | Seed marks historic items notified; toasts de-duplicated and capped at 3 |
| Settings page overflowed horizontally; stat labels truncated; dialer stayed open after calls | Layout fixes (`minmax(0,1fr)`), wrapping labels, auto-collapse |
| Dependency advisories (react-router, zod, csv-parse, uuid, semver, unzipper) | Upgraded to react-router-dom 7, Zod 4, csv-parse 7; npm `overrides` for uuid 11, semver 7.8.6, unzipper 0.12.5 |

## Dependency audit (`npm audit --omit=dev`)

* Client: **0 vulnerabilities**.
* Server: **5 moderate** remaining, all from `glob` (≤ 14.0.5) used inside `archiver`/`rimraf`, which `exceljs` uses when *writing* XLSX files. The advisory concerns absolute `ignore` patterns with braces, which the app never passes. A fix requires a breaking `exceljs` downgrade; revisit when `exceljs` updates its dependencies.
