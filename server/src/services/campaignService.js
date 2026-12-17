'use strict';
/**
 * Campaigns, campaign lead queues and dialing sessions (manual / preview / power).
 * Predictive dialing is intentionally not implemented. Power-mode auto-dial is OFF by default and only
 * allowed when the campaign enables it AND an administrator has set calling.auto_dial_verified.
 */
const { Op, QueryTypes } = require('sequelize');
const m = require('../models');
const { ApiError, dayBounds, sqlDates } = require('../utils');
const { settings, notify, realtime } = require('./core');
const leadService = require('./leadService');

const LOCK_MINUTES = 15;
const FIELDS = ['name', 'description', 'status', 'priority', 'start_date', 'end_date', 'calling_hours_start', 'calling_hours_end', 'calling_days',
  'max_attempts', 'retry_interval_minutes', 'daily_target', 'dialing_mode', 'auto_dial_enabled', 'auto_dial_delay_seconds', 'require_disposition', 'distribution_method', 'script_id'];

async function get(id) {
  const c = await m.Campaign.findByPk(id, {
    include: [
      { model: m.User, as: 'agents', attributes: ['id', 'first_name', 'last_name', 'employee_id'], through: { attributes: ['daily_target', 'is_active'] } },
      { model: m.CallScript, as: 'script' }, { model: m.DispositionType, as: 'dispositions', attributes: ['id', 'name'], through: { attributes: [] } },
    ],
  });
  if (!c) throw ApiError.notFound('Campaign not found');
  return c;
}

async function save(data, user, existing) {
  const fields = {}; FIELDS.forEach((k) => { if (data[k] !== undefined) fields[k] = data[k]; });
  if (fields.calling_hours_start && fields.calling_hours_end && fields.calling_hours_start >= fields.calling_hours_end) throw ApiError.badRequest('Calling hours end must be after start');
  if (fields.start_date && fields.end_date && fields.start_date > fields.end_date) throw ApiError.badRequest('End date must be after start date');
  return m.sequelize.transaction(async (transaction) => {
    let c = existing;
    if (c) await c.update(fields, { transaction });
    else {
      const d = await settings.get('campaign_defaults');
      c = await m.Campaign.create({ max_attempts: d.max_attempts, retry_interval_minutes: d.retry_interval_minutes, daily_target: d.daily_target, auto_dial_delay_seconds: d.auto_dial_delay_seconds, calling_days: [1, 2, 3, 4, 5, 6], ...fields, created_by: user.id }, { transaction });
    }
    if (Array.isArray(data.agent_ids)) {
      const before = (await m.CampaignAgent.findAll({ where: { campaign_id: c.id }, transaction })).map((a) => a.user_id);
      await m.CampaignAgent.destroy({ where: { campaign_id: c.id, user_id: { [Op.notIn]: data.agent_ids.length ? data.agent_ids : [0] } }, transaction });
      for (const uid of data.agent_ids) await m.CampaignAgent.findOrCreate({ where: { campaign_id: c.id, user_id: uid }, defaults: { campaign_id: c.id, user_id: uid }, transaction });
      c._newAgents = data.agent_ids.filter((u) => !before.includes(u));
    }
    if (Array.isArray(data.disposition_ids)) {
      await m.CampaignDisposition.destroy({ where: { campaign_id: c.id }, transaction });
      if (data.disposition_ids.length) await m.CampaignDisposition.bulkCreate(data.disposition_ids.map((id) => ({ campaign_id: c.id, disposition_type_id: id })), { transaction });
    }
    return c;
  }).then(async (c) => {
    if (c._newAgents && c._newAgents.length) await notify(c._newAgents, { type: 'campaign_assigned', title: 'Added to a campaign', body: c.name, link: `/campaigns/${c.id}` });
    return get(c.id);
  });
}

