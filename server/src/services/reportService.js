'use strict';
/**
 * Dashboards and reports. Every figure is calculated from database records — nothing is random or hard-coded.
 * Metric definitions are returned with each report and documented in docs/API_DOCUMENTATION.md.
 *
 * Date grouping uses the display time zone's UTC offset (Asia/Kolkata = +05:30, no DST) so MySQL time zone
 * tables are not required.
 */
const { QueryTypes, Op } = require('sequelize');
const { DateTime } = require('luxon');
const m = require('../models');
const config = require('../config');
const { dayBounds, dateRange, ApiError, maskPhone, sqlDates } = require('../utils');
const { scopeOf, teamUserIds, settings } = require('./core');

const q = (sql, replacements) => m.sequelize.query(sql, { replacements: sqlDates(replacements), type: QueryTypes.SELECT });
const tzOffsetMin = () => DateTime.now().setZone(config.appTimezone).offset;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

const DEFINITIONS = {
  totalCalls: 'All call records (inbound + outbound) started in the period.',
  connected: 'Calls with an answered time (the customer and agent were connected).',
  missed: 'Inbound calls that ended without being answered.',
  unanswered: 'Outbound calls that ended with status "unanswered" (no answer).',
  connectionRate: 'Connected outbound calls ÷ total outbound call attempts × 100.',
  talkTime: 'Sum of talk duration (answer → end) for calls in the period.',
  avgTalk: 'Total talk time ÷ number of connected calls.',
  conversionRate: 'Leads (created in the period) currently in a "won" stage ÷ leads created in the period × 100.',
  qualified: 'Leads whose current stage is flagged "qualified" and not won/lost.',
  targetProgress: 'Outbound call attempts today ÷ the employee\'s daily call target × 100.',
  overdue: 'Pending follow-ups whose due time has passed.',
};

/** Returns SQL fragment + replacements limiting a user-id column to the caller's report scope. */
async function userFilter(user, column, requestedUserId) {
  const scope = scopeOf(user, 'reports');
  let ids = null;
  if (scope === 'own') ids = [user.id];
  else if (scope === 'team') ids = await teamUserIds(user);
  else if (scope === 'none') ids = [-1];
  if (requestedUserId) {
    const r = Number(requestedUserId);
    if (ids && !ids.includes(r)) throw ApiError.forbidden('You cannot view reports for this employee');
    ids = [r];
  }
  return ids ? { sql: ` AND ${column} IN (:scopeIds)`, rep: { scopeIds: ids } } : { sql: '', rep: {} };
}
async function deptFilter(column, departmentId) {
  return departmentId ? { sql: ` AND ${column} IN (SELECT id FROM users WHERE department_id = :deptId)`, rep: { deptId: Number(departmentId) } } : { sql: '', rep: {} };
}

/* ------------------------------------------------------------------ dashboards */
async function callStats(where, rep) {
  const [r] = await q(`
    SELECT COUNT(*) total,
      SUM(direction='inbound') incoming, SUM(direction='outbound') outgoing,
      SUM(answered_at IS NOT NULL) connected,
      SUM(direction='outbound' AND answered_at IS NOT NULL) outbound_connected,
      SUM(direction='inbound' AND answered_at IS NULL AND status IN ('unanswered','busy','failed','completed')) missed,
      SUM(direction='outbound' AND status='unanswered') unanswered,
      COALESCE(SUM(talk_duration_seconds),0) talk
    FROM call_logs WHERE ${where}`, rep);
  const n = (k) => Number(r[k] || 0);
  return {
    totalCalls: n('total'), incoming: n('incoming'), outgoing: n('outgoing'), connected: n('connected'), missed: n('missed'), unanswered: n('unanswered'),
    talkTime: n('talk'), avgTalk: n('connected') ? Math.round(n('talk') / n('connected')) : 0, connectionRate: pct(n('outbound_connected'), n('outgoing')),
  };
}

