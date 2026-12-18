'use strict';
/**
 * Live-mode synchronisation with Vonage:
 *  - pollActiveCalls     Telephony v3 active calls → real-time call states + incoming call detection
 *  - syncReports         Reports API call-logs → authoritative history (idempotent upserts, no duplicates)
 *  - syncRecordings      CallRecording / CallRecordingIndia metadata → call_recordings
 *  - syncExtensions      Provisioning extensions → vonage_extensions (read-only)
 *  - syncDeviceStatus    Telephony v3 device registrations → extension device status
 *  - testConnections     health check for each of the six APIs (Settings → API connection test)
 */
const crypto = require('crypto');
const { Op } = require('sequelize');
const config = require('../../config');
const { logger, normalizePhone } = require('../../utils');
const auth = require('./auth');
const telephony = require('./telephony');
const reports = require('./reports');
const provisioning = require('./provisioning');
const integrationSuite = require('./integrationSuite');
const callRecording = require('./callRecording');
const callRecordingIndia = require('./callRecordingIndia');

const ACTIVE = ['initiating', 'ringing', 'connected', 'on_hold', 'ending'];
const missCounts = new Map();
const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
function extensionForLeg(leg, extToUser) {
  const found = [leg.extension, leg.from, leg.to].find((value) => value != null && extToUser.has(String(value)));
  return found == null ? null : String(found);
}

async function syncLog(api, operation, fn, { triggeredBy, windowStart, windowEnd } = {}) {
  const { ApiSyncLog } = require('../../models');
  const row = await ApiSyncLog.create({ api, operation, status: 'running', started_at: new Date(), triggered_by: triggeredBy || null, window_start: windowStart || null, window_end: windowEnd || null });
  try {
    const r = await fn();
    await row.update({ status: r.errors ? 'partial' : 'success', records_fetched: r.fetched || 0, records_created: r.created || 0, records_updated: r.updated || 0, finished_at: new Date() });
    return { ...r, logId: row.id };
  } catch (err) {
    await row.update({ status: 'failed', error_message: String(err.message).slice(0, 500), finished_at: new Date() });
    const { notifyRoles } = require('../../services/core');
    await notifyRoles(['super_admin', 'admin'], { type: 'sync_failed', title: `Vonage ${api} sync failed`, body: err.message, link: '/settings?tab=vonage' }).catch(() => {});
    throw err;
  }
}

/* ------------------------------------------------------------------ active call polling */
let polling = false;
async function pollActiveCalls() {
  if (polling || config.telephonyMode !== 'live' || !auth.isConfigured()) return { skipped: true };
  polling = true;
  const m = require('../../models');
  const callService = require('../../services/callService');
  try {
    const extRows = await m.VonageExtension.findAll({ where: { user_id: { [Op.ne]: null } } });
    const extToUser = new Map(extRows.map((e) => [e.extension_number, e.user_id]));
    const active = telephony.extractCalls(await telephony.listActiveCalls({ pageSize: 100 }));
    const seen = new Set();
    for (const pc of active) {
      if (!pc.id) continue;
      const leg = pc.legs.find((l) => extensionForLeg(l, extToUser)) || null;
      const extension = leg ? extensionForLeg(leg, extToUser) : null;
      let call = await m.CallLog.findOne({ where: { provider: 'vonage', provider_call_id: pc.id } });
      if (!call && leg) {
        const userId = extToUser.get(extension);
        if (pc.direction === 'outbound') {
          // Link an app-initiated click-to-dial call whose id was not echoed by the create request.
          const recent = await m.CallLog.findAll({ where: { provider: 'vonage', user_id: userId, provider_call_id: null, direction: 'outbound', status: { [Op.in]: ['initiating', 'ringing', 'ending', 'failed'] }, started_at: { [Op.gte]: new Date(Date.now() - 180000) } }, order: [['started_at', 'DESC']] });
          call = recent.find((c) => pc.legs.some((l) => digits(l.number) && digits(l.number) === digits(c.customer_number))) || recent[0] || null;
          if (call) await call.update({ provider_call_id: pc.id, provider_leg_id: leg.id || null });
        } else {
          const other = pc.legs.find((l) => l !== leg);
          call = await callService.createInbound({ provider: 'vonage', providerCallId: pc.id, extension, number: (other && other.number) || pc.from });
        }
      }
      if (!call) continue;
      seen.add(call.id); missCounts.delete(call.id);
      if (call.status === 'ending') {
        if (!call.provider_call_id) await call.update({ provider_call_id: pc.id, provider_leg_id: leg && leg.id });
        try { await telephony.deleteCall(pc.id); } catch (err) { if (err.status !== 404) throw err; }
        await callService.transition(call.id, call.answered_at ? 'completed' : 'unanswered', { source: 'telephony_poll', endReason: 'agent_hangup', idempotencyKey: `poll:${pc.id}:agent_hangup` });
        continue;
      }
      const status = pc.status === 'connected' && leg && leg.held ? 'on_hold' : pc.status;
      if (status && status !== call.status && ACTIVE.includes(call.status)) {
        await callService.transition(call.id, status, { source: 'telephony_poll', idempotencyKey: `poll:${pc.id}:${status}:${Date.now()}`, payload: { status: pc.status, callState: pc.callState } });
      }
    }
    // Calls we think are active but Vonage no longer lists → confirm and finalise.
    const localActive = await m.CallLog.findAll({ where: { provider: 'vonage', status: { [Op.in]: ACTIVE } } });
    for (const c of localActive) {
      if (seen.has(c.id)) continue;
      if (!c.provider_call_id) {
        if (c.status === 'ending') {
          await callService.transition(c.id, c.answered_at ? 'completed' : 'unanswered', { source: 'telephony_poll', endReason: 'ended_at_provider' });
        } else if (Date.now() - c.started_at.getTime() > 120000) {
          await callService.transition(c.id, 'failed', { source: 'telephony_poll', endReason: 'not_found_at_provider' });
        }
        continue;
      }
      const n = (missCounts.get(c.id) || 0) + 1; missCounts.set(c.id, n);
      if (n < 2) continue;
      let final = c.answered_at ? 'completed' : 'unanswered';
      try {
        const detail = telephony.normalizeCall(await telephony.getCall(c.provider_call_id));
        if (detail && ['busy', 'failed', 'unanswered'].includes(detail.status)) final = detail.status;
        else if (detail && ACTIVE.includes(detail.status)) { missCounts.delete(c.id); continue; }
      } catch (err) { if (err.status && err.status !== 404) throw err; }
      missCounts.delete(c.id);
      await callService.transition(c.id, final, { source: 'telephony_poll', endReason: 'ended_at_provider', idempotencyKey: `poll:${c.provider_call_id}:end` });
    }
    return { active: active.length };
  } catch (err) {
    logger.warn('active call poll failed', { code: err.code, message: err.message });
    return { error: err.code || err.message };
  } finally { polling = false; }
}

