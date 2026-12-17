'use strict';
/** Recordings, reports/dashboards, follow-ups, notifications, live monitoring and escalations. */
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, dayBounds } = require('../utils');
const { audit, notify, notifyRoles, scopeOf, teamUserIds } = require('../services/core');
const recordingService = require('../services/recordingService');
const reportService = require('../services/reportService');
const followUpService = require('../services/followUpService');
const exportService = require('../services/exportService');

const tag = (t, list) => list.map((r) => ({ ...r, tag: t }));
const anyRec = ['recordings.view_own', 'recordings.view_team', 'recordings.view_all'];
const anyRep = ['reports.view_own', 'reports.view_team', 'reports.view_all'];

const recordingRoutes = tag('Recordings', [
  { method: 'get', path: '/', any: anyRec, summary: 'List recordings (filters: date, employee, customer search, campaign, reviewed)', async handler(req, res) { const r = await recordingService.list(req.user, req.query); ok(res, r.rows, r.meta); } },
  { method: 'get', path: '/:id', any: anyRec, params: v.params.id, summary: 'Recording metadata and reviews (no provider URLs)', async handler(req, res) { ok(res, await recordingService.getAccessible(req.user, req.params.id)); } },
  {
    method: 'get', path: '/:id/audio', any: anyRec, params: v.params.id, summary: 'Stream recording audio through the backend (authorised and audited)',
    async handler(req, res) {
      const a = await recordingService.audio(req.user, req.params.id, { download: req.query.download === 'true', req });
      res.setHeader('Content-Type', a.contentType); res.setHeader('Content-Length', a.buffer.length); res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `${req.query.download === 'true' ? 'attachment' : 'inline'}; filename="${a.fileName.replace(/[^\w.-]/g, '_')}"`);
      res.end(a.buffer);
    },
  },
  { method: 'post', path: '/:id/reviews', perms: ['recordings.review'], params: v.params.id, body: v.recording.review, summary: 'Add supervisor review notes and a quality rating', async handler(req, res) { created(res, await recordingService.addReview(req.user, req.params.id, req.body)); } },
]);

const reportRoutes = tag('Reports', [
  { method: 'get', path: '/dashboard/agent', perms: ['dashboard.view'], summary: 'Agent dashboard (today, from database records)', async handler(req, res) { ok(res, await reportService.agentDashboard(req.user)); } },
  { method: 'get', path: '/dashboard/admin', any: ['dashboard.admin', 'reports.view_team'], summary: 'Administrator / team dashboard with charts (filters: from, to, userId, departmentId, campaignId)', async handler(req, res) { ok(res, await reportService.adminDashboard(req.user, req.query)); } },
  { method: 'get', path: '/', any: anyRep, summary: 'Available report types', async handler(req, res) { ok(res, reportService.reportList()); } },
  {
    method: 'get', path: '/:type', any: anyRep, summary: 'Run a report (from, to, userId, campaignId, search, sort, order, page, pageSize, format=csv|xlsx)',
    async handler(req, res) {
      const r = await reportService.runReport(req.params.type, req.user, req.query);
      if (req.query.format === 'csv' || req.query.format === 'xlsx') {
        if (!req.user.permissions.has('reports.export')) throw ApiError.forbidden('Report export is not permitted for your role');
        await audit(req, 'report.exported', 'report', req.params.type, { rows: r.rows.length, format: req.query.format });
        return exportService.send(res, { columns: r.columns, rows: r.rows, format: req.query.format, fileName: `${req.params.type}-report` });
      }
      const p = paging(req.query, { defaultSize: 25, maxSize: 500 });
      return ok(res, { ...r, rows: r.rows.slice(p.offset, p.offset + p.limit) }, pageMeta(p, r.rows.length));
    },
  },
]);

const followUpRoutes = tag('Follow-ups', [
  { method: 'get', path: '/', any: ['followups.manage_own', 'followups.view_team', 'followups.view_all'], summary: 'List follow-ups (view=today|upcoming|overdue|completed|cancelled, from/to for calendar)', async handler(req, res) { const r = await followUpService.list(req.user, req.query); ok(res, r.rows, r.meta); } },
  { method: 'get', path: '/counts', any: ['followups.manage_own', 'followups.view_team', 'followups.view_all'], summary: 'Counts per view', async handler(req, res) { ok(res, await followUpService.counts(req.user)); } },
  { method: 'post', path: '/', perms: ['followups.manage_own'], body: v.followUp.create, summary: 'Schedule a callback / follow-up', async handler(req, res) { created(res, await followUpService.create(req.user, req.body)); } },
  { method: 'put', path: '/:id', perms: ['followups.manage_own'], params: v.params.id, body: v.followUp.update, summary: 'Reschedule, complete or cancel a follow-up', async handler(req, res) { ok(res, await followUpService.update(req.user, req.params.id, req.body)); } },
]);

