'use strict';
/**
 * Calling restrictions checked before every outbound call:
 * Do Not Call list, revoked contact permission, campaign status/dates/hours/days, retry limits,
 * per-number daily attempt cap, and (live mode) refusal to dial demo data.
 * These controls support — but do not by themselves guarantee — regulatory compliance (see docs/SECURITY.md).
 */
const { Op } = require('sequelize');
const { DateTime } = require('luxon');
const m = require('../models');
const config = require('../config');
const { ApiError, dayBounds, localParts } = require('../utils');
const { settings } = require('./core');

const blocked = (reason, code) => new ApiError(422, reason, code || 'CALL_BLOCKED');

async function dncEntry(phone) {
  if (!phone) return null;
  return m.DoNotCall.findOne({ where: { phone_normalized: phone, [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: new Date() } }] } });
}

function withinHours(now, start, end, days, tz) {
  const p = localParts(now, tz);
  if (Array.isArray(days) && days.length && !days.includes(p.weekday)) return false;
  return p.hhmm >= start && p.hhmm < end;
}

async function checkOutbound({ phone, lead, campaign, campaignLead, now = new Date() }) {
  const calling = await settings.get('calling');
  const tz = (await settings.get('timezone')).display_timezone || config.appTimezone;
  if (config.telephonyMode === 'live' && lead && lead.is_demo) throw blocked('Demo leads cannot be dialled in live mode.', 'DEMO_DATA_BLOCKED');
  if (await dncEntry(phone)) throw blocked('This number is on the internal Do Not Call list.', 'DNC_BLOCKED');
  if (lead && lead.contact_permission === 'revoked') throw blocked('The customer has revoked permission to be contacted.', 'PERMISSION_REVOKED');

  if (campaign) {
    if (campaign.status !== 'active') throw blocked(`Campaign "${campaign.name}" is ${campaign.status}.`, 'CAMPAIGN_INACTIVE');
    const today = DateTime.fromJSDate(now).setZone(tz).toISODate();
    if (campaign.start_date && today < campaign.start_date) throw blocked('Campaign has not started yet.', 'CAMPAIGN_NOT_STARTED');
    if (campaign.end_date && today > campaign.end_date) throw blocked('Campaign has ended.', 'CAMPAIGN_ENDED');
    if (!withinHours(now, campaign.calling_hours_start, campaign.calling_hours_end, campaign.calling_days, tz)) {
      throw blocked(`Outside the campaign's permitted calling hours (${campaign.calling_hours_start}–${campaign.calling_hours_end} ${tz}).`, 'OUTSIDE_CALLING_HOURS');
    }
    if (campaignLead) {
      if (['completed', 'exhausted', 'do_not_call', 'removed'].includes(campaignLead.status)) throw blocked(`This campaign lead is ${campaignLead.status.replace(/_/g, ' ')}.`, 'CAMPAIGN_LEAD_CLOSED');
      if (campaignLead.attempts >= campaign.max_attempts) throw blocked(`Retry limit reached (${campaign.max_attempts} attempts).`, 'RETRY_LIMIT');
      if (campaignLead.next_attempt_at && campaignLead.next_attempt_at > now) {
        throw blocked(`Next attempt allowed after ${DateTime.fromJSDate(campaignLead.next_attempt_at).setZone(tz).toFormat('dd LLL HH:mm')}.`, 'RETRY_INTERVAL');
      }
    }
  } else if (calling.enforce_calling_hours_manual && !withinHours(now, calling.calling_hours_start, calling.calling_hours_end, calling.calling_days, tz)) {
    throw blocked(`Outside permitted calling hours (${calling.calling_hours_start}–${calling.calling_hours_end} ${tz}).`, 'OUTSIDE_CALLING_HOURS');
  }

  const cap = Number(calling.max_attempts_per_number_per_day) || 0;
  if (cap > 0 && phone) {
    const { start, end } = dayBounds(now, tz);
    const attemptsToday = await m.CallLog.count({ where: { customer_number: phone, direction: 'outbound', started_at: { [Op.between]: [start, end] } } });
    if (attemptsToday >= cap) throw blocked(`Daily attempt limit for this number reached (${cap}).`, 'DAILY_NUMBER_LIMIT');
  }
}

/** Add a number to the DNC list and propagate: revoke contact permission, stop campaign attempts. */
async function addToDnc({ phone, reason, source = 'admin', userId, leadId, transaction }) {
  const [row] = await m.DoNotCall.findOrCreate({ where: { phone_normalized: phone }, defaults: { phone_normalized: phone, reason, source, added_by: userId || null }, transaction });
  const leads = await m.Lead.findAll({ where: { phone_normalized: phone }, attributes: ['id'], transaction });
  const ids = leads.map((l) => l.id);
  if (ids.length) {
    await m.Lead.update({ contact_permission: 'revoked' }, { where: { id: ids }, transaction });
    await m.CampaignLead.update({ status: 'do_not_call', locked_by_user_id: null, locked_at: null }, { where: { lead_id: ids, status: { [Op.in]: ['pending', 'in_progress'] } }, transaction });
  }
  await m.ContactPermission.create({ lead_id: leadId || ids[0] || null, phone_normalized: phone, permission: 'revoked', channel: 'call', source, recorded_by: userId || null, notes: reason || null }, { transaction });
  return row;
}

async function removeFromDnc({ id, userId }) {
  const row = await m.DoNotCall.findByPk(id);
  if (!row) throw ApiError.notFound();
  await m.ContactPermission.create({ phone_normalized: row.phone_normalized, permission: 'granted', channel: 'call', source: 'dnc_removed', recorded_by: userId, notes: 'Removed from internal DNC list' });
  await row.destroy();
  return row;
}

module.exports = { checkOutbound, dncEntry, addToDnc, removeFromDnc, withinHours };
