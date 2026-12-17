'use strict';
/**
 * Cross-cutting services: realtime (Socket.IO bridge), settings, audit, notifications, data scoping.
 */
const { Op } = require('sequelize');
const m = require('../models');
const { DEFAULT_SETTINGS } = require('../constants');
const { logger, maskPhone } = require('../utils');

/* ------------------------------------------------------------------ realtime */
let io = null;
const realtime = {
  attach(server) { io = server; },
  toUser(userId, event, payload) { if (io) io.to(`user:${userId}`).emit(event, payload); },
  toMonitors(teamId, event, payload) {
    if (!io) return;
    io.to('monitor:all').emit(event, payload);
    if (teamId) io.to(`monitor:team:${teamId}`).emit(event, payload);
  },
  broadcast(event, payload) { if (io) io.emit(event, payload); },
};

/* ------------------------------------------------------------------ settings (cached) */
let settingsCache = null; let settingsLoadedAt = 0;
const settings = {
  async all() {
    if (!settingsCache || Date.now() - settingsLoadedAt > 30000) {
      const rows = await m.CompanySetting.findAll();
      settingsCache = { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) };
      for (const r of rows) settingsCache[r.key] = { ...(DEFAULT_SETTINGS[r.key] || {}), ...(r.value || {}) };
      settingsLoadedAt = Date.now();
    }
    return settingsCache;
  },
  async get(key) { return (await this.all())[key] || {}; },
  async set(key, value, userId) {
    const current = await this.get(key);
    const merged = { ...current, ...value };
    await m.CompanySetting.upsert({ key, value: merged, updated_by: userId || null });
    settingsCache = null;
    return merged;
  },
  invalidate() { settingsCache = null; },
};

/* ------------------------------------------------------------------ audit */
async function audit(req, action, entityType, entityId, details) {
  try {
    await m.AuditLog.create({
      user_id: req && req.user ? req.user.id : null, action, entity_type: entityType || null,
      entity_id: entityId != null ? String(entityId) : null,
      ip_address: req ? (req.ip || null) : null, user_agent: req && req.get ? (req.get('user-agent') || '').slice(0, 255) : null,
      details: details || null,
    });
  } catch (err) { logger.error('audit log failed', { action, error: err.message }); }
}

/* ------------------------------------------------------------------ notifications */
async function notify(userIds, { type = 'system', title, body, link, data, isDemo = false }) {
  const ids = [...new Set([].concat(userIds).filter(Boolean))];
  if (!ids.length) return [];
  const rows = await m.Notification.bulkCreate(ids.map((user_id) => ({ user_id, type, title, body, link, data, is_demo: isDemo })));
  rows.forEach((n) => realtime.toUser(n.user_id, 'notification', n.toJSON()));
  return rows;
}
async function notifyRoles(roleKeys, payload) {
  const users = await m.User.findAll({ attributes: ['id'], include: [{ model: m.Role, as: 'role', where: { key: roleKeys }, attributes: [] }], where: { status: 'active' } });
  return notify(users.map((u) => u.id), payload);
}

/* ------------------------------------------------------------------ data scoping (row-level security) */
/** Returns 'all' | 'team' | 'own' for a resource based on <resource>.view_all / view_team / view_own permissions. */
function scopeOf(user, resource) {
  if (user.permissions.has(`${resource}.view_all`)) return 'all';
  if (user.permissions.has(`${resource}.view_team`)) return 'team';
  if (user.permissions.has(`${resource}.view_own`) || user.permissions.has(`${resource}.manage_own`)) return 'own';
  return 'none';
}
/** IDs of users this user may see for team scope: members of teams they lead + their own team when leader. */
async function teamUserIds(user) {
  if (user._teamIds) return user._teamIds;
  const teams = await m.Team.findAll({ where: { leader_user_id: user.id }, attributes: ['id'] });
  const teamIds = teams.map((t) => t.id);
  const members = teamIds.length ? await m.User.findAll({ where: { team_id: teamIds }, attributes: ['id'], paranoid: false }) : [];
  user._teamIds = [...new Set([user.id, ...members.map((u) => u.id)])];
  return user._teamIds;
}
/** Sequelize `where` fragment restricting `field` (a user-id column) to the caller's scope. */
async function scopeWhere(user, resource, field = 'user_id') {
  const scope = scopeOf(user, resource);
  if (scope === 'all') return {};
  if (scope === 'team') return { [field]: { [Op.in]: await teamUserIds(user) } };
  if (scope === 'own') return { [field]: user.id };
  return { [field]: -1 };
}
async function canAccessUserRecord(user, resource, ownerId) {
  const scope = scopeOf(user, resource);
  if (scope === 'all') return true;
  if (scope === 'own') return ownerId === user.id;
  if (scope === 'team') return (await teamUserIds(user)).includes(ownerId);
  return false;
}
/** Phone masking: users without phone.unmask see masked numbers when masking is enabled. */
async function phoneMasker(user) {
  const sec = await settings.get('security');
  const mask = sec.mask_phone_numbers && !user.permissions.has('phone.unmask');
  return (v) => (mask ? maskPhone(v) : v);
}
async function maskFields(user, rows, fields) {
  const fn = await phoneMasker(user);
  const apply = (r) => { const o = r && r.toJSON ? r.toJSON() : { ...r }; fields.forEach((f) => { if (o[f]) o[f] = fn(o[f]); }); return o; };
  return Array.isArray(rows) ? rows.map(apply) : apply(rows);
}

module.exports = { realtime, settings, audit, notify, notifyRoles, scopeOf, teamUserIds, scopeWhere, canAccessUserRecord, phoneMasker, maskFields };