/* ------------------------------------------------------------------ reports reconciliation */
async function syncReports({ start, end, triggeredBy, maxPages = 50 } = {}) {
  const m = require('../../models');
  const windowEnd = end || new Date();
  let windowStart = start;
  if (!windowStart) {
    const last = await m.ApiSyncLog.findOne({ where: { api: 'reports', operation: 'call_logs', status: { [Op.in]: ['success', 'partial'] } }, order: [['finished_at', 'DESC']] });
    windowStart = last && last.window_end ? new Date(last.window_end.getTime() - 3600000) : new Date(Date.now() - 24 * 3600000); // 1h overlap
  }
  return syncLog('reports', 'call_logs', async () => {
    const extRows = await m.VonageExtension.findAll();
    const extToUser = new Map(extRows.map((e) => [e.extension_number, e.user_id]));
    let fetched = 0; let created = 0; let updated = 0;
    for (let page = 1; page <= maxPages; page += 1) {
      const res = await reports.listCallLogs({ start: windowStart, end: windowEnd, page, pageSize: 100 });
      const logs = reports.extractCallLogs(res).map(reports.normalizeCallLog);
      fetched += logs.length;
      for (const log of logs) {
        const r = await upsertFromReport(m, log, extToUser);
        if (r === 'created') created += 1; else if (r === 'updated') updated += 1;
      }
      if (page >= (Number(res && res.total_pages) || 1) || !logs.length) break;
    }
    return { fetched, created, updated };
  }, { triggeredBy, windowStart, windowEnd });
}

