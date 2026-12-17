# Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>Vite · Tailwind · Recharts]
    CP[Optional Vonage<br/>Open ContactPad]
  end
  subgraph Server[Node.js / Express]
    R[Route table<br/>auth + RBAC + Zod] --> S[Services]
    S --> M[(Sequelize models)]
    S --> TP{Telephony provider}
    TP -->|TELEPHONY_MODE=mock| MOCK[Mock provider<br/>simulated events]
    TP -->|TELEPHONY_MODE=live| VP[Vonage provider]
    VP --> VL[Vonage integration layer<br/>auth · telephony · recordings · india · provisioning · reports · VIS]
    J[node-cron jobs<br/>reminders · polling · sync · retention] --> S
    WS[Socket.IO] 
    S --> WS
    WH[Webhook receiver] --> S
  end
  DB[(MySQL 8)]
  V[(Vonage Business<br/>Communications APIs)]
  UI <-->|REST /api + JWT| R
  UI <-->|events| WS
  CP -->|CALL_* events| R
  M --> DB
  VL <-->|HTTPS + OAuth| V
  V -->|VIS CALL webhooks| WH
```

## Repository layout

```
business-dialer/
  client/                 React app (Vite)
    src/components/       ui.jsx (design system: tables, modals, toasts, forms), call.jsx (dialer, controls,
                          incoming popup, disposition, audio player, ContactPad), Charts.jsx, forms.jsx, CampaignForm.jsx
    src/context/          AuthContext (in-memory access token), CallContext (global call state via Socket.IO), ThemeContext
    src/layouts/          AppLayout (sidebar, header, notification centre, floating dialer)
    src/pages/            one page per navigation item + auth pages
    src/services/         axios instance (refresh single-flight), socket client
  server/
    src/config/           env config, Sequelize CLI config
    src/constants/        roles, permission matrix, call state machine, default stages/dispositions/settings
    src/models/           44 models in 5 domain files + associations
    src/migrations/       v1 baseline migration (built from the models)
    src/seeders/          core reference data (production-safe) + development demo data
    src/routes/           registry.js (route table → Express + OpenAPI), index.js (module mounting)
    src/controllers/      one module per domain (auth, employees, leads, campaigns, calls, workspace, consultations, settings)
    src/services/         business logic (auth, leads, campaigns, calls, compliance, reports, recordings, follow-ups, …)
    src/integrations/vonage/      one service per documented API + webhooks + sync + capability matrix
    src/integrations/telephony/   provider selection, mock provider, Vonage provider
    src/sockets/ src/jobs/ src/middleware/ src/validators/ src/utils/
    tests/                Vitest + Supertest suites (real MySQL)
  database/               schema.sql, seed.sql (generated)
  docs/                   this documentation
```

## Request pipeline

Every endpoint is a row in a route table: `{ method, path, perms | any, body/query/params (Zod), handler }`. `registry.buildRouter` turns it into `authenticate → authorize → validate → handler`; `registry.openApi` turns the same rows into the OpenAPI document. Responses use one envelope; a central error handler maps Zod, Sequelize, Multer and Vonage errors to sanitised messages.

**Data scoping.** Beyond route permissions, services restrict rows with `scopeWhere(user, resource)` — `view_all`, `view_team` (members of teams the user leads) or `view_own`. Phone numbers are masked server-side for users without `phone.unmask`; calls can still be placed because the server resolves numbers from lead/contact/call IDs.

## Call lifecycle

```mermaid
stateDiagram-v2
  [*] --> initiating: POST /calls/dial (row lock + idempotency key)
  initiating --> ringing
  initiating --> connected
  ringing --> connected
  connected --> on_hold
  on_hold --> connected
  initiating --> ending
  ringing --> ending
  connected --> ending: hangup requested
  on_hold --> ending
  ending --> completed
  initiating --> busy
  ringing --> busy
  ringing --> unanswered
  initiating --> failed
  connected --> completed
  completed --> [*]
  busy --> [*]
  unanswered --> [*]
  failed --> [*]
