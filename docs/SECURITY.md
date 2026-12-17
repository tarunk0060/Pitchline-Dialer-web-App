# Security and compliance

## Controls implemented

| Area | Control |
|---|---|
| Passwords | bcrypt (cost 12; 4 in tests); policy: ≥ 8 chars (configurable), upper, lower, digit; forced change after admin reset/creation; timing-equalised login for unknown emails |
| Sessions | 15-minute JWT access token held **in memory** in the browser; 7-day rotating refresh token in an **httpOnly, SameSite=Strict** cookie scoped to `/api/auth`, stored server-side as a SHA-256 hash; re-use of a rotated token ends the session; idle timeout (default 8 h); logout/deactivation/password reset revoke sessions |
| Brute force | Per-account failed-attempt tracking with lockout (default 5 attempts / 15 min); rate limiting on auth endpoints (30 / 15 min / IP) and on the API overall |
| CSRF | Cookie-authenticated endpoints (`/auth/refresh`) require `X-Requested-With: XMLHttpRequest` in addition to SameSite=Strict; all other endpoints use bearer tokens (not sent automatically by browsers) |
| Authorisation | 60 permissions in 4 editable roles, enforced on every route server-side; row-level scope (own / team / all) for leads, calls, recordings, follow-ups, reports; Super Admin role cannot be granted or reduced by non-super-admins |
| Input validation | Zod schemas on bodies/queries/params; phone normalisation with libphonenumber; whitelisted sort fields |
| SQL injection | Sequelize parameterised queries; raw SQL uses named replacements only |
| XSS | React escaping (no `dangerouslySetInnerHTML`); Helmet CSP on the API host; formula-injection-safe CSV/XLSX export |
| Headers & CORS | Helmet; CORS restricted to `CORS_ORIGINS`; `x-powered-by` disabled |
| Uploads | Multer with extension **and** MIME allow-lists per purpose, size limit, random file names, files outside the web root, customer documents served only through an authorised, audited route |
| Recordings | Streamed through the backend after access-policy checks; provider URLs/tokens never sent to the browser; the bearer token is only ever sent to the configured Vonage host (prevents SSRF/token leakage via forged `download_url`); playback and download audited; download limited by role policy |
| Secrets | Only in `server/.env`; Vonage tokens encrypted at rest (AES-256-GCM); production start refuses weak/missing secrets |
| Logging | Structured logs with automatic redaction of passwords, tokens, secrets, cookies and bearer headers; Vonage errors are sanitised before logging or returning |
| Webhooks | Unguessable path secret + HMAC-SHA256 verification (constant-time) + idempotent storage |
| Audit | Logins, failures, lockouts, password changes/resets, employee/role/settings changes, assignments, imports, exports, recording playback/download/reviews, DNC changes, Vonage operations |
| Phone masking | Configurable masking for users without `phone.unmask`; agents dial by record ID so they never need full numbers |
| Data export | Lead/call/report exports require explicit permissions and are audited |

## Calling compliance tooling

* Internal **Do Not Call** list (manual, via the “Do Not Call” disposition, or import flag) — enforced before every outbound call and in campaign queues.
* **Contact permission** status per lead plus an append-only `contact_permissions` history (granted/revoked, channel, source, who recorded it).
* **Calling hours and days** per campaign (and optionally for manual calls), **retry limits and intervals**, a **per-number daily attempt cap**, and a **recording disclosure** text shown to agents.
* **Retention policies** for call logs, recording metadata, audit logs, notifications and webhook events.

## Important — legal compliance is your responsibility

These features help you operate responsibly, but **having them does not make this application or your use of it legally compliant**. Before production use in India, obtain qualified legal advice and verify, at minimum:

* Telemarketing rules for commercial communications (for example TRAI's regulations on unsolicited commercial communication, registration/header/DLT obligations, the national customer preference / DND registry, and permitted calling hours) and how they apply to your calls and telephone numbers.
* Personal-data obligations (for example the Digital Personal Data Protection Act, 2023 and rules made under it): notice, consent, purpose limitation, retention, data-principal rights and breach handling.
* Call-recording notice/consent practices and how recordings are stored and shared by Vonage.
* Financial-services rules relevant to how you present loans, subsidies and government schemes (for example any RBI or lender requirements if you act on behalf of regulated entities), and the accuracy of scheme information (the knowledge base requires an official source and verification date for this reason).

The internal DNC list is **not** a substitute for checking any national registry required by law.

## Production hardening checklist

1. Set `NODE_ENV=production`, unique 32+ character `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `APP_ENCRYPTION_KEY`.
2. Serve only over HTTPS; `COOKIE_SECURE=true`; `TRUST_PROXY=true` behind a proxy; restrict `CORS_ORIGINS`.
3. Use a dedicated MySQL user with privileges only on the app database; enable TLS (`DB_SSL=true`) for remote databases; back up regularly.
4. `ALLOW_DEMO_SEED=false`; never load `database/seed.sql`; create the first admin with `npm run create-admin`.
5. Restrict access to `/api/docs` at the proxy if the API documentation should not be public.
6. Review role permissions in **Employees → Roles & permissions**; keep phone masking on.
7. Configure retention values to match your legal advice; apply equivalent retention in Vonage for recording audio.
8. Monitor logs for `vonage request rejected`, `refresh_token_reuse` and lockout events.