async function agentDashboard(user) {
  const { start, end } = dayBounds();
  const rep = { uid: user.id, start, end, now: new Date() };
  const stats = await callStats('user_id = :uid AND started_at BETWEEN :start AND :end', rep);
  const [leadCounts] = await q(`
    SELECT COUNT(*) assigned, SUM(s.key='interested') interested, SUM(s.is_qualified=1 AND s.is_won=0 AND s.is_lost=0) qualified, SUM(s.is_won=1) converted
      FROM leads l JOIN lead_stages s ON s.id=l.stage_id WHERE l.assigned_user_id=:uid AND l.is_archived=0 AND l.deleted_at IS NULL`, rep);
  const [fu] = await q(`SELECT SUM(due_at >= :now) pending, SUM(due_at < :now) overdue FROM follow_ups WHERE user_id=:uid AND status='pending'`, rep);
  const [cons] = await q(`SELECT COUNT(*) n FROM consultations c JOIN leads l ON l.id=c.lead_id WHERE c.status='completed' AND c.deleted_at IS NULL AND (c.consultant_user_id=:uid OR l.assigned_user_id=:uid)`, rep);
  const me = await m.User.findByPk(user.id);
  const target = me.daily_call_target || 0;
  const offset = tzOffsetMin();
  const weekStart = DateTime.now().setZone(config.appTimezone).minus({ days: 6 }).startOf('day').toUTC().toJSDate();
  const weekly = await q(`
    SELECT DATE(DATE_ADD(started_at, INTERVAL ${offset} MINUTE)) d, COUNT(*) calls, SUM(answered_at IS NOT NULL) connected, ROUND(SUM(talk_duration_seconds)/60) talk_minutes
      FROM call_logs WHERE user_id=:uid AND started_at >= :ws GROUP BY d ORDER BY d`, { ...rep, ws: weekStart });
  const days = Array.from({ length: 7 }, (_, i) => DateTime.now().setZone(config.appTimezone).minus({ days: 6 - i }).toISODate());
  const byDay = Object.fromEntries(weekly.map((w) => [DateTime.fromJSDate(new Date(w.d)).toISODate?.() || String(w.d).slice(0, 10), w]));
  const recentCalls = await m.CallLog.findAll({ where: { user_id: user.id }, order: [['started_at', 'DESC']], limit: 8, include: [{ model: m.Lead, as: 'lead', attributes: ['id', 'customer_name', 'business_name'] }, { model: m.CallDisposition, as: 'disposition', include: [{ model: m.DispositionType, as: 'type', attributes: ['name'] }] }] });
  const upcoming = await m.FollowUp.findAll({ where: { user_id: user.id, status: 'pending' }, order: [['due_at', 'ASC']], limit: 8, include: [{ model: m.Lead, as: 'lead', attributes: ['id', 'customer_name', 'business_name'] }] });
  const todaysLeads = await m.Lead.findAll({
    where: { assigned_user_id: user.id, is_archived: false, [Op.or]: [{ follow_up_at: { [Op.between]: [start, end] } }, { id: { [Op.in]: m.sequelize.literal(`(SELECT lead_id FROM lead_assignments WHERE assigned_to=${Number(user.id)} AND assigned_at BETWEEN '${start.toISOString().slice(0, 19).replace('T', ' ')}' AND '${end.toISOString().slice(0, 19).replace('T', ' ')}')`) } }, { last_contacted_at: null }] },
    include: [{ model: m.LeadStage, as: 'stage', attributes: ['name', 'color'] }], order: [['priority', 'ASC'], ['created_at', 'DESC']], limit: 10,
  });
  const sec = await settings.get('security');
  const mask = sec.mask_phone_numbers && !user.permissions.has('phone.unmask');
  return {
    stats: {
      ...stats, assignedLeads: Number(leadCounts.assigned || 0), interested: Number(leadCounts.interested || 0), qualified: Number(leadCounts.qualified || 0),
      converted: Number(leadCounts.converted || 0), pendingCallbacks: Number(fu.pending || 0), overdueFollowUps: Number(fu.overdue || 0),
      completedConsultations: Number(cons.n || 0), dailyTarget: target, targetProgress: target ? pct(stats.outgoing, target) : null,
    },
    weekly: days.map((d) => ({ date: d, calls: Number(byDay[d]?.calls || 0), connected: Number(byDay[d]?.connected || 0), talkMinutes: Number(byDay[d]?.talk_minutes || 0) })),
    recentCalls: recentCalls.map((c) => ({ ...c.toJSON(), customer_number: mask ? maskPhone(c.customer_number) : c.customer_number })),
    upcomingCallbacks: upcoming, todaysLeads: todaysLeads.map((l) => ({ ...l.toJSON(), phone: mask ? maskPhone(l.phone) : l.phone })),
    definitions: DEFINITIONS,
  };
}