const notificationRoutes = tag('Notifications', [
  {
    method: 'get', path: '/', summary: 'My notifications (unread=true to filter)',
    async handler(req, res) {
      const p = paging(req.query, { defaultSize: 30 });
      const where = { user_id: req.user.id, ...(req.query.unread === 'true' ? { read_at: null } : {}) };
      const { rows, count } = await m.Notification.findAndCountAll({ where, order: [['created_at', 'DESC']], limit: p.limit, offset: p.offset });
      const unread = await m.Notification.count({ where: { user_id: req.user.id, read_at: null } });
      ok(res, rows, { ...pageMeta(p, count), unread });
    },
  },
  { method: 'put', path: '/read-all', summary: 'Mark all as read', async handler(req, res) { await m.Notification.update({ read_at: new Date() }, { where: { user_id: req.user.id, read_at: null } }); ok(res, { done: true }); } },
  { method: 'put', path: '/:id/read', params: v.params.id, summary: 'Mark one as read/unread', async handler(req, res) { const n = await m.Notification.findOne({ where: { id: req.params.id, user_id: req.user.id } }); if (!n) throw ApiError.notFound(); await n.update({ read_at: req.query.unread === 'true' ? null : new Date() }); ok(res, n); } },
  {
    method: 'post', path: '/announce', perms: ['notifications.announce'], body: v.settings.announce, summary: 'Send an internal announcement (optionally to specific roles)',
    async handler(req, res) {
      const payload = { type: 'announcement', title: req.body.title, body: req.body.body || '' };
      const rows = req.body.roles && req.body.roles.length ? await notifyRoles(req.body.roles, payload) : await notify((await m.User.findAll({ where: { status: 'active' }, attributes: ['id'] })).map((u) => u.id), payload);
      await audit(req, 'announcement.sent', 'notification', null, { title: req.body.title, recipients: rows.length });
      created(res, { recipients: rows.length });
    },
  },
]);

