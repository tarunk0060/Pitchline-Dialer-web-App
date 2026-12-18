# Connecting your Vonage Business Communications APIs

This guide connects Business Dialer to the six Vonage Business Communications (VBC) APIs you already have: **CallRecording v1, CallRecordingIndia v1, Provisioning v1, Reports v1, Telephony v3, VonageIntegrationSuite v1**. It does not use Vonage Communications (Voice) APIs or Vonage Contact Center APIs.

> Until credentials are configured the app runs in **mock mode** (`TELEPHONY_MODE=mock`), which simulates calls with clearly-labelled demo data. Live mode never falls back to mock.

Official references used:

* Overview — https://developer.vonage.com/en/vonage-business-cloud/overview
* Access tokens — https://developer.vonage.com/vonage-business-cloud/getting-started/create-an-access-token
* Integration user — https://developer.vonage.com/vonage-business-cloud/getting-started/create-a-vbc-integration-user
* Subscribe to APIs — https://developer.vonage.com/vonage-business-cloud/getting-started/subscribe-to-apis
* Telephony v3 — https://developer.vonage.com/en/api/vonage-business-cloud/telephony
* Call Recording — https://developer.vonage.com/api/vonage-business-cloud/call-recording
* Call Recording CSP (India) — https://developer.vonage.com/en/api/vonage-business-cloud/call-recording-india
* Provisioning — https://developer.vonage.com/api/vonage-business-cloud/provisioning
* Reports — https://developer.vonage.com/api/vonage-business-cloud/reports
* Vonage Integration Platform — https://developer.vonage.com/api/vonage-business-cloud/vonage-integration-platform
* Open ContactPad — https://developer.vonage.com/en/vonage-business-cloud/open-contactpad/introduction and …/sdk-reference

## 1. How the integration works

| Need | API used | How |
|---|---|---|
| OAuth token | Vonage API Platform | `POST https://api.vonage.com/token` (password grant, then single-use refresh tokens). Tokens are cached in memory and stored **encrypted** in `integration_tokens`; refreshed automatically before expiry (24 h access / 7 day refresh) |
| Place a call for an agent | Telephony v3 | `POST /t/vbc.prod/telephony/v3/cc/accounts/{account_id}/calls` with `{from:{type:"extension",destination:<agent ext>}, to:{type:"pstn",destination:<E.164>}, type:"click2dial"}` — Vonage rings the agent's device first, then the customer |
| End / reject a call | Telephony v3 | `DELETE …/calls/{call_id}` |
| Live call states & incoming calls | Telephony v3 | Poll `GET …/cc/accounts/{account_id}/calls` every `VONAGE_CALL_POLL_INTERVAL_MS` (the Telephony API documents no webhooks) |
| Call events (integration user) | VonageIntegrationSuite | Webhook `POST /t/vbc.prod/vis/v1/self/webhooks` with `events:["CALL"]`, HMAC_SHA256 signing |
| Call history | Reports v1 | `GET /t/vbc.prod/reports/accounts/{account_id}/call-logs` every 15 min (1 h overlap, idempotent upserts) |
| Recordings | CallRecordingIndia **or** CallRecording | List `…/accounts/{account_id}/company_call_recordings`; audio via `GET /t/vbc.prod/call_recording_india/api/audio/recording/{id}` (India) or the recording's `download_url` (global), always streamed through the backend |
| Extensions & users | Provisioning v1 | `GET /t/vbc.prod/provisioning/api/accounts/{account_id}/extensions` (read-only) |
| Device registration | Telephony v3 | `GET …/registration/accounts/{account_id}/devices` |
| Connectivity test | all six | One lightweight GET per API from **Settings → Vonage integration → Test all APIs** |

## 2. Prerequisites in Vonage

1. **Create a dedicated VBC integration user** (follow “Create a VBC Integration User”). Give it the account-level role your Vonage administrator recommends for placing and controlling calls on other users' extensions and for reading company recordings and reports. Do **not** use your `*.api` developer-portal login — the token page explicitly says those credentials must not be used for token requests.
2. **Create an application** on the Vonage API developer portal and note its **Consumer Key** and **Consumer Secret**.
3. **Subscribe the application to the API suites** (follow “Subscribe to APIs”): Telephony, CallRecording, Provisioning, Reports, VonageIntegrationSuite. (The India recording API is covered by the CallRecording suite per its reference page.)
4. Find your **account ID** (the VBC account number used in `/accounts/{account_id}` paths).
5. Confirm with Vonage whether your account's recordings are served by the **India (CSP)** or the **general** recording API.

## 3. Configure the server

Edit `server/.env` (never commit it):

```ini
TELEPHONY_MODE=live
VONAGE_CLIENT_ID=<Consumer Key>
VONAGE_CLIENT_SECRET=<Consumer Secret>
VONAGE_USERNAME=<integration user login>     # "@vbc.prod" is appended automatically
VONAGE_PASSWORD=<integration user password>
VONAGE_ACCOUNT_ID=<account id>
VONAGE_RECORDING_API=india                    # or: global
# keep the defaults unless Vonage tells you otherwise
VONAGE_TOKEN_URL=https://api.vonage.com/token
VONAGE_API_BASE_URL=https://api.auth.prod.vonagenetworks.net
VONAGE_CALL_RECORDING_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording/v1
VONAGE_CALL_RECORDING_INDIA_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording_india/v1
VONAGE_PROVISIONING_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/provisioning/v1
VONAGE_REPORTS_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/reports/v1
VONAGE_TELEPHONY_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/telephony/v3
VONAGE_VIS_URL=https://api.auth.prod.vonagenetworks.net/t/vbc.prod/vis/v1
```

