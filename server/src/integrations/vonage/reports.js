'use strict';
/**
 * Vonage Business Communications — Reports API v1
 * Reference: https://developer.vonage.com/api/vonage-business-cloud/reports
 *   GET https://api.vonage.com/t/vbc.prod/reports/accounts/{account_id}/call-logs
 *   query: start:gte, start:lte, end:gte, end:lte ("yyyy-MM-dd HH:mm:ss", UTC), page, page_size, from, to,
 *          source_user, destination_user, direction (Inbound|Outbound)
 *   response: _embedded.call_logs[] { id, start, end, length (seconds), direction, from, to, result, recorded,
 *             source_extension, destination_extension, source_user, destination_user, ... }
 */
const { DateTime } = require('luxon');
const config = require('../../config');
const { request, embeddedList } = require('./httpClient');

const BASE = () => config.vonage.apiEndpoints?.reports || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/reports/v1';
const api = 'reports';
const acct = () => encodeURIComponent(config.vonage.accountId);
const fmt = (d) => (d ? DateTime.fromJSDate(new Date(d)).toUTC().toFormat('yyyy-MM-dd HH:mm:ss') : undefined);

function listCallLogs({ start, end, page = 1, pageSize = 100, direction } = {}) {
  return request({
    api, path: `${BASE()}/accounts/${acct()}/call-logs`,
    query: { 'start:gte': fmt(start), 'start:lte': fmt(end), page, page_size: pageSize, direction },
  });
}

/** Map documented call-log fields to local call status. `result` values are free text (example: "Answered"). */
function mapResult(log) {
  const r = String(log.result || '').toLowerCase();
  const length = Number(log.length) || 0;
  if (/answer|connect|complet/.test(r)) return 'completed';
  if (/busy/.test(r)) return 'busy';
  if (/fail|error|invalid/.test(r)) return 'failed';
  if (/miss|no.?answer|unanswer|abandon|voicemail|cancel/.test(r)) return 'unanswered';
  return length > 0 ? 'completed' : 'unanswered';
}

function parseTime(v) {
  if (!v) return null;
  const s = String(v);
  let d = DateTime.fromISO(s, { zone: 'utc' });
  if (!d.isValid) d = DateTime.fromFormat(s, 'yyyy-MM-dd HH:mm:ss', { zone: 'utc' });
  return d.isValid ? d.toJSDate() : null;
}

function normalizeCallLog(log) {
  const direction = String(log.direction || '').toLowerCase().startsWith('in') ? 'inbound' : 'outbound';
  return {
    reportId: String(log.id),
    direction,
    status: mapResult(log),
    startedAt: parseTime(log.start),
    endedAt: parseTime(log.end),
    lengthSeconds: Number(log.length) || 0,
    from: log.from != null ? String(log.from) : null,
    to: log.to != null ? String(log.to) : null,
    extension: direction === 'inbound'
      ? (log.destination_extension != null ? String(log.destination_extension) : null)
      : (log.source_extension != null ? String(log.source_extension) : null),
    recorded: Boolean(log.recorded),
    result: log.result || null,
  };
}

const extractCallLogs = (payload) => embeddedList(payload, ['call_logs']);
const healthCheck = async () => {
  await listCallLogs({ start: new Date(Date.now() - 3600 * 1000), end: new Date(), pageSize: 1 });
  return { ok: true };
};

module.exports = { listCallLogs, normalizeCallLog, extractCallLogs, mapResult, healthCheck, BASE };