async function upsertFromReport(m, log, extToUser) {
  if (!log.reportId || !log.startedAt) return 'skipped';
  const customer = normalizePhone(log.direction === 'inbound' ? log.from : log.to) || (log.direction === 'inbound' ? log.from : log.to);
  let call = await m.CallLog.findOne({ where: { provider: 'vonage', [Op.or]: [{ provider_report_id: log.reportId }, { provider_call_id: log.reportId }] } });
  if (!call && log.extension) {
    const windowMs = 120000;
    const candidates = await m.CallLog.findAll({ where: { provider: 'vonage', provider_report_id: null, extension_number: log.extension, direction: log.direction, started_at: { [Op.between]: [new Date(log.startedAt.getTime() - windowMs), new Date(log.startedAt.getTime() + windowMs)] } } });
    call = candidates.find((c) => digits(c.customer_number) === digits(customer)) || null;
  }
  const endedAt = log.endedAt || new Date(log.startedAt.getTime() + log.lengthSeconds * 1000);
  const answered = log.status === 'completed' && log.lengthSeconds > 0;
  if (call) {
    const upd = { provider_report_id: log.reportId, recording_available: call.recording_available || log.recorded };
    if (!ACTIVE.includes(call.status)) {
      upd.status = log.status; upd.ended_at = endedAt; upd.total_duration_seconds = Math.max(call.total_duration_seconds, log.lengthSeconds);
      if (answered && !call.answered_at) upd.answered_at = call.started_at;
      if (answered && !call.talk_duration_seconds) upd.talk_duration_seconds = log.lengthSeconds;
    }
    await call.update(upd);
    return 'updated';
  }
  const userId = log.extension ? extToUser.get(log.extension) || null : null;
  const lead = customer ? await m.Lead.findOne({ where: { phone_normalized: customer, is_archived: false } }) : null;
  try {
    await m.CallLog.create({
      call_uuid: crypto.randomUUID(), provider: 'vonage', provider_report_id: log.reportId, direction: log.direction, status: log.status,
      user_id: userId, extension_number: log.extension, lead_id: lead ? lead.id : null, customer_number: customer, from_number: log.from, to_number: log.to,
      started_at: log.startedAt, answered_at: answered ? log.startedAt : null, ended_at: endedAt, talk_duration_seconds: answered ? log.lengthSeconds : 0,
      total_duration_seconds: log.lengthSeconds, end_reason: log.result, recording_available: log.recorded,
      disposition_status: 'not_required', sync_source: 'reports',
    });
    return 'created';
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') return 'skipped';
    throw err;
  }
}

/* ------------------------------------------------------------------ recordings */
async function recordingApi() {
  const { settings } = require('../../services/core');
  const v = await settings.get('vonage');
  const which = (v.recording_api || config.vonage.recordingApi) === 'global' ? 'global' : 'india';
  return which === 'global' ? { api: callRecording, name: 'call_recording' } : { api: callRecordingIndia, name: 'call_recording_india' };
}

async function syncRecordings({ start, end, triggeredBy, maxPages = 50 } = {}) {
  const m = require('../../models');
  const { api, name } = await recordingApi();
  const windowEnd = end || new Date();
  const windowStart = start || new Date(Date.now() - 48 * 3600000);
  const retention = (await require('../../services/core').settings.get('retention')).recordings_metadata_days || 365;
  return syncLog(name, 'recordings', async () => {
    let fetched = 0; let created = 0; let updated = 0;
    for (let page = 1; page <= maxPages; page += 1) {
      const res = await api.listCompanyRecordings({ start: windowStart, end: windowEnd, page, pageSize: 100 });
      const items = api.extractRecordings(res);
      fetched += items.length;
      for (const r of items) {
        const startedAt = r.start ? new Date(r.start) : null;
        const ext = Array.isArray(r.extensions) && r.extensions.length ? String(r.extensions[0]) : null;
        let call = r.call_id ? await m.CallLog.findOne({ where: { provider: 'vonage', [Op.or]: [{ provider_call_id: String(r.call_id) }, { provider_report_id: String(r.call_id) }] } }) : null;
        if (!call && startedAt && ext) {
          const cands = await m.CallLog.findAll({ where: { provider: 'vonage', extension_number: ext, started_at: { [Op.between]: [new Date(startedAt.getTime() - 120000), new Date(startedAt.getTime() + 120000)] } } });
          call = cands.find((c) => [r.caller_id, r.dnis].some((n) => digits(n) && digits(n) === digits(c.customer_number))) || null;
        }
        const values = {
          provider: api.providerKey, provider_recording_id: String(r.id), provider_call_id: r.call_id ? String(r.call_id) : null,
          provider_download_path: r.download_url || null, extension_number: ext, caller_id: r.caller_id != null ? String(r.caller_id) : null,
          dnis: r.dnis != null ? String(r.dnis) : null, direction: r.call_direction || null, started_at: startedAt, ended_at: r.end ? new Date(r.end) : null,
          duration_ms: Number(r.duration) || 0, file_name: r.file_name || null, file_size_bytes: r.file_size_in_bytes || null, mime_type: 'audio/mpeg',
          call_id: call ? call.id : null, user_id: call ? call.user_id : null, lead_id: call ? call.lead_id : null, campaign_id: call ? call.campaign_id : null,
          retention_until: startedAt ? new Date(startedAt.getTime() + retention * 86400000) : null,
        };
        const existing = await m.CallRecording.findOne({ where: { provider: api.providerKey, provider_recording_id: String(r.id) } });
        if (existing) { await existing.update(values); updated += 1; } else { await m.CallRecording.create(values); created += 1; }
        if (call && !call.recording_available) await call.update({ recording_available: true });
      }
      if (page >= (Number(res && res.total_pages) || 1) || !items.length) break;
    }
    return { fetched, created, updated };
  }, { triggeredBy, windowStart, windowEnd });
}