async function addLeads(campaign, { leadIds, assign, method, userIds }, user) {
  const leads = await m.Lead.findAll({ where: { id: leadIds, is_archived: false } });
  let added = 0;
  for (const l of leads) {
    const [, created] = await m.CampaignLead.findOrCreate({ where: { campaign_id: campaign.id, lead_id: l.id }, defaults: { campaign_id: campaign.id, lead_id: l.id, assigned_user_id: l.assigned_user_id, status: l.contact_permission === 'revoked' ? 'do_not_call' : 'pending' } });
    if (created) added += 1;
    if (!l.campaign_id) await l.update({ campaign_id: campaign.id });
  }
  let distribution = null;
  if (assign) {
    const agentIds = userIds && userIds.length ? userIds : (await m.CampaignAgent.findAll({ where: { campaign_id: campaign.id, is_active: true } })).map((a) => a.user_id);
    if (!agentIds.length) throw ApiError.badRequest('The campaign has no agents to distribute leads to');
    const dm = method || (campaign.distribution_method === 'manual' ? 'round_robin' : campaign.distribution_method);
    distribution = await leadService.distribute(leads.map((l) => l.id), agentIds, dm, user);
  }
  return { added, distribution };
}

async function removeLead(campaign, leadId) {
  await m.CampaignLead.update({ status: 'removed', locked_by_user_id: null }, { where: { campaign_id: campaign.id, lead_id: leadId } });
}

async function queueStats(campaignId, userId) {
  const base = { campaign_id: campaignId };
  const mine = userId ? { [Op.or]: [{ assigned_user_id: userId }, { assigned_user_id: null }] } : {};
  const counts = await m.CampaignLead.findAll({ where: { ...base, ...mine }, attributes: ['status', [m.sequelize.fn('COUNT', m.sequelize.col('id')), 'n']], group: ['status'], raw: true });
  const by = Object.fromEntries(counts.map((r) => [r.status, Number(r.n)]));
  const ready = await m.CampaignLead.count({ where: { ...base, status: 'pending', [Op.and]: [mine, { [Op.or]: [{ next_attempt_at: null }, { next_attempt_at: { [Op.lte]: new Date() } }] }] } });
  return { pending: by.pending || 0, ready, inProgress: by.in_progress || 0, completed: by.completed || 0, exhausted: by.exhausted || 0, doNotCall: by.do_not_call || 0, total: Object.values(by).reduce((a, b) => a + b, 0) - (by.removed || 0) };
}

/* ------------------------------------------------------------------ sessions */
async function assertMember(campaignId, user) {
  const member = await m.CampaignAgent.findOne({ where: { campaign_id: campaignId, user_id: user.id, is_active: true } });
  if (!member) throw ApiError.forbidden('You are not assigned to this campaign');
}

async function startSession(campaignId, user, mode) {
  const campaign = await m.Campaign.findByPk(campaignId);
  if (!campaign) throw ApiError.notFound('Campaign not found');
  if (campaign.status !== 'active') throw ApiError.conflict(`Campaign is ${campaign.status}`);
  await assertMember(campaignId, user);
  const open = await m.CampaignSession.findOne({ where: { user_id: user.id, status: { [Op.in]: ['active', 'paused'] } } });
  if (open && open.campaign_id !== campaign.id) throw ApiError.conflict('Stop your current campaign session first');
  if (open) return open.update({ status: 'active', mode: mode || open.mode });
  return m.CampaignSession.create({ campaign_id: campaign.id, user_id: user.id, status: 'active', mode: mode || campaign.dialing_mode, started_at: new Date() });
}

async function sessionFor(user, sessionId) {
  const s = await m.CampaignSession.findByPk(sessionId);
  if (!s || s.user_id !== user.id) throw ApiError.notFound('Session not found');
  return s;
}

async function releaseLock(session, userId, transaction) {
  if (session.current_campaign_lead_id) {
    await m.CampaignLead.update({ locked_by_user_id: null, locked_at: null, status: 'pending' }, { where: { id: session.current_campaign_lead_id, locked_by_user_id: userId, status: 'in_progress' }, transaction });
    const cl = await m.CampaignLead.findByPk(session.current_campaign_lead_id, { transaction });
    if (cl && cl.locked_by_user_id === userId && cl.status === 'pending') await cl.update({ locked_by_user_id: null, locked_at: null }, { transaction });
  }
}

