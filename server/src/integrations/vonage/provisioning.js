'use strict';
/**
 * Vonage Business Communications — Provisioning API v1 (read-only; all documented endpoints are GET)
 * Reference: https://developer.vonage.com/api/vonage-business-cloud/provisioning
 * Base: https://api.vonage.com/t/vbc.prod/provisioning/api
 *   GET /accounts/{account_id}
 *   GET /accounts/{account_id}/locations
 *   GET /accounts/{account_id}/extensions          (page_size, page, location_id, phone_number, login_name, email)
 *   GET /accounts/{account_id}/extensions/{external_id}
 *   GET /accounts/{account_id}/users               (page_size, page, first_name, last_name, login_name, email)
 *   GET /accounts/{account_id}/users/{user_id}
 * The application never creates or modifies Vonage resources; it only reads extensions and maps them to local employees.
 */
const config = require('../../config');
const { request, embeddedList } = require('./httpClient');

const BASE = () => `${config.vonage.apiEndpoints?.provisioning || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/provisioning/v1'}/api`;
const api = 'provisioning';
const acct = () => encodeURIComponent(config.vonage.accountId);

const getAccount = () => request({ api, path: `${BASE()}/accounts/${acct()}` });
const listLocations = () => request({ api, path: `${BASE()}/accounts/${acct()}/locations` });
const listExtensions = ({ page = 1, pageSize = 100 } = {}) => request({ api, path: `${BASE()}/accounts/${acct()}/extensions`, query: { page, page_size: pageSize } });
const getExtension = (externalId) => request({ api, path: `${BASE()}/accounts/${acct()}/extensions/${encodeURIComponent(externalId)}` });
const listUsers = ({ page = 1, pageSize = 100 } = {}) => request({ api, path: `${BASE()}/accounts/${acct()}/users`, query: { page, page_size: pageSize } });
const getUser = (userId) => request({ api, path: `${BASE()}/accounts/${acct()}/users/${encodeURIComponent(userId)}` });

/** Fetch every extension across pages. */
async function listAllExtensions({ maxPages = 50 } = {}) {
  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await listExtensions({ page, pageSize: 100 });
    const items = embeddedList(res, ['data', 'extensions']);
    all.push(...items);
    const totalPages = Number(res && res.total_pages) || 1;
    if (page >= totalPages || items.length === 0) break;
  }
  return all;
}

/** Map a documented extension object to local vonage_extensions columns. */
function toLocalExtension(e) {
  const user = e.user || {};
  return {
    extension_number: String(e.extension_number),
    external_id: e.external_id != null ? String(e.external_id) : null,
    vonage_user_id: user.id != null ? String(user.id) : null,
    login_name: user.login_name || null,
    email: user.email || null,
    display_name: [user.first_name, user.last_name].filter(Boolean).join(' ') || null,
    location_id: e.location_id != null ? String(e.location_id) : null,
    caller_id: e.caller_id != null ? String(e.caller_id) : null,
    dids: Array.isArray(e.dids) ? e.dids : [],
    handsets: Array.isArray(e.extension_handsets) ? e.extension_handsets : [],
    dnd_enabled: typeof e.dnd_enabled === 'boolean' ? e.dnd_enabled : null,
  };
}

const healthCheck = async () => { await getAccount(); return { ok: true }; };

module.exports = { getAccount, listLocations, listExtensions, getExtension, listUsers, getUser, listAllExtensions, toLocalExtension, healthCheck, BASE };