/* ------------------------------------------------------------------ extensions & devices */
async function syncExtensions({ triggeredBy } = {}) {
  const m = require('../../models');
  return syncLog('provisioning', 'extensions', async () => {
    const list = await provisioning.listAllExtensions();
    let created = 0; let updated = 0;
    for (const e of list) {
      if (e.extension_number == null) continue;
      const values = { ...provisioning.toLocalExtension(e), last_synced_at: new Date(), is_demo: false };
      const row = await m.VonageExtension.findOne({ where: { extension_number: values.extension_number } });
      if (row) { await row.update(values); updated += 1; } else { await m.VonageExtension.create(values); created += 1; }
    }
    return { fetched: list.length, created, updated };
  }, { triggeredBy });
}

async function syncDeviceStatus() {
  const m = require('../../models');
  const res = await telephony.listDevices({ pageSize: 200 });
  const devices = require('./httpClient').embeddedList(res, ['devices', 'data', 'registrations']);
  const blob = devices.map((d) => JSON.stringify(d).toLowerCase());
  const exts = await m.VonageExtension.findAll({ where: { is_demo: false } });
  for (const e of exts) {
    const sips = (e.handsets || []).map((h) => String(h.sip_id || '').toLowerCase()).filter(Boolean);
    const status = !sips.length ? 'unknown' : sips.some((s) => blob.some((b) => b.includes(s))) ? 'registered' : 'unregistered';
    await e.update({ device_registration_status: status, device_checked_at: new Date() });
  }
  return { devices: devices.length };
}

/* ------------------------------------------------------------------ connection test */
async function testConnections() {
  const checks = [
    ['auth', 'OAuth token (Vonage API Platform)', async () => { await auth.getAccessToken(); return { ok: true }; }],
    ['telephony', 'Telephony API v3', telephony.healthCheck],
    ['call_recording', 'CallRecording API v1', callRecording.healthCheck],
    ['call_recording_india', 'CallRecordingIndia API v1', callRecordingIndia.healthCheck],
    ['provisioning', 'Provisioning API v1', provisioning.healthCheck],
    ['reports', 'Reports API v1', reports.healthCheck],
    ['integration_suite', 'VonageIntegrationSuite API v1', integrationSuite.healthCheck],
  ];
  const results = [];
  for (const [key, label, fn] of checks) {
    const t0 = Date.now();
    try {
      await fn();
      results.push({ key, label, ok: true, latencyMs: Date.now() - t0 });
    } catch (err) {
      results.push({ key, label, ok: false, latencyMs: Date.now() - t0, code: err.code || 'error', status: err.status || null, message: err.message });
      if (key === 'auth') { // nothing else can succeed without a token
        checks.slice(1).forEach(([k, l]) => results.push({ key: k, label: l, ok: false, code: 'skipped', message: 'Skipped: authentication failed' }));
        break;
      }
    }
  }
  return { mode: config.telephonyMode, configured: auth.isConfigured(), missing: auth.missingConfig(), testedAt: new Date().toISOString(), results };
}

async function registerVisWebhook() {
  if (!config.vonage.publicWebhookUrl || !config.vonage.webhookPathSecret) throw new Error('Set PUBLIC_WEBHOOK_URL and WEBHOOK_PATH_SECRET first');
  const url = `${config.vonage.publicWebhookUrl}/api/webhooks/vonage/vis/${config.vonage.webhookPathSecret}`;
  const existing = integrationSuite.extractList(await integrationSuite.listWebhooks());
  const found = existing.find((w) => w.url === url);
  if (found) return { id: found.id, status: found.status, expireAt: found.expireAt, existing: true };
  const created = await integrationSuite.createWebhook({ url, signingKey: config.vonage.visWebhookSigningKey || undefined });
  return { id: created && created.id, status: created && created.status, expireAt: created && created.expireAt, existing: false };
}

async function renewVisWebhooks() {
  const list = integrationSuite.extractList(await integrationSuite.listWebhooks());
  const soon = Date.now() + 2 * 86400000;
  let renewed = 0;
  for (const w of list) {
    if (w.url && w.url.includes('/api/webhooks/vonage/vis/') && w.expireAt && new Date(w.expireAt).getTime() < soon) { await integrationSuite.renewWebhook(w.id); renewed += 1; }
  }
  return { renewed };
}

module.exports = { pollActiveCalls, syncReports, syncRecordings, syncExtensions, syncDeviceStatus, testConnections, registerVisWebhook, renewVisWebhooks, upsertFromReport, extensionForLeg };
