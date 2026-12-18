'use strict';
/**
 * Vonage Business Communications — CallRecording API v1 (general)
 * Reference: https://developer.vonage.com/api/vonage-business-cloud/call-recording
 * Base: https://api.vonage.com/t/vbc.prod/call_recording/api
 *   GET /accounts/{account_id}/company_call_recordings                 (filters: call_direction, call_id, caller_id, cnam, dnis,
 *                                                                       duration:gte/lte (ms), extension, start:gte/lte (ISO 8601), order, page, page_size)
 *   GET /accounts/{account_id}/company_call_recordings/{recording_id}
 * Audio: the recording object's `download_url` (requires the OAuth bearer token).
 * NOTE: endpoint structure differs from the India API (callRecordingIndia.js) — they are separate services on purpose.
 */
const config = require('../../config');
const { request, embeddedList, assertTrustedUrl } = require('./httpClient');

const BASE = () => `${config.vonage.apiEndpoints?.callRecording || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording/v1'}/api`;
const api = 'call_recording';
const acct = () => encodeURIComponent(config.vonage.accountId);

const iso = (d) => (d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z') : undefined);

function listCompanyRecordings({ start, end, extension, callId, direction, page = 1, pageSize = 100, order = 'start:DESC' } = {}) {
  return request({
    api, path: `${BASE()}/accounts/${acct()}/company_call_recordings`,
    query: { 'start:gte': iso(start), 'start:lte': iso(end), extension, call_id: callId, call_direction: direction, page, page_size: pageSize, order },
  });
}
const getCompanyRecording = (id) => request({ api, path: `${BASE()}/accounts/${acct()}/company_call_recordings/${encodeURIComponent(id)}` });

/** Download audio via the documented `download_url`. Only URLs on the configured Vonage API host are accepted. */
async function downloadAudio({ downloadUrl }) {
  if (!downloadUrl) throw new Error('Recording has no download_url');
  assertTrustedUrl(downloadUrl);
  return request({ api, path: downloadUrl, responseType: 'buffer', timeoutMs: 60000 });
}

const healthCheck = async () => { await listCompanyRecordings({ pageSize: 1 }); return { ok: true }; };
const extractRecordings = (payload) => embeddedList(payload, ['recordings', 'call_recordings', 'data']);

module.exports = { listCompanyRecordings, getCompanyRecording, downloadAudio, healthCheck, extractRecordings, BASE, providerKey: 'vonage_global' };
