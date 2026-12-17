'use strict';
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const { ApiError, sha256, randomToken, logger } = require('../utils');
const { settings } = require('./core');
const agentService = require('./agentService');

/* ------------------------------------------------------------------ permissions cache */
const permCache = new Map(); // role_id -> { keys:Set, at }
async function permissionsForRole(roleId) {
  const hit = permCache.get(roleId);
  if (hit && Date.now() - hit.at < 60000) return hit.keys;
  const role = await m.Role.findByPk(roleId, { include: [{ model: m.Permission, as: 'permissions', through: { attributes: [] } }] });
  const keys = new Set(role ? role.permissions.map((p) => p.key) : []);
  permCache.set(roleId, { keys, at: Date.now() });
  return keys;
}
function clearPermissionCache() { permCache.clear(); }

/* ------------------------------------------------------------------ passwords */
async function validatePasswordPolicy(password) {
  const sec = await settings.get('security');
  const min = Math.max(8, Number(sec.password_min_length) || 8);
  const errors = [];
  if (!password || password.length < min) errors.push(`at least ${min} characters`);
  if (!/[A-Z]/.test(password || '')) errors.push('an uppercase letter');
  if (!/[a-z]/.test(password || '')) errors.push('a lowercase letter');
  if (!/\d/.test(password || '')) errors.push('a number');
  if (errors.length) throw ApiError.badRequest(`Password must contain ${errors.join(', ')}`);
}
const hashPassword = (p) => bcrypt.hash(p, config.security.bcryptRounds);
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', config.security.bcryptRounds);

/* ------------------------------------------------------------------ tokens */
function signAccess(user, sessionUuid) {
  return jwt.sign({ sub: user.id, sid: sessionUuid, typ: 'access' }, config.jwt.accessSecret, { expiresIn: config.jwt.accessTtl, issuer: 'business-dialer' });
}
function verifyAccess(token) {
  const p = jwt.verify(token, config.jwt.accessSecret, { issuer: 'business-dialer' });
  if (p.typ !== 'access') throw new Error('wrong token type');
  return p;
}
async function issueRefresh(userId, sessionId, transaction) {
  const raw = `${randomToken(48)}`;
  const row = await m.RefreshToken.create({
    user_id: userId, session_id: sessionId, token_hash: sha256(`${config.jwt.refreshSecret}:${raw}`),
    expires_at: new Date(Date.now() + config.jwt.refreshTtlDays * 86400000),
  }, { transaction });
  return { raw, row };
}

async function loadAuthUser(userId) {
  const user = await m.User.findByPk(userId, {
    include: [{ model: m.Role, as: 'role' }, { model: m.VonageExtension, as: 'extension' }, { model: m.Team, as: 'team', attributes: ['id', 'name', 'leader_user_id'] }],
  });
  if (!user) return null;
  const permissions = await permissionsForRole(user.role_id);
  return { user, permissions };
}

function profile(user, permissions) {
  const u = user.toJSON();
  return {
    id: u.id, employee_id: u.employee_id, first_name: u.first_name, last_name: u.last_name, full_name: u.full_name, email: u.email,
    role: user.role ? { key: user.role.key, name: user.role.name } : null, team: u.team || null, department_id: u.department_id,
    extension: user.extension ? { extension_number: user.extension.extension_number, device_registration_status: user.extension.device_registration_status } : null,
    availability_status: u.availability_status, must_change_password: u.must_change_password, preferences: u.preferences || {},
    daily_call_target: u.daily_call_target, is_demo: u.is_demo, permissions: [...permissions].sort(),
  };
}

/* ------------------------------------------------------------------ login / refresh / logout */
async function login(email, password, meta = {}) {
  const sec = await settings.get('security');
  const user = await m.User.scope('withSecrets').findOne({ where: { email: String(email || '').toLowerCase().trim() } });
  const generic = ApiError.unauthorized('Invalid email or password');
  if (!user) { await bcrypt.compare(String(password || ''), DUMMY_HASH); throw generic; } // equalise timing
  if (user.locked_until && user.locked_until > new Date()) {
    throw new ApiError(423, 'Account temporarily locked after repeated failed sign-in attempts. Try again later or contact an administrator.', 'ACCOUNT_LOCKED');
  }
  const okPw = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!okPw) {
    const attempts = user.failed_login_attempts + 1;
    const lock = attempts >= (sec.max_failed_logins || 5);
    await user.update({ failed_login_attempts: lock ? 0 : attempts, locked_until: lock ? new Date(Date.now() + (sec.lockout_minutes || 15) * 60000) : null });
    await m.AuditLog.create({ user_id: user.id, action: lock ? 'auth.account_locked' : 'auth.login_failed', entity_type: 'user', entity_id: String(user.id), ip_address: meta.ip, user_agent: meta.userAgent, details: { attempts } });
    throw generic;
  }
  if (user.status !== 'active') throw new ApiError(403, 'This account is deactivated. Contact an administrator.', 'ACCOUNT_INACTIVE');

  const sessionUuid = crypto.randomUUID();
  const result = await m.sequelize.transaction(async (transaction) => {
    const session = await m.UserSession.create({ user_id: user.id, session_uuid: sessionUuid, ip_address: meta.ip, user_agent: (meta.userAgent || '').slice(0, 255), started_at: new Date(), last_seen_at: new Date() }, { transaction });
    const { raw } = await issueRefresh(user.id, session.id, transaction);
    await user.update({ failed_login_attempts: 0, locked_until: null, last_login_at: new Date(), last_seen_at: new Date() }, { transaction });
    await m.AuditLog.create({ user_id: user.id, action: 'auth.login', entity_type: 'user', entity_id: String(user.id), ip_address: meta.ip, user_agent: meta.userAgent }, { transaction });
    return { session, refreshToken: raw };
  });
  await agentService.setStatus(user.id, 'available', { reason: 'login', sessionId: result.session.id });
  const { user: fresh, permissions } = await loadAuthUser(user.id);
  return { accessToken: signAccess(user, sessionUuid), refreshToken: result.refreshToken, user: profile(fresh, permissions) };
}

