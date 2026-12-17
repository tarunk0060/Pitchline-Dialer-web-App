'use strict';
const { Op } = require('sequelize');
const m = require('../models');
const { ApiError, paging, pageMeta, dayBounds } = require('../utils');
const { scopeWhere, canAccessUserRecord, notify, settings, realtime } = require('./core');

const INCLUDE = [
  { model: m.Lead, as: 'lead', attributes: ['id', 'lead_code', 'customer_name', 'business_name', 'phone'] },
  { model: m.User, as: 'owner', attributes: ['id', 'first_name', 'last_name'] },
];

async function list(user, q) {
  const where = await scopeWhere(user, 'followups', 'user_id');
  if (q.userId) {
    if (!(await canAccessUserRecord(user, 'followups', Number(q.userId)))) throw ApiError.forbidden();
    where.user_id = Number(q.userId);
  }
  const now = new Date(); const today = dayBounds();
  switch (q.view) {
    case 'today': Object.assign(where, { status: 'pending', due_at: { [Op.between]: [today.start, today.end] } }); break;
    case 'upcoming': Object.assign(where, { status: 'pending', due_at: { [Op.gt]: today.end } }); break;
    case 'overdue': Object.assign(where, { status: 'pending', due_at: { [Op.lt]: now } }); break;
    case 'completed': Object.assign(where, { status: 'completed' }); break;
    case 'cancelled': Object.assign(where, { status: 'cancelled' }); break;
    default: if (q.status) where.status = q.status;
  }
  if (q.from && q.to) where.due_at = { [Op.between]: [new Date(q.from), new Date(q.to)] };
  if (q.leadId) where.lead_id = Number(q.leadId);
  if (q.priority) where.priority = q.priority;
  const p = paging(q, { defaultSize: 50, maxSize: 500 });
  const { rows, count } = await m.FollowUp.findAndCountAll({ where, include: INCLUDE, order: [['due_at', q.view === 'completed' ? 'DESC' : 'ASC']], limit: p.limit, offset: p.offset });
  const sec = await settings.get('security');
  const mask = sec.mask_phone_numbers && !user.permissions.has('phone.unmask');
  return { rows: rows.map((r) => { const o = r.toJSON(); if (o.lead && mask) o.lead.phone = require('../utils').maskPhone(o.lead.phone); return o; }), meta: pageMeta(p, count) };
}

async function counts(user) {
  const where = await scopeWhere(user, 'followups', 'user_id');
  const now = new Date(); const today = dayBounds();
  const [todayN, upcoming, overdue, completed] = await Promise.all([
    m.FollowUp.count({ where: { ...where, status: 'pending', due_at: { [Op.between]: [today.start, today.end] } } }),
    m.FollowUp.count({ where: { ...where, status: 'pending', due_at: { [Op.gt]: today.end } } }),
    m.FollowUp.count({ where: { ...where, status: 'pending', due_at: { [Op.lt]: now } } }),
    m.FollowUp.count({ where: { ...where, status: 'completed' } }),
  ]);
  return { today: todayN, upcoming, overdue, completed };
}

async function getAccessible(user, id) {
  const f = await m.FollowUp.findByPk(id, { include: INCLUDE });
  if (!f) throw ApiError.notFound('Follow-up not found');
  if (!(await canAccessUserRecord(user, 'followups', f.user_id))) throw ApiError.forbidden();
  return f;
}