async function adminDashboard(user, query) {
  const { start, end } = dateRange(query, 7);
  const uf = await userFilter(user, 'c.user_id', query.userId);
  const df = await deptFilter('c.user_id', query.departmentId);
  const cf = query.campaignId ? { sql: ' AND c.campaign_id = :cid', rep: { cid: Number(query.campaignId) } } : { sql: '', rep: {} };
  const cond = `c.started_at BETWEEN :start AND :end${uf.sql}${df.sql}${cf.sql}`;
  const base = `id IN (SELECT c.id FROM call_logs c WHERE ${cond})`;
  const rep = { start, end, ...uf.rep, ...df.rep, ...cf.rep };
  const stats = await callStats(base, rep);
  const today = dayBounds();
  const todayStats = await callStats(`id IN (SELECT c.id FROM call_logs c WHERE c.started_at BETWEEN :tstart AND :tend${uf.sql}${df.sql}${cf.sql})`, { ...rep, tstart: today.start, tend: today.end });

  const staffIds = scopeOf(user, 'reports') === 'all' && !query.userId ? null : uf.rep.scopeIds;
  const userWhere = { status: 'active', ...(staffIds ? { id: staffIds } : {}), ...(query.departmentId ? { department_id: Number(query.departmentId) } : {}) };
  const staff = await m.User.findAll({ where: userWhere, attributes: ['id', 'availability_status'] });
  const avail = (s) => staff.filter((u) => s.includes(u.availability_status)).length;

  const luf = await userFilter(user, 'l.assigned_user_id', query.userId);
  const lcf = query.campaignId ? { sql: ' AND l.campaign_id = :cid', rep: { cid: Number(query.campaignId) } } : { sql: '', rep: {} };
  const [leads] = await q(`SELECT COUNT(*) total, SUM(s.is_qualified=1 AND s.is_won=0 AND s.is_lost=0) qualified, SUM(s.is_won=1) converted
      FROM leads l JOIN lead_stages s ON s.id=l.stage_id WHERE l.deleted_at IS NULL AND l.is_archived=0${luf.sql}${lcf.sql}`, { ...luf.rep, ...lcf.rep });
  const fuf = await userFilter(user, 'user_id', query.userId);
  const [fu] = await q(`SELECT SUM(due_at >= :now) pending, SUM(due_at < :now) overdue FROM follow_ups WHERE status='pending'${fuf.sql}`, { ...fuf.rep, now: new Date() });
  const activeCampaigns = await m.Campaign.count({ where: { status: 'active' } });

  const offset = tzOffsetMin();
  const byDay = await q(`SELECT DATE(DATE_ADD(c.started_at, INTERVAL ${offset} MINUTE)) d, COUNT(*) total, SUM(c.direction='inbound') inbound, SUM(c.direction='outbound') outbound,
      SUM(c.answered_at IS NOT NULL) connected, SUM(c.direction='outbound' AND c.answered_at IS NOT NULL) ob_connected FROM call_logs c WHERE ${cond} GROUP BY d ORDER BY d`, rep);
  const hourly = await q(`SELECT HOUR(DATE_ADD(c.started_at, INTERVAL ${offset} MINUTE)) h, COUNT(*) calls, SUM(c.answered_at IS NOT NULL) connected FROM call_logs c WHERE ${cond} GROUP BY h ORDER BY h`, rep);
  const dispositions = await q(`SELECT dt.name, dt.category, COUNT(*) n FROM call_dispositions cd JOIN disposition_types dt ON dt.id=cd.disposition_type_id JOIN call_logs c ON c.id=cd.call_id
      WHERE ${cond} GROUP BY dt.id ORDER BY n DESC`, rep);
  const employees = await q(`SELECT u.id, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, COUNT(c.id) calls, SUM(c.answered_at IS NOT NULL) connected, COALESCE(SUM(c.talk_duration_seconds),0) talk,
      SUM(c.direction='outbound') outbound, SUM(c.direction='outbound' AND c.answered_at IS NOT NULL) ob_connected
      FROM call_logs c JOIN users u ON u.id=c.user_id WHERE ${cond} GROUP BY u.id ORDER BY calls DESC LIMIT 25`, rep);
  const campaigns = await q(`SELECT cp.id, cp.name, COUNT(c.id) calls, SUM(c.answered_at IS NOT NULL) connected, SUM(c.direction='outbound') outbound
      FROM call_logs c JOIN campaigns cp ON cp.id=c.campaign_id WHERE ${cond} GROUP BY cp.id ORDER BY calls DESC`, rep);
  const funnelRows = await q(`SELECT COUNT(*) created,
      SUM(EXISTS(SELECT 1 FROM call_logs c WHERE c.lead_id=l.id AND c.answered_at IS NOT NULL)) contacted,
      SUM(s.key IN ('interested') OR s.is_qualified=1) interested, SUM(s.is_qualified=1) qualified, SUM(s.is_won=1) converted
      FROM leads l JOIN lead_stages s ON s.id=l.stage_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :start AND :end${luf.sql}${lcf.sql}`, { start, end, ...luf.rep, ...lcf.rep });
  const sources = await q(`SELECT COALESCE(l.lead_source,'Unknown') source, COUNT(*) leads, SUM(s.is_qualified=1) qualified, SUM(s.is_won=1) converted
      FROM leads l JOIN lead_stages s ON s.id=l.stage_id WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :start AND :end${luf.sql}${lcf.sql} GROUP BY source ORDER BY leads DESC`, { start, end, ...luf.rep, ...lcf.rep });
  const f = funnelRows[0] || {};
  const N = (v) => Number(v || 0);
  return {
    range: { start, end },
    stats: {
      totalEmployees: staff.length, onlineEmployees: staff.filter((u) => u.availability_status !== 'offline').length, availableEmployees: avail(['available']),
      onCall: avail(['on_call']), onBreak: avail(['break', 'lunch']),
      today: todayStats, period: stats, activeCampaigns, totalLeads: N(leads.total), qualifiedLeads: N(leads.qualified), convertedCustomers: N(leads.converted),
      pendingFollowUps: N(fu.pending), overdueFollowUps: N(fu.overdue),
    },
    charts: {
      callsByDay: byDay.map((r) => ({ date: String(r.d instanceof Date ? DateTime.fromJSDate(r.d).toISODate() : r.d).slice(0, 10), total: N(r.total), inbound: N(r.inbound), outbound: N(r.outbound), connected: N(r.connected), connectionRate: pct(N(r.ob_connected), N(r.outbound)) })),
      hourly: Array.from({ length: 24 }, (_, h) => { const r = hourly.find((x) => N(x.h) === h); return { hour: h, calls: N(r && r.calls), connected: N(r && r.connected) }; }),
      dispositions: dispositions.map((d) => ({ name: d.name, category: d.category, count: N(d.n) })),
      employees: employees.map((e) => ({ id: e.id, name: e.name.trim(), calls: N(e.calls), connected: N(e.connected), talkMinutes: Math.round(N(e.talk) / 60), connectionRate: pct(N(e.ob_connected), N(e.outbound)) })),
      campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, calls: N(c.calls), connected: N(c.connected), connectionRate: pct(N(c.connected), N(c.outbound)) })),
      funnel: [['Leads created', f.created], ['Contacted', f.contacted], ['Interested+', f.interested], ['Qualified', f.qualified], ['Converted', f.converted]].map(([stage, v]) => ({ stage, count: N(v) })),
      leadSources: sources.map((s) => ({ source: s.source, leads: N(s.leads), qualified: N(s.qualified), converted: N(s.converted), conversionRate: pct(N(s.converted), N(s.leads)) })),
    },
    definitions: DEFINITIONS,
  };
}