Also set strong `JWT_SECRET`, `REFRESH_TOKEN_SECRET` and `APP_ENCRYPTION_KEY` (the encryption key protects the stored Vonage tokens). Restart the server.

## 4. Test the connection

Sign in as Super Admin → **Settings → Vonage integration → Test all APIs**. Each API shows ✓ or a sanitised error:

| Result | Meaning | Fix |
|---|---|---|
| `not_configured` | A variable is missing | Fill the listed variables |
| `invalid_credentials` (auth) | Token request rejected | Check consumer key/secret, integration user, password |
| `missing_permission` (403) | App not subscribed to that API suite or user role too low | Subscribe the suite / adjust role |
| `not_found` (404) | Wrong account ID or API not provisioned | Check `VONAGE_ACCOUNT_ID`, recording API choice |
| `timeout` / `connection_failed` | Network or firewall | Allow outbound HTTPS to `api.vonage.com` |

The India and general recording checks are both run; only the one matching your account needs to pass.

## 5. Map employee extensions

1. **Employees → Vonage extensions → Retrieve from Vonage** previews extensions from the Provisioning API (nothing is saved).
2. Click **Import into directory** and confirm. Only the local directory is updated — nothing is created or changed at Vonage.
3. Edit each employee and choose their **Vonage extension**. Agents without an extension cannot place live calls (`NO_EXTENSION`).

## 6. Webhooks (optional, recommended)

1. Expose the backend over **HTTPS** and set `PUBLIC_WEBHOOK_URL=https://your-host`.
2. Set `WEBHOOK_PATH_SECRET` to a long random string and `VONAGE_VIS_WEBHOOK_SIGNING_KEY` to another.
3. **Settings → Vonage integration → Register VIS webhook** (asks for confirmation) creates the `CALL` subscription at `{PUBLIC_WEBHOOK_URL}/api/webhooks/vonage/vis/{WEBHOOK_PATH_SECRET}`. Subscriptions are renewed automatically before `expireAt`.
4. The VIS documentation names HMAC_SHA256 but not the signature **header**. Leave `VONAGE_VIS_SIGNATURE_HEADER` empty (the server compares every header in constant time) or set it once Vonage confirms the name. Deliveries are stored in `webhook_events` (idempotent) — check **Settings → Vonage integration** for their status.
5. VIS webhooks cover the authenticated integration user's calls. Per-agent states come from Telephony polling.

## 7. Test live calls

1. Make sure the agent's Vonage device/app is registered and signed in.
2. As that agent, dial a test number you own from **Dialer → Manual dialer**. Vonage rings the agent's device first; answering connects the customer.
3. Watch the state change Initiating → Ringing → Connected → Completed (from polling). End the call from the app or the device.
4. Submit the disposition, then check **Call history**. After the next Reports sync (or **Sync call history** in Settings) the record gains its `provider_report_id` without duplicating.
5. After the recording sync, the call shows a recording that plays from **Call recordings**.
6. Place an inbound call to the agent's DID: the incoming popup appears within one poll interval; answer on the device.

## 8. Things to verify on your account (documented gaps)

These are not guessed in code; they are handled defensively and logged. Verify them once with real traffic:

* **Create-call response shape.** The app reads `id` / `call_id`. If Vonage returns no id, the poller links the call by extension + number within 3 minutes.
* **Active-call payload.** The mapper (`telephony.normalizeCall`) reads `id`, `direction`, `status`, `legs[].status/state/from/to`. Statuses documented: `ringing`, `on-call`, `busy`, `failed`, `unanswered`. Capture one real response (enable `DB_LOGGING` or inspect `call_events.payload`) and adjust the mapper if fields differ.
* **Reports ↔ Telephony IDs.** If the Reports `id` differs from the Telephony call id, records are matched by extension + number + start time (±120 s).
* **Recording association.** Recordings carry `call_id`; matching falls back to extension + number + start time.
* **Transfer.** Off by default. Test `PUT /calls/{id}` with `to` on a test call before enabling `VONAGE_ENABLE_CALL_UPDATE_TRANSFER=true`.

## 9. Open ContactPad (optional)

Set `VITE_VONAGE_CONTACTPAD_ENABLED=true` in `client/.env` and rebuild. The Dialer page then embeds the ContactPad (`https://apps.gunify.vonage.com/cti/common/vonage.dialer.sdk.js`, `data-provider='uc'`) inside a `vonage-dialer-container`. Agents sign in with their VBC account. `CALL_START`, `CALL_ANSWER` and `CALL_END` events are forwarded to `POST /api/calls/contactpad-events` so calls made in ContactPad appear in the call history. ContactPad controls the agent's Vonage devices; it is not a browser softphone. Your Content-Security-Policy / reverse proxy must allow that script origin if you enable it.

## 10. Switching to production

See `DEPLOYMENT.md`. In short: `NODE_ENV=production`, `TELEPHONY_MODE=live`, strong secrets, HTTPS, `COOKIE_SECURE=true`, `TRUST_PROXY=true` behind a proxy, `ALLOW_DEMO_SEED=false`, `npm run db:migrate && npm run db:seed && npm run create-admin`. Never load `database/seed.sql` (demo data) into production. Live mode refuses to dial any lead flagged as demo data.
