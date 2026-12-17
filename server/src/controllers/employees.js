'use strict';
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, sorting, randomToken } = require('../utils');
const { audit, scopeOf, teamUserIds, realtime } = require('../services/core');
const authService = require('../services/authService');
const agentService = require('../services/agentService');
const vonage = require('../integrations/vonage');

const USER_INCLUDE = [
  { model: m.Role, as: 'role', attributes: ['id', 'key', 'name'] }, { model: m.Department, as: 'department', attributes: ['id', 'name'] },
  { model: m.Team, as: 'team', attributes: ['id', 'name', 'leader_user_id'] }, { model: m.VonageExtension, as: 'extension', attributes: ['id', 'extension_number', 'display_name', 'device_registration_status'] },
];

async function visibleUserIds(user) {
  if (user.permissions.has('employees.manage') || scopeOf(user, 'reports') === 'all') return null;
  return teamUserIds(user);
}
async function assertManageableRole(req, roleId) {
  const role = await m.Role.findByPk(roleId);
  if (!role) throw ApiError.badRequest('Invalid role');
  if (role.key === 'super_admin' && req.user.role !== 'super_admin') throw ApiError.forbidden('Only a Super Admin can grant the Super Admin role');
  return role;
}
const tempPassword = () => `Tmp-${randomToken(9)}9a`;

async function setExtension(userId, extensionId, req) {
  await m.sequelize.transaction(async (transaction) => {
    await m.VonageExtension.update({ user_id: null }, { where: { user_id: userId }, transaction });
    if (extensionId) {
      const ext = await m.VonageExtension.findByPk(extensionId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!ext) throw ApiError.notFound('Extension not found');
      if (ext.user_id && ext.user_id !== userId) throw ApiError.conflict(`Extension ${ext.extension_number} is already associated with another employee`);
      await ext.update({ user_id: userId }, { transaction });
    }
  });
  await audit(req, 'employee.extension_mapped', 'user', userId, { extensionId });
}

