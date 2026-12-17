const { login, waitFor } = require('./helpers');
const m = require('../src/models');

async function freeAgent(id) {
  await m.CallLog.update({ status: 'completed', disposition_status: 'not_required', ended_at: new Date() }, { where: { user_id: id, status: ['initiating', 'ringing', 'connected', 'on_hold', 'ending'] } });
  await m.CallLog.update({ disposition_status: 'not_required' }, { where: { user_id: id, disposition_status: 'pending' } });
  await m.CampaignSession.update({ status: 'stopped', ended_at: new Date() }, { where: { user_id: id, status: ['active', 'paused'] } });
}

describe('campaigns, queues and power/preview dialing', () => {
  let admin; let a1; let a2; let campaign; let leads;
  beforeAll(async () => {
    admin = await login('admin@demo.local');
    a1 = await login('agent1@demo.local');
    a2 = await login('agent2@demo.local');
    await freeAgent(a1.user.id); await freeAgent(a2.user.id);
    const res = await admin.post('/api/campaigns').send({
      name: 'Test Queue Campaign', status: 'active', calling_hours_start: '00:00', calling_hours_end: '23:59', calling_days: [1, 2, 3, 4, 5, 6, 7],
      max_attempts: 2, retry_interval_minutes: 60, dialing_mode: 'power', agent_ids: [a1.user.id, a2.user.id],
    });
    expect(res.status).toBe(201);
    campaign = res.body.data;
    expect(campaign.auto_dial_enabled).toBe(false); // disabled by default
    const created = [];
    for (let i = 0; i < 3; i += 1) {
      const l = await admin.post('/api/leads').send({ customer_name: `Queue Lead ${i}`, phone: `+9197000000${10 + i}` });
      created.push(l.body.data.id);
    }
    leads = created;
    const add = await admin.post(`/api/campaigns/${campaign.id}/leads`).send({ lead_ids: leads });
    expect(add.body.data.added).toBe(3);
    await m.CallLog.destroy({ where: { customer_number: ['+919700000010', '+919700000011', '+919700000012'] } });
  });

  it('only campaign agents can start sessions; leads are reserved exclusively', async () => {
    const outsider = await login('agent4@demo.local');
    expect((await outsider.post(`/api/campaigns/${campaign.id}/sessions`).send({})).status).toBe(403);
    const s1 = await a1.post(`/api/campaigns/${campaign.id}/sessions`).send({ mode: 'preview' });
    const s2 = await a2.post(`/api/campaigns/${campaign.id}/sessions`).send({ mode: 'preview' });
    expect(s1.status).toBe(201); expect(s2.status).toBe(201);
    const [n1, n2] = await Promise.all([a1.post(`/api/campaigns/sessions/${s1.body.data.id}/next`), a2.post(`/api/campaigns/sessions/${s2.body.data.id}/next`)]);
    expect(n1.status).toBe(200); expect(n2.status).toBe(200);
    expect(n1.body.data.campaignLead.id).not.toBe(n2.body.data.campaignLead.id);
    expect(n1.body.data.autoDial.enabled).toBe(false);
    // Asking again returns the same reserved lead (no double reservation)
    const again = await a1.post(`/api/campaigns/sessions/${s1.body.data.id}/next`);
    expect(again.body.data.campaignLead.id).toBe(n1.body.data.campaignLead.id);
    // Another agent cannot dial a lead reserved by someone else
    const steal = await a2.post('/api/calls/dial').send({ campaignLeadId: n1.body.data.campaignLead.id });
    expect(steal.status).toBe(409);
    await a2.post(`/api/campaigns/sessions/${s2.body.data.id}/stop`);
    expect((await m.CampaignLead.findByPk(n2.body.data.campaignLead.id)).locked_by_user_id).toBeNull();
  });

  it('dials the reserved lead, requires a disposition before the next lead, then schedules a retry', async () => {
    const cur = await a1.get('/api/campaigns/sessions/current');
    const sessionId = cur.body.data.session.id;
    const clId = cur.body.data.campaignLead.id;
    const dial = await a1.post('/api/calls/dial').send({ campaignLeadId: clId });
    expect(dial.status).toBe(201);
    expect(dial.body.data.campaign_id).toBe(campaign.id);
    await waitFor(async () => (await m.CallLog.findByPk(dial.body.data.id)).status === 'connected');
    await a1.post(`/api/calls/${dial.body.data.id}/actions/hangup`).send({});
    await waitFor(async () => (await m.CallLog.findByPk(dial.body.data.id)).status === 'completed');
    const blocked = await a1.post(`/api/campaigns/sessions/${sessionId}/next`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('DISPOSITION_REQUIRED');
    const noAnswer = await m.DispositionType.findOne({ where: { name: 'No Answer' } });
    expect((await a1.post(`/api/calls/${dial.body.data.id}/disposition`).send({ disposition_type_id: noAnswer.id })).status).toBe(201);
    const cl = await m.CampaignLead.findByPk(clId);
    expect(cl.status).toBe('pending');
    expect(cl.attempts).toBe(1);
    expect(cl.next_attempt_at.getTime()).toBeGreaterThan(Date.now() + 50 * 60000);
    expect(cl.locked_by_user_id).toBeNull();
    // Retry interval is enforced
    const early = await a1.post('/api/calls/dial').send({ campaignLeadId: clId });
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('RETRY_INTERVAL');
    const next = await a1.post(`/api/campaigns/sessions/${sessionId}/next`);
    expect(next.status).toBe(200);
    expect(next.body.data.campaignLead.id).not.toBe(clId);
    expect((await m.CampaignSession.findByPk(sessionId)).calls_completed).toBe(1);
  });

  it('skips leads, enforces retry limits and stops sessions', async () => {
    const cur = await a1.get('/api/campaigns/sessions/current');
    const sessionId = cur.body.data.session.id;
    const skipped = cur.body.data.campaignLead.id;
    const r = await a1.post(`/api/campaigns/sessions/${sessionId}/next?skip=true`);
    expect(r.status).toBe(200);
    expect((await m.CampaignLead.findByPk(skipped)).locked_by_user_id).toBeNull();
    const cl = await m.CampaignLead.findByPk(skipped);
    await cl.update({ attempts: 2, next_attempt_at: null });
    const limit = await a1.post('/api/calls/dial').send({ campaignLeadId: skipped });
    expect(limit.status).toBe(422);
    expect(limit.body.error.code).toBe('RETRY_LIMIT');
    await a1.post(`/api/campaigns/sessions/${sessionId}/pause`);
    expect((await a1.post(`/api/campaigns/sessions/${sessionId}/next`)).status).toBe(409);
    await a1.post(`/api/campaigns/sessions/${sessionId}/resume`);
    expect((await a1.post(`/api/campaigns/sessions/${sessionId}/stop`)).status).toBe(200);
    expect((await m.CampaignSession.findByPk(sessionId)).status).toBe('stopped');
  });

  it('blocks campaign calls outside permitted hours and when the campaign is paused', async () => {
    await admin.put(`/api/campaigns/${campaign.id}`).send({ calling_days: [] , calling_hours_start: '00:00', calling_hours_end: '00:01' });
    const cl = await m.CampaignLead.findOne({ where: { campaign_id: campaign.id, status: 'pending', attempts: 0 } });
    if (cl) await cl.update({ locked_by_user_id: null });
    const r = await a2.post('/api/calls/dial').send({ campaignLeadId: cl.id });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('OUTSIDE_CALLING_HOURS');
    await admin.put(`/api/campaigns/${campaign.id}`).send({ status: 'paused', calling_hours_end: '23:59' });
    const p = await a2.post('/api/calls/dial').send({ campaignLeadId: cl.id });
    expect(p.body.error.code).toBe('CAMPAIGN_INACTIVE');
    const report = await admin.get('/api/reports/campaign?pageSize=100');
    expect(report.body.data.rows.find((x) => x.name === 'Test Queue Campaign')).toBeTruthy();
  });
});
