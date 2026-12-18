'use strict';
/**
 * Shared HTTP client for every Vonage Business Communications API.
 *  - request timeouts (AbortController)
 *  - retries with exponential backoff ONLY for safe/idempotent requests (GET) and 429/5xx/network errors
 *  - honours Retry-After on 429
 *  - one transparent re-authentication on 401
 *  - never retries non-idempotent requests (e.g. creating a call) once they may have reached Vonage
 *  - sanitised errors (no tokens, no credentials, no raw bodies in logs)
 */
const config = require('../../config');
const { logger, sleep } = require('../../utils');

class VonageApiError extends Error {
  constructor({ api, status, code, message, uncertain = false, retryAfter }) {
    super(message);
    this.name = 'VonageApiError';
    this.api = api; this.status = status; this.code = code; this.uncertain = uncertain; this.retryAfter = retryAfter;
  }
  toSafeJSON() { return { api: this.api, status: this.status, code: this.code, message: this.message, uncertain: this.uncertain }; }
}

function classify(status) {
  if (status === 401) return ['invalid_credentials', 'Vonage rejected the access token or credentials (401). Check the consumer key/secret and the VBC user.'];
  if (status === 403) return ['missing_permission', 'The Vonage application or VBC user lacks permission for this API (403). Confirm the API suite subscription and user role.'];
  if (status === 404) return ['not_found', 'The requested Vonage resource was not found (404).'];
  if (status === 409) return ['conflict', 'Vonage reported a conflict (409).'];
  if (status === 422 || status === 400) return ['invalid_request', `Vonage rejected the request (${status}).`];
  if (status === 429) return ['rate_limited', 'Vonage rate limit reached (429). The request will be retried later.'];
  if (status >= 500) return ['provider_error', `Vonage service error (${status}).`];
  return ['unexpected_status', `Unexpected response from Vonage (${status}).`];
}

/** Only allow attaching the bearer token to the configured Vonage API host (prevents token leakage via URLs in payloads). */
function assertTrustedUrl(url) {
  const u = new URL(url);
  const trustedHosts = new Set([
    new URL(config.vonage.apiBaseUrl).host,
    ...Object.values(config.vonage.apiEndpoints || {}).map((endpoint) => {
      try { return new URL(endpoint).host; } catch { return null; }
    }).filter(Boolean),
  ]);
  if (u.protocol !== 'https:' && !config.isTest) throw new VonageApiError({ api: 'http', status: 0, code: 'untrusted_url', message: 'Refusing to call a non-HTTPS Vonage URL' });
  if (!trustedHosts.has(u.host)) throw new VonageApiError({ api: 'http', status: 0, code: 'untrusted_url', message: `Refusing to send credentials to untrusted host ${u.host}` });
  return u;
}

function buildUrl(path, query) {
  const url = path.startsWith('http') ? new URL(path) : new URL(`${config.vonage.apiBaseUrl}${path}`);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  return url.toString();
}

let tokenProvider = null; // injected by auth.js to avoid a require cycle
function setTokenProvider(p) { tokenProvider = p; }

/**
 * @param {object} o
 * @param {string} o.api            name used in errors/logs (telephony, reports, ...)
 * @param {string} o.method
 * @param {string} o.path           path (joined to VONAGE_API_BASE_URL) or absolute trusted URL
 * @param {object} [o.query]
 * @param {object} [o.body]         JSON body
 * @param {'json'|'buffer'|'response'} [o.responseType]
 * @param {boolean} [o.idempotent]  defaults to true for GET/HEAD/PUT/DELETE? -> we only auto-retry GET/HEAD
 */
async function request({ api, method = 'GET', path, query, body, responseType = 'json', idempotent, timeoutMs, headers = {} }) {
  const url = buildUrl(path, query);
  assertTrustedUrl(url);
  const safeToRetry = idempotent !== undefined ? idempotent : ['GET', 'HEAD'].includes(method);
  const maxAttempts = safeToRetry ? 3 : 1;
  let reauthed = false;

  for (let attempt = 1; attempt <= maxAttempts + (reauthed ? 1 : 0); attempt += 1) {
    const token = await tokenProvider.getAccessToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || config.vonage.requestTimeoutMs);
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: responseType === 'json' ? 'application/json' : '*/*', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const timedOut = err.name === 'AbortError';
      const e = new VonageApiError({
        api, status: 0, code: timedOut ? 'timeout' : 'connection_failed',
        message: timedOut ? `Vonage ${api} API did not respond in time` : `Could not connect to the Vonage ${api} API`,
        uncertain: !safeToRetry, // a non-idempotent request may have been processed
      });
      if (safeToRetry && attempt < maxAttempts) { await sleep(500 * 2 ** (attempt - 1)); continue; }
      logger.warn('vonage request failed', { api, method, path: new URL(url).pathname, code: e.code });
      throw e;
    }
    clearTimeout(timer);

    if (res.status === 401 && !reauthed) {
      reauthed = true;
      await tokenProvider.invalidate();
      continue; // a 401 means the request was not executed, so one retry with a fresh token is safe
    }
    if (res.ok) {
      if (responseType === 'response') return res;
      if (responseType === 'buffer') return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') };
      if (res.status === 204) return null;
      const text = await res.text();
      try { return text ? JSON.parse(text) : null; } catch { return { raw: text }; }
    }
    const [code, message] = classify(res.status);
    const retryAfter = Number(res.headers.get('retry-after')) || undefined;
    const retryable = safeToRetry && (res.status === 429 || res.status >= 500);
    if (retryable && attempt < maxAttempts) {
      await sleep(Math.min(30000, retryAfter ? retryAfter * 1000 : 500 * 2 ** (attempt - 1)));
      continue;
    }
    logger.warn('vonage request rejected', { api, method, path: new URL(url).pathname, status: res.status });
    throw new VonageApiError({ api, status: res.status, code, message, retryAfter });
  }
  throw new VonageApiError({ api, status: 0, code: 'exhausted', message: `Vonage ${api} API request failed after retries` });
}

/** Extract the list from a HAL-style paginated response (`_embedded.<key>`), tolerating documented key variations. */
function embeddedList(payload, keys = []) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  const emb = payload._embedded || {};
  for (const k of keys) if (Array.isArray(emb[k])) return emb[k];
  const firstArray = Object.values(emb).find(Array.isArray);
  if (firstArray) return firstArray;
  if (emb.data && !Array.isArray(emb.data)) return [emb.data];
  return [];
}

module.exports = { request, VonageApiError, setTokenProvider, embeddedList, assertTrustedUrl, buildUrl };