async function setSessionStatus(user, sessionId, action) {
  const s = await sessionFor(user, sessionId);
  if (s.status === 'stopped') throw ApiError.conflict('Session already stopped');
  const now = new Date();
  if (action === 'pause' && s.status === 'active') await s.update({ status: 'paused', paused_at: now });
  else if (action === 'resume' && s.status === 'paused') await s.update({ status: 'active', paused_at: null, total_paused_seconds: s.total_paused_seconds + Math.round((now - s.paused_at) / 1000) });
  else if (action === 'stop') {
    await m.sequelize.transaction(async (transaction) => {
      const active = await m.CallLog.count({ where: { user_id: user.id, campaign_lead_id: s.current_campaign_lead_id || 0, status: { [Op.in]: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } }, transaction });
      if (!active) await releaseLock(s, user.id, transaction);
      await s.update({ status: 'stopped', ended_at: now, current_campaign_lead_id: active ? s.current_campaign_lead_id : null }, { transaction });
    });
  }
  return s.reload();
}

/**
 * Atomically reserve the next eligible lead (SELECT ... FOR UPDATE SKIP LOCKED) so two agents can never
 * work the same campaign lead. Eligibility: pending, retry time reached, attempts below the limit, not DNC,
 * contact permission not revoked, assigned to this agent or unassigned.
 */
async function nextLead(user, sessionId, { skipCurrent = false } = {}) {
  const s = await sessionFor(user, sessionId);
  if (s.status !== 'active') throw ApiError.conflict('Resume the session to load leads');
  const campaign = await m.Campaign.findByPk(s.campaign_id);
  if (campaign.status !== 'active') throw ApiError.conflict(`Campaign is ${campaign.status}`);
  const calling = await settings.get('calling');
  if (campaign.require_disposition && calling.require_disposition !== false) {
    const pending = await m.CallLog.findOne({ where: { user_id: user.id, disposition_status: 'pending', status: { [Op.in]: ['completed', 'busy', 'unanswered', 'failed'] } } });
    if (pending) throw new ApiError(409, 'Submit the disposition for your previous call before loading the next lead.', 'DISPOSITION_REQUIRED', { callId: pending.id });
  }
  const activeCall = await m.CallLog.findOne({ where: { user_id: user.id, status: { [Op.in]: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } } });
  if (activeCall) throw ApiError.conflict('Finish your active call first');
  const daily = dayBounds();
  const reserved = await m.sequelize.transaction(async (transaction) => {
    if (s.current_campaign_lead_id) {
      const cur = await m.CampaignLead.findByPk(s.current_campaign_lead_id, { transaction });
      if (cur && cur.locked_by_user_id === user.id && ['pending', 'in_progress'].includes(cur.status)) {
        if (!skipCurrent) return cur; // keep working the reserved lead until it is dispositioned or skipped
        await cur.update({ status: 'pending', locked_by_user_id: null, locked_at: null, next_attempt_at: new Date(Date.now() + 10 * 60000) }, { transaction });
        await s.update({ leads_skipped: s.leads_skipped + 1 }, { transaction });
      }
    }
    // Candidate selection without locks, then an atomic conditional UPDATE per candidate (compare-and-set).
    // This guarantees exclusive reservation without the gap/range locks a sorted SELECT ... FOR UPDATE would take.
    const rows = await m.sequelize.query(`
      SELECT cl.id FROM campaign_leads cl
        JOIN leads l ON l.id = cl.lead_id AND l.deleted_at IS NULL AND l.is_archived = 0 AND l.contact_permission <> 'revoked'
        LEFT JOIN do_not_call_list d ON d.phone_normalized = l.phone_normalized AND (d.expires_at IS NULL OR d.expires_at > UTC_TIMESTAMP())
       WHERE cl.campaign_id = :campaignId AND cl.status = 'pending' AND d.id IS NULL
         AND (cl.assigned_user_id = :userId OR cl.assigned_user_id IS NULL)
         AND (cl.next_attempt_at IS NULL OR cl.next_attempt_at <= UTC_TIMESTAMP())
         AND cl.attempts < :maxAttempts
         AND (cl.locked_by_user_id IS NULL OR cl.locked_at < (UTC_TIMESTAMP() - INTERVAL ${LOCK_MINUTES} MINUTE))
         AND (SELECT COUNT(*) FROM call_logs c WHERE c.customer_number = l.phone_normalized AND c.direction = 'outbound' AND c.started_at BETWEEN :dayStart AND :dayEnd) < :perNumberCap
       ORDER BY (cl.assigned_user_id IS NULL) ASC, cl.priority DESC, FIELD(l.priority,'urgent','high','medium','low'), cl.next_attempt_at IS NOT NULL, cl.next_attempt_at, cl.id
       LIMIT 10`, {
      replacements: sqlDates({ campaignId: campaign.id, userId: user.id, maxAttempts: campaign.max_attempts, dayStart: daily.start, dayEnd: daily.end, perNumberCap: Number(calling.max_attempts_per_number_per_day) || 1000 }),
      type: QueryTypes.SELECT, transaction,
    });
    let cl = null;
    for (const row of rows) {
      const [, meta] = await m.sequelize.query(`
        UPDATE campaign_leads SET locked_by_user_id = :userId, locked_at = UTC_TIMESTAMP(), assigned_user_id = COALESCE(assigned_user_id, :userId), updated_at = UTC_TIMESTAMP()
         WHERE id = :id AND status = 'pending' AND (locked_by_user_id IS NULL OR locked_at < (UTC_TIMESTAMP() - INTERVAL ${LOCK_MINUTES} MINUTE))`,
      { replacements: { id: row.id, userId: user.id }, transaction });
      if (meta && meta.affectedRows === 1) { cl = await m.CampaignLead.findByPk(row.id, { transaction }); break; }
    }
    await s.update({ current_campaign_lead_id: cl ? cl.id : null }, { transaction });
    return cl;
  });
  realtime.toMonitors(user.teamId, 'campaign:queue', { campaignId: campaign.id });
  return { session: await s.reload(), campaignLead: reserved ? await queueItem(reserved.id) : null, stats: await queueStats(campaign.id, user.id), autoDial: autoDialAllowed(campaign, calling) };
}

