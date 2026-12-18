'use strict';
/**
 * Call lifecycle. All state changes go through `transition()`, which:
 *  - validates the state machine (constants.CALL_TRANSITIONS)
 *  - writes an idempotent call_events row (duplicate provider events are ignored)
 *  - computes timestamps/durations from event times (never from frontend timers)
 *  - triggers side effects (agent availability, notifications, campaign retry scheduling, realtime updates)
 */
const crypto = require('crypto');
const { Op, UniqueConstraintError } = require('sequelize');
const m = require('../models');
const config = require('../config');
const { ACTIVE_CALL_STATUSES, TERMINAL_CALL_STATUSES, CALL_TRANSITIONS } = require('../constants');
const { ApiError, normalizePhone, logger, paging, pageMeta, sorting, dateRange, maskPhone } = require('../utils');
const { realtime, notify, settings, scopeWhere, canAccessUserRecord, audit } = require('./core');
const { getProvider } = require('../integrations/telephony');
const capabilities = require('../integrations/vonage/capabilities');
const compliance = require('./complianceService');
const agentService = require('./agentService');
const leadService = require('./leadService');

const providerName = () => (config.telephonyMode === 'live' ? 'vonage' : 'mock');
const secs = (a, b) => (a && b ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 1000)) : 0);

/* ------------------------------------------------------------------ serialisation & realtime */
const CALL_INCLUDE = [
  { model: m.User, as: 'agent', attributes: ['id', 'first_name', 'last_name', 'employee_id', 'team_id'] },
  { model: m.Lead, as: 'lead', attributes: ['id', 'lead_code', 'customer_name', 'business_name', 'city', 'state', 'industry', 'stage_id', 'campaign_id', 'is_demo'] },
  { model: m.Campaign, as: 'campaign', attributes: ['id', 'name', 'require_disposition', 'dialing_mode', 'auto_dial_enabled', 'auto_dial_delay_seconds'] },
  { model: m.Contact, as: 'contact', attributes: ['id', 'name', 'company_name'] },
  { model: m.CallDisposition, as: 'disposition', include: [{ model: m.DispositionType, as: 'type', attributes: ['id', 'name', 'category'] }] },
];

async function maskFor(userId) {
  const sec = await settings.get('security');
  if (!sec.mask_phone_numbers) return (v) => v;
  const auth = await require('./authService').loadAuthUser(userId);
  return auth && auth.permissions.has('phone.unmask') ? (v) => v : maskPhone;
}

function summary(call, mask = (v) => v) {
  const c = call.toJSON ? call.toJSON() : call;
  return {
    ...c,
    customer_number: mask(c.customer_number), from_number: mask(c.from_number), to_number: mask(c.to_number),
    customer_name: c.lead ? c.lead.customer_name : c.contact ? c.contact.name : null,
    is_active: ACTIVE_CALL_STATUSES.includes(c.status),
  };
}

async function emitCall(callId) {
  const call = await m.CallLog.findByPk(callId, { include: CALL_INCLUDE });
  if (!call) return;
  if (call.user_id) realtime.toUser(call.user_id, 'call:update', summary(call, await maskFor(call.user_id)));
  realtime.toMonitors(call.agent ? call.agent.team_id : null, 'call:update', summary(call, maskPhone));
}