```

* `callService.initiateOutbound` validates the number, runs **compliance checks** (DNC, revoked permission, campaign status/dates/hours/days, retry limit/interval, per-number daily cap, demo-data block in live mode), serialises per agent with a `SELECT … FOR UPDATE` on the user row, refuses a second active call, creates the record, then calls the provider **once**.
* Provider events (mock timers, Telephony polling, VIS webhooks, ContactPad events, Reports reconciliation) all enter `applyProviderEvent → transition()`. `transition` locks the call row, validates the state machine, writes an idempotent `call_events` row (unique `idempotency_key`; replays are ignored; late events are recorded as `ignored_transition` and never regress state), computes ring/talk/total durations from event times, and runs side effects: agent availability (On Call → After Call Work), missed-call notifications, campaign retry scheduling, demo recordings in mock mode, Socket.IO updates.
* `submitDisposition` (one transaction) stores the outcome, auto-fills call/customer/employee/duration, applies the lead stage, notes, follow-up, DNC and campaign-lead outcome (`completed` / `retry` with interval / `exhausted` / `do_not_call`), then frees the agent.

## Campaign queue

`nextLead` selects up to 10 eligible candidates (pending, retry time reached, attempts below limit, not DNC, permission not revoked, under the per-number daily cap, assigned to the agent or unassigned) and reserves one with an atomic conditional `UPDATE … WHERE locked_by_user_id IS NULL OR stale` (compare-and-set). Two agents can never hold the same lead; a stale-lock job releases abandoned reservations (never while a call or disposition is pending). Power mode loads the next lead after a disposition; auto-dial additionally requires the campaign flag **and** the admin-level `calling.auto_dial_verified` setting. Predictive dialing is not implemented.

## Real-time

Socket.IO authenticates with the access token. Rooms: `user:<id>`; `monitor:all` (users with company-wide scope); `monitor:team:<teamId>` (team leaders). The client keeps one global `CallContext` so the active call survives page navigation; on reconnect it re-fetches `/calls/current`.

## Background jobs (`server/src/jobs`)

| Job | Schedule | Mode |
|---|---|---|
| Follow-up reminders & overdue alerts | every minute | all |
| Release stale campaign-lead locks | every 5 min | all |
| Retention clean-up | 02:30 IST daily | all |
| Active-call polling | `VONAGE_CALL_POLL_INTERVAL_MS` | live |
| Reports sync / recordings sync | `VONAGE_*_SYNC_CRON` | live |
| Device registration | every 10 min | live |
| VIS webhook renewal | every 6 h | live |

Jobs guard against overlapping runs. Run **one** server instance with `JOBS_ENABLED=true`; additional API instances should set `JOBS_ENABLED=false` and use a Socket.IO adapter (e.g. Redis) — see DEPLOYMENT.md.

## Extending later (no core rewrite needed)

| Future feature | Extension point |
|---|---|
| AI transcription / summarisation / coaching / copilot | Consume `call_recordings` (audio via `recordingService.audio`) and `call:update` events; store results in new tables keyed by `call_id`. The CallRecording API already exposes transcription endpoints (`…/transcriptions`) that can be added to `callRecording.js` |
| Automated CRM extraction | Post-disposition hook in `callService.submitDisposition` |
| WhatsApp / SMS / email | New `integrations/<channel>` services + `notify()` channels; `contact_permissions.channel` already supports `sms`, `whatsapp`, `email` |
| Google Calendar | Sync `follow_ups` / `consultations` (`scheduled_at`) via a job |
| Eligibility assessment | Uses `leads` business fields + `funding_schemes`; add a rules table rather than hard-coding scheme rules |
| Document portal | `customer_documents` already stores files and statuses; add a customer-facing route with signed upload tokens |
| Customer mobile app | Reuse the REST API with a separate role and scoped permissions |
| Multi-company | Add `company_id` to tenant-owned tables and to `scopeWhere`; settings are already key/value per group |
| Another telephony provider | Implement the provider interface in `integrations/telephony` (`placeCall`, `hangup`, `hold`, …) and capability rows |
