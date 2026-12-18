'use strict';
/**
 * Vonage Business Communications — VonageIntegrationSuite (Vonage Integration Platform) API v1
 * Reference: https://developer.vonage.com/api/vonage-business-cloud/vonage-integration-platform
 * Base: https://api.vonage.com/t/vbc.prod/vis/v1/self      ("self" = the authenticated VBC user)
 *   GET  /                          user info          GET /account          account info
 *   POST /calls {phoneNumber}       place call (as the authenticated user)
 *   GET  /calls, /calls/{id}, /calls/count       DELETE /calls/{id}
 *   PUT  /calls/{id}/answer (supported devices), PUT|DELETE /calls/{id}/hold, POST /calls/{id}/transfer {phoneNumber}
 *   GET  /events, /events/count, /events/{id}
 *   POST /webhooks {url, events:["CALL"], signingAlgo:"HMAC_SHA256", signingKey, metadataPolicy}
 *   GET  /webhooks, /webhooks/{id}   DELETE /webhooks/{id}   PUT /webhooks/{id}/renew
 * Call states: INITIALIZING, RINGING, ACTIVE, HELD, REMOTE_HELD, DETACHED, REJECTED, CANCELLED, ANSWERED, MISSED.
 *
 * IMPORTANT: every VIS call operation acts for the *authenticated* user ("self"). With a single
 * integration user, VIS call control only applies to that user's own calls, so the app uses the
 * account-scoped Telephony API for per-agent click-to-dial and uses VIS for user info, events and webhooks.
 */
const config = require('../../config');
const { request, embeddedList } = require('./httpClient');

const BASE = () => `${config.vonage.apiEndpoints?.vis || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/vis/v1'}/self`;
const api = 'integration_suite';

const getSelf = () => request({ api, path: `${BASE()}/` });
const getAccount = () => request({ api, path: `${BASE()}/account` });
const listCalls = ({ direction, offset = 0, size = 20, order = 'DESC' } = {}) => request({ api, path: `${BASE()}/calls`, query: { direction, offset, size, order } });
const getCall = (id) => request({ api, path: `${BASE()}/calls/${encodeURIComponent(id)}` });
const listEvents = ({ fromDate, toDate, offset = 0, size = 100, order = 'ASC' } = {}) =>
  request({ api, path: `${BASE()}/events`, query: { types: 'CALL', fromDate, toDate, offset, size, order } });
const listWebhooks = () => request({ api, path: `${BASE()}/webhooks` });
const createWebhook = ({ url, signingKey }) => request({
  api, method: 'POST', path: `${BASE()}/webhooks`, idempotent: false,
  body: { url, events: ['CALL'], signingAlgo: signingKey ? 'HMAC_SHA256' : 'NONE', ...(signingKey ? { signingKey } : {}), metadataPolicy: 'NONE' },
});
const renewWebhook = (id) => request({ api, method: 'PUT', path: `${BASE()}/webhooks/${encodeURIComponent(id)}/renew`, idempotent: false });
const deleteWebhook = (id) => request({ api, method: 'DELETE', path: `${BASE()}/webhooks/${encodeURIComponent(id)}`, idempotent: true });

const STATE_MAP = {
  INITIALIZING: 'initiating', RINGING: 'ringing', ACTIVE: 'connected', ANSWERED: 'connected', HELD: 'on_hold', REMOTE_HELD: 'on_hold',
};
/** Map a VIS call/event record (documented fields) to a local status. Terminal states depend on whether it was answered. */
function mapState(rec) {
  const state = String(rec.state || '').toUpperCase();
  if (STATE_MAP[state]) return STATE_MAP[state];
  const answered = Boolean(rec.answerTime);
  if (state === 'DETACHED') return answered ? 'completed' : 'unanswered';
  if (state === 'REJECTED') return String(rec.direction).toUpperCase() === 'OUTBOUND' ? 'busy' : 'unanswered';
  if (state === 'CANCELLED' || state === 'MISSED') return 'unanswered';
  return null;
}

const healthCheck = async () => { await getSelf(); return { ok: true }; };
const extractList = (p) => embeddedList(p, ['calls', 'events', 'webhooks', 'data']);

module.exports = { getSelf, getAccount, listCalls, getCall, listEvents, listWebhooks, createWebhook, renewWebhook, deleteWebhook, mapState, healthCheck, extractList, BASE };