async function create(user, data) {
  let ownerId = user.id;
  if (data.user_id && data.user_id !== user.id) {
    const canDelegate = user.permissions.has('followups.view_team') || user.permissions.has('followups.view_all');
    if (!canDelegate || !(await canAccessUserRecord(user, 'followups', data.user_id))) throw ApiError.forbidden('You cannot assign follow-ups to this employee');
    ownerId = data.user_id;
  }
  if (data.lead_id) await require('./leadService').getAccessibleLead(user, data.lead_id);
  const notif = await settings.get('notifications');
  const due = new Date(data.due_at);
  const f = await m.FollowUp.create({
    lead_id: data.lead_id || null, user_id: ownerId, created_by: user.id, title: data.title, notes: data.notes || null, due_at: due,
    reminder_at: data.reminder_at ? new Date(data.reminder_at) : new Date(due.getTime() - (notif.callback_reminder_minutes || 10) * 60000), priority: data.priority || 'medium',
  });
  if (data.lead_id) await m.Lead.update({ follow_up_at: due }, { where: { id: data.lead_id } });
  if (ownerId !== user.id) await notify(ownerId, { type: 'callback_reminder', title: 'Follow-up assigned to you', body: f.title, link: '/follow-ups' });
  return getAccessible(user, f.id);
}

async function update(user, id, data) {
  const f = await getAccessible(user, id);
  const upd = {};
  ['title', 'notes', 'priority'].forEach((k) => { if (data[k] !== undefined) upd[k] = data[k]; });
  if (data.due_at) {
    const notif = await settings.get('notifications');
    upd.due_at = new Date(data.due_at);
    upd.reminder_at = data.reminder_at ? new Date(data.reminder_at) : new Date(upd.due_at.getTime() - (notif.callback_reminder_minutes || 10) * 60000);
    upd.reminder_sent_at = null; upd.overdue_notified_at = null;
    if (f.status !== 'pending') upd.status = 'pending';
  }
  if (data.status === 'completed') { upd.status = 'completed'; upd.completed_at = new Date(); }
  if (data.status === 'cancelled') upd.status = 'cancelled';
  if (data.status === 'pending') { upd.status = 'pending'; upd.completed_at = null; }
  await f.update(upd);
  if (f.lead_id && upd.due_at) await m.Lead.update({ follow_up_at: upd.due_at }, { where: { id: f.lead_id } });
  return f;
}

/** Scheduler: in-app reminders shortly before due time and one overdue alert (also to the team leader). */
async function processReminders() {
  const now = new Date();
  const due = await m.FollowUp.findAll({ where: { status: 'pending', reminder_sent_at: null, reminder_at: { [Op.lte]: now }, due_at: { [Op.gte]: new Date(now.getTime() - 3600000) } }, include: INCLUDE, limit: 500 });
  for (const f of due) {
    await f.update({ reminder_sent_at: now });
    await notify(f.user_id, { type: 'callback_reminder', title: 'Callback reminder', body: `${f.title}${f.lead ? ` — ${f.lead.customer_name}` : ''} at ${f.due_at.toISOString()}`, link: '/follow-ups?view=today', data: { followUpId: f.id, leadId: f.lead_id, dueAt: f.due_at } });
  }
  const notifSettings = await settings.get('notifications');
  const overdue = await m.FollowUp.findAll({ where: { status: 'pending', overdue_notified_at: null, due_at: { [Op.lt]: now } }, include: [INCLUDE[0], { model: m.User, as: 'owner', attributes: ['id', 'team_id', 'first_name'] }], limit: 500 });
  for (const f of overdue) {
    await f.update({ overdue_notified_at: now });
    const recipients = [f.user_id];
    if (notifSettings.notify_team_leader_on_overdue && f.owner && f.owner.team_id) {
      const team = await m.Team.findByPk(f.owner.team_id);
      if (team && team.leader_user_id && team.leader_user_id !== f.user_id) recipients.push(team.leader_user_id);
    }
    await notify(recipients, { type: 'callback_overdue', title: 'Follow-up overdue', body: `${f.title} (${f.owner ? f.owner.first_name : ''})`, link: '/follow-ups?view=overdue', data: { followUpId: f.id } });
  }
  if (due.length || overdue.length) realtime.broadcast('followups:changed', {});
  return { reminders: due.length, overdue: overdue.length };
}

module.exports = { list, counts, create, update, getAccessible, processReminders };
