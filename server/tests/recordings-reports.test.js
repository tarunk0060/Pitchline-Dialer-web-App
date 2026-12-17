const { QueryTypes } = require('sequelize');
const { login } = require('./helpers');
const m = require('../src/models');
const { dateRange, sqlDates } = require('../src/utils');
const followUpService = require('../src/services/followUpService');
const { emi } = require('../src/controllers/consultations');

describe('recording access permissions', () => {
  let agent; let other; let leader; let admin;
  beforeAll(async () => {
    agent = await login('agent1@demo.local'); other = await login('agent4@demo.local');
    leader = await login('leader1@demo.local'); admin = await login('admin@demo.local');
  });

  it('agents see only their own recordings and never provider URLs', async () => {
    const r = await agent.get('/api/recordings?pageSize=100');
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((x) => x.user_id === agent.user.id)).toBe(true);
    expect(r.body.data.every((x) => !('provider_download_path' in x))).toBe(true);
    expect(r.body.data[0].can_download).toBe(false);
  });

  it('streams audio only to authorised users; downloads limited by role policy; playback audited', async () => {
    const mine = await m.CallRecording.findOne({ where: { user_id: agent.user.id } });
    const notMine = await m.CallRecording.findOne({ where: { user_id: other.user.id } });
    const audio = await agent.get(`/api/recordings/${mine.id}/audio`).buffer(true);
    expect(audio.status).toBe(200);
    expect(audio.headers['content-type']).toBe('audio/wav');
    expect(audio.headers['cache-control']).toMatch(/no-store/);
    expect((await agent.get(`/api/recordings/${notMine.id}/audio`)).status).toBe(404);
    expect((await agent.get(`/api/recordings/${mine.id}/audio?download=true`)).status).toBe(403);
    expect((await admin.get(`/api/recordings/${notMine.id}/audio?download=true`)).status).toBe(200);
    expect(await m.AuditLog.count({ where: { action: 'recording.played', entity_id: String(mine.id) } })).toBeGreaterThan(0);
    expect(await m.AuditLog.count({ where: { action: 'recording.downloaded', entity_id: String(notMine.id) } })).toBe(1);
  });

  it('team leaders review team recordings but not other teams', async () => {
    const teamRec = await m.CallRecording.findOne({ where: { user_id: agent.user.id } });
    const otherTeam = await m.CallRecording.findOne({ where: { user_id: other.user.id } });
    const r = await leader.post(`/api/recordings/${teamRec.id}/reviews`).send({ rating: 4, notes: 'Good opening', criteria: { greeting: 4 } });
    expect(r.status).toBe(201);
    expect((await leader.post(`/api/recordings/${otherTeam.id}/reviews`).send({ rating: 2 })).status).toBe(404);
    expect((await agent.post(`/api/recordings/${teamRec.id}/reviews`).send({ rating: 5 })).status).toBe(403);
  });
});

describe('reports and dashboards are calculated from database records', () => {
  let admin; let agent;
  beforeAll(async () => { admin = await login('superadmin@demo.local'); agent = await login('agent2@demo.local'); });

  it('admin dashboard connection rate = connected outbound / outbound attempts', async () => {
    const r = await admin.get('/api/reports/dashboard/admin');
    expect(r.status).toBe(200);
    const { start, end } = dateRange({}, 7);
    const [row] = await m.sequelize.query("SELECT SUM(direction='outbound') ob, SUM(direction='outbound' AND answered_at IS NOT NULL) obc, COUNT(*) total FROM call_logs WHERE started_at BETWEEN :start AND :end", { replacements: sqlDates({ start, end }), type: QueryTypes.SELECT });
    expect(r.body.data.stats.period.totalCalls).toBe(Number(row.total));
    expect(r.body.data.stats.period.connectionRate).toBe(Math.round((Number(row.obc) / Number(row.ob)) * 1000) / 10);
    expect(r.body.data.charts.callsByDay.length).toBeGreaterThan(0);
    expect(r.body.data.charts.hourly).toHaveLength(24);
    expect(r.body.data.definitions.connectionRate).toMatch(/outbound/);
  });

  it('agent dashboard counts only the agent\'s own records', async () => {
    const r = await agent.get('/api/reports/dashboard/agent');
    expect(r.status).toBe(200);
    const assigned = await m.Lead.count({ where: { assigned_user_id: agent.user.id, is_archived: false } });
    expect(r.body.data.stats.assignedLeads).toBe(assigned);
    expect(r.body.data.weekly).toHaveLength(7);
    expect((await agent.get('/api/reports/dashboard/admin')).status).toBe(403);
  });

  it('runs all 12 reports with paging, search, sorting and exports', async () => {
    const list = await admin.get('/api/reports');
    expect(list.body.data).toHaveLength(12);
    for (const { key } of list.body.data) {
      const r = await admin.get(`/api/reports/${key}?from=2020-01-01&pageSize=5&sort=${key === 'call-detail' ? 'talk_seconds' : ''}&order=desc`);
      expect(r.status, key).toBe(200);
      expect(r.body.data.columns.length).toBeGreaterThan(0);
      expect(Object.keys(r.body.data.definitions).length).toBeGreaterThan(0);
    }
    const sorted = await admin.get('/api/reports/call-detail?from=2020-01-01&pageSize=20&sort=talk_seconds&order=desc');
    const talks = sorted.body.data.rows.map((x) => x.talk_seconds);
    expect([...talks].sort((a, b) => b - a)).toEqual(talks);
    const csv = await admin.get('/api/reports/employee-performance?format=csv');
    expect(csv.headers['content-type']).toMatch(/csv/);
    const xlsx = await admin.get('/api/reports/disposition?format=xlsx').buffer(true);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    expect((await agent.get('/api/reports/call-detail?format=csv')).status).toBe(403);
    const own = await agent.get('/api/reports/call-detail?from=2020-01-01&pageSize=500');
    const name = `${agent.user.first_name} ${agent.user.last_name}`;
    expect(own.body.data.rows.every((x) => x.agent === name)).toBe(true);
    const other = await m.User.findOne({ where: { email: 'agent5@demo.local' } });
    expect((await agent.get(`/api/reports/call-detail?userId=${other.id}`)).status).toBe(403);
  });
});

