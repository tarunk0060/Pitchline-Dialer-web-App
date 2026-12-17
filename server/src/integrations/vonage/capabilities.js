'use strict';
/**
 * Capability matrix: what each telephony feature uses, and whether it is enabled.
 * Served by GET /api/telephony/capabilities and rendered in docs/FEATURE_MATRIX.md.
 * Live-mode capabilities are only enabled when a documented Vonage endpoint or SDK method exists.
 */
const config = require('../../config');

const MATRIX = [
  { key: 'outbound', feature: 'Outbound click-to-dial', api: 'Telephony API v3', endpoint: 'POST /cc/accounts/{account_id}/calls  {from:{type:"extension"}, to:{type:"pstn"}, type:"click2dial"}', permission: 'Telephony API suite; account-level call control for the integration user', live: true, fallback: 'None. Live mode never falls back to simulation; the error is shown to the agent.', limits: 'Vonage rings the agent\'s extension/device first, then the customer. Audio is on the Vonage device/app, not in the browser.' },
  { key: 'hangup', feature: 'End call', api: 'Telephony API v3', endpoint: 'DELETE /cc/accounts/{account_id}/calls/{call_id}', permission: 'Telephony API suite', live: true, fallback: 'Agent can hang up on the Vonage device.', limits: '' },
  { key: 'reject', feature: 'Reject incoming call', api: 'Telephony API v3', endpoint: 'DELETE /cc/accounts/{account_id}/calls/{call_id}', permission: 'Telephony API suite', live: true, fallback: 'Decline on the Vonage device.', limits: 'Ends the call resource; behaviour for hunt groups/queues should be verified on your account.' },
  { key: 'accept', feature: 'Accept incoming call from the browser', api: 'VonageIntegrationSuite', endpoint: 'PUT /vis/v1/self/calls/{id}/answer', permission: 'VIS suite', live: false, fallback: 'Answer on the agent\'s Vonage device or desktop/mobile app.', limits: 'Documented only for the authenticated ("self") user and "supported devices"; not usable per-agent with one integration user.' },
  { key: 'hold', feature: 'Hold / resume', api: 'Telephony API v3 / VIS', endpoint: 'Telephony: PUT .../legs/{leg_id} (only "held" documented, no resume). VIS: PUT|DELETE /calls/{id}/hold ("self" only)', permission: '—', live: false, fallback: 'Use hold on the Vonage device.', limits: 'No documented account-scoped resume operation.' },
  { key: 'transfer', feature: 'Call transfer', api: 'Telephony API v3', endpoint: 'PUT /cc/accounts/{account_id}/calls/{call_id} {to:{destination,type}}', permission: 'Telephony API suite', live: 'flag', fallback: 'Transfer on the Vonage device.', limits: 'Field names are documented but transfer semantics are not described. Disabled unless VONAGE_ENABLE_CALL_UPDATE_TRANSFER=true after you verify it.' },
  { key: 'mute', feature: 'Mute / unmute', api: '—', endpoint: 'Not documented in the six APIs', permission: '—', live: false, fallback: 'Mute on the Vonage device.', limits: 'Audio is not in the browser.' },
  { key: 'dtmf', feature: 'DTMF keypad during call', api: '—', endpoint: 'Not documented in the six APIs', permission: '—', live: false, fallback: 'Use the keypad on the Vonage device.', limits: '' },
  { key: 'deviceSelection', feature: 'Microphone / speaker selection', api: '—', endpoint: 'Not applicable (no browser audio)', permission: '—', live: false, fallback: 'Select devices in the Vonage desktop app.', limits: 'Open ContactPad is not a softphone; it controls Vonage devices.' },
  { key: 'callState', feature: 'Real-time call state', api: 'Telephony API v3 + VIS webhooks', endpoint: 'GET /cc/accounts/{account_id}/calls (polling) and VIS POST /webhooks events:["CALL"]', permission: 'Telephony + VIS suites', live: true, fallback: 'Reports API reconciliation corrects final outcomes.', limits: 'Poll interval VONAGE_CALL_POLL_INTERVAL_MS. VIS webhooks cover the integration user\'s own calls.' },
  { key: 'incoming', feature: 'Incoming call popup', api: 'Telephony API v3', endpoint: 'GET /cc/accounts/{account_id}/calls (inbound legs on mapped extensions)', permission: 'Telephony API suite', live: true, fallback: '—', limits: 'Appears within one poll interval of the call ringing.' },
  { key: 'history', feature: 'Call history synchronisation', api: 'Reports API v1', endpoint: 'GET /reports/accounts/{account_id}/call-logs', permission: 'Reports API suite', live: true, fallback: 'App-created call records remain.', limits: 'Report IDs may differ from Telephony call IDs; matched by ID, then extension + number + start time (±120 s).' },
  { key: 'recordings', feature: 'Call recordings', api: 'CallRecording / CallRecordingIndia API v1', endpoint: 'GET .../company_call_recordings; audio via download_url (global) or GET /audio/recording/{id} (India)', permission: 'CallRecording API suite', live: true, fallback: '—', limits: 'Choose the API with VONAGE_RECORDING_API (india|global). Audio is streamed through the backend.' },
  { key: 'extensions', feature: 'Extension directory', api: 'Provisioning API v1', endpoint: 'GET /provisioning/api/accounts/{account_id}/extensions', permission: 'Provisioning API suite', live: true, fallback: 'Manual extension entry.', limits: 'Read-only: the app never creates or modifies Vonage resources.' },
  { key: 'deviceStatus', feature: 'Vonage device registration status', api: 'Telephony API v3', endpoint: 'GET /registration/accounts/{account_id}/devices', permission: 'Telephony API suite', live: true, fallback: 'Shown as "unknown".', limits: 'Matched to extensions through handset SIP IDs from the Provisioning API.' },
  { key: 'listen', feature: 'Supervisor listen', api: '—', endpoint: 'Not documented in the six APIs', permission: '—', live: false, fallback: 'Unavailable.', limits: 'Not offered by the documented Business Communications APIs.' },
  { key: 'whisper', feature: 'Supervisor whisper', api: '—', endpoint: 'Not documented', permission: '—', live: false, fallback: 'Unavailable.', limits: '' },
  { key: 'barge', feature: 'Supervisor barge', api: '—', endpoint: 'Not documented', permission: '—', live: false, fallback: 'Unavailable.', limits: '' },
  { key: 'contactPad', feature: 'Embedded Open ContactPad', api: 'Open ContactPad SDK', endpoint: 'https://apps.gunify.vonage.com/cti/common/vonage.dialer.sdk.js — VonageDialer.init / placeCall / setOnDialerEvent', permission: 'VBC user login inside the dialer', live: 'optional', fallback: '—', limits: 'Optional panel (VITE_VONAGE_CONTACTPAD_ENABLED). Controls the user\'s Vonage devices; not a browser softphone.' },
];

function resolve(mode = config.telephonyMode) {
  const enabled = {}; const reasons = {};
  for (const row of MATRIX) {
    if (mode === 'mock') {
      enabled[row.key] = !['listen', 'whisper', 'barge', 'contactPad', 'deviceStatus'].includes(row.key);
      reasons[row.key] = enabled[row.key] ? 'Simulated in mock mode (demo only).' : row.limits || 'Not available.';
    } else {
      let on = row.live === true;
      if (row.live === 'flag' && row.key === 'transfer') on = config.vonage.enableCallUpdateTransfer;
      enabled[row.key] = on;
      reasons[row.key] = on ? row.limits || 'Available.' : `${row.limits || 'Not supported by the documented APIs.'} ${row.fallback ? `Alternative: ${row.fallback}` : ''}`.trim();
    }
  }
  return { mode, enabled, reasons };
}

module.exports = { MATRIX, resolve };
