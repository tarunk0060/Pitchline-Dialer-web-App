# Feature and capability matrix

This document has two parts: (1) the **telephony capability matrix** — what each call feature needs from Vonage, whether it is implemented, and what happens when it is not available; (2) the **application feature status** for the rest of the platform.

The same matrix is served live by `GET /api/settings/vonage/status` and shown in **Settings → Vonage integration**, and `GET /api/calls/capabilities` tells the UI which controls to enable.

## 1. Telephony capability matrix (Vonage Business Communications)

Sources: the official Vonage Business Communications API references for Telephony v3, CallRecording, CallRecording CSP (India), Provisioning, Reports, the Vonage Integration Platform (VonageIntegrationSuite), and the Open ContactPad SDK reference (links in `VONAGE_SETUP.md`). Nothing here relies on Vonage Communications (Voice) APIs or Vonage Contact Center APIs.

| Feature | Required Vonage API | Documented endpoint or SDK method | Required permission | Implementation status (live) | Mock mode | Account limitations | Fallback behaviour |
|---|---|---|---|---|---|---|---|
| Outbound click-to-dial | Telephony API v3 | `POST /cc/accounts/{account_id}/calls  {from:{type:"extension"}, to:{type:"pstn"}, type:"click2dial"}` | Telephony API suite; account-level call control for the integration user | Implemented, enabled | Simulated | Vonage rings the agent's extension/device first, then the customer. Audio is on the Vonage device/app, not in the browser. | None. Live mode never falls back to simulation; the error is shown to the agent. |
| End call | Telephony API v3 | `DELETE /cc/accounts/{account_id}/calls/{call_id}` | Telephony API suite | Implemented, enabled | Simulated | — | Agent can hang up on the Vonage device. |
| Reject incoming call | Telephony API v3 | `DELETE /cc/accounts/{account_id}/calls/{call_id}` | Telephony API suite | Implemented, enabled | Simulated | Ends the call resource; behaviour for hunt groups/queues should be verified on your account. | Decline on the Vonage device. |
| Accept incoming call from the browser | VonageIntegrationSuite | `PUT /vis/v1/self/calls/{id}/answer` | VIS suite | Not available — disabled in UI | Simulated | Documented only for the authenticated ("self") user and "supported devices"; not usable per-agent with one integration user. | Answer on the agent's Vonage device or desktop/mobile app. |
| Hold / resume | Telephony API v3 / VIS | `Telephony: PUT .../legs/{leg_id} (only "held" documented, no resume). VIS: PUT/DELETE /calls/{id}/hold ("self" only)` | — | Not available — disabled in UI | Simulated | No documented account-scoped resume operation. | Use hold on the Vonage device. |
| Call transfer | Telephony API v3 | `PUT /cc/accounts/{account_id}/calls/{call_id} {to:{destination,type}}` | Telephony API suite | Implemented, disabled by default (env flag) | Simulated | Field names are documented but transfer semantics are not described. Disabled unless VONAGE_ENABLE_CALL_UPDATE_TRANSFER=true after you verify it. | Transfer on the Vonage device. |
| Mute / unmute | — | `Not documented in the six APIs` | — | Not available — disabled in UI | Simulated | Audio is not in the browser. | Mute on the Vonage device. |
| DTMF keypad during call | — | `Not documented in the six APIs` | — | Not available — disabled in UI | Simulated | — | Use the keypad on the Vonage device. |
| Microphone / speaker selection | — | `Not applicable (no browser audio)` | — | Not available — disabled in UI | Simulated | Open ContactPad is not a softphone; it controls Vonage devices. | Select devices in the Vonage desktop app. |
| Real-time call state | Telephony API v3 + VIS webhooks | `GET /cc/accounts/{account_id}/calls (polling) and VIS POST /webhooks events:["CALL"]` | Telephony + VIS suites | Implemented, enabled | Simulated | Poll interval VONAGE_CALL_POLL_INTERVAL_MS. VIS webhooks cover the integration user's own calls. | Reports API reconciliation corrects final outcomes. |
| Incoming call popup | Telephony API v3 | `GET /cc/accounts/{account_id}/calls (inbound legs on mapped extensions)` | Telephony API suite | Implemented, enabled | Simulated | Appears within one poll interval of the call ringing. | — |
| Call history synchronisation | Reports API v1 | `GET /reports/accounts/{account_id}/call-logs` | Reports API suite | Implemented, enabled | Simulated | Report IDs may differ from Telephony call IDs; matched by ID, then extension + number + start time (±120 s). | App-created call records remain. |
| Call recordings | CallRecording / CallRecordingIndia API v1 | `GET .../company_call_recordings; audio via download_url (global) or GET /audio/recording/{id} (India)` | CallRecording API suite | Implemented, enabled | Simulated | Choose the API with VONAGE_RECORDING_API (india|global). Audio is streamed through the backend. | — |
| Extension directory | Provisioning API v1 | `GET /provisioning/api/accounts/{account_id}/extensions` | Provisioning API suite | Implemented, enabled | Simulated | Read-only: the app never creates or modifies Vonage resources. | Manual extension entry. |
| Vonage device registration status | Telephony API v3 | `GET /registration/accounts/{account_id}/devices` | Telephony API suite | Implemented, enabled | Unavailable | Matched to extensions through handset SIP IDs from the Provisioning API. | Shown as "unknown". |
| Supervisor listen | — | `Not documented in the six APIs` | — | Not available — disabled in UI | Unavailable | Not offered by the documented Business Communications APIs. | Unavailable. |
| Supervisor whisper | — | `Not documented` | — | Not available — disabled in UI | Unavailable | — | Unavailable. |
| Supervisor barge | — | `Not documented` | — | Not available — disabled in UI | Unavailable | — | Unavailable. |
| Embedded Open ContactPad | Open ContactPad SDK | `https://apps.gunify.vonage.com/cti/common/vonage.dialer.sdk.js — VonageDialer.init / placeCall / setOnDialerEvent` | VBC user login inside the dialer | Optional (client env flag) | Unavailable | Optional panel (VITE_VONAGE_CONTACTPAD_ENABLED). Controls the user's Vonage devices; not a browser softphone. | — |

