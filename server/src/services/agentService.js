'use strict';
/** Application availability (separate from Vonage extension/device registration status). */
const m = require('../models');
const { AGENT_STATUSES } = require('../constants');
const { ApiError } = require('../utils');
const { realtime } = require('./core');

async function setStatus(userId, status, { reason, sessionId, transaction, onlyIf } = {}) {
  if (!AGENT_STATUSES.includes(status)) throw ApiError.badRequest(`Invalid status ${status}`);
  const user = await m.User.findByPk(userId, { transaction });
  if (!user) return null;
  if (onlyIf && !onlyIf.includes(user.availability_status)) return user;
  if (user.availability_status === status) return user;
  const now = new Date();
  const open = await m.AgentStatusLog.findOne({ where: { user_id: userId, ended_at: null }, order: [['started_at', 'DESC']], transaction });
  if (open) await open.update({ ended_at: now, duration_seconds: Math.max(0, Math.round((now - open.started_at) / 1000)) }, { transaction });
  await m.AgentStatusLog.create({ user_id: userId, session_id: sessionId || null, status, started_at: now, reason: reason || null }, { transaction });
  await user.update({ availability_status: status, availability_since: now }, { transaction });
  const payload = { userId, status, since: now.toISOString(), reason: reason || null };
  realtime.toUser(userId, 'agent:status', payload);
  realtime.toMonitors(user.team_id, 'agent:status', payload);
  return user;
}

module.exports = { setStatus };
