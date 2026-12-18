const { login, waitFor } = require('./helpers');
const m = require('../src/models');
const callService = require('../src/services/callService');
const config = require('../src/config');

const callStatus = async (id) => (await m.CallLog.findByPk(id)).status;
async function clearAgent(userId) {
  await m.CallLog.update({ status: 'completed', disposition_status: 'not_required', ended_at: new Date() }, { where: { user_id: userId, status: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } });
  await m.CallLog.update({ disposition_status: 'not_required' }, { where: { user_id: userId, disposition_status: 'pending' } });
}

describe('mock telephony call lifecycle', () => {
  let agent; let lead;
  beforeAll(async () => {
    agent = await login('agent2@demo.local');
    await clearAgent(agent.user.id);
    lead = await m.Lead.findOne({ where: { assigned_user_id: agent.user.id, contact_permission: ['granted', 'unknown', 'pending'] } });
    await m.DoNotCall.destroy({ where: { phone_normalized: lead.phone_normalized } });
  });

  it('reports mock capabilities and recording disclosure', async () => {
    const r = await agent.get('/api/calls/capabilities');
    expect(r.body.data.mode).toBe('mock');
    expect(r.body.data.demo).toBe(true);
    expect(r.body.data.enabled.outbound).toBe(true);
    expect(r.body.data.enabled.listen).toBe(false);
  });

  it('blocks live calls from demo-only extensions', async () => {
    const previousMode = config.telephonyMode;
    const extension = await m.VonageExtension.findOne({ where: { user_id: agent.user.id } });
    expect(extension).toBeTruthy();
    const previousDemoFlag = extension.is_demo;
    await extension.update({ is_demo: true });
    config.telephonyMode = 'live';
    try {
      const r = await agent.post('/api/calls/dial').send({ phone: '+919812345678' });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('DEMO_EXTENSION');
    } finally {
      config.telephonyMode = previousMode;
      await extension.update({ is_demo: previousDemoFlag });
    }
  });

  it('places an outbound call that progresses via provider events, blocks duplicates, and hangs up', async () => {
    const r = await agent.post('/api/calls/dial').send({ leadId: lead.id });
    expect(r.status).toBe(201);
    const id = r.body.data.id;
    expect(r.body.data.status).toBe('initiating');
    const dup = await agent.post('/api/calls/dial').send({ phone: '+919812345678' });
    expect(dup.status).toBe(409);
    await waitFor(async () => (await callStatus(id)) === 'connected');
    const events = await m.CallEvent.findAll({ where: { call_id: id }, order: [['id', 'ASC']] });
    expect(events.map((e) => e.to_status)).toEqual(['initiating', 'ringing', 'connected']);
    expect((await m.User.findByPk(agent.user.id)).availability_status).toBe('on_call');
    const hold = await agent.post(`/api/calls/${id}/actions/hold`).send({});
    expect(hold.status).toBe(200);
    await waitFor(async () => (await callStatus(id)) === 'on_hold');
    await agent.post(`/api/calls/${id}/actions/resume`).send({});
    await waitFor(async () => (await callStatus(id)) === 'connected');
    expect((await agent.post(`/api/calls/${id}/actions/dtmf`).send({ digits: 'abc' })).status).toBe(400);
    expect((await agent.post(`/api/calls/${id}/actions/dtmf`).send({ digits: '12#' })).status).toBe(200);
    await agent.post(`/api/calls/${id}/actions/hangup`).send({});
    await waitFor(async () => (await callStatus(id)) === 'completed');
    const call = await m.CallLog.findByPk(id);
    expect(call.answered_at).toBeTruthy();
    expect(call.disposition_status).toBe('pending');
    expect(call.total_duration_seconds).toBeGreaterThanOrEqual(call.talk_duration_seconds);
    expect((await m.User.findByPk(agent.user.id)).availability_status).toBe('after_call_work');
    expect(await m.CallRecording.count({ where: { call_id: id, provider: 'mock' } })).toBe(call.talk_duration_seconds > 0 ? 1 : 0); // demo recording only when talk time > 0
    const current = await agent.get('/api/calls/current');
    expect(current.body.data.active).toBeNull();
    expect(current.body.data.undisposed.map((c) => c.id)).toContain(id);
  });

  it('submits a disposition that updates the lead, schedules a follow-up and frees the agent', async () => {
    const pending = await m.CallLog.findOne({ where: { user_id: agent.user.id, disposition_status: 'pending' } });
    const type = await m.DispositionType.findOne({ where: { name: 'Callback Requested' } });
    const missingDate = await agent.post(`/api/calls/${pending.id}/disposition`).send({ disposition_type_id: type.id });
    expect(missingDate.status).toBe(400);
    const due = new Date(Date.now() + 86400000).toISOString();
    const r = await agent.post(`/api/calls/${pending.id}/disposition`).send({ disposition_type_id: type.id, sub_disposition: 'Call in evening', notes: 'Asked to call after 6pm', interest_level: 'medium', follow_up_required: true, follow_up_at: due });
    expect(r.status).toBe(201);
    expect(r.body.data.duration_seconds).toBe(pending.talk_duration_seconds);
    expect((await m.CallLog.findByPk(pending.id)).disposition_status).toBe('submitted');
    expect(await m.FollowUp.count({ where: { call_id: pending.id } })).toBe(1);
    expect(await m.LeadNote.count({ where: { call_id: pending.id } })).toBe(1);
    expect((await m.User.findByPk(agent.user.id)).availability_status).toBe('available');
    expect((await agent.post(`/api/calls/${pending.id}/disposition`).send({ disposition_type_id: type.id })).status).toBe(409);
  });

  it('maps busy / failed outcomes deterministically', async () => {
    const busy = await agent.post('/api/calls/dial').send({ phone: '+919810000000' });
    expect(busy.status).toBe(201);
    await waitFor(async () => (await callStatus(busy.body.data.id)) === 'busy');
    await clearAgent(agent.user.id);
    const failed = await agent.post('/api/calls/dial').send({ phone: '+919812222222' });
    await waitFor(async () => (await callStatus(failed.body.data.id)) === 'failed');
    await clearAgent(agent.user.id);
  });

  it('blocks Do Not Call numbers and invalid numbers', async () => {
    const admin = await login('admin@demo.local');
    expect((await admin.post('/api/settings/dnc').send({ phone: '9812121212', reason: 'test' })).status).toBe(201);
    const r = await agent.post('/api/calls/dial').send({ phone: '+91 98121 21212' });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('DNC_BLOCKED');
    expect((await agent.post('/api/calls/dial').send({ phone: '123' })).status).toBe(400);
    const revoked = await m.Lead.findOne({ where: { contact_permission: 'revoked' } });
    const admin2 = await login('superadmin@demo.local');
    const r2 = await admin2.post('/api/calls/dial').send({ leadId: revoked.id });
    expect(r2.status).toBe(422);
  });

  it('honours the client idempotency key', async () => {
    await clearAgent(agent.user.id);
    const key = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
    const a = await agent.post('/api/calls/dial').send({ phone: '+919812345601', clientRequestId: key });
    const b = await agent.post('/api/calls/dial').send({ phone: '+919812345601', clientRequestId: key });
    expect(a.status).toBe(201); expect(b.status).toBe(201);
    expect(a.body.data.id).toBe(b.body.data.id);
    await agent.post(`/api/calls/${a.body.data.id}/actions/hangup`).send({});
    await waitFor(async () => ['completed', 'unanswered'].includes(await callStatus(a.body.data.id)));
    await clearAgent(agent.user.id);
  });

  it('simulates incoming calls: accept, then missed call notification when not answered', async () => {
    const inc = await agent.post('/api/calls/mock/incoming').send({});
    expect(inc.status).toBe(201);
    const call = await waitFor(() => m.CallLog.findOne({ where: { provider_call_id: inc.body.data.providerCallId, status: 'ringing' } }));
    expect(call.direction).toBe('inbound');
    expect(call.user_id).toBe(agent.user.id);
    expect((await agent.post(`/api/calls/${call.id}/actions/accept`).send({})).status).toBe(200);
    await waitFor(async () => (await callStatus(call.id)) === 'connected');
    await agent.post(`/api/calls/${call.id}/actions/hangup`).send({});
    await waitFor(async () => (await callStatus(call.id)) === 'completed');
    await clearAgent(agent.user.id);

    const before = await m.Notification.count({ where: { user_id: agent.user.id, type: 'missed_call' } });
    const inc2 = await agent.post('/api/calls/mock/incoming').send({});
    const c2 = await waitFor(() => m.CallLog.findOne({ where: { provider_call_id: inc2.body.data.providerCallId } }));
    await waitFor(async () => (await callStatus(c2.id)) === 'unanswered'); // auto-missed by the mock provider
    await waitFor(async () => (await m.Notification.count({ where: { user_id: agent.user.id, type: 'missed_call' } })) > before);
    await clearAgent(agent.user.id);
  });

  it('ignores duplicate and out-of-order provider events', async () => {
    const c = await m.CallLog.create({ call_uuid: require('crypto').randomUUID(), provider: 'mock', provider_call_id: 'dup-test-1', direction: 'outbound', status: 'initiating', user_id: null, started_at: new Date() });
    const e = { providerCallId: 'dup-test-1', status: 'connected', source: 'mock', providerEventId: 'evt-1', provider: 'mock' };
    const r1 = await callService.applyProviderEvent(e);
    const r2 = await callService.applyProviderEvent(e);
    expect(r1.changed).toBe(true);
    expect(r2.changed).toBeFalsy();
    await callService.applyProviderEvent({ ...e, status: 'ringing', providerEventId: 'evt-0' }); // late event must not regress state
    expect(await callStatus(c.id)).toBe('connected');
    expect(await m.CallEvent.count({ where: { call_id: c.id, event_type: 'state_change' } })).toBe(1);
    expect(await m.CallEvent.count({ where: { call_id: c.id, event_type: 'ignored_transition' } })).toBe(1);
  });

  it('other agents cannot control or see someone else\'s call', async () => {
    const other = await login('agent1@demo.local');
    const someCall = await m.CallLog.findOne({ where: { user_id: agent.user.id } });
    expect((await other.post(`/api/calls/${someCall.id}/actions/hangup`).send({})).status).toBe(403);
    expect((await other.get(`/api/calls/${someCall.id}`)).status).toBe(403);
    const list = await other.get('/api/calls?pageSize=200');
    expect(list.body.data.every((c) => c.user_id === other.user.id)).toBe(true);
  });
});