### Why some controls are disabled in live mode

* **Browser audio, mute, DTMF, microphone/speaker selection.** The documented APIs control calls on the agent's Vonage device (desk phone, VBC desktop or mobile app). The Open ContactPad documentation states the dialer *is not itself a softphone*. There is no browser audio path, so these controls are disabled rather than simulated.
* **Hold / resume.** Telephony v3 documents `PUT …/legs/{leg_id}` with an example state `held`, but no documented resume state. VIS documents hold/unhold, but only for the authenticated (“self”) user. Hold is therefore left to the device.
* **Accept from browser.** VIS `PUT /calls/{id}/answer` exists only for the authenticated user and “supported devices”. Agents answer on their Vonage device; the incoming-call popup still appears and updates automatically.
* **Transfer.** Telephony v3 `PUT /calls/{call_id}` accepts `to`/`from` fields, but transfer behaviour is not described. The implementation exists but stays off until `VONAGE_ENABLE_CALL_UPDATE_TRANSFER=true` is set after you verify it on your account.
* **Listen / whisper / barge.** Not present in the six documented APIs; shown as unavailable with an explanation on the Live Monitoring page.

### Behaviour guarantees

* Live mode **never** falls back to simulated telephony. Errors are shown to the agent and logged (sanitised).
* Create-call requests are **never retried automatically**. A timeout is reported as `PROVIDER_UNCERTAIN`; the poller links the call if Vonage did create it.
* Call states change only from provider data (polling, VIS webhooks, ContactPad events, Reports reconciliation). The browser never advances state with timers — the on-screen timer is a display clock derived from the server’s `answered_at`.

## 2. Application feature status

| Area | Feature | Status |
|---|---|---|
| Authentication | Login, logout, JWT access + rotating httpOnly refresh, idle session expiry, failed-login lockout, forgot/reset password, forced password change, admin-only registration | Implemented and tested |
| Authentication | Password-reset email delivery | Not bundled (no paid/third-party service). Reset link is logged in development; in production admins reset passwords from Employees. Email can be added later (see DEPLOYMENT.md) |
| RBAC | 4 roles, 60 permissions, editable role matrix, row-level scope (own/team/all), phone masking | Implemented and tested |
| Dashboards | Agent dashboard (16 stats + lists + weekly chart), admin/team dashboard (18 stats, 9 charts, filters) | Implemented; figures from DB |
| Dialer | Global floating dialer, keypad, country selector (+91 default), contact search, recent calls, redial, click-to-call everywhere, incoming popup, duplicate-call prevention, call workspace (3 columns), draft notes | Implemented |
| Calling modes | Manual, preview, power (next lead after disposition), auto-dial (off by default, requires admin verification) | Implemented; predictive dialing intentionally not implemented |
| Availability | 8 statuses, automatic On Call / After Call Work, status history, durations | Implemented |
| Leads | CRUD, CSV/XLSX import with preview & mapping, duplicate/phone validation, manual/round-robin/workload assignment, tags, notes, archive, export, timeline | Implemented and tested |
| Pipeline | 17 default stages, customisable, Kanban (drag & drop) + table, history | Implemented |
| Dispositions | 17 defaults, sub-dispositions, admin CRUD, campaign-specific sets, undisposed calls, enforced before next lead | Implemented and tested |
| Campaigns | Configuration, statuses, queues, exclusive lead reservation, retry limits/intervals, calling hours/days, sessions (start/pause/resume/stop/skip/next), performance report | Implemented and tested |
| Call history | Filters, sort, pagination, search, CSV/Excel export, event trail, Reports API sync with de-duplication | Implemented (sync logic unit-tested with stubbed responses) |
| Recordings | List/filter, server-streamed playback, speed control, audited download, supervisor reviews & rating, access policy, retention | Implemented; live audio download untested without credentials |
| Follow-ups | Schedule/reschedule/complete/cancel, priority, list + calendar, server reminders, overdue alerts to owner and team leader | Implemented and tested |
| Consultations | Profile, requirements, notes, consultant, appointment, document checklist & uploads, applications, timeline | Implemented |
| Schemes | Admin-maintained knowledge base with official https source + last-verified date; **no schemes pre-loaded**; EMI calculator with stated assumptions | Implemented |
| Monitoring | Real-time board via Socket.IO; listen/whisper/barge shown unavailable | Implemented |
| Reports | 12 reports with date filters, search, sort, pagination, CSV & Excel export, metric definitions | Implemented and tested |
| Notifications | Notification centre, read/unread, real-time, announcements | Implemented |
| Settings | Company, branding & logo, preferences, calling, time zone, campaign, dispositions, stages, scripts, DNC, Vonage, recording access, retention, security, audit logs, API connection test | Implemented |
| Compliance tooling | DNC list, contact permission history, opt-out via disposition, calling hours, retry caps, per-number daily cap, recording disclosure text | Implemented — does **not** by itself make the deployment compliant (see SECURITY.md) |
| Future | AI transcription/summary/coaching, WhatsApp/SMS/email, Google Calendar, document portal, multi-company | Not implemented; extension points described in ARCHITECTURE.md |