/* ------------------------------------------------------------------ state transitions */
async function transition(callId, toStatus, { source = 'system', occurredAt = new Date(), idempotencyKey, payload, endReason, providerEventId } = {}) {
  let changed = false; let call; let fromStatus;
  try {
    await m.sequelize.transaction(async (transaction) => {
      call = await m.CallLog.findByPk(callId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!call) throw ApiError.notFound('Call not found');
      fromStatus = call.status;
      const key = idempotencyKey || `${source}:${call.call_uuid}:${fromStatus}->${toStatus}`;
      if (fromStatus === toStatus) return;
      if (!CALL_TRANSITIONS[fromStatus].includes(toStatus)) {
        // Out-of-order or late events (e.g. "ringing" after "connected") are recorded but do not regress state.
        await m.CallEvent.create({ call_id: call.id, event_type: 'ignored_transition', from_status: fromStatus, to_status: toStatus, source, provider_event_id: providerEventId || null, idempotency_key: `${key}:ignored`, payload: payload || null, occurred_at: occurredAt }, { transaction });
        return;
      }
      await m.CallEvent.create({ call_id: call.id, event_type: 'state_change', from_status: fromStatus, to_status: toStatus, source, provider_event_id: providerEventId || null, idempotency_key: key, payload: payload || null, occurred_at: occurredAt }, { transaction });
      const upd = { status: toStatus };
      if (toStatus === 'ringing' && !call.ringing_at) upd.ringing_at = occurredAt;
      if (toStatus === 'connected' && !call.answered_at) upd.answered_at = occurredAt;
      if (TERMINAL_CALL_STATUSES.includes(toStatus)) {
        upd.ended_at = occurredAt;
        const answered = upd.answered_at || call.answered_at;
        upd.ring_duration_seconds = secs(call.ringing_at || upd.ringing_at || call.started_at, answered || occurredAt);
        upd.talk_duration_seconds = answered ? secs(answered, occurredAt) : 0;
        upd.total_duration_seconds = secs(call.started_at, occurredAt);
        upd.end_reason = endReason || call.end_reason || toStatus;
        upd.disposition_status = call.user_id ? 'pending' : 'not_required';
      }
      await call.update(upd, { transaction });
      changed = true;
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) return { duplicate: true }; // idempotent replay
    throw err;
  }
  if (changed) await afterTransition(call, fromStatus, toStatus).catch((e) => logger.error('call side effect failed', { error: e.message }));
  return { changed, call };
}

async function afterTransition(call, from, to) {
  if (call.user_id && to === 'connected') await agentService.setStatus(call.user_id, 'on_call', { reason: 'call_connected' });
  if (TERMINAL_CALL_STATUSES.includes(to)) {
    if (call.user_id) {
      const calling = await settings.get('calling');
      const needDisp = calling.require_disposition !== false;
      await agentService.setStatus(call.user_id, needDisp ? 'after_call_work' : 'available', { reason: 'call_ended', onlyIf: ['on_call', 'available', 'busy'] });
    }
    if (call.direction === 'inbound' && !call.answered_at && call.user_id) {
      await notify(call.user_id, { type: 'missed_call', title: 'Missed call', body: `Missed call from ${maskPhone(call.customer_number)}`, link: '/call-history?status=unanswered&direction=inbound', isDemo: call.is_demo });
    }
    if (call.campaign_lead_id && !call.answered_at) {
      const cl = await m.CampaignLead.findByPk(call.campaign_lead_id, { include: [{ model: m.Campaign, as: 'campaign' }] });
      if (cl && cl.campaign) await cl.update({ next_attempt_at: new Date(Date.now() + cl.campaign.retry_interval_minutes * 60000) });
    }
    if (call.provider === 'mock' && call.talk_duration_seconds > 0) {
      await m.CallRecording.create({
        call_id: call.id, provider: 'mock', provider_recording_id: `mock-rec-${call.call_uuid}`, provider_call_id: call.provider_call_id,
        extension_number: call.extension_number, caller_id: call.from_number, dnis: call.to_number, direction: call.direction.toUpperCase(),
        started_at: call.answered_at, ended_at: call.ended_at, duration_ms: call.talk_duration_seconds * 1000, file_name: `demo-recording-${call.id}.wav`,
        mime_type: 'audio/wav', lead_id: call.lead_id, user_id: call.user_id, campaign_id: call.campaign_id, is_demo: true,
      });
      await call.update({ recording_available: true });
    }
  }
  if (call.direction === 'inbound' && to === 'ringing' && call.user_id) {
    const c = await m.CallLog.findByPk(call.id, { include: CALL_INCLUDE });
    realtime.toUser(call.user_id, 'call:incoming', summary(c, await maskFor(call.user_id)));
  }
  await emitCall(call.id);
}

/**
 * Entry point for provider events (mock provider, Vonage polling, VIS webhooks).
 * Matches by provider call id; unknown inbound calls on a mapped extension create a new inbound record.
 */
async function applyProviderEvent(evt) {
  const provider = evt.provider || (evt.source === 'mock' ? 'mock' : 'vonage');
  let call = evt.providerCallId ? await m.CallLog.findOne({ where: { provider, provider_call_id: evt.providerCallId } }) : null;
  if (!call && evt.callId) call = await m.CallLog.findByPk(evt.callId);
  if (!call && evt.direction === 'inbound' && evt.status && ACTIVE_CALL_STATUSES.includes(evt.status)) {
    call = await createInbound({ provider, providerCallId: evt.providerCallId, extension: evt.extension, number: evt.number, isDemo: provider === 'mock', occurredAt: evt.occurredAt });
  }
  if (!call) return { ignored: true };
  return transition(call.id, evt.status, {
    source: evt.source, occurredAt: evt.occurredAt || new Date(), endReason: evt.endReason, providerEventId: evt.providerEventId, payload: evt.payload,
    idempotencyKey: evt.idempotencyKey || (evt.providerEventId ? `${evt.source}:${evt.providerEventId}` : undefined),
  });
}

async function createInbound({ provider, providerCallId, extension, number, isDemo, occurredAt = new Date() }) {
  const ext = extension ? await m.VonageExtension.findOne({ where: { extension_number: String(extension) } }) : null;
  const phone = normalizePhone(number) || (number ? String(number) : null);
  const lead = phone ? await m.Lead.findOne({ where: { phone_normalized: phone, is_archived: false }, order: [['updated_at', 'DESC']] }) : null;
  const contact = !lead && phone ? await m.Contact.findOne({ where: { phone_normalized: phone } }) : null;
  try {
    return await m.CallLog.create({
      call_uuid: crypto.randomUUID(), provider, provider_call_id: providerCallId || null, direction: 'inbound', status: 'initiating',
      user_id: ext ? ext.user_id : null, extension_number: extension ? String(extension) : null, lead_id: lead ? lead.id : null, contact_id: contact ? contact.id : null,
      customer_number: phone, from_number: phone, to_number: extension ? String(extension) : null, started_at: occurredAt,
      sync_source: provider === 'mock' ? 'mock' : 'provider_event', is_demo: !!isDemo, disposition_status: ext && ext.user_id ? 'pending' : 'not_required',
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) return m.CallLog.findOne({ where: { provider, provider_call_id: providerCallId } });
    throw err;
  }
}

// Wire the mock provider's events into the same pipeline.
require('../integrations/telephony/mockProvider').setEventSink((evt) => applyProviderEvent({ ...evt, provider: 'mock' }));

/* ------------------------------------------------------------------ outbound */
async function activeCallFor(userId, transaction) {
  return m.CallLog.findOne({ where: { user_id: userId, status: { [Op.in]: ACTIVE_CALL_STATUSES } }, transaction, order: [['started_at', 'DESC']] });
}

/**
 * Start an outbound call. Prevents duplicates with (a) a per-user row lock + active-call check,
 * (b) an optional client idempotency key. The provider request is sent once and never auto-retried.
 */
async function initiateOutbound(user, { phone: rawPhone, leadId, contactId, campaignLeadId, callId: redialCallId, clientRequestId }) {
  if (!user.permissions.has('calls.make')) throw ApiError.forbidden();
  if (clientRequestId) {
    const existing = await m.CallLog.findOne({ where: { client_request_id: clientRequestId } });
    if (existing) { if (existing.user_id !== user.id) throw ApiError.conflict('Duplicate request id'); return { call: existing, duplicate: true }; }
  }
  // Resolve the number server-side so masked numbers never need to reach the browser.
  let lead = null; let contact = null; let campaignLead = null; let campaign = null; let phone = null;
  if (campaignLeadId) {
    campaignLead = await m.CampaignLead.findByPk(campaignLeadId, { include: [{ model: m.Campaign, as: 'campaign' }] });
    if (!campaignLead) throw ApiError.notFound('Campaign lead not found');
    if (campaignLead.locked_by_user_id && campaignLead.locked_by_user_id !== user.id) throw ApiError.conflict('Another employee is working on this lead');
    campaign = campaignLead.campaign;
    const member = await m.CampaignAgent.findOne({ where: { campaign_id: campaign.id, user_id: user.id, is_active: true } });
    if (!member) throw ApiError.forbidden('You are not assigned to this campaign');
    leadId = campaignLead.lead_id;
  }
  if (campaignLead) { lead = await m.Lead.findByPk(campaignLead.lead_id); if (!lead) throw ApiError.notFound('Lead not found'); phone = lead.phone_normalized; } // access via campaign membership
  else if (leadId) { lead = await leadService.getAccessibleLead(user, leadId); phone = lead.phone_normalized; }
  else if (contactId) { contact = await m.Contact.findByPk(contactId); if (!contact) throw ApiError.notFound('Contact not found'); phone = contact.phone_normalized; }
  else if (redialCallId) {
    const prev = await m.CallLog.findByPk(redialCallId);
    if (!prev || !(await canAccessUserRecord(user, 'calls', prev.user_id))) throw ApiError.notFound('Call not found');
    phone = prev.customer_number; if (prev.lead_id) lead = await m.Lead.findByPk(prev.lead_id);
  } else {
    phone = normalizePhone(rawPhone);
    if (!phone) throw ApiError.badRequest('Enter a valid phone number');
    lead = await m.Lead.findOne({ where: { phone_normalized: phone, is_archived: false } });
    if (lead && !(await canAccessUserRecord(user, 'leads', lead.assigned_user_id || user.id))) lead = null; // do not link someone else's lead
  }
  if (!phone) throw ApiError.badRequest('No phone number for this record');
  if (lead && !campaign && lead.campaign_id && campaignLeadId === undefined) { /* manual call on a campaign lead: campaign hours not enforced */ }

  await compliance.checkOutbound({ phone, lead, campaign, campaignLead });

  const extension = user.extension || (config.telephonyMode === 'mock' ? `mock-${user.id}` : null);
  if (config.telephonyMode === 'live' && !user.extension) throw new ApiError(422, 'No Vonage extension is mapped to your account. Ask an administrator to associate one.', 'NO_EXTENSION');
  if (config.telephonyMode === 'live' && user.model.extension?.is_demo) {
    throw new ApiError(422, 'Your account is mapped to a demo extension. Import a real Vonage extension and assign it to your employee account before placing live calls.', 'DEMO_EXTENSION');
  }

  const call = await m.sequelize.transaction(async (transaction) => {
    await m.User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE }); // serialise call creation per agent
    const active = await activeCallFor(user.id, transaction);
    if (active) throw ApiError.conflict('You already have an active call. End it before starting another.', { callId: active.id });
    const calling = await settings.get('calling');
    if (calling.require_disposition !== false && (campaign ? campaign.require_disposition : true)) {
      const pending = await m.CallLog.findOne({ where: { user_id: user.id, disposition_status: 'pending', status: { [Op.in]: TERMINAL_CALL_STATUSES } }, transaction });
      if (pending && campaign) throw new ApiError(409, 'Submit the disposition for your previous call before dialling the next lead.', 'DISPOSITION_REQUIRED', { callId: pending.id });
    }
    const c = await m.CallLog.create({
      call_uuid: crypto.randomUUID(), client_request_id: clientRequestId || null, provider: providerName(), direction: 'outbound', status: 'initiating',
      user_id: user.id, extension_number: extension, lead_id: lead ? lead.id : null, contact_id: contact ? contact.id : null,
      campaign_id: campaign ? campaign.id : null, campaign_lead_id: campaignLead ? campaignLead.id : null,
      customer_number: phone, from_number: extension, to_number: phone, started_at: new Date(), sync_source: 'app', is_demo: config.telephonyMode === 'mock',
    }, { transaction });
    await m.CallEvent.create({ call_id: c.id, event_type: 'state_change', from_status: null, to_status: 'initiating', source: 'user', idempotency_key: `user:${c.call_uuid}:create`, occurred_at: c.started_at }, { transaction });
    if (campaignLead) await campaignLead.update({ attempts: campaignLead.attempts + 1, last_attempt_at: new Date(), status: 'in_progress', locked_by_user_id: user.id, locked_at: new Date() }, { transaction });
    if (lead) await lead.update({ last_contacted_at: new Date(), call_count: lead.call_count + 1 }, { transaction });
    return c;
  });
  await agentService.setStatus(user.id, 'on_call', { reason: 'call_started' });
  await emitCall(call.id);

  try {
    const res = await getProvider().placeCall({ call, extension, number: phone });
    if (res.providerCallId) await call.update({ provider_call_id: res.providerCallId });
    await emitCall(call.id);
  } catch (err) {
    // Do not retry: the request may have reached Vonage. The poller can still link a call that did start.
    const uncertain = Boolean(err.uncertain);
    await transition(call.id, 'failed', { source: 'system', endReason: uncertain ? 'provider_response_unknown' : `provider_error:${err.code || 'unknown'}` });
    await call.update({ disposition_status: 'not_required' });
    await agentService.setStatus(user.id, 'available', { reason: 'call_failed', onlyIf: ['after_call_work', 'on_call'] });
    if (uncertain) throw new ApiError(502, 'Vonage did not confirm the call. It may still ring your device — do not redial until you check.', 'PROVIDER_UNCERTAIN');
    throw err;
  }
  return { call: await m.CallLog.findByPk(call.id, { include: CALL_INCLUDE }) };
}