const monitoringRoutes = tag('Monitoring', [
  {
    method: 'get', path: '/agents', perms: ['monitoring.view'], summary: 'Live employee board: availability, current call, today\'s calls/talk time, campaign, follow-ups, target progress',
    async handler(req, res) {
      const ids = scopeOf(req.user, 'calls') === 'all' ? null : await teamUserIds(req.user);
      const users = await m.User.findAll({
        where: { status: 'active', ...(ids ? { id: ids } : {}) }, attributes: ['id', 'employee_id', 'first_name', 'last_name', 'availability_status', 'availability_since', 'daily_call_target', 'team_id', 'last_login_at'],
        include: [{ model: m.Department, as: 'department', attributes: ['name'] }, { model: m.VonageExtension, as: 'extension', attributes: ['extension_number', 'device_registration_status'] }, { model: m.Role, as: 'role', attributes: ['key', 'name'], where: { key: { [Op.in]: ['sales_agent', 'team_leader'] } } }],
        order: [['first_name', 'ASC']],
      });
      const uid = users.map((u) => u.id);
      const { start, end } = dayBounds();
      const [stats, active, sessions, fu, camps, logins] = await Promise.all([
        m.CallLog.findAll({ where: { user_id: uid, started_at: { [Op.between]: [start, end] } }, attributes: ['user_id', [m.sequelize.fn('COUNT', m.sequelize.col('id')), 'calls'], [m.sequelize.literal("SUM(direction='outbound')"), 'outbound'], [m.sequelize.literal('SUM(answered_at IS NOT NULL)'), 'connected'], [m.sequelize.fn('SUM', m.sequelize.col('talk_duration_seconds')), 'talk']], group: ['user_id'], raw: true }),
        m.CallLog.findAll({ where: { user_id: uid, status: { [Op.in]: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } }, attributes: ['id', 'user_id', 'status', 'direction', 'started_at', 'answered_at', 'campaign_id'] }),
        m.CampaignSession.findAll({ where: { user_id: uid, status: { [Op.in]: ['active', 'paused'] } }, include: [{ model: m.Campaign, as: 'campaign', attributes: ['id', 'name'] }] }),
        m.FollowUp.findAll({ where: { user_id: uid, status: 'pending' }, attributes: ['user_id', [m.sequelize.fn('COUNT', m.sequelize.col('id')), 'n'], [m.sequelize.literal(`SUM(due_at < UTC_TIMESTAMP())`), 'overdue']], group: ['user_id'], raw: true }),
        m.CampaignAgent.findAll({ where: { user_id: uid, is_active: true }, include: [{ model: m.Campaign, as: 'campaign', attributes: ['name', 'status'], where: { status: 'active' } }] }),
        m.UserSession.findAll({ where: { user_id: uid, ended_at: null }, attributes: ['user_id', [m.sequelize.fn('MIN', m.sequelize.col('started_at')), 'since']], group: ['user_id'], raw: true }),
      ]);
      ok(res, users.map((u) => {
        const s = stats.find((x) => x.user_id === u.id) || {}; const a = active.find((x) => x.user_id === u.id);
        const ses = sessions.find((x) => x.user_id === u.id); const f = fu.find((x) => x.user_id === u.id) || {}; const login = logins.find((x) => x.user_id === u.id);
        return {
          id: u.id, employee_id: u.employee_id, name: `${u.first_name} ${u.last_name || ''}`.trim(), role: u.role.name, department: u.department ? u.department.name : null, team_id: u.team_id,
          extension: u.extension ? u.extension.extension_number : null, deviceStatus: u.extension ? u.extension.device_registration_status : 'unknown',
          availability: u.availability_status, availabilitySince: u.availability_since, loginSince: login ? login.since : null,
          currentCall: a ? { id: a.id, status: a.status, direction: a.direction, startedAt: a.started_at, answeredAt: a.answered_at } : null,
          callsToday: Number(s.calls || 0), connectedToday: Number(s.connected || 0), talkSeconds: Number(s.talk || 0), outboundToday: Number(s.outbound || 0),
          campaign: ses ? ses.campaign.name : (camps.filter((c) => c.user_id === u.id).map((c) => c.campaign.name)[0] || null), sessionStatus: ses ? ses.status : null,
          pendingFollowUps: Number(f.n || 0), overdueFollowUps: Number(f.overdue || 0), dailyTarget: u.daily_call_target, targetProgress: u.daily_call_target ? Math.round((Number(s.outbound || 0) / u.daily_call_target) * 100) : null,
        };
      }));
    },
  },
  {
    method: 'get', path: '/escalations', any: ['escalations.create', 'escalations.approve'], summary: 'Escalations raised by me or awaiting my approval',
    async handler(req, res) {
      const where = req.user.permissions.has('escalations.approve') ? (scopeOf(req.user, 'calls') === 'all' ? {} : { [Op.or]: [{ assigned_to: req.user.id }, { raised_by: req.user.id }] }) : { raised_by: req.user.id };
      if (req.query.status) where.status = req.query.status;
      ok(res, await m.Escalation.findAll({ where, order: [['created_at', 'DESC']], limit: 200, include: [{ model: m.Lead, as: 'lead', attributes: ['id', 'customer_name', 'business_name'] }, { model: m.User, as: 'raiser', attributes: ['id', 'first_name', 'last_name'] }, { model: m.User, as: 'approver', attributes: ['id', 'first_name', 'last_name'] }] }));
    },
  },
  {
    method: 'post', path: '/escalations', perms: ['escalations.create'], body: v.settings.escalation, summary: 'Raise an escalation to my team leader',
    async handler(req, res) {
      const team = req.user.teamId ? await m.Team.findByPk(req.user.teamId) : null;
      const approver = team && team.leader_user_id !== req.user.id ? team.leader_user_id : null;
      const e = await m.Escalation.create({ ...req.body, raised_by: req.user.id, assigned_to: approver });
      if (approver) await notify(approver, { type: 'escalation', title: 'New escalation', body: req.body.reason, link: '/monitoring?tab=escalations' });
      else await notifyRoles(['admin'], { type: 'escalation', title: 'New escalation', body: req.body.reason, link: '/monitoring?tab=escalations' });
      created(res, e);
    },
  },
  {
    method: 'put', path: '/escalations/:id', perms: ['escalations.approve'], params: v.params.id, body: v.settings.resolveEscalation, summary: 'Approve or reject an escalation',
    async handler(req, res) {
      const e = await m.Escalation.findByPk(req.params.id); if (!e) throw ApiError.notFound();
      if (scopeOf(req.user, 'calls') !== 'all' && e.assigned_to !== req.user.id) throw ApiError.forbidden();
      await e.update({ ...req.body, resolved_by: req.user.id, resolved_at: new Date() });
      await notify(e.raised_by, { type: 'escalation', title: `Escalation ${req.body.status}`, body: req.body.resolution_notes || '', link: '/monitoring?tab=escalations' });
      await audit(req, `escalation.${req.body.status}`, 'escalation', e.id); ok(res, e);
    },
  },
]);

module.exports = { recordingRoutes, reportRoutes, followUpRoutes, notificationRoutes, monitoringRoutes };