/* ------------------------------------------------------------------ reports */
const fmtDur = (s) => { s = Number(s) || 0; const h = Math.floor(s / 3600); const mm = Math.floor((s % 3600) / 60); const ss = s % 60; return `${h ? `${h}h ` : ''}${mm}m ${ss}s`; };
const local = (d) => (d ? DateTime.fromJSDate(new Date(d)).setZone(config.appTimezone).toFormat('yyyy-MM-dd HH:mm:ss') : '');

async function maskerFor(user) {
  const sec = await settings.get('security');
  return sec.mask_phone_numbers && !user.permissions.has('phone.unmask') ? maskPhone : (v) => v;
}

const REPORTS = {
  'call-detail': {
    title: 'Call detail report',
    definitions: { ring: 'Seconds from start/ringing to answer (or end if unanswered).', talk: DEFINITIONS.talkTime, total: 'Seconds from call start to end.' },
    columns: [['started_at', 'Start'], ['agent', 'Employee'], ['extension', 'Extension'], ['direction', 'Direction'], ['customer', 'Customer'], ['number', 'Number'], ['campaign', 'Campaign'], ['status', 'Status'], ['ring_seconds', 'Ring (s)'], ['talk_seconds', 'Talk (s)'], ['total_seconds', 'Total (s)'], ['disposition', 'Disposition'], ['recording', 'Recording'], ['provider_call_id', 'Provider call ID']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'c.user_id', query.userId);
      const mask = await maskerFor(user);
      const rows = await q(`SELECT c.id, c.started_at, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) agent, c.extension_number extension, c.direction, COALESCE(l.customer_name, ct.name) customer, c.customer_number number,
          cp.name campaign, c.status, c.ring_duration_seconds ring_seconds, c.talk_duration_seconds talk_seconds, c.total_duration_seconds total_seconds, dt.name disposition, IF(c.recording_available,'Yes','No') recording, c.provider_call_id
        FROM call_logs c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN leads l ON l.id=c.lead_id LEFT JOIN contacts ct ON ct.id=c.contact_id LEFT JOIN campaigns cp ON cp.id=c.campaign_id
        LEFT JOIN call_dispositions cd ON cd.call_id=c.id LEFT JOIN disposition_types dt ON dt.id=cd.disposition_type_id
        WHERE c.started_at BETWEEN :start AND :end${uf.sql}${query.campaignId ? ' AND c.campaign_id=:cid' : ''}${query.direction ? ' AND c.direction=:dir' : ''} ORDER BY c.started_at DESC LIMIT 20000`,
      { start, end, ...uf.rep, cid: Number(query.campaignId) || 0, dir: query.direction || null });
      return rows.map((r) => ({ ...r, started_at: local(r.started_at), number: mask(r.number), agent: (r.agent || '').trim() }));
    },
  },
  'employee-performance': {
    title: 'Employee performance report',
    definitions: { connection_rate: DEFINITIONS.connectionRate, avg_talk: DEFINITIONS.avgTalk, converted: 'Leads assigned to the employee that moved into a "won" stage during the period.', target_achievement: 'Outbound attempts ÷ (daily target × working days with calls) × 100.' },
    columns: [['employee_id', 'Employee ID'], ['name', 'Employee'], ['calls', 'Calls'], ['outbound', 'Outbound'], ['inbound', 'Inbound'], ['connected', 'Connected'], ['connection_rate', 'Connection rate %'], ['talk', 'Talk time'], ['avg_talk', 'Avg talk (s)'], ['dispositions', 'Dispositions'], ['converted', 'Converted'], ['followups_done', 'Follow-ups done'], ['target_achievement', 'Target %']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'u.id', query.userId);
      const rows = await q(`SELECT u.id, u.employee_id, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, u.daily_call_target,
          (SELECT COUNT(*) FROM call_logs c WHERE c.user_id=u.id AND c.started_at BETWEEN :start AND :end) calls,
          (SELECT COUNT(*) FROM call_logs c WHERE c.user_id=u.id AND c.direction='outbound' AND c.started_at BETWEEN :start AND :end) outbound,
          (SELECT COUNT(*) FROM call_logs c WHERE c.user_id=u.id AND c.direction='inbound' AND c.started_at BETWEEN :start AND :end) inbound,
          (SELECT COUNT(*) FROM call_logs c WHERE c.user_id=u.id AND c.answered_at IS NOT NULL AND c.started_at BETWEEN :start AND :end) connected,
          (SELECT COUNT(*) FROM call_logs c WHERE c.user_id=u.id AND c.direction='outbound' AND c.answered_at IS NOT NULL AND c.started_at BETWEEN :start AND :end) ob_connected,
          (SELECT COALESCE(SUM(talk_duration_seconds),0) FROM call_logs c WHERE c.user_id=u.id AND c.started_at BETWEEN :start AND :end) talk,
          (SELECT COUNT(*) FROM call_dispositions d WHERE d.user_id=u.id AND d.created_at BETWEEN :start AND :end) dispositions,
          (SELECT COUNT(DISTINCT h.lead_id) FROM lead_status_history h JOIN lead_stages s ON s.id=h.to_stage_id JOIN leads l ON l.id=h.lead_id WHERE s.is_won=1 AND l.assigned_user_id=u.id AND h.created_at BETWEEN :start AND :end) converted,
          (SELECT COUNT(*) FROM follow_ups f WHERE f.user_id=u.id AND f.status='completed' AND f.completed_at BETWEEN :start AND :end) followups_done,
          (SELECT COUNT(DISTINCT DATE(c.started_at)) FROM call_logs c WHERE c.user_id=u.id AND c.started_at BETWEEN :start AND :end) active_days
        FROM users u JOIN roles r ON r.id=u.role_id WHERE u.deleted_at IS NULL AND r.key IN ('sales_agent','team_leader')${uf.sql}${query.departmentId ? ' AND u.department_id=:dept' : ''}`,
      { start, end, ...uf.rep, dept: Number(query.departmentId) || 0 });
      return rows.map((r) => {
        const n = (k) => Number(r[k] || 0);
        return { employee_id: r.employee_id, name: r.name.trim(), calls: n('calls'), outbound: n('outbound'), inbound: n('inbound'), connected: n('connected'), connection_rate: pct(n('ob_connected'), n('outbound')), talk: fmtDur(n('talk')), avg_talk: n('connected') ? Math.round(n('talk') / n('connected')) : 0, dispositions: n('dispositions'), converted: n('converted'), followups_done: n('followups_done'), target_achievement: r.daily_call_target && n('active_days') ? pct(n('outbound'), r.daily_call_target * n('active_days')) : null };
      });
    },
  },
  campaign: {
    title: 'Campaign report',
    definitions: { connection_rate: 'Connected campaign calls ÷ campaign call attempts × 100.', completion: 'Completed + exhausted + DNC campaign leads ÷ total campaign leads × 100.', converted: 'Campaign leads currently in a "won" stage.' },
    columns: [['name', 'Campaign'], ['status', 'Status'], ['leads', 'Leads'], ['pending', 'Pending'], ['completed', 'Completed'], ['exhausted', 'Exhausted'], ['dnc', 'DNC'], ['completion', 'Completion %'], ['calls', 'Calls'], ['connected', 'Connected'], ['connection_rate', 'Connection rate %'], ['talk', 'Talk time'], ['converted', 'Converted']],
    async run(user, query, { start, end }) {
      const rows = await q(`SELECT cp.id, cp.name, cp.status,
          (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id=cp.id AND cl.status<>'removed') leads,
          (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id=cp.id AND cl.status IN ('pending','in_progress')) pending,
          (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id=cp.id AND cl.status='completed') completed,
          (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id=cp.id AND cl.status='exhausted') exhausted,
          (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id=cp.id AND cl.status='do_not_call') dnc,
          (SELECT COUNT(*) FROM call_logs c WHERE c.campaign_id=cp.id AND c.started_at BETWEEN :start AND :end) calls,
          (SELECT COUNT(*) FROM call_logs c WHERE c.campaign_id=cp.id AND c.answered_at IS NOT NULL AND c.started_at BETWEEN :start AND :end) connected,
          (SELECT COALESCE(SUM(talk_duration_seconds),0) FROM call_logs c WHERE c.campaign_id=cp.id AND c.started_at BETWEEN :start AND :end) talk,
          (SELECT COUNT(*) FROM campaign_leads cl JOIN leads l ON l.id=cl.lead_id JOIN lead_stages s ON s.id=l.stage_id WHERE cl.campaign_id=cp.id AND s.is_won=1) converted
        FROM campaigns cp WHERE cp.deleted_at IS NULL${query.campaignId ? ' AND cp.id=:cid' : ''} ORDER BY cp.name`, { start, end, cid: Number(query.campaignId) || 0 });
      return rows.map((r) => { const n = (k) => Number(r[k] || 0); return { name: r.name, status: r.status, leads: n('leads'), pending: n('pending'), completed: n('completed'), exhausted: n('exhausted'), dnc: n('dnc'), completion: pct(n('completed') + n('exhausted') + n('dnc'), n('leads')), calls: n('calls'), connected: n('connected'), connection_rate: pct(n('connected'), n('calls')), talk: fmtDur(n('talk')), converted: n('converted') }; });
    },
  },
  disposition: {
    title: 'Call disposition report',
    definitions: { share: 'Dispositions of this type ÷ all dispositions in the period × 100.' },
    columns: [['name', 'Disposition'], ['category', 'Category'], ['count', 'Count'], ['share', 'Share %'], ['avg_talk', 'Avg talk (s)']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'cd.user_id', query.userId);
      const rows = await q(`SELECT dt.name, dt.category, COUNT(*) n, AVG(cd.duration_seconds) avg_talk FROM call_dispositions cd JOIN disposition_types dt ON dt.id=cd.disposition_type_id JOIN call_logs c ON c.id=cd.call_id
        WHERE c.started_at BETWEEN :start AND :end${uf.sql}${query.campaignId ? ' AND c.campaign_id=:cid' : ''} GROUP BY dt.id ORDER BY n DESC`, { start, end, ...uf.rep, cid: Number(query.campaignId) || 0 });
      const total = rows.reduce((a, r) => a + Number(r.n), 0);
      return rows.map((r) => ({ name: r.name, category: r.category, count: Number(r.n), share: pct(Number(r.n), total), avg_talk: Math.round(Number(r.avg_talk || 0)) }));
    },
  },
  'lead-conversion': {
    title: 'Lead conversion report',
    definitions: { cohort: 'Leads created in the selected period, grouped by source and campaign.', conversion_rate: DEFINITIONS.conversionRate, contacted: 'Leads with at least one connected call.' },
    columns: [['source', 'Lead source'], ['campaign', 'Campaign'], ['leads', 'Leads'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['converted', 'Converted'], ['lost', 'Lost'], ['conversion_rate', 'Conversion rate %']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'l.assigned_user_id', query.userId);
      const rows = await q(`SELECT COALESCE(l.lead_source,'Unknown') source, COALESCE(cp.name,'—') campaign, COUNT(*) leads,
          SUM(EXISTS(SELECT 1 FROM call_logs c WHERE c.lead_id=l.id AND c.answered_at IS NOT NULL)) contacted, SUM(s.is_qualified=1) qualified, SUM(s.is_won=1) converted, SUM(s.is_lost=1) lost
        FROM leads l JOIN lead_stages s ON s.id=l.stage_id LEFT JOIN campaigns cp ON cp.id=l.campaign_id
        WHERE l.deleted_at IS NULL AND l.created_at BETWEEN :start AND :end${uf.sql} GROUP BY source, campaign ORDER BY leads DESC`, { start, end, ...uf.rep });
      return rows.map((r) => ({ source: r.source, campaign: r.campaign, leads: Number(r.leads), contacted: Number(r.contacted), qualified: Number(r.qualified), converted: Number(r.converted), lost: Number(r.lost), conversion_rate: pct(Number(r.converted), Number(r.leads)) }));
    },
  },
  'missed-calls': {
    title: 'Missed call report',
    definitions: { missed: DEFINITIONS.missed, called_back: 'An outbound call to the same number was started after the missed call.' },
    columns: [['started_at', 'Time'], ['agent', 'Employee'], ['extension', 'Extension'], ['customer', 'Customer'], ['number', 'Number'], ['ring_seconds', 'Ring (s)'], ['end_reason', 'Reason'], ['called_back', 'Called back'], ['callback_at', 'Callback time']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'c.user_id', query.userId);
      const mask = await maskerFor(user);
      const rows = await q(`SELECT c.started_at, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) agent, c.extension_number extension, l.customer_name customer, c.customer_number number, c.ring_duration_seconds ring_seconds, c.end_reason,
          (SELECT MIN(o.started_at) FROM call_logs o WHERE o.customer_number=c.customer_number AND o.direction='outbound' AND o.started_at > c.started_at) callback_at
        FROM call_logs c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN leads l ON l.id=c.lead_id
        WHERE c.direction='inbound' AND c.answered_at IS NULL AND c.status IN ('unanswered','busy','failed','completed') AND c.started_at BETWEEN :start AND :end${uf.sql} ORDER BY c.started_at DESC LIMIT 20000`, { start, end, ...uf.rep });
      return rows.map((r) => ({ ...r, agent: (r.agent || 'Unassigned').trim(), started_at: local(r.started_at), number: mask(r.number), called_back: r.callback_at ? 'Yes' : 'No', callback_at: local(r.callback_at) }));
    },
  },
  'agent-availability': {
    title: 'Agent availability report',
    definitions: { durations: 'Time spent in each application availability status within the period (from agent status logs). Open statuses count up to now. This is application availability, not Vonage device registration.' },
    columns: [['name', 'Employee'], ['available', 'Available'], ['on_call', 'On call'], ['after_call_work', 'After call work'], ['busy', 'Busy'], ['break', 'Break'], ['lunch', 'Lunch'], ['meeting', 'Meeting'], ['logged_in', 'Total logged in'], ['utilisation', 'Utilisation %']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'a.user_id', query.userId);
      const rows = await q(`SELECT a.user_id, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, a.status,
          SUM(GREATEST(0, TIMESTAMPDIFF(SECOND, GREATEST(a.started_at, :start), LEAST(COALESCE(a.ended_at, UTC_TIMESTAMP()), :end)))) secs
        FROM agent_status_logs a JOIN users u ON u.id=a.user_id WHERE a.started_at <= :end AND COALESCE(a.ended_at, UTC_TIMESTAMP()) >= :start${uf.sql} GROUP BY a.user_id, a.status`, { start, end, ...uf.rep });
      const by = {};
      rows.forEach((r) => { by[r.user_id] = by[r.user_id] || { name: r.name.trim() }; by[r.user_id][r.status] = Number(r.secs); });
      return Object.values(by).map((o) => {
        const logged = ['available', 'on_call', 'after_call_work', 'busy', 'break', 'lunch', 'meeting'].reduce((a, k) => a + (o[k] || 0), 0);
        return { name: o.name, available: fmtDur(o.available), on_call: fmtDur(o.on_call), after_call_work: fmtDur(o.after_call_work), busy: fmtDur(o.busy), break: fmtDur(o.break), lunch: fmtDur(o.lunch), meeting: fmtDur(o.meeting), logged_in: fmtDur(logged), utilisation: pct((o.on_call || 0) + (o.after_call_work || 0), logged) };
      });
    },
  },
  'login-logout': {
    title: 'Login and logout report',
    definitions: { duration: 'Session start to logout (or last activity / now for open sessions).' },
    columns: [['name', 'Employee'], ['login', 'Login'], ['logout', 'Logout'], ['duration', 'Duration'], ['end_reason', 'Ended by'], ['ip_address', 'IP address']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 's.user_id', query.userId);
      const rows = await q(`SELECT CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, s.started_at, s.ended_at, s.last_seen_at, s.end_reason, s.ip_address FROM user_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.started_at BETWEEN :start AND :end${uf.sql} ORDER BY s.started_at DESC LIMIT 20000`, { start, end, ...uf.rep });
      return rows.map((r) => ({ name: r.name.trim(), login: local(r.started_at), logout: r.ended_at ? local(r.ended_at) : 'Active', duration: fmtDur(Math.round(((r.ended_at || new Date()) - r.started_at) / 1000)), end_reason: r.end_reason || '', ip_address: r.ip_address || '' }));
    },
  },
  'break-duration': {
    title: 'Break duration report',
    definitions: { breaks: 'Count and total time of Break, Lunch and Meeting statuses per employee per day (display time zone).' },
    columns: [['date', 'Date'], ['name', 'Employee'], ['break_count', 'Breaks'], ['break_time', 'Break time'], ['lunch_time', 'Lunch time'], ['meeting_time', 'Meeting time'], ['total', 'Total away']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'a.user_id', query.userId);
      const off = tzOffsetMin();
      const rows = await q(`SELECT DATE(DATE_ADD(a.started_at, INTERVAL ${off} MINUTE)) d, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, a.status, COUNT(*) n,
          SUM(TIMESTAMPDIFF(SECOND, a.started_at, COALESCE(a.ended_at, UTC_TIMESTAMP()))) secs
        FROM agent_status_logs a JOIN users u ON u.id=a.user_id WHERE a.status IN ('break','lunch','meeting') AND a.started_at BETWEEN :start AND :end${uf.sql} GROUP BY d, a.user_id, a.status ORDER BY d DESC`, { start, end, ...uf.rep });
      const by = {};
      rows.forEach((r) => { const d = String(r.d instanceof Date ? DateTime.fromJSDate(r.d).toISODate() : r.d).slice(0, 10); const k = `${d}|${r.name}`; by[k] = by[k] || { date: d, name: r.name.trim() }; by[k][r.status] = Number(r.secs); by[k][`${r.status}_n`] = Number(r.n); });
      return Object.values(by).map((o) => ({ date: o.date, name: o.name, break_count: (o.break_n || 0) + (o.lunch_n || 0), break_time: fmtDur(o.break), lunch_time: fmtDur(o.lunch), meeting_time: fmtDur(o.meeting), total: fmtDur((o.break || 0) + (o.lunch || 0) + (o.meeting || 0)) }));
    },
  },
  callback: {
    title: 'Callback report',
    definitions: { on_time: 'Completed at or before the due time.', overdue: DEFINITIONS.overdue },
    columns: [['due_at', 'Due'], ['name', 'Employee'], ['customer', 'Customer'], ['title', 'Title'], ['priority', 'Priority'], ['status', 'Status'], ['completed_at', 'Completed'], ['timeliness', 'Timeliness']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'f.user_id', query.userId);
      const rows = await q(`SELECT f.due_at, f.completed_at, f.status, f.title, f.priority, CONCAT(u.first_name,' ',COALESCE(u.last_name,'')) name, l.customer_name customer
        FROM follow_ups f JOIN users u ON u.id=f.user_id LEFT JOIN leads l ON l.id=f.lead_id WHERE f.due_at BETWEEN :start AND :end${uf.sql} ORDER BY f.due_at DESC LIMIT 20000`, { start, end, ...uf.rep });
      const now = new Date();
      return rows.map((r) => ({ due_at: local(r.due_at), name: r.name.trim(), customer: r.customer || '', title: r.title, priority: r.priority, status: r.status, completed_at: local(r.completed_at), timeliness: r.status === 'completed' ? (r.completed_at <= r.due_at ? 'On time' : 'Late') : r.status === 'pending' && r.due_at < now ? 'Overdue' : r.status === 'cancelled' ? 'Cancelled' : 'Upcoming' }));
    },
  },
  'recording-review': {
    title: 'Recording review report',
    definitions: { rating: 'Supervisor quality rating 1–5 for the reviewed recording.' },
    columns: [['reviewed_at', 'Reviewed'], ['agent', 'Employee'], ['reviewer', 'Reviewer'], ['call_time', 'Call time'], ['customer', 'Customer'], ['rating', 'Rating'], ['notes', 'Notes']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'r.user_id', query.userId);
      const rows = await q(`SELECT rv.created_at reviewed_at, CONCAT(a.first_name,' ',COALESCE(a.last_name,'')) agent, CONCAT(rr.first_name,' ',COALESCE(rr.last_name,'')) reviewer, r.started_at call_time, l.customer_name customer, rv.rating, rv.notes
        FROM recording_reviews rv JOIN call_recordings r ON r.id=rv.recording_id LEFT JOIN users a ON a.id=r.user_id LEFT JOIN users rr ON rr.id=rv.reviewer_id LEFT JOIN leads l ON l.id=r.lead_id
        WHERE rv.created_at BETWEEN :start AND :end${uf.sql} ORDER BY rv.created_at DESC LIMIT 20000`, { start, end, ...uf.rep });
      return rows.map((r) => ({ ...r, agent: (r.agent || '').trim(), reviewer: (r.reviewer || '').trim(), reviewed_at: local(r.reviewed_at), call_time: local(r.call_time), customer: r.customer || '' }));
    },
  },
  'sales-pipeline': {
    title: 'Sales pipeline report',
    definitions: { leads: 'Non-archived leads currently in the stage.', entered: 'Stage changes into this stage during the period.', value: 'Sum of stated funding requirements (₹) for leads in the stage.', avg_age_days: 'Average days since lead creation.' },
    columns: [['stage', 'Stage'], ['leads', 'Leads'], ['entered', 'Entered in period'], ['value', 'Funding requirement (₹)'], ['avg_age_days', 'Avg age (days)']],
    async run(user, query, { start, end }) {
      const uf = await userFilter(user, 'l.assigned_user_id', query.userId);
      const rows = await q(`SELECT s.id, s.name stage, s.sort_order,
          (SELECT COUNT(*) FROM leads l WHERE l.stage_id=s.id AND l.is_archived=0 AND l.deleted_at IS NULL${uf.sql}) leads,
          (SELECT COALESCE(SUM(l.funding_requirement),0) FROM leads l WHERE l.stage_id=s.id AND l.is_archived=0 AND l.deleted_at IS NULL${uf.sql}) value,
          (SELECT AVG(DATEDIFF(UTC_TIMESTAMP(), l.created_at)) FROM leads l WHERE l.stage_id=s.id AND l.is_archived=0 AND l.deleted_at IS NULL${uf.sql}) avg_age,
          (SELECT COUNT(*) FROM lead_status_history h JOIN leads l ON l.id=h.lead_id WHERE h.to_stage_id=s.id AND h.created_at BETWEEN :start AND :end${uf.sql}) entered
        FROM lead_stages s WHERE s.is_active=1 ORDER BY s.sort_order`, { start, end, ...uf.rep });
      return rows.map((r) => ({ stage: r.stage, leads: Number(r.leads), entered: Number(r.entered), value: Math.round(Number(r.value)), avg_age_days: Math.round(Number(r.avg_age || 0)) }));
    },
  },
};

async function runReport(type, user, query) {
  const def = REPORTS[type];
  if (!def) throw ApiError.notFound('Unknown report');
  const range = dateRange(query, 7);
  let rows = await def.run(user, query, range);
  if (query.search) { const s = String(query.search).toLowerCase(); rows = rows.filter((r) => Object.values(r).some((v) => v !== null && String(v).toLowerCase().includes(s))); }
  if (query.sort && def.columns.some(([k]) => k === query.sort)) {
    const dir = String(query.order).toLowerCase() === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => { const x = a[query.sort]; const y = b[query.sort]; if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir; return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * dir; });
  }
  return { type, title: def.title, columns: def.columns.map(([key, label]) => ({ key, label })), rows, definitions: def.definitions, range };
}

const reportList = () => Object.entries(REPORTS).map(([key, r]) => ({ key, title: r.title }));

module.exports = { agentDashboard, adminDashboard, runReport, reportList, DEFINITIONS, callStats, REPORTS };
