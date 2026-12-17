'use strict';
/**
 * Background scheduler (node-cron + one fast interval for live call polling).
 * Each job is guarded against overlapping runs and logs failures without crashing the server.
 */
const cron = require('node-cron');
const { Op } = require('sequelize');
const config = require('../config');
const { logger } = require('../utils');
const m = require('../models');

const running = new Set();
const tasks = [];
let pollTimer = null;

function guard(name, fn) {
  return async () => {
    if (running.has(name)) return;
    running.add(name);
    try { await fn(); } catch (err) { logger.error(`job ${name} failed`, { error: err.message }); } finally { running.delete(name); }
  };
}

/** Retention clean-up based on Settings → Data retention. Recording audio stays with Vonage; only metadata is pruned. */
async function retentionCleanup() {
  const { settings } = require('../services/core');
  const r = await settings.get('retention');
  const before = (days) => new Date(Date.now() - days * 86400000);
  const out = {};
  out.notifications = await m.Notification.destroy({ where: { created_at: { [Op.lt]: before(r.notifications_days || 90) } } });
  out.webhookEvents = await m.WebhookEvent.destroy({ where: { created_at: { [Op.lt]: before(r.webhook_events_days || 30) } } });
  out.auditLogs = await m.AuditLog.destroy({ where: { created_at: { [Op.lt]: before(r.audit_logs_days || 1095) } } });
  out.recordings = await m.CallRecording.destroy({ where: { [Op.or]: [{ retention_until: { [Op.lt]: new Date() } }, { created_at: { [Op.lt]: before(r.recordings_metadata_days || 365) } }] } });
  const oldCalls = await m.CallLog.findAll({ where: { started_at: { [Op.lt]: before(r.call_logs_days || 730) } }, attributes: ['id'], limit: 5000, raw: true });
  if (oldCalls.length) {
    const ids = oldCalls.map((c) => c.id);
    await m.sequelize.transaction(async (transaction) => {
      await m.CallEvent.destroy({ where: { call_id: ids }, transaction });
      await m.CallDisposition.destroy({ where: { call_id: ids }, transaction });
      await m.CallRecording.update({ call_id: null }, { where: { call_id: ids }, transaction });
      await m.CallLog.destroy({ where: { id: ids }, transaction });
    });
  }
  out.calls = oldCalls.length;
  await m.RefreshToken.destroy({ where: { expires_at: { [Op.lt]: before(1) } } });
  logger.info('retention cleanup', out);
  return out;
}

function start() {
  const followUps = require('../services/followUpService');
  const campaigns = require('../services/campaignService');
  tasks.push(cron.schedule('* * * * *', guard('followup-reminders', followUps.processReminders)));
  tasks.push(cron.schedule('*/5 * * * *', guard('release-stale-locks', campaigns.releaseStaleLocks)));
  tasks.push(cron.schedule('30 2 * * *', guard('retention', retentionCleanup), { timezone: config.appTimezone }));
  if (config.telephonyMode === 'live') {
    const sync = require('../integrations/vonage/callSync');
    pollTimer = setInterval(guard('poll-active-calls', sync.pollActiveCalls), Math.max(2000, config.vonage.pollIntervalMs));
    tasks.push(cron.schedule(config.vonage.reportsSyncCron, guard('reports-sync', () => sync.syncReports())));
    tasks.push(cron.schedule(config.vonage.recordingsSyncCron, guard('recordings-sync', () => sync.syncRecordings())));
    tasks.push(cron.schedule('*/10 * * * *', guard('device-status', sync.syncDeviceStatus)));
    tasks.push(cron.schedule('15 */6 * * *', guard('vis-webhook-renew', sync.renewVisWebhooks)));
  }
  logger.info('scheduler started', { mode: config.telephonyMode, jobs: tasks.length + (pollTimer ? 1 : 0) });
}

function stop() { tasks.forEach((t) => t.stop()); tasks.length = 0; if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

module.exports = { start, stop, retentionCleanup };
