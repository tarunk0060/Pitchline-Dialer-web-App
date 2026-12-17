'use strict';
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const v = require('../validators');
const { ok, created, ApiError } = require('../utils');
const { audit, settings } = require('../services/core');
const callService = require('../services/callService');
const exportService = require('../services/exportService');
const capabilities = require('../integrations/vonage/capabilities');

const routes = [
  {
    method: 'get', path: '/capabilities', summary: 'Telephony mode and which call controls are enabled (with reasons)',
    async handler(req, res) {
      const calling = await settings.get('calling');
      ok(res, { ...capabilities.resolve(), demo: config.telephonyMode === 'mock', recordingDisclosure: calling.recording_disclosure_enabled ? calling.recording_disclosure_text : null, contactPad: { scriptUrl: 'https://apps.gunify.vonage.com/cti/common/vonage.dialer.sdk.js' } });
    },
  },
  { method: 'get', path: '/current', summary: 'Active call (if any) and undisposed calls for the current user', async handler(req, res) { ok(res, await callService.current(req.user)); } },
  {
    method: 'post', path: '/dial', perms: ['calls.make'], body: v.call.dial, summary: 'Start an outbound call (manual number, lead, contact, campaign lead or redial). Duplicate-safe; never auto-retried.',
    async handler(req, res) { const r = await callService.initiateOutbound(req.user, req.body); created(res, callService.summary(r.call)); },
  },
  {
    method: 'get', path: '/', any: ['calls.view_own', 'calls.view_team', 'calls.view_all'], summary: 'Call history with filters (date range, employee, campaign, direction, status, disposition, phone)',
    async handler(req, res) { const r = await callService.list(req.user, req.query); ok(res, r.rows, r.meta); },
  },
  {
    method: 'get', path: '/export', perms: ['calls.export'], summary: 'Export call history (CSV/Excel). Audited.',
    async handler(req, res) {
      const r = await callService.list(req.user, { ...req.query, page: 1, pageSize: 200 });
      const all = [...r.rows];
      for (let page = 2; page <= Math.min(r.meta.totalPages, 250); page += 1) all.push(...(await callService.list(req.user, { ...req.query, page, pageSize: 200 })).rows);
      const columns = [['id', 'Call ID'], ['provider_call_id', 'Provider call ID'], ['customer_name', 'Customer'], ['customer_number', 'Phone'], ['agent', 'Employee'], ['extension_number', 'Extension'], ['direction', 'Direction'], ['campaign', 'Campaign'], ['status', 'Status'], ['started_at', 'Start (UTC)'], ['answered_at', 'Answered (UTC)'], ['ended_at', 'End (UTC)'], ['ring_duration_seconds', 'Ring (s)'], ['talk_duration_seconds', 'Talk (s)'], ['total_duration_seconds', 'Total (s)'], ['disposition', 'Disposition'], ['notes', 'Notes'], ['recording_available', 'Recording']].map(([key, label]) => ({ key, label }));
      const rows = all.map((c) => ({ ...c, agent: c.agent ? `${c.agent.first_name} ${c.agent.last_name || ''}`.trim() : '', campaign: c.campaign ? c.campaign.name : '', disposition: c.disposition && c.disposition.type ? c.disposition.type.name : '', notes: c.disposition ? c.disposition.notes : '', recording_available: c.recording_available ? 'Yes' : 'No' }));
      await audit(req, 'calls.exported', 'call', null, { count: rows.length });
      await exportService.send(res, { columns, rows, format: req.query.format === 'xlsx' ? 'xlsx' : 'csv', fileName: 'call-history' });
    },
  },
  {
    method: 'get', path: '/dispositions', summary: 'Active disposition options (optionally limited to a campaign)',
    async handler(req, res) {
      let where = { is_active: true };
      if (req.query.campaignId) {
        const ids = (await m.CampaignDisposition.findAll({ where: { campaign_id: Number(req.query.campaignId) } })).map((d) => d.disposition_type_id);
        if (ids.length) where = { ...where, id: ids };
      }
      ok(res, await m.DispositionType.findAll({ where, order: [['sort_order', 'ASC']] }));
    },
  },
  {
    method: 'post', path: '/mock/incoming', perms: ['calls.mock_incoming'], body: v.call.mockIncoming, summary: 'MOCK MODE ONLY: simulate an incoming call to yourself (or, for supervisors, to an agent)',
    async handler(req, res) { created(res, await callService.simulateIncoming(req.user, req.body)); },
  },
  {
    method: 'post', path: '/contactpad-events', perms: ['calls.make'], body: v.call.contactPadEvent, summary: 'Record call lifecycle events emitted by the embedded Vonage Open ContactPad (CALL_START/CALL_ANSWER/CALL_END)',
    async handler(req, res) {
      if (config.telephonyMode !== 'live') throw new ApiError(400, 'Open ContactPad events are only accepted in live mode', 'LIVE_MODE_REQUIRED');
      const { type, data } = req.body;
      const direction = String(data.direction || '').toUpperCase() === 'INBOUND' ? 'inbound' : 'outbound';
      let call = await m.CallLog.findOne({ where: { provider: 'vonage', provider_call_id: data.id } });
      if (!call && type === 'CALL_START') {
        call = direction === 'inbound'
          ? await callService.createInbound({ provider: 'vonage', providerCallId: data.id, extension: req.user.extension, number: data.phoneNumber })
          : await m.CallLog.create({ call_uuid: require('crypto').randomUUID(), provider: 'vonage', provider_call_id: data.id, direction, status: 'initiating', user_id: req.user.id, extension_number: req.user.extension, customer_number: require('../utils').normalizePhone(data.phoneNumber) || data.phoneNumber, from_number: req.user.extension, to_number: data.phoneNumber, started_at: new Date(), sync_source: 'provider_event' });
        if (call.user_id !== req.user.id) await call.update({ user_id: req.user.id });
      }
      if (!call || call.user_id !== req.user.id) return ok(res, { ignored: true });
      const status = type === 'CALL_START' ? 'ringing' : type === 'CALL_ANSWER' ? 'connected' : (data.answerDate ? 'completed' : 'unanswered');
      const at = new Date((type === 'CALL_END' && data.endDate) || (type === 'CALL_ANSWER' && data.answerDate) || Date.now());
      return ok(res, await callService.transition(call.id, status, { source: 'contactpad', occurredAt: Number.isNaN(at.getTime()) ? new Date() : at, idempotencyKey: `contactpad:${data.id}:${type}` }));
    },
  },
  { method: 'get', path: '/:id', params: v.params.id, any: ['calls.view_own', 'calls.view_team', 'calls.view_all'], summary: 'Call details with event trail and recordings', async handler(req, res) { ok(res, await callService.get(req.user, req.params.id)); } },
  {
    method: 'post', path: '/:id/actions/:action', params: v.z.object({ id: v.z.coerce.number().int(), action: v.z.enum(['hangup', 'hold', 'resume', 'mute', 'unmute', 'dtmf', 'transfer', 'accept', 'reject']) }), body: v.call.action, perms: ['calls.make'],
    summary: 'Call control. Only actions enabled in /calls/capabilities are accepted (others return 501).',
    async handler(req, res) { ok(res, callService.summary(await callService.control(req.user, req.params.id, req.params.action, req.body))); },
  },
  {
    method: 'post', path: '/:id/disposition', params: v.params.id, perms: ['calls.dispose'], body: v.call.disposition, summary: 'Submit the call outcome (auto-fills call, customer, employee and duration)',
    async handler(req, res) { created(res, await callService.submitDisposition(req.user, req.params.id, req.body)); },
  },
  {
    method: 'post', path: '/:id/disposition/skip', params: v.params.id, perms: ['calls.dispose'], summary: 'Mark a non-campaign call as not requiring a disposition (e.g. internal call)',
    async handler(req, res) { ok(res, await callService.markNotRequired(req.user, req.params.id)); },
  },
  {
    method: 'get', path: '/stats/undisposed', perms: ['calls.dispose'], summary: 'Count of calls awaiting disposition',
    async handler(req, res) { ok(res, { count: await m.CallLog.count({ where: { user_id: req.user.id, disposition_status: 'pending', status: { [Op.in]: ['completed', 'busy', 'unanswered', 'failed'] } } }) }); },
  },
];

module.exports = routes.map((r) => ({ ...r, tag: 'Calls' }));
