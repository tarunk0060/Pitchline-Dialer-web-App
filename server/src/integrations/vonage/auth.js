'use strict';
/**
 * Vonage Business Communications OAuth token manager.
 * Documented flow (https://developer.vonage.com/vonage-business-cloud/getting-started/create-an-access-token):
 *   POST https://api.vonage.com/token  (application/x-www-form-urlencoded)
 *   password grant:  grant_type=password, scope=openid, username=<vbc user>@vbc.prod, password, client_id, client_secret
 *   refresh grant:   grant_type=refresh_token, refresh_token, client_id, client_secret
 * Access tokens last 24h; refresh tokens 7 days and are SINGLE USE (each refresh returns a new one).
 * Tokens are cached in memory and persisted encrypted (integration_tokens) so restarts do not force re-login.
 */
const config = require('../../config');
const { encrypt, decrypt, logger } = require('../../utils');
const { VonageApiError, setTokenProvider } = require('./httpClient');

const SKEW_MS = 5 * 60 * 1000;
let cache = null; // { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt }
let inflight = null; // single-flight: refresh tokens are single-use, never refresh concurrently

function vbcUsername(u) {
  const username = String(u || '').trim();
  if (!username) return username;
  if (/@vbc\.prod$/i.test(username)) return username;
  return `${username}@vbc.prod`;
}
function isConfigured() {
  const v = config.vonage;
  return Boolean(v.clientId && v.clientSecret && v.username && v.password && v.accountId);
}
function missingConfig() {
  const v = config.vonage;
  return ['clientId:VONAGE_CLIENT_ID', 'clientSecret:VONAGE_CLIENT_SECRET', 'username:VONAGE_USERNAME', 'password:VONAGE_PASSWORD', 'accountId:VONAGE_ACCOUNT_ID']
    .filter((x) => !v[x.split(':')[0]]).map((x) => x.split(':')[1]);
}

async function tokenRequest(params) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.vonage.requestTimeoutMs);
  try {
    const res = await fetch(config.vonage.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
      signal: controller.signal,
    });
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* ignore */ }
    if (!res.ok || !json.access_token) {
      const code = res.status === 400 || res.status === 401 ? 'invalid_credentials' : res.status === 403 ? 'missing_permission' : 'token_error';
      throw new VonageApiError({ api: 'auth', status: res.status, code, message: `Vonage token request failed (${res.status}). Check consumer key/secret and VBC user credentials.` });
    }
    return json;
  } catch (err) {
    if (err instanceof VonageApiError) throw err;
    throw new VonageApiError({ api: 'auth', status: 0, code: err.name === 'AbortError' ? 'timeout' : 'connection_failed', message: 'Could not reach the Vonage token endpoint' });
  } finally { clearTimeout(timer); }
}

async function store(json) {
  const now = Date.now();
  cache = {
    accessToken: json.access_token,
    accessExpiresAt: now + (Number(json.expires_in) || 86400) * 1000,
    refreshToken: json.refresh_token || null,
    refreshExpiresAt: now + 7 * 24 * 3600 * 1000,
  };
  await persist().catch((e) => logger.warn('could not persist vonage token', { error: e.message }));
  return cache;
}

async function persist() {
  const { IntegrationToken } = require('../../models');
  await IntegrationToken.upsert({
    provider: 'vonage', access_token_enc: encrypt(cache.accessToken), refresh_token_enc: encrypt(cache.refreshToken),
    access_expires_at: new Date(cache.accessExpiresAt), refresh_expires_at: new Date(cache.refreshExpiresAt), last_error: null,
  });
}

async function loadPersisted() {
  if (cache) return;
  try {
    const { IntegrationToken } = require('../../models');
    const row = await IntegrationToken.findOne({ where: { provider: 'vonage' } });
    if (!row) return;
    cache = {
      accessToken: decrypt(row.access_token_enc), accessExpiresAt: row.access_expires_at ? row.access_expires_at.getTime() : 0,
      refreshToken: decrypt(row.refresh_token_enc), refreshExpiresAt: row.refresh_expires_at ? row.refresh_expires_at.getTime() : 0,
    };
  } catch { /* table may not exist yet */ }
}

async function obtain() {
  await loadPersisted();
  const now = Date.now();
  if (cache && cache.accessToken && cache.accessExpiresAt - SKEW_MS > now) return cache.accessToken;
  const base = { client_id: config.vonage.clientId, client_secret: config.vonage.clientSecret };
  if (cache && cache.refreshToken && cache.refreshExpiresAt - SKEW_MS > now) {
    try {
      return (await store(await tokenRequest({ ...base, grant_type: 'refresh_token', refresh_token: cache.refreshToken }))).accessToken;
    } catch (err) {
      logger.warn('vonage refresh failed; falling back to password grant', { code: err.code });
    }
  }
  return (await store(await tokenRequest({
    ...base, grant_type: 'password', scope: 'openid', username: vbcUsername(config.vonage.username), password: config.vonage.password,
  }))).accessToken;
}

async function getAccessToken() {
  if (!isConfigured()) {
    throw new VonageApiError({ api: 'auth', status: 0, code: 'not_configured', message: `Vonage credentials are not configured (missing: ${missingConfig().join(', ')})` });
  }
  if (!inflight) inflight = obtain().finally(() => { inflight = null; });
  return inflight;
}

async function invalidate() {
  if (cache) cache.accessExpiresAt = 0;
}

function status() {
  return {
    configured: isConfigured(), missing: missingConfig(),
    hasToken: Boolean(cache && cache.accessToken), accessExpiresAt: cache ? new Date(cache.accessExpiresAt).toISOString() : null,
    refreshExpiresAt: cache && cache.refreshToken ? new Date(cache.refreshExpiresAt).toISOString() : null,
  };
}

function _reset() { cache = null; inflight = null; }

setTokenProvider({ getAccessToken, invalidate });
module.exports = { getAccessToken, invalidate, status, isConfigured, missingConfig, vbcUsername, _reset };