async function refresh(rawToken) {
  if (!rawToken) throw ApiError.unauthorized('Session expired');
  const row = await m.RefreshToken.findOne({ where: { token_hash: sha256(`${config.jwt.refreshSecret}:${rawToken}`) }, include: [{ model: m.UserSession, as: 'session' }] });
  if (!row) throw ApiError.unauthorized('Session expired');
  if (row.revoked_at) {
    // Reuse of a rotated token: assume theft, end the whole session.
    await endSession(row.session_id, 'refresh_token_reuse');
    throw ApiError.unauthorized('Session expired');
  }
  if (row.expires_at < new Date() || !row.session || row.session.ended_at) throw ApiError.unauthorized('Session expired');
  const sec = await settings.get('security');
  const idleMs = (sec.session_idle_timeout_minutes || 480) * 60000;
  if (row.session.last_seen_at && Date.now() - row.session.last_seen_at.getTime() > idleMs) {
    await endSession(row.session_id, 'idle_timeout');
    throw ApiError.unauthorized('Session expired due to inactivity');
  }
  const auth = await loadAuthUser(row.user_id);
  if (!auth || auth.user.status !== 'active') { await endSession(row.session_id, 'user_inactive'); throw ApiError.unauthorized('Account inactive'); }
  const next = await m.sequelize.transaction(async (transaction) => {
    const issued = await issueRefresh(row.user_id, row.session_id, transaction);
    await row.update({ revoked_at: new Date(), replaced_by_id: issued.row.id }, { transaction });
    await row.session.update({ last_seen_at: new Date() }, { transaction });
    return issued.raw;
  });
  return { accessToken: signAccess(auth.user, row.session.session_uuid), refreshToken: next, user: profile(auth.user, auth.permissions) };
}

async function endSession(sessionId, reason) {
  const session = await m.UserSession.findByPk(sessionId);
  if (!session) return;
  await m.RefreshToken.update({ revoked_at: new Date() }, { where: { session_id: sessionId, revoked_at: null } });
  if (!session.ended_at) await session.update({ ended_at: new Date(), end_reason: reason });
  const stillActive = await m.UserSession.count({ where: { user_id: session.user_id, ended_at: null } });
  if (!stillActive) await agentService.setStatus(session.user_id, 'offline', { reason });
}

async function logout(sessionUuid) {
  const session = await m.UserSession.findOne({ where: { session_uuid: sessionUuid } });
  if (session) await endSession(session.id, 'logout');
}

/* ------------------------------------------------------------------ password reset */
async function forgotPassword(email, meta = {}) {
  const user = await m.User.findOne({ where: { email: String(email || '').toLowerCase().trim(), status: 'active' } });
  if (!user) return { token: null };
  const token = randomToken(32);
  await m.User.update({ password_reset_token_hash: sha256(token), password_reset_expires_at: new Date(Date.now() + 30 * 60000) }, { where: { id: user.id } });
  await m.AuditLog.create({ user_id: user.id, action: 'auth.password_reset_requested', entity_type: 'user', entity_id: String(user.id), ip_address: meta.ip });
  const url = `${config.clientUrl}/reset-password?token=${encodeURIComponent(token)}`;
  // No email provider is bundled (see docs/DEPLOYMENT.md). The link is logged outside production only.
  if (!config.isProduction) logger.info('password reset link (development only)', { email: user.email, url });
  return { token, url, userId: user.id };
}

async function resetPassword(token, newPassword) {
  const user = await m.User.scope('withSecrets').findOne({ where: { password_reset_token_hash: sha256(String(token || '')), password_reset_expires_at: { [Op.gt]: new Date() } } });
  if (!user) throw ApiError.badRequest('This reset link is invalid or has expired');
  await validatePasswordPolicy(newPassword);
  await user.update({ password_hash: await hashPassword(newPassword), password_reset_token_hash: null, password_reset_expires_at: null, password_changed_at: new Date(), must_change_password: false, failed_login_attempts: 0, locked_until: null });
  const sessions = await m.UserSession.findAll({ where: { user_id: user.id, ended_at: null } });
  for (const s of sessions) await endSession(s.id, 'password_reset');
  await m.AuditLog.create({ user_id: user.id, action: 'auth.password_reset', entity_type: 'user', entity_id: String(user.id) });
}

async function changePassword(userId, current, next) {
  const user = await m.User.scope('withSecrets').findByPk(userId);
  if (!user || !(await bcrypt.compare(String(current || ''), user.password_hash))) throw ApiError.badRequest('Current password is incorrect');
  await validatePasswordPolicy(next);
  await user.update({ password_hash: await hashPassword(next), password_changed_at: new Date(), must_change_password: false });
  await m.AuditLog.create({ user_id: user.id, action: 'auth.password_changed', entity_type: 'user', entity_id: String(user.id) });
}

module.exports = {
  login, refresh, logout, endSession, forgotPassword, resetPassword, changePassword, verifyAccess, loadAuthUser, profile,
  permissionsForRole, clearPermissionCache, hashPassword, validatePasswordPolicy,
};