const autoDialAllowed = (campaign, calling) => ({ enabled: Boolean(campaign.auto_dial_enabled && calling.auto_dial_verified && campaign.dialing_mode === 'power'), delaySeconds: campaign.auto_dial_delay_seconds });

async function queueItem(id) {
  return m.CampaignLead.findByPk(id, { include: [{ model: m.Lead, as: 'lead', include: [{ model: m.LeadStage, as: 'stage' }, { model: m.LeadTag, as: 'tags', through: { attributes: [] } }] }, { model: m.Campaign, as: 'campaign', include: [{ model: m.CallScript, as: 'script' }] }] });
}

async function currentSession(user) {
  const s = await m.CampaignSession.findOne({ where: { user_id: user.id, status: { [Op.in]: ['active', 'paused'] } }, include: [{ model: m.Campaign, as: 'campaign' }] });
  if (!s) return null;
  const calling = await settings.get('calling');
  return { session: s, campaignLead: s.current_campaign_lead_id ? await queueItem(s.current_campaign_lead_id) : null, stats: await queueStats(s.campaign_id, user.id), autoDial: autoDialAllowed(s.campaign, calling) };
}

/** Release stale locks (agent closed the browser etc.). Run by the scheduler. */
async function releaseStaleLocks() {
  const [, meta] = await m.sequelize.query(`
    UPDATE campaign_leads cl SET cl.locked_by_user_id = NULL, cl.locked_at = NULL, cl.status = 'pending', cl.updated_at = UTC_TIMESTAMP()
     WHERE cl.locked_at < (UTC_TIMESTAMP() - INTERVAL ${LOCK_MINUTES} MINUTE) AND cl.status IN ('pending','in_progress')
       AND NOT EXISTS (SELECT 1 FROM call_logs c WHERE c.campaign_lead_id = cl.id AND (c.status IN ('initiating','ringing','connected','on_hold','ending') OR c.disposition_status = 'pending'))`);
  return meta && meta.affectedRows ? meta.affectedRows : 0;
}

module.exports = { get, save, addLeads, removeLead, queueStats, startSession, setSessionStatus, nextLead, currentSession, releaseStaleLocks, queueItem, FIELDS };
