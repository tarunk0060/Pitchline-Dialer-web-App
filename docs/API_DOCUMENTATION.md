# API documentation

Interactive OpenAPI 3 documentation is served by the backend at **`/api/docs`** (Swagger UI) and **`/api/docs/openapi.json`**. Both are generated from the same route table that wires Express routes and permissions (`server/src/routes/registry.js`), so they cannot drift from the implementation. The endpoint reference at the end of this file is generated the same way.

## Conventions

| Topic | Convention |
|---|---|
| Base path | `/api` |
| Format | JSON (`Content-Type: application/json`); uploads use `multipart/form-data` with a `file` field |
| Success envelope | `{ "success": true, "data": …, "meta": { page, pageSize, total, totalPages } }` (meta only on lists) |
| Error envelope | `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ { field, message } ] } }` |
| Pagination | `?page=1&pageSize=25` (max 200; some endpoints 500) |
| Sorting | `?sort=<whitelisted field>&order=asc|desc` |
| Dates | Stored and returned as UTC ISO‑8601. Date-range filters `from`/`to` (`YYYY-MM-DD`) are interpreted in the display time zone (default Asia/Kolkata) |
| Phone numbers | Normalised to E.164 (India `+91` assumed when no country code). Masked (`+91981XXXX710`) for users without `phone.unmask` when masking is enabled |
| Exports | `format=csv` or `format=xlsx` on export/report endpoints; exports are permission-checked and audited |

## Authentication

1. `POST /api/auth/login { email, password }` → `{ accessToken, user }` and an **httpOnly, SameSite=Strict** refresh cookie (`bd_refresh`, path `/api/auth`).
2. Send `Authorization: Bearer <accessToken>` on every request. Access tokens last 15 minutes (`JWT_ACCESS_TTL`).
3. `POST /api/auth/refresh` with header `X-Requested-With: XMLHttpRequest` rotates the refresh token and returns a new access token. Re-use of a rotated refresh token ends the whole session.
4. `POST /api/auth/logout` revokes the session and sets the agent offline.
5. Socket.IO connects at `/socket.io` with `auth: { token: <accessToken> }`.

Authorisation is enforced on the server for every route (role permissions) and, for data, by row-level scope (`view_own` / `view_team` / `view_all`). The frontend only hides what the server already refuses.

## Common error codes

| HTTP | code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `BAD_REQUEST` | Invalid input (see `details`) |
| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED` | Missing/expired token → refresh |
| 403 | `FORBIDDEN` | Role lacks permission or record is outside your scope |
| 404 | `NOT_FOUND` | Not found (also returned for records outside your scope on some endpoints) |
| 409 | `CONFLICT`, `DUPLICATE`, `DISPOSITION_REQUIRED` | Active call exists, duplicate phone, lead reserved by someone else, disposition pending |
| 422 | `DNC_BLOCKED`, `PERMISSION_REVOKED`, `OUTSIDE_CALLING_HOURS`, `RETRY_LIMIT`, `RETRY_INTERVAL`, `DAILY_NUMBER_LIMIT`, `CAMPAIGN_INACTIVE`, `NO_EXTENSION`, `DEMO_DATA_BLOCKED` | Calling restriction prevented the call |
| 423 | `ACCOUNT_LOCKED` | Too many failed sign-ins |
| 501 | `NOT_SUPPORTED` | Call control not available through the documented Vonage APIs |
| 502/503 | `VONAGE_*`, `PROVIDER_UNCERTAIN` | Vonage error (sanitised). `PROVIDER_UNCERTAIN` = the create-call request may have reached Vonage; it is **not** retried |

## Real-time events (Socket.IO)

| Event | Room | Payload |
|---|---|---|
| `call:update` | `user:<id>`, `monitor:*` | Call summary (status, timestamps, customer, disposition status) |
| `call:incoming` | `user:<id>` | Ringing inbound call |
| `agent:status` | `user:<id>`, `monitor:*` | `{ userId, status, since }` |
| `notification` | `user:<id>` | Notification row |
| `followups:changed`, `leads:imported`, `campaign:queue` | broadcast / monitors | Refresh hints |

## Metric definitions

| Metric | Definition |
|---|---|
| Total calls | All call records (inbound + outbound) started in the period |
| Connected calls | Calls with an answered time |
| Missed calls | Inbound calls that ended without being answered |
| Unanswered calls | Outbound calls ending with status `unanswered` |
| Connection rate | Connected outbound calls ÷ total outbound attempts × 100 |
| Talk time | Σ (end − answered) for calls in the period |
| Average call duration | Total talk time ÷ connected calls |
| Qualified leads | Leads whose current stage is flagged *qualified* and not won/lost |
| Converted customers | Leads currently in a stage flagged *won* |
| Conversion rate | Leads created in the period that are now in a *won* stage ÷ leads created in the period × 100 |
| Daily target progress | Outbound attempts today ÷ employee daily target × 100 |
| Overdue follow-ups | Pending follow-ups whose due time has passed |
| Agent utilisation | (On call + after-call work) ÷ total logged-in status time |

Each report response also returns its own `definitions` object.

## Endpoint reference

### Meta (`/api`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/health` | public | Liveness/readiness (database connectivity) |
| GET | `/api/public/branding` | public | Public branding for the login page |

