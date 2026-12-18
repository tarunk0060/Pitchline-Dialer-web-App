'use strict';
/**
 * Vonage Business Communications — CallRecordingIndia (CSP India) API v1
 * Reference: https://developer.vonage.com/en/api/vonage-business-cloud/call-recording-india
 * Base: https://api.vonage.com/t/vbc.prod/call_recording_india/api
 *   GET  /accounts/{account_id}/company_call_recordings                (same filter names as the general API)
 *       response: _embedded.recordings[], page, page_size, total_items, total_pages
 *   GET  /accounts/{account_id}/company_call_recordings/{recording_id}
 *   GET  /audio/recording/{recording_id}                               MP3 audio (audio/mpeg), bearer token required
 *   POST /accounts/{account_id}/company_call_recordings/export         bulk export job (not used by the app)
 * Separate from callRecording.js because the paths and audio download endpoint differ.
 */
const config = require('../../config');
const { request, embeddedList } = require('./httpClient');

const BASE = () => `${config.vonage.apiEndpoints?.callRecordingIndia || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording_india/v1'}/api`;
const api = 'call_recording_india';
const acct = () => encodeURIComponent(config.vonage.accountId);
const iso = (d) => (d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z') : undefined);

function listCompanyRecordings({ start, end, extension, callId, direction, page = 1, pageSize = 100, order = 'start:DESC' } = {}) {
  return request({
    api, path: `${BASE()}/accounts/${acct()}/company_call_recordings`,
    query: { 'start:gte': iso(start), 'start:lte': iso(end), extension, call_id: callId, call_direction: direction, page, page_size: pageSize, order },
  });
}
const getCompanyRecording = (id) => request({ api, path: `${BASE()}/accounts/${acct()}/company_call_recordings/${encodeURIComponent(id)}` });
const downloadAudio = ({ recordingId }) => request({ api, path: `${BASE()}/audio/recording/${encodeURIComponent(recordingId)}`, responseType: 'buffer', timeoutMs: 60000 });
const healthCheck = async () => { await listCompanyRecordings({ pageSize: 1 }); return { ok: true }; };
const extractRecordings = (payload) => embeddedList(payload, ['recordings', 'data']);

module.exports = { listCompanyRecordings, getCompanyRecording, downloadAudio, healthCheck, extractRecordings, BASE, providerKey: 'vonage_india' };
