'use strict';
/**
 * Vonage Business Communications — Telephony API v3
 * Reference: https://developer.vonage.com/en/api/vonage-business-cloud/telephony
 * Base: https://api.vonage.com/t/vbc.prod/telephony/v3
 *
 * Documented operations used here:
 *   GET    /cc/accounts/{account_id}/calls                       list active calls (extension, page_size, order, start_time, end_time)
 *   POST   /cc/accounts/{account_id}/calls                       create call: { from:{destination,type}, to:{destination,type}, type }
 *   GET    /cc/accounts/{account_id}/calls/{call_id}             active call details
 *   PUT    /cc/accounts/{account_id}/calls/{call_id}             update call: { from?, to?, state? (active|parked) }
 *   DELETE /cc/accounts/{account_id}/calls/{call_id}             delete (end) a call
 *   GET    /cc/accounts/{account_id}/calls/{call_id}/legs        list legs
 *   PUT    /cc/accounts/{account_id}/calls/{call_id}/legs/{leg}  modify leg (documented example state: "held")
 *   GET    /registration/accounts/{account_id}/devices           device registrations
 * Documented leg/call statuses: busy, failed, unanswered, ringing, on-call. Directions: inbound, outbound.
 * The API does NOT document webhooks; active-call state is obtained by polling (see callSync.js).
 */
const config = require('../../config');
const { request, embeddedList } = require('./httpClient');

const BASE = () => config.vonage.apiEndpoints?.telephony || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/telephony/v3';
const acct = () => encodeURIComponent(config.vonage.accountId);
const api = 'telephony';

const listActiveCalls = ({ extension, pageSize = 100, order = 'desc' } = {}) =>
  request({ api, path: `${BASE()}/cc/accounts/${acct()}/calls`, query: { extension, page_size: pageSize, order } });

const getCall = (callId) => request({ api, path: `${BASE()}/cc/accounts/${acct()}/calls/${encodeURIComponent(callId)}` });

/**
 * Click-to-dial: Vonage first rings the agent's extension/device, then connects the PSTN destination.
 * NOT retried automatically (non-idempotent) — see httpClient.
 */
const createClickToDialCall = ({ fromExtension, toNumber }) => request({
  api, method: 'POST', path: `${BASE()}/cc/accounts/${acct()}/calls`, idempotent: false,
  body: { from: { destination: String(fromExtension), type: 'extension' }, to: { destination: String(toNumber), type: 'pstn' }, type: 'click2dial' },
});

const updateCall = (callId, body) => request({ api, method: 'PUT', path: `${BASE()}/cc/accounts/${acct()}/calls/${encodeURIComponent(callId)}`, body, idempotent: false });
const deleteCall = (callId) => request({ api, method: 'DELETE', path: `${BASE()}/cc/accounts/${acct()}/calls/${encodeURIComponent(callId)}`, idempotent: true });
const listLegs = (callId) => request({ api, path: `${BASE()}/cc/accounts/${acct()}/calls/${encodeURIComponent(callId)}/legs` });
const updateLeg = (callId, legId, body) => request({ api, method: 'PUT', path: `${BASE()}/cc/accounts/${acct()}/calls/${encodeURIComponent(callId)}/legs/${encodeURIComponent(legId)}`, body, idempotent: false });
const listDevices = ({ pageSize = 100 } = {}) => request({ api, path: `${BASE()}/registration/accounts/${acct()}/devices`, query: { page_size: pageSize } });

/** Lightweight connectivity check used by the API connection test page. */
const healthCheck = async () => { await listActiveCalls({ pageSize: 1 }); return { ok: true }; };

const STATUS_MAP = { ringing: 'ringing', 'on-call': 'connected', busy: 'busy', failed: 'failed', unanswered: 'unanswered' };

/**
 * Normalise an active-call payload into { id, direction, status, legs:[{id, status, held, extension, number}] }.
 * The documentation lists the field names (status, direction, call_state, legs) but not every nested shape,
 * so the mapper is defensive and keeps the raw object for audit (call_events.payload).
 * VERIFY against a real response from your account before relying on it in production (docs/VONAGE_SETUP.md).
 */
function normalizeCall(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const legsRaw = Array.isArray(raw.legs) ? raw.legs : Array.isArray(raw._embedded && raw._embedded.legs) ? raw._embedded.legs : [];
  const endpoint = (e) => (e && typeof e === 'object' ? String(e.destination || e.number || e.extension || '') : e ? String(e) : '');
  const legs = legsRaw.map((l) => ({
    id: l.id || l.leg_id || null,
    status: STATUS_MAP[String(l.status || '').toLowerCase()] || null,
    held: String(l.state || '').toLowerCase() === 'held',
    from: endpoint(l.from),
    to: endpoint(l.to),
    extension: String(l.extension || (l.from && l.from.type === 'extension' ? endpoint(l.from) : '') || (l.to && l.to.type === 'extension' ? endpoint(l.to) : '') || ''),
    number: endpoint(l.to) || endpoint(l.from),
    raw: l,
  }));
  const legStatuses = legs.map((l) => l.status).filter(Boolean);
  let status = STATUS_MAP[String(raw.status || '').toLowerCase()] || null;
  if (!status) status = legStatuses.includes('connected') ? 'connected' : legStatuses.includes('ringing') ? 'ringing' : legStatuses[0] || 'ringing';
  if (status === 'connected' && legs.some((l) => l.held)) status = 'on_hold';
  return {
    id: raw.id || raw.call_id || null,
    direction: String(raw.direction || '').toLowerCase() === 'inbound' ? 'inbound' : 'outbound',
    status,
    callState: raw.call_state || null,
    from: endpoint(raw.from), to: endpoint(raw.to),
    legs,
  };
}

function extractCalls(payload) { return embeddedList(payload, ['calls', 'data', 'items']).map(normalizeCall).filter(Boolean); }

module.exports = {
  listActiveCalls, getCall, createClickToDialCall, updateCall, deleteCall, listLegs, updateLeg, listDevices, healthCheck, normalizeCall, extractCalls, BASE,
};