### Auth (`/api/auth`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| POST | `/api/auth/login` | public | Sign in (sets an httpOnly refresh cookie, returns an access token) |
| POST | `/api/auth/refresh` | public | Rotate the refresh cookie and get a new access token (header X-Requested-With: XMLHttpRequest) |
| POST | `/api/auth/logout` | authenticated | Sign out: revokes the refresh token, ends the session and sets the agent offline |
| GET | `/api/auth/me` | authenticated | Current user profile and permissions |
| POST | `/api/auth/forgot-password` | public | Request a password reset link (always returns the same response) |
| POST | `/api/auth/reset-password` | public | Set a new password using a reset token |
| POST | `/api/auth/change-password` | authenticated | Change own password |
| PUT | `/api/auth/preferences` | authenticated | Save personal UI and calling preferences |

### Employees (`/api/employees`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/employees` | any of: employees.view, employees.manage, monitoring.view | List employees (team leaders see their team) |
| GET | `/api/employees/options` | authenticated | Lightweight list of active employees for pickers (scoped) |
| POST | `/api/employees` | employees.manage | Create an employee (admin-controlled registration; returns a one-time temporary password if none given) |
| GET | `/api/employees/:id` | any of: employees.view, employees.manage | Employee details |
| PUT | `/api/employees/:id` | any of: employees.manage, teams.manage_targets | Update employee (team leaders may only change daily targets of their team) |
| POST | `/api/employees/:id/reset-password` | employees.manage | Reset an employee password (forces change at next login) |
| PUT | `/api/employees/:id/extension` | extensions.manage | Associate (or clear) a Vonage extension for an employee — local mapping only, no change at Vonage |

### Organisation (`/api/org`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/org/teams` | authenticated | List teams |
| POST | `/api/org/teams` | departments.manage | Create team |
| PUT | `/api/org/teams/:id` | any of: departments.manage, teams.manage_targets | Update team (team leaders may update their team target) |
| GET | `/api/org/departments` | authenticated | List departments |
| POST | `/api/org/departments` | departments.manage | Create department |
| PUT | `/api/org/departments/:id` | departments.manage | Update department |
| GET | `/api/org/extensions` | any of: extensions.manage, employees.view | Vonage extensions known locally and their mapping |
| GET | `/api/org/extensions/preview-sync` | extensions.manage | Preview extensions from the Vonage Provisioning API (read-only, nothing saved) |
| POST | `/api/org/extensions/sync` | extensions.manage | Import extensions from Vonage into the local directory (requires explicit confirmation; reads only) |
| POST | `/api/org/extensions/manual` | extensions.manage | Add an extension number manually (local directory only) |
| GET | `/api/org/roles` | any of: employees.manage, roles.manage, employees.view | Roles with their permissions |
| GET | `/api/org/permissions` | roles.manage | All permissions grouped by module |
| PUT | `/api/org/roles/:id/permissions` | roles.manage | Replace the permission set of a role (Super Admin role cannot be reduced) |
| PUT | `/api/org/me/status` | authenticated | Set own application availability status |

