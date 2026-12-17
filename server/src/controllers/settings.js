'use strict';
const path = require('path');
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, normalizePhone } = require('../utils');
const { settings, audit } = require('../services/core');
const compliance = require('../services/complianceService');
const vonage = require('../integrations/vonage');
const { DEFAULT_SETTINGS } = require('../constants');

/** Which permission is needed to change each settings group. */
const GROUP_PERMS = {
  company: 'settings.manage', branding: 'settings.manage', timezone: 'settings.manage', calling: 'settings.manage', campaign_defaults: 'settings.manage',
  notifications: 'settings.manage', vonage: 'settings.vonage', recording_access: 'settings.security', retention: 'settings.retention', security: 'settings.security',
};
const HHMM = v.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm (00:00-23:59)');
const SHAPES = {
  timezone: v.z.object({ display_timezone: v.z.string().refine((tz) => { try { Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Unknown time zone') }).partial(),
  calling: v.z.object({
    default_country_code: v.z.string().length(2), require_disposition: v.z.boolean(), calling_hours_start: HHMM, calling_hours_end: HHMM,
    calling_days: v.z.array(v.z.number().int().min(1).max(7)), enforce_calling_hours_manual: v.z.boolean(), max_attempts_per_number_per_day: v.z.number().int().min(0).max(50),
    auto_dial_verified: v.z.boolean(), recording_disclosure_enabled: v.z.boolean(), recording_disclosure_text: v.z.string().max(500),
  }).partial(),
  security: v.z.object({ max_failed_logins: v.z.number().int().min(3).max(20), lockout_minutes: v.z.number().int().min(1).max(1440), session_idle_timeout_minutes: v.z.number().int().min(5).max(1440), mask_phone_numbers: v.z.boolean(), password_min_length: v.z.number().int().min(8).max(64) }).partial(),
  retention: v.z.object({ call_logs_days: v.z.number().int().min(30), recordings_metadata_days: v.z.number().int().min(30), audit_logs_days: v.z.number().int().min(90), notifications_days: v.z.number().int().min(7), webhook_events_days: v.z.number().int().min(7) }).partial(),
  recording_access: v.z.object({ agents_view_own: v.z.boolean(), team_leaders_view_team: v.z.boolean(), download_roles: v.z.array(v.z.enum(['super_admin', 'admin', 'team_leader', 'sales_agent'])), audit_playback: v.z.boolean() }).partial(),
  vonage: v.z.object({ recording_api: v.z.enum(['india', 'global']).nullable(), account_label: v.z.string().max(100) }).partial(),
};

const routes = [
  {
    method: 'get', path: '/', perms: ['settings.view'], summary: 'All settings groups (secrets are never returned)',
    async handler(req, res) { ok(res, { ...(await settings.all()), editable: Object.fromEntries(Object.entries(GROUP_PERMS).map(([g, p]) => [g, req.user.permissions.has(p)])) }); },
  },
  {
    method: 'put', path: '/group/:group', body: v.settings.update, summary: 'Update a settings group (company, branding, timezone, calling, campaign_defaults, notifications, vonage, recording_access, retention, security)',
    async handler(req, res) {
      const { group } = req.params;
      if (!GROUP_PERMS[group]) throw ApiError.notFound('Unknown settings group');
      if (!req.user.permissions.has(GROUP_PERMS[group])) throw ApiError.forbidden();
      const allowedKeys = Object.keys(DEFAULT_SETTINGS[group]);
      const body = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowedKeys.includes(k)));
      const parsed = SHAPES[group] ? SHAPES[group].parse(body) : body;
      const saved = await settings.set(group, parsed, req.user.id);
      await audit(req, 'settings.updated', 'settings', group, parsed);
      ok(res, saved);
    },
  },
  {
    method: 'post', path: '/branding/logo', perms: ['settings.manage'], upload: 'branding', summary: 'Upload company logo',
    async handler(req, res) { if (!req.file) throw ApiError.badRequest('Attach an image'); const saved = await settings.set('branding', { logo_path: `/uploads/branding/${path.basename(req.file.filename)}` }, req.user.id); ok(res, saved); },
  },
  // Dispositions
  { method: 'get', path: '/dispositions', perms: ['settings.view'], summary: 'All disposition types (including inactive)', async handler(req, res) { ok(res, await m.DispositionType.findAll({ order: [['sort_order', 'ASC']], include: [{ model: m.LeadStage, as: 'stage', attributes: ['id', 'name'] }] })); } },
  { method: 'post', path: '/dispositions', perms: ['dispositions.manage'], body: v.settings.disposition, summary: 'Create disposition', async handler(req, res) { const d = await m.DispositionType.create(req.body); await audit(req, 'disposition.created', 'disposition_type', d.id); created(res, d); } },
  { method: 'put', path: '/dispositions/:id', perms: ['dispositions.manage'], params: v.params.id, body: v.settings.disposition.partial(), summary: 'Edit or deactivate disposition', async handler(req, res) { const d = await m.DispositionType.findByPk(req.params.id); if (!d) throw ApiError.notFound(); await d.update(req.body); await audit(req, 'disposition.updated', 'disposition_type', d.id, req.body); ok(res, d); } },
  // Lead stages
  { method: 'get', path: '/stages', perms: ['settings.view'], summary: 'All lead stages', async handler(req, res) { ok(res, await m.LeadStage.findAll({ order: [['sort_order', 'ASC']] })); } },
  {
    method: 'post', path: '/stages', perms: ['stages.manage'], body: v.settings.stage, summary: 'Create a custom lead stage',
    async handler(req, res) { const key = req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || `stage_${Date.now()}`; const s = await m.LeadStage.create({ ...req.body, key }); await audit(req, 'stage.created', 'lead_stage', s.id); created(res, s); },
  },
  {
    method: 'put', path: '/stages/:id', perms: ['stages.manage'], params: v.params.id, body: v.settings.stage.partial(), summary: 'Rename, recolour, reorder or deactivate a stage',
    async handler(req, res) {
      const s = await m.LeadStage.findByPk(req.params.id); if (!s) throw ApiError.notFound();
      if (req.body.is_active === false && await m.Lead.count({ where: { stage_id: s.id } })) throw ApiError.conflict('Move leads out of this stage before deactivating it');
      await s.update(req.body); await audit(req, 'stage.updated', 'lead_stage', s.id, req.body); ok(res, s);
    },
  },
  // Call scripts
  { method: 'get', path: '/scripts', summary: 'Call scripts with FAQs and objection handling', async handler(req, res) { ok(res, await m.CallScript.findAll({ order: [['name', 'ASC']] })); } },
  { method: 'post', path: '/scripts', perms: ['scripts.manage'], body: v.settings.script, summary: 'Create call script', async handler(req, res) { created(res, await m.CallScript.create({ ...req.body, created_by: req.user.id })); } },
  { method: 'put', path: '/scripts/:id', perms: ['scripts.manage'], params: v.params.id, body: v.settings.script.partial(), summary: 'Update call script', async handler(req, res) { const s = await m.CallScript.findByPk(req.params.id); if (!s) throw ApiError.notFound(); await s.update(req.body); ok(res, s); } },
  // Do Not Call
  {
    method: 'get', path: '/dnc', any: ['dnc.manage', 'settings.view'], summary: 'Internal Do Not Call list',
    async handler(req, res) {
      const p = paging(req.query); const where = {};
      if (req.query.q) where.phone_normalized = { [Op.like]: `%${String(req.query.q).replace(/\D/g, '')}%` };
      const { rows, count } = await m.DoNotCall.findAndCountAll({ where, include: [{ model: m.User, as: 'addedBy', attributes: ['id', 'first_name', 'last_name'] }], order: [['created_at', 'DESC']], limit: p.limit, offset: p.offset });
      const mask = !req.user.permissions.has('phone.unmask') && (await settings.get('security')).mask_phone_numbers;
      ok(res, rows.map((r) => ({ ...r.toJSON(), phone_normalized: mask ? require('../utils').maskPhone(r.phone_normalized) : r.phone_normalized })), pageMeta(p, count));
    },
  },
  {
    method: 'post', path: '/dnc', perms: ['dnc.manage'], body: v.settings.dnc, summary: 'Add a number to the DNC list (revokes contact permission and stops campaign attempts)',
    async handler(req, res) {
      const phone = normalizePhone(req.body.phone); if (!phone) throw ApiError.badRequest('Invalid phone number');
      const row = await m.sequelize.transaction((transaction) => compliance.addToDnc({ phone, reason: req.body.reason, source: 'admin', userId: req.user.id, transaction }));
      if (req.body.expires_at) await row.update({ expires_at: req.body.expires_at });
      await audit(req, 'dnc.added', 'do_not_call', row.id); created(res, row);
    },
  },
  { method: 'delete', path: '/dnc/:id', perms: ['dnc.manage'], params: v.params.id, summary: 'Remove a number from the DNC list (recorded in contact permissions)', async handler(req, res) { const r = await compliance.removeFromDnc({ id: req.params.id, userId: req.user.id }); await audit(req, 'dnc.removed', 'do_not_call', r.id); ok(res, { removed: true }); } },
  // Audit logs
  {
    method: 'get', path: '/audit-logs', perms: ['audit.view'], summary: 'Audit log (filters: action, userId, entityType, from, to)',
    async handler(req, res) {
      const p = paging(req.query, { defaultSize: 50 }); const where = {};
      if (req.query.action) where.action = { [Op.like]: `%${req.query.action}%` };
      if (req.query.userId) where.user_id = Number(req.query.userId);
      if (req.query.entityType) where.entity_type = req.query.entityType;
      if (req.query.from) where.created_at = { [Op.gte]: new Date(req.query.from) };
      const { rows, count } = await m.AuditLog.findAndCountAll({ where, include: [{ model: m.User, as: 'user', attributes: ['id', 'first_name', 'last_name', 'email'] }], order: [['created_at', 'DESC']], limit: p.limit, offset: p.offset });
      ok(res, rows, pageMeta(p, count));
    },
  },
  // Vonage integration
  {
    method: 'get', path: '/vonage/status', perms: ['settings.view'], summary: 'Telephony mode, credential presence (never values), capability matrix and recent sync logs',
    async handler(req, res) {
      const logs = await m.ApiSyncLog.findAll({ order: [['started_at', 'DESC']], limit: 30 });
      const webhookEvents = await m.WebhookEvent.findAll({ attributes: ['id', 'provider', 'status', 'signature_valid', 'error', 'created_at'], order: [['created_at', 'DESC']], limit: 20 });
      ok(res, {
        mode: config.telephonyMode, auth: vonage.auth.status(), accountIdConfigured: Boolean(config.vonage.accountId), apiBaseUrl: config.vonage.apiBaseUrl,
        apiEndpoints: config.vonage.apiEndpoints,
        recordingApi: (await settings.get('vonage')).recording_api || config.vonage.recordingApi,
        webhook: { publicUrlConfigured: Boolean(config.vonage.publicWebhookUrl), pathSecretConfigured: Boolean(config.vonage.webhookPathSecret), signingKeyConfigured: Boolean(config.vonage.visWebhookSigningKey), signatureHeader: config.vonage.visSignatureHeader || '(auto-detect)' },
        pollIntervalMs: config.vonage.pollIntervalMs, capabilities: vonage.capabilities.resolve(), matrix: vonage.capabilities.MATRIX, syncLogs: logs, webhookEvents,
      });
    },
  },
  {
    method: 'post', path: '/vonage/test', perms: ['settings.vonage'], summary: 'Test connectivity to each of the six Vonage APIs (sanitised errors)',
    async handler(req, res) {
      if (config.telephonyMode !== 'live' && !vonage.auth.isConfigured()) {
        return ok(res, { mode: config.telephonyMode, configured: false, missing: vonage.auth.missingConfig(), testedAt: new Date().toISOString(), results: [], message: 'Mock mode with no Vonage credentials configured: nothing to test. Add credentials to server/.env (see docs/VONAGE_SETUP.md).' });
      }
      const r = await vonage.callSync.testConnections();
      await audit(req, 'vonage.connection_tested', 'vonage', null, { ok: r.results.filter((x) => x.ok).map((x) => x.key) });
      return ok(res, r);
    },
  },
  {
    method: 'post', path: '/vonage/sync/:what', perms: ['settings.vonage'], body: v.settings.sync, summary: 'Run a sync now: reports | recordings | devices',
    async handler(req, res) {
      if (config.telephonyMode !== 'live') throw new ApiError(400, 'Synchronisation requires TELEPHONY_MODE=live', 'LIVE_MODE_REQUIRED');
      const opts = { start: req.body.from, end: req.body.to, triggeredBy: req.user.id };
      const r = req.params.what === 'reports' ? await vonage.callSync.syncReports(opts) : req.params.what === 'recordings' ? await vonage.callSync.syncRecordings(opts) : req.params.what === 'devices' ? await vonage.callSync.syncDeviceStatus() : null;
      if (!r) throw ApiError.notFound('Unknown sync type');
      await audit(req, `vonage.sync_${req.params.what}`, 'vonage', null, r); ok(res, r);
    },
  },
  {
    method: 'post', path: '/vonage/webhook/register', perms: ['settings.vonage'], body: v.z.object({ confirm: v.z.literal(true) }), summary: 'Register the VIS CALL webhook for the integration user (explicit confirmation required)',
    async handler(req, res) {
      if (config.telephonyMode !== 'live') throw new ApiError(400, 'Webhook registration requires TELEPHONY_MODE=live', 'LIVE_MODE_REQUIRED');
      const r = await vonage.callSync.registerVisWebhook(); await audit(req, 'vonage.webhook_registered', 'vonage', r.id); ok(res, r);
    },
  },
];

module.exports = routes.map((r) => ({ ...r, tag: 'Settings' }));