const routes = [
  {
    method: 'get', path: '/', any: ['employees.view', 'employees.manage', 'monitoring.view'], summary: 'List employees (team leaders see their team)',
    async handler(req, res) {
      const q = req.query; const p = paging(q, { defaultSize: 50 });
      const where = {};
      const ids = await visibleUserIds(req.user);
      if (ids) where.id = ids;
      if (q.status) where.status = q.status;
      if (q.roleId) where.role_id = Number(q.roleId);
      if (q.departmentId) where.department_id = Number(q.departmentId);
      if (q.teamId) where.team_id = Number(q.teamId);
      if (q.q) where[Op.or] = ['first_name', 'last_name', 'email', 'employee_id'].map((f) => ({ [f]: { [Op.like]: `%${q.q}%` } }));
      const { rows, count } = await m.User.findAndCountAll({ where, include: USER_INCLUDE, limit: p.limit, offset: p.offset, order: sorting(q, ['first_name', 'employee_id', 'created_at', 'last_login_at'], ['first_name', 'ASC']), distinct: true });
      ok(res, rows, pageMeta(p, count));
    },
  },
  {
    method: 'get', path: '/options', summary: 'Lightweight list of active employees for pickers (scoped)',
    async handler(req, res) {
      const ids = await visibleUserIds(req.user);
      const rows = await m.User.findAll({ where: { status: 'active', ...(ids ? { id: ids } : {}) }, attributes: ['id', 'first_name', 'last_name', 'employee_id', 'team_id', 'department_id'], include: [{ model: m.Role, as: 'role', attributes: ['key', 'name'] }], order: [['first_name', 'ASC']] });
      ok(res, rows.map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name || ''}`.trim(), employee_id: u.employee_id, role: u.role && u.role.key, team_id: u.team_id, department_id: u.department_id })));
    },
  },
  {
    method: 'post', path: '/', perms: ['employees.manage'], body: v.employee.create, summary: 'Create an employee (admin-controlled registration; returns a one-time temporary password if none given)',
    async handler(req, res) {
      await assertManageableRole(req, req.body.role_id);
      const password = req.body.password || tempPassword();
      if (req.body.password) await authService.validatePasswordPolicy(password);
      const user = await m.User.create({
        employee_id: req.body.employee_id, first_name: req.body.first_name, last_name: req.body.last_name || null, email: req.body.email.toLowerCase(), phone: req.body.phone || null,
        role_id: req.body.role_id, department_id: req.body.department_id || null, team_id: req.body.team_id || null, daily_call_target: req.body.daily_call_target || 0,
        password_hash: await authService.hashPassword(password), must_change_password: true, password_changed_at: new Date(),
      });
      if (req.body.extension_id) await setExtension(user.id, req.body.extension_id, req);
      await audit(req, 'employee.created', 'user', user.id, { email: user.email, role_id: user.role_id });
      created(res, { user: await m.User.findByPk(user.id, { include: USER_INCLUDE }), temporaryPassword: req.body.password ? undefined : password });
    },
  },
  {
    method: 'get', path: '/:id', any: ['employees.view', 'employees.manage'], params: v.params.id, summary: 'Employee details',
    async handler(req, res) {
      const ids = await visibleUserIds(req.user);
      if (ids && !ids.includes(req.params.id)) throw ApiError.forbidden();
      const u = await m.User.findByPk(req.params.id, { include: [...USER_INCLUDE, { model: m.Campaign, as: 'campaigns', attributes: ['id', 'name', 'status'], through: { attributes: [] } }] });
      if (!u) throw ApiError.notFound();
      ok(res, u);
    },
  },
  {
    method: 'put', path: '/:id', any: ['employees.manage', 'teams.manage_targets'], params: v.params.id, body: v.employee.update, summary: 'Update employee (team leaders may only change daily targets of their team)',
    async handler(req, res) {
      const u = await m.User.findByPk(req.params.id);
      if (!u) throw ApiError.notFound();
      let body = req.body;
      if (!req.user.permissions.has('employees.manage')) {
        if (!(await teamUserIds(req.user)).includes(u.id)) throw ApiError.forbidden();
        body = { daily_call_target: req.body.daily_call_target };
      }
      if (body.role_id) {
        await assertManageableRole(req, body.role_id);
        const current = await m.Role.findByPk(u.role_id);
        if (current.key === 'super_admin' && req.user.role !== 'super_admin') throw ApiError.forbidden();
      }
      if (body.status === 'inactive' && u.id === req.user.id) throw ApiError.badRequest('You cannot deactivate your own account');
      if (body.email) body.email = body.email.toLowerCase();
      await u.update(body);
      if (body.status === 'inactive') {
        const sessions = await m.UserSession.findAll({ where: { user_id: u.id, ended_at: null } });
        for (const s of sessions) await authService.endSession(s.id, 'deactivated');
      }
      authService.clearPermissionCache();
      await audit(req, 'employee.updated', 'user', u.id, body);
      ok(res, await m.User.findByPk(u.id, { include: USER_INCLUDE }));
    },
  },
  {
    method: 'post', path: '/:id/reset-password', perms: ['employees.manage'], params: v.params.id, body: v.employee.resetPassword, summary: 'Reset an employee password (forces change at next login)',
    async handler(req, res) {
      const u = await m.User.findByPk(req.params.id, { include: [{ model: m.Role, as: 'role' }] });
      if (!u) throw ApiError.notFound();
      if (u.role.key === 'super_admin' && req.user.role !== 'super_admin') throw ApiError.forbidden();
      const password = req.body.password || tempPassword();
      if (req.body.password) await authService.validatePasswordPolicy(password);
      await m.User.update({ password_hash: await authService.hashPassword(password), must_change_password: true, failed_login_attempts: 0, locked_until: null, password_changed_at: new Date() }, { where: { id: u.id } });
      const sessions = await m.UserSession.findAll({ where: { user_id: u.id, ended_at: null } });
      for (const s of sessions) await authService.endSession(s.id, 'password_reset_by_admin');
      await audit(req, 'employee.password_reset', 'user', u.id);
      ok(res, { temporaryPassword: req.body.password ? undefined : password });
    },
  },
  {
    method: 'put', path: '/:id/extension', perms: ['extensions.manage'], params: v.params.id, body: v.employee.extension, summary: 'Associate (or clear) a Vonage extension for an employee — local mapping only, no change at Vonage',
    async handler(req, res) { await setExtension(req.params.id, req.body.extension_id, req); ok(res, await m.User.findByPk(req.params.id, { include: USER_INCLUDE })); },
  },
];

const teamRoutes = [
  { method: 'get', path: '/teams', summary: 'List teams', async handler(req, res) { ok(res, await m.Team.findAll({ include: [{ model: m.User, as: 'leader', attributes: ['id', 'first_name', 'last_name'] }, { model: m.Department, as: 'department', attributes: ['id', 'name'] }], order: [['name', 'ASC']] })); } },
  { method: 'post', path: '/teams', perms: ['departments.manage'], body: v.employee.team, summary: 'Create team', async handler(req, res) { const t = await m.Team.create(req.body); await audit(req, 'team.created', 'team', t.id); created(res, t); } },
  {
    method: 'put', path: '/teams/:id', any: ['departments.manage', 'teams.manage_targets'], params: v.params.id, body: v.employee.team.partial(), summary: 'Update team (team leaders may update their team target)',
    async handler(req, res) {
      const t = await m.Team.findByPk(req.params.id); if (!t) throw ApiError.notFound();
      const body = req.user.permissions.has('departments.manage') ? req.body : (t.leader_user_id === req.user.id ? { daily_call_target: req.body.daily_call_target } : null);
      if (!body) throw ApiError.forbidden();
      await t.update(body); await audit(req, 'team.updated', 'team', t.id, body); ok(res, t);
    },
  },
  { method: 'get', path: '/departments', summary: 'List departments', async handler(req, res) { ok(res, await m.Department.findAll({ order: [['name', 'ASC']] })); } },
  { method: 'post', path: '/departments', perms: ['departments.manage'], body: v.employee.department, summary: 'Create department', async handler(req, res) { const d = await m.Department.create(req.body); await audit(req, 'department.created', 'department', d.id); created(res, d); } },
  { method: 'put', path: '/departments/:id', perms: ['departments.manage'], params: v.params.id, body: v.employee.department, summary: 'Update department', async handler(req, res) { const d = await m.Department.findByPk(req.params.id); if (!d) throw ApiError.notFound(); await d.update(req.body); ok(res, d); } },
  {
    method: 'get', path: '/extensions', any: ['extensions.manage', 'employees.view'], summary: 'Vonage extensions known locally and their mapping',
    async handler(req, res) { ok(res, await m.VonageExtension.findAll({ include: [{ model: m.User, as: 'user', attributes: ['id', 'first_name', 'last_name', 'employee_id'] }], order: [['extension_number', 'ASC']] })); },
  },
  {
    method: 'get', path: '/extensions/preview-sync', perms: ['extensions.manage'], summary: 'Preview extensions from the Vonage Provisioning API (read-only, nothing saved)',
    async handler(req, res) {
      if (config.telephonyMode !== 'live') throw new ApiError(400, 'Extension sync requires TELEPHONY_MODE=live', 'LIVE_MODE_REQUIRED');
      const list = await vonage.provisioning.listAllExtensions();
      const local = new Set((await m.VonageExtension.findAll({ attributes: ['extension_number'] })).map((e) => e.extension_number));
      ok(res, list.map(vonage.provisioning.toLocalExtension).map((e) => ({ ...e, isNew: !local.has(e.extension_number) })));
    },
  },
  {
    method: 'post', path: '/extensions/sync', perms: ['extensions.manage'], body: v.z.object({ confirm: v.z.literal(true) }), summary: 'Import extensions from Vonage into the local directory (requires explicit confirmation; reads only)',
    async handler(req, res) {
      if (config.telephonyMode !== 'live') throw new ApiError(400, 'Extension sync requires TELEPHONY_MODE=live', 'LIVE_MODE_REQUIRED');
      const r = await vonage.callSync.syncExtensions({ triggeredBy: req.user.id });
      await audit(req, 'vonage.extensions_synced', 'vonage_extension', null, r); ok(res, r);
    },
  },
  {
    method: 'post', path: '/extensions/manual', perms: ['extensions.manage'], body: v.employee.manualExtension, summary: 'Add an extension number manually (local directory only)',
    async handler(req, res) { const e = await m.VonageExtension.create({ ...req.body, is_demo: config.telephonyMode === 'mock', dids: [], handsets: [] }); await audit(req, 'extension.created_manual', 'vonage_extension', e.id); created(res, e); },
  },
  {
    method: 'get', path: '/roles', any: ['employees.manage', 'roles.manage', 'employees.view'], summary: 'Roles with their permissions',
    async handler(req, res) { ok(res, await m.Role.findAll({ include: [{ model: m.Permission, as: 'permissions', attributes: ['key'], through: { attributes: [] } }], order: [['id', 'ASC']] })); },
  },
  { method: 'get', path: '/permissions', perms: ['roles.manage'], summary: 'All permissions grouped by module', async handler(req, res) { ok(res, await m.Permission.findAll({ order: [['module', 'ASC'], ['key', 'ASC']] })); } },
  {
    method: 'put', path: '/roles/:id/permissions', perms: ['roles.manage'], params: v.params.id, body: v.settings.role, summary: 'Replace the permission set of a role (Super Admin role cannot be reduced)',
    async handler(req, res) {
      const role = await m.Role.findByPk(req.params.id); if (!role) throw ApiError.notFound();
      if (role.key === 'super_admin') throw ApiError.badRequest('The Super Admin role always has every permission');
      const perms = await m.Permission.findAll({ where: { key: req.body.permissions } });
      await m.sequelize.transaction(async (transaction) => {
        await m.RolePermission.destroy({ where: { role_id: role.id }, transaction });
        await m.RolePermission.bulkCreate(perms.map((p) => ({ role_id: role.id, permission_id: p.id })), { transaction });
      });
      authService.clearPermissionCache();
      await audit(req, 'role.permissions_updated', 'role', role.id, { permissions: perms.map((p) => p.key) });
      ok(res, { role: role.key, permissions: perms.map((p) => p.key) });
    },
  },
  {
    method: 'put', path: '/me/status', body: v.status.set, summary: 'Set own application availability status',
    async handler(req, res) {
      const active = await m.CallLog.count({ where: { user_id: req.user.id, status: { [Op.in]: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } } });
      if (active) throw ApiError.conflict('Your status is "On Call" while a call is active');
      const pending = req.body.status === 'available' ? await m.CallLog.count({ where: { user_id: req.user.id, disposition_status: 'pending', campaign_id: { [Op.ne]: null } } }) : 0;
      if (pending) throw ApiError.conflict('Submit pending campaign call dispositions before becoming available');
      const session = await m.UserSession.findOne({ where: { session_uuid: req.user.sessionUuid } });
      await agentService.setStatus(req.user.id, req.body.status, { reason: 'manual', sessionId: session ? session.id : null });
      realtime.toUser(req.user.id, 'agent:status', { userId: req.user.id, status: req.body.status });
      ok(res, { status: req.body.status });
    },
  },
];

module.exports = { routes: routes.map((r) => ({ ...r, tag: 'Employees' })), teamRoutes: teamRoutes.map((r) => ({ ...r, tag: 'Organisation' })) };