### Leads (`/api/leads`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/leads` | any of: leads.view_own, leads.view_team, leads.view_all | List leads (server-side filters, sorting, pagination; scoped by role) |
| GET | `/api/leads/export` | leads.export | Export leads matching the filters (CSV or Excel); audited |
| GET | `/api/leads/meta` | authenticated | Stages, tags, sources and import fields for forms |
| GET | `/api/leads/pipeline` | any of: leads.view_own, leads.view_team, leads.view_all | Kanban data: leads grouped by stage (max 50 per stage) |
| POST | `/api/leads` | leads.create | Create a lead (validates phone, detects duplicates) |
| GET | `/api/leads/check-duplicate` | any of: leads.create, leads.view_all | Check whether a phone number already belongs to a lead |
| POST | `/api/leads/import/preview` | leads.import | Upload CSV/XLSX and preview rows with suggested column mapping |
| POST | `/api/leads/import/commit` | leads.import | Import with mapping; validates phones, skips/updates duplicates, optional distribution |
| POST | `/api/leads/assign` | leads.assign | Assign / reassign leads (manual, round-robin, workload-based) |
| GET | `/api/leads/tags` | authenticated | List tags |
| POST | `/api/leads/tags` | any of: leads.update, leads.create | Create tag |
| GET | `/api/leads/:id` | any of: leads.view_own, leads.view_team, leads.view_all | Lead details |
| PUT | `/api/leads/:id` | leads.update | Update lead information |
| PUT | `/api/leads/:id/stage` | leads.update | Move a lead to another pipeline stage (history recorded) |
| PUT | `/api/leads/:id/archive` | leads.archive | Archive or restore a lead |
| POST | `/api/leads/:id/notes` | any of: leads.update, calls.dispose | Add a note (can be saved during an active call) |
| GET | `/api/leads/:id/timeline` | any of: leads.view_own, leads.view_team, leads.view_all | Complete lead activity history |

### Contacts (`/api/contacts`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/contacts` | any of: contacts.view, contacts.manage | Company contacts directory |
| GET | `/api/contacts/search` | calls.make | Dialer contact search across leads and contacts (numbers masked per permission) |
| POST | `/api/contacts` | contacts.manage | Create contact |
| PUT | `/api/contacts/:id` | contacts.manage | Update contact |
| DELETE | `/api/contacts/:id` | contacts.manage | Delete contact (soft delete) |

### Campaigns (`/api/campaigns`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/campaigns` | campaigns.view | List campaigns (agents see campaigns they are assigned to) |
| POST | `/api/campaigns` | campaigns.manage | Create campaign |
| GET | `/api/campaigns/sessions/current` | campaigns.work | Current dialing session, reserved lead and queue counters |
| POST | `/api/campaigns/sessions/:id/pause` | campaigns.work | Pause session |
| POST | `/api/campaigns/sessions/:id/resume` | campaigns.work | Resume session |
| POST | `/api/campaigns/sessions/:id/stop` | campaigns.work | Stop session (releases the reserved lead) |
| POST | `/api/campaigns/sessions/:id/next` | campaigns.work | Reserve the next eligible lead (or return the currently reserved one) |
| GET | `/api/campaigns/:id` | campaigns.view | Campaign details with agents, script, dispositions and queue stats |
| PUT | `/api/campaigns/:id` | campaigns.manage | Update campaign (status, schedule, retry rules, agents, dispositions…) |
| GET | `/api/campaigns/:id/leads` | campaigns.view | Campaign lead queue |
| POST | `/api/campaigns/:id/leads` | campaigns.manage | Add leads to the campaign, optionally distributing them to campaign agents |
| DELETE | `/api/campaigns/:id/leads/:leadId` | campaigns.manage | Remove a lead from the campaign queue |
| POST | `/api/campaigns/:id/sessions` | campaigns.work | Start (or resume) a dialing session |