/* ------------------------------------------------------------------ controls */
async function getOwnedActiveCall(user, callId) {
  const call = await m.CallLog.findByPk(callId);
  if (!call) throw ApiError.notFound('Call not found');
  if (call.user_id !== user.id) throw ApiError.forbidden('Only the agent on the call can control it');
  return call;
}

async function control(user, callId, action, params = {}) {
  const call = await getOwnedActiveCall(user, callId);
  const caps = capabilities.resolve().enabled;
  const capKey = { hangup: 'hangup', hold: 'hold', resume: 'hold', mute: 'mute', unmute: 'mute', dtmf: 'dtmf', transfer: 'transfer', accept: 'accept', reject: 'reject' }[action];
  if (!capKey) throw ApiError.badRequest('Unknown call action');
  if (!caps[capKey]) throw new ApiError(501, capabilities.resolve().reasons[capKey], 'NOT_SUPPORTED');
  if (!ACTIVE_CALL_STATUSES.includes(call.status)) throw ApiError.conflict('This call is no longer active');
  const provider = getProvider();
  const ev = (type, payload) => m.CallEvent.create({ call_id: call.id, event_type: type, source: 'user', idempotency_key: `user:${call.call_uuid}:${type}:${crypto.randomUUID()}`, payload, occurred_at: new Date() });
  switch (action) {
    case 'hangup':
      if (call.status !== 'ending') await transition(call.id, 'ending', { source: 'user' });
      if (provider.name === 'vonage' && !call.provider_call_id) break;
      try {
        await provider.hangup(call);
      } catch (err) {
        if (!(err.api === 'telephony' && err.status === 404)) throw err;
      }
      await transition(call.id, call.answered_at ? 'completed' : 'unanswered', { source: 'user', endReason: 'agent_hangup' });
      break;
    case 'reject':
      if (call.direction !== 'inbound' || call.status !== 'ringing') throw ApiError.conflict('Only ringing incoming calls can be rejected');
      await provider.reject(call); break;
    case 'accept':
      if (call.direction !== 'inbound' || call.status !== 'ringing') throw ApiError.conflict('Only ringing incoming calls can be accepted');
      await provider.accept(call); break;
    case 'hold': if (call.status !== 'connected') throw ApiError.conflict('Call is not connected'); await provider.hold(call); break;
    case 'resume': if (call.status !== 'on_hold') throw ApiError.conflict('Call is not on hold'); await provider.resume(call); break;
    case 'mute': case 'unmute':
      await provider.mute(call, action === 'mute'); await call.update({ is_muted: action === 'mute' }); await ev(action); await emitCall(call.id); break;
    case 'dtmf':
      if (!/^[0-9*#]{1,32}$/.test(String(params.digits || ''))) throw ApiError.badRequest('DTMF digits must be 0-9, * or #');
      await provider.sendDtmf(call, params.digits); await ev('dtmf', { digits: params.digits }); break;
    case 'transfer':
      if (!params.target) throw ApiError.badRequest('Transfer target required');
      await ev('transfer_requested', { targetType: params.targetType || 'pstn' });
      await provider.transfer(call, params); break;
    default: break;
  }
  return m.CallLog.findByPk(call.id, { include: CALL_INCLUDE });
}

async function simulateIncoming(user, { userId, phone }) {
  if (config.telephonyMode !== 'mock') throw new ApiError(400, 'Simulated incoming calls are only available in mock mode.', 'MOCK_ONLY');
  const targetId = userId && user.permissions.has('monitoring.view') ? userId : user.id;
  const target = await m.User.findByPk(targetId, { include: [{ model: m.VonageExtension, as: 'extension' }] });
  if (!target) throw ApiError.notFound('User not found');
  if (await activeCallFor(target.id)) throw ApiError.conflict('That employee is already on a call');
  const extension = target.extension ? target.extension.extension_number : null;
  let number = normalizePhone(phone);
  if (!number) {
    const lead = await m.Lead.findOne({ where: { assigned_user_id: target.id, is_archived: false }, order: m.sequelize.random() });
    number = lead ? lead.phone_normalized : '+919876543210';
  }
  const { providerCallId } = await require('../integrations/telephony/mockProvider').simulateIncoming({ extension, number });
  // createInbound needs the extension → user mapping; mock users without an extension are linked directly.
  if (!extension) {
    const c = await createInbound({ provider: 'mock', providerCallId, number, isDemo: true });
    await c.update({ user_id: target.id, disposition_status: 'pending' });
  }
  return { providerCallId, userId: target.id };
}

/* ------------------------------------------------------------------ disposition */
async function submitDisposition(user, callId, data) {
  const call = await m.CallLog.findByPk(callId, { include: [{ model: m.Campaign, as: 'campaign' }] });
  if (!call) throw ApiError.notFound('Call not found');
  if (call.user_id !== user.id && !user.permissions.has('calls.view_all')) throw ApiError.forbidden('You can only dispose your own calls');
  if (!TERMINAL_CALL_STATUSES.includes(call.status)) throw ApiError.conflict('Dispose the call after it has ended');
  if (call.disposition_status === 'submitted') throw ApiError.conflict('This call already has a disposition');
  const type = await m.DispositionType.findByPk(data.disposition_type_id);
  if (!type || !type.is_active) throw ApiError.badRequest('Invalid disposition');
  if (call.campaign_id) {
    const allowed = await m.CampaignDisposition.findAll({ where: { campaign_id: call.campaign_id } });
    if (allowed.length && !allowed.some((a) => a.disposition_type_id === type.id)) throw ApiError.badRequest('This disposition is not enabled for the campaign');
  }
  if (type.sub_dispositions && type.sub_dispositions.length && data.sub_disposition && !type.sub_dispositions.includes(data.sub_disposition)) throw ApiError.badRequest('Invalid sub-disposition');
  const followUpAt = data.follow_up_at ? new Date(data.follow_up_at) : null;
  if ((data.follow_up_required || type.requires_follow_up) && data.follow_up_required !== false && !followUpAt && type.requires_follow_up) throw ApiError.badRequest('A follow-up date and time is required for this disposition');
  const notif = await settings.get('notifications');

  const result = await m.sequelize.transaction(async (transaction) => {
    const disp = await m.CallDisposition.create({
      call_id: call.id, disposition_type_id: type.id, sub_disposition: data.sub_disposition || null, notes: data.notes || null,
      interest_level: data.interest_level || 'none', follow_up_required: Boolean(followUpAt), follow_up_at: followUpAt,
      updated_stage_id: data.updated_stage_id || null, user_id: call.user_id, lead_id: call.lead_id, duration_seconds: call.talk_duration_seconds,
    }, { transaction });
    await call.update({ disposition_status: 'submitted' }, { transaction });
    let lead = call.lead_id ? await m.Lead.findByPk(call.lead_id, { transaction }) : null;
    if (lead) {
      let stageId = data.updated_stage_id || null;
      if (!stageId && type.maps_to_stage_id) {
        const [cur, target] = await Promise.all([m.LeadStage.findByPk(lead.stage_id, { transaction }), m.LeadStage.findByPk(type.maps_to_stage_id, { transaction })]);
        if (target && (target.is_lost || !cur || target.sort_order > cur.sort_order)) stageId = target.id;
      }
      if (!stageId) {
        const [cur, contacted] = await Promise.all([m.LeadStage.findByPk(lead.stage_id, { transaction }), m.LeadStage.findOne({ where: { key: 'contacted' }, transaction })]);
        if (type.is_connected_outcome && cur && contacted && ['new_lead', 'assigned'].includes(cur.key)) stageId = contacted.id;
      }
      if (stageId) await leadService.changeStage(lead, stageId, user.id, { reason: `Disposition: ${type.name}`, callId: call.id, transaction });
      await lead.update({ interest_level: data.interest_level || lead.interest_level, follow_up_at: followUpAt || lead.follow_up_at }, { transaction });
      if (data.notes) await m.LeadNote.create({ lead_id: lead.id, user_id: user.id, call_id: call.id, note_type: 'call', body: `[${type.name}${data.sub_disposition ? ` / ${data.sub_disposition}` : ''}] ${data.notes}` }, { transaction });
    }
    if (followUpAt) {
      await m.FollowUp.create({
        lead_id: call.lead_id, user_id: call.user_id, created_by: user.id, call_id: call.id, title: `${type.name}${lead ? ` — ${lead.customer_name}` : ''}`,
        notes: data.notes || null, due_at: followUpAt, reminder_at: new Date(followUpAt.getTime() - (notif.callback_reminder_minutes || 10) * 60000),
        priority: data.follow_up_priority || 'medium', is_demo: call.is_demo,
      }, { transaction });
    }
    if (type.marks_dnc && call.customer_number) await compliance.addToDnc({ phone: call.customer_number, reason: `Disposition: ${type.name}`, source: 'disposition', userId: user.id, leadId: call.lead_id, transaction });
    if (call.campaign_lead_id) {
      const cl = await m.CampaignLead.findByPk(call.campaign_lead_id, { transaction });
      if (cl) {
        const camp = call.campaign;
        let status = 'completed'; let next = null;
        if (type.campaign_lead_outcome === 'dnc') status = 'do_not_call';
        else if (type.campaign_lead_outcome === 'retry') {
          if (cl.attempts >= camp.max_attempts) status = 'exhausted';
          else { status = 'pending'; next = followUpAt || new Date(Date.now() + camp.retry_interval_minutes * 60000); }
        }
        await cl.update({ status, next_attempt_at: next, locked_by_user_id: null, locked_at: null, last_disposition_type_id: type.id }, { transaction });
        const session = await m.CampaignSession.findOne({ where: { user_id: call.user_id, campaign_id: cl.campaign_id, status: { [Op.in]: ['active', 'paused'] } }, transaction });
        if (session) await session.update({ calls_completed: session.calls_completed + 1, current_campaign_lead_id: session.current_campaign_lead_id === cl.id ? null : session.current_campaign_lead_id }, { transaction });
      }
    }
    return disp;
  });
  await agentService.setStatus(call.user_id, 'available', { reason: 'disposition_submitted', onlyIf: ['after_call_work'] });
  await emitCall(call.id);
  return result;
}

/* ------------------------------------------------------------------ queries */
async function list(user, q) {
  const where = await scopeWhere(user, 'calls', 'user_id');
  if (q.from || q.to) { const { start, end } = dateRange(q); where.started_at = { [Op.between]: [start, end] }; }
  if (q.userId) {
    if (!(await canAccessUserRecord(user, 'calls', Number(q.userId)))) throw ApiError.forbidden('You cannot view this employee\'s calls');
    where.user_id = Number(q.userId);
  }
  if (q.campaignId) where.campaign_id = Number(q.campaignId);
  if (q.leadId) where.lead_id = Number(q.leadId);
  if (q.direction) where.direction = q.direction;
  if (q.status) where.status = String(q.status).split(',');
  if (q.dispositionStatus) where.disposition_status = q.dispositionStatus;
  if (q.recording === 'true') where.recording_available = true;
  if (q.phone) { const digits = String(q.phone).replace(/\D/g, ''); if (digits) where.customer_number = { [Op.like]: `%${digits.slice(-10)}%` }; }
  const include = CALL_INCLUDE.map((i) => ({ ...i }));
  if (q.dispositionTypeId) include[4] = { ...include[4], required: true, where: { disposition_type_id: Number(q.dispositionTypeId) } };
  if (q.q) {
    include[1] = { ...include[1], required: false };
    where[Op.or] = [{ '$lead.customer_name$': { [Op.like]: `%${q.q}%` } }, { '$lead.business_name$': { [Op.like]: `%${q.q}%` } }, { provider_call_id: q.q }, { call_uuid: q.q }];
  }
  const p = paging(q);
  const { rows, count } = await m.CallLog.findAndCountAll({
    where, include, distinct: true, subQuery: false, limit: p.limit, offset: p.offset,
    order: sorting(q, ['started_at', 'total_duration_seconds', 'talk_duration_seconds', 'status', 'direction'], ['started_at', 'DESC']),
  });
  const mask = await maskFor(user.id);
  return { rows: rows.map((r) => summary(r, mask)), meta: pageMeta(p, count) };
}

async function get(user, id) {
  const call = await m.CallLog.findByPk(id, { include: [...CALL_INCLUDE, { model: m.CallEvent, as: 'events', attributes: ['id', 'event_type', 'from_status', 'to_status', 'source', 'occurred_at'] }, { model: m.CallRecording, as: 'recordings' }] });
  if (!call) throw ApiError.notFound('Call not found');
  if (!(await canAccessUserRecord(user, 'calls', call.user_id))) throw ApiError.forbidden();
  return summary(call, await maskFor(user.id));
}

async function current(user) {
  const call = await m.CallLog.findOne({ where: { user_id: user.id, status: { [Op.in]: ACTIVE_CALL_STATUSES } }, include: CALL_INCLUDE, order: [['started_at', 'DESC']] });
  const pending = await m.CallLog.findAll({ where: { user_id: user.id, disposition_status: 'pending', status: { [Op.in]: TERMINAL_CALL_STATUSES } }, include: CALL_INCLUDE, order: [['started_at', 'DESC']], limit: 50 });
  const mask = await maskFor(user.id);
  return { active: call ? summary(call, mask) : null, undisposed: pending.map((c) => summary(c, mask)) };
}

async function markNotRequired(user, callId) {
  const call = await m.CallLog.findByPk(callId);
  if (!call || call.user_id !== user.id) throw ApiError.notFound('Call not found');
  if (call.campaign_id) throw ApiError.badRequest('Campaign calls require a disposition');
  if (call.disposition_status !== 'pending') return call;
  await call.update({ disposition_status: 'not_required' });
  await agentService.setStatus(user.id, 'available', { reason: 'disposition_skipped', onlyIf: ['after_call_work'] });
  await audit({ user }, 'call.disposition_skipped', 'call', call.id);
  return call;
}

module.exports = { initiateOutbound, transition, applyProviderEvent, control, submitDisposition, list, get, current, simulateIncoming, emitCall, summary, createInbound, markNotRequired, CALL_INCLUDE };