describe('follow-ups and reminders', () => {
  it('creates follow-ups, sends reminders and overdue alerts once', async () => {
    const agent = await login('agent1@demo.local');
    const lead = await m.Lead.findOne({ where: { assigned_user_id: agent.user.id } });
    const soon = await agent.post('/api/follow-ups').send({ lead_id: lead.id, title: 'Call back re: loan', due_at: new Date(Date.now() + 5 * 60000).toISOString(), priority: 'high' });
    expect(soon.status).toBe(201);
    const late = await agent.post('/api/follow-ups').send({ lead_id: lead.id, title: 'Overdue task', due_at: new Date(Date.now() - 3600000).toISOString() });
    await m.FollowUp.update({ reminder_sent_at: new Date() }, { where: { id: late.body.data.id } });
    const r1 = await followUpService.processReminders();
    expect(r1.reminders).toBeGreaterThanOrEqual(1);
    expect(r1.overdue).toBeGreaterThanOrEqual(1);
    const r2 = await followUpService.processReminders();
    expect(r2.reminders).toBe(0);
    expect(r2.overdue).toBe(0);
    expect(await m.Notification.count({ where: { user_id: agent.user.id, type: 'callback_reminder' } })).toBeGreaterThan(0);
    const team = await m.Team.findByPk((await m.User.findByPk(agent.user.id)).team_id);
    expect(await m.Notification.count({ where: { user_id: team.leader_user_id, type: 'callback_overdue' } })).toBeGreaterThan(0);
    const counts = await agent.get('/api/follow-ups/counts');
    expect(counts.body.data.overdue).toBeGreaterThan(0);
    const done = await agent.put(`/api/follow-ups/${late.body.data.id}`).send({ status: 'completed' });
    expect(done.body.data.status).toBe('completed');
    const other = await login('agent4@demo.local');
    expect((await other.put(`/api/follow-ups/${soon.body.data.id}`).send({ status: 'cancelled' })).status).toBe(403);
  });
});

describe('consultation module', () => {
  it('EMI calculator matches the standard formula', () => {
    const r = emi({ principal: 1000000, annualRate: 12, months: 60 });
    expect(r.emi).toBeCloseTo(22244.45, 1);
    expect(emi({ principal: 12000, annualRate: 0, months: 12 }).emi).toBe(1000);
    expect(r.assumptions).toMatch(/Indicative/);
  });

  it('funding schemes require an official https source; nothing is pre-seeded', async () => {
    const sa = await login('superadmin@demo.local');
    expect((await sa.get('/api/schemes')).body.data).toHaveLength(0);
    expect((await sa.post('/api/schemes').send({ name: 'Test scheme', official_source_url: 'http://example.com' })).status).toBe(400);
    expect((await sa.post('/api/schemes').send({ name: 'Test scheme', official_source_url: 'https://example.gov.in/scheme', last_verified_at: '2026-12-01' })).status).toBe(201);
    const agent = await login('agent1@demo.local');
    expect((await agent.post('/api/schemes').send({ name: 'x', official_source_url: 'https://a.b' })).status).toBe(403);
  });
});