### Calls (`/api/calls`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/calls/capabilities` | authenticated | Telephony mode and which call controls are enabled (with reasons) |
| GET | `/api/calls/current` | authenticated | Active call (if any) and undisposed calls for the current user |
| POST | `/api/calls/dial` | calls.make | Start an outbound call (manual number, lead, contact, campaign lead or redial). Duplicate-safe; never auto-retried. |
| GET | `/api/calls` | any of: calls.view_own, calls.view_team, calls.view_all | Call history with filters (date range, employee, campaign, direction, status, disposition, phone) |
| GET | `/api/calls/export` | calls.export | Export call history (CSV/Excel). Audited. |
| GET | `/api/calls/dispositions` | authenticated | Active disposition options (optionally limited to a campaign) |
| POST | `/api/calls/mock/incoming` | calls.mock_incoming | MOCK MODE ONLY: simulate an incoming call to yourself (or, for supervisors, to an agent) |
| POST | `/api/calls/contactpad-events` | calls.make | Record call lifecycle events emitted by the embedded Vonage Open ContactPad (CALL_START/CALL_ANSWER/CALL_END) |
| GET | `/api/calls/:id` | any of: calls.view_own, calls.view_team, calls.view_all | Call details with event trail and recordings |
| POST | `/api/calls/:id/actions/:action` | calls.make | Call control. Only actions enabled in /calls/capabilities are accepted (others return 501). |
| POST | `/api/calls/:id/disposition` | calls.dispose | Submit the call outcome (auto-fills call, customer, employee and duration) |
| POST | `/api/calls/:id/disposition/skip` | calls.dispose | Mark a non-campaign call as not requiring a disposition (e.g. internal call) |
| GET | `/api/calls/stats/undisposed` | calls.dispose | Count of calls awaiting disposition |

### Recordings (`/api/recordings`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/recordings` | any of: recordings.view_own, recordings.view_team, recordings.view_all | List recordings (filters: date, employee, customer search, campaign, reviewed) |
| GET | `/api/recordings/:id` | any of: recordings.view_own, recordings.view_team, recordings.view_all | Recording metadata and reviews (no provider URLs) |
| GET | `/api/recordings/:id/audio` | any of: recordings.view_own, recordings.view_team, recordings.view_all | Stream recording audio through the backend (authorised and audited) |
| POST | `/api/recordings/:id/reviews` | recordings.review | Add supervisor review notes and a quality rating |

### Reports (`/api/reports`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/reports/dashboard/agent` | dashboard.view | Agent dashboard (today, from database records) |
| GET | `/api/reports/dashboard/admin` | any of: dashboard.admin, reports.view_team | Administrator / team dashboard with charts (filters: from, to, userId, departmentId, campaignId) |
| GET | `/api/reports` | any of: reports.view_own, reports.view_team, reports.view_all | Available report types |
| GET | `/api/reports/:type` | any of: reports.view_own, reports.view_team, reports.view_all | Run a report (from, to, userId, campaignId, search, sort, order, page, pageSize, format=csv/xlsx) |

### Follow-ups (`/api/follow-ups`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/follow-ups` | any of: followups.manage_own, followups.view_team, followups.view_all | List follow-ups (view=today/upcoming/overdue/completed/cancelled, from/to for calendar) |
| GET | `/api/follow-ups/counts` | any of: followups.manage_own, followups.view_team, followups.view_all | Counts per view |
| POST | `/api/follow-ups` | followups.manage_own | Schedule a callback / follow-up |
| PUT | `/api/follow-ups/:id` | followups.manage_own | Reschedule, complete or cancel a follow-up |

### Notifications (`/api/notifications`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/notifications` | authenticated | My notifications (unread=true to filter) |
| PUT | `/api/notifications/read-all` | authenticated | Mark all as read |
| PUT | `/api/notifications/:id/read` | authenticated | Mark one as read/unread |
| POST | `/api/notifications/announce` | notifications.announce | Send an internal announcement (optionally to specific roles) |

### Monitoring (`/api/monitoring`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/monitoring/agents` | monitoring.view | Live employee board: availability, current call, today's calls/talk time, campaign, follow-ups, target progress |
| GET | `/api/monitoring/escalations` | any of: escalations.create, escalations.approve | Escalations raised by me or awaiting my approval |
| POST | `/api/monitoring/escalations` | escalations.create | Raise an escalation to my team leader |
| PUT | `/api/monitoring/escalations/:id` | escalations.approve | Approve or reject an escalation |

### Consultations (`/api/consultations`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/consultations` | consultations.view | List consultations (scoped to accessible leads) |
| POST | `/api/consultations` | consultations.manage | Create a consultation for a lead |
| GET | `/api/consultations/:id` | consultations.view | Consultation with documents, applications and customer timeline |
| PUT | `/api/consultations/:id` | consultations.manage | Update consultation (notes, checklist, status…) |
| POST | `/api/consultations/documents/:leadId` | consultations.manage | Add a customer document record, optionally with a PDF/JPG/PNG file (multipart: file + name, document_type, status) |
| PUT | `/api/consultations/documents/item/:id` | consultations.manage | Update a document status/notes |
| GET | `/api/consultations/documents/item/:id/file` | consultations.view | Download an uploaded customer document (authorised, audited) |
| POST | `/api/consultations/applications` | consultations.manage | Track a funding/loan application |
| PUT | `/api/consultations/applications/:id` | consultations.manage | Update an application |

### Funding schemes (`/api/schemes`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/schemes` | schemes.view | Government scheme knowledge base (admin-maintained; each entry links to its official source) |
| POST | `/api/schemes` | schemes.manage | Add scheme (official https source link required) |
| PUT | `/api/schemes/:id` | schemes.manage | Update scheme |
| DELETE | `/api/schemes/:id` | schemes.manage | Delete scheme (soft delete) |
| GET | `/api/schemes/tools/emi` | schemes.view | Loan EMI calculator (assumptions returned with the result) |

### Settings (`/api/settings`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| GET | `/api/settings` | settings.view | All settings groups (secrets are never returned) |
| PUT | `/api/settings/group/:group` | authenticated | Update a settings group (company, branding, timezone, calling, campaign_defaults, notifications, vonage, recording_access, retention, security) |
| POST | `/api/settings/branding/logo` | settings.manage | Upload company logo |
| GET | `/api/settings/dispositions` | settings.view | All disposition types (including inactive) |
| POST | `/api/settings/dispositions` | dispositions.manage | Create disposition |
| PUT | `/api/settings/dispositions/:id` | dispositions.manage | Edit or deactivate disposition |
| GET | `/api/settings/stages` | settings.view | All lead stages |
| POST | `/api/settings/stages` | stages.manage | Create a custom lead stage |
| PUT | `/api/settings/stages/:id` | stages.manage | Rename, recolour, reorder or deactivate a stage |
| GET | `/api/settings/scripts` | authenticated | Call scripts with FAQs and objection handling |
| POST | `/api/settings/scripts` | scripts.manage | Create call script |
| PUT | `/api/settings/scripts/:id` | scripts.manage | Update call script |
| GET | `/api/settings/dnc` | any of: dnc.manage, settings.view | Internal Do Not Call list |
| POST | `/api/settings/dnc` | dnc.manage | Add a number to the DNC list (revokes contact permission and stops campaign attempts) |
| DELETE | `/api/settings/dnc/:id` | dnc.manage | Remove a number from the DNC list (recorded in contact permissions) |
| GET | `/api/settings/audit-logs` | audit.view | Audit log (filters: action, userId, entityType, from, to) |
| GET | `/api/settings/vonage/status` | settings.view | Telephony mode, credential presence (never values), capability matrix and recent sync logs |
| POST | `/api/settings/vonage/test` | settings.vonage | Test connectivity to each of the six Vonage APIs (sanitised errors) |
| POST | `/api/settings/vonage/sync/:what` | settings.vonage | Run a sync now: reports / recordings / devices |
| POST | `/api/settings/vonage/webhook/register` | settings.vonage | Register the VIS CALL webhook for the integration user (explicit confirmation required) |

### Webhooks (`/api/webhooks`)

| Method | Path | Permissions | Description |
|---|---|---|---|
| POST | `/api/webhooks/vonage/vis/:secret` | public | VonageIntegrationSuite CALL event webhook (path secret + HMAC-SHA256) |
