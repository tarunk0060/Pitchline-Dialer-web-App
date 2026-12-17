const fs = require('fs');
const os = require('os');
const path = require('path');
const { login } = require('./helpers');
const m = require('../src/models');

describe('leads, RBAC and data scoping', () => {
  let admin; let agent; let leader;
  beforeAll(async () => {
    admin = await login('admin@demo.local');
    agent = await login('agent1@demo.local');
    leader = await login('leader1@demo.local');
  });

  it('agents only see their own leads, with masked phone numbers', async () => {
    const r = await agent.get('/api/leads?pageSize=200');
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((l) => l.assigned_user_id === agent.user.id)).toBe(true);
    expect(r.body.data[0].phone).toMatch(/XXXX/);
    const other = await m.Lead.findOne({ where: { assigned_user_id: { [m.Op.ne]: agent.user.id, [m.Op.not]: null } } });
    expect((await agent.get(`/api/leads/${other.id}`)).status).toBe(403);
  });

  it('team leaders see only their team; admins see everything unmasked', async () => {
    const team = (await m.User.findAll({ where: { team_id: leader.user.team.id } })).map((u) => u.id);
    const r = await leader.get('/api/leads?pageSize=200');
    expect(r.body.data.every((l) => l.assigned_user_id === null || team.includes(l.assigned_user_id))).toBe(true);
    const all = await admin.get('/api/leads?pageSize=1');
    expect(all.body.meta.total).toBeGreaterThanOrEqual(r.body.meta.total);
    expect(all.body.data[0].phone).not.toMatch(/XXXX/);
  });

  it('enforces permissions server-side', async () => {
    expect((await agent.get('/api/settings/audit-logs')).status).toBe(403);
    expect((await agent.post('/api/leads/assign').send({ lead_ids: [1], user_ids: [1] })).status).toBe(403);
    expect((await agent.get('/api/leads/export')).status).toBe(403);
    expect((await agent.get('/api/monitoring/agents')).status).toBe(403);
    expect((await admin.put('/api/settings/group/security').send({ mask_phone_numbers: false })).status).toBe(403); // admin lacks settings.security
    expect((await admin.get('/api/settings/audit-logs')).status).toBe(403);
    const sa = await login('superadmin@demo.local');
    expect((await sa.get('/api/settings/audit-logs')).status).toBe(200);
  });

  it('creates leads with validation and duplicate phone detection', async () => {
    const bad = await agent.post('/api/leads').send({ customer_name: 'Bad Phone', phone: '12345' });
    expect(bad.status).toBe(400);
    const ok = await agent.post('/api/leads').send({ customer_name: 'Test Customer', phone: '98765 43210', business_name: 'Test Traders', interested_services: ['MSME Loan'] });
    expect(ok.status).toBe(201);
    expect(ok.body.data.phone).toBe('+919876543210');
    expect(ok.body.data.lead_code).toMatch(/^LD-\d{6}$/);
    expect(ok.body.data.assigned_user_id).toBe(agent.user.id);
    const dup = await admin.post('/api/leads').send({ customer_name: 'Dup', phone: '+91-9876543210' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.duplicateLeadId).toBe(ok.body.data.id);
  });

  it('tracks stage changes with the responsible employee and builds a timeline', async () => {
    const lead = await m.Lead.findOne({ where: { assigned_user_id: agent.user.id } });
    const stage = await m.LeadStage.findOne({ where: { key: 'qualified' } });
    const r = await agent.put(`/api/leads/${lead.id}/stage`).send({ stage_id: stage.id, reason: 'Meets criteria' });
    expect(r.status).toBe(200);
    const h = await m.LeadStatusHistory.findOne({ where: { lead_id: lead.id, to_stage_id: stage.id }, order: [['id', 'DESC']] });
    expect(h.changed_by).toBe(agent.user.id);
    await agent.post(`/api/leads/${lead.id}/notes`).send({ body: 'Spoke to the owner' });
    const t = await agent.get(`/api/leads/${lead.id}/timeline`);
    expect(t.body.data.some((i) => i.type === 'status')).toBe(true);
    expect(t.body.data.some((i) => i.type === 'note' && i.body === 'Spoke to the owner')).toBe(true);
    const pipe = await agent.get('/api/leads/pipeline');
    expect(pipe.body.data.find((c) => c.stage.id === stage.id).total).toBeGreaterThan(0);
  });

  it('imports CSV with preview, mapping, duplicate and invalid detection, and round-robin assignment', async () => {
    const existing = await m.Lead.findOne();
    const csv = ['Name,Mobile,Company,City,Source', 'Import One,9123456780,One Co,Pune,Expo', 'Import Two,9123456781,Two Co,Pune,Expo',
      `Dup Existing,${existing.phone_normalized},X,Y,Z`, 'Bad Phone,12,Q,W,E', 'Import One Again,9123456780,Dup in file,Pune,Expo', 'Import Three,+91 91234 56782,Three Co,Delhi,Expo'].join('\n');
    const file = path.join(os.tmpdir(), `leads-${Date.now()}.csv`);
    fs.writeFileSync(file, csv);
    const prev = await admin.post('/api/leads/import/preview').attach('file', file);
    expect(prev.status).toBe(200);
    expect(prev.body.data.totalRows).toBe(6);
    expect(prev.body.data.suggestedMapping).toMatchObject({ 0: 'customer_name', 1: 'phone', 2: 'business_name', 3: 'city', 4: 'lead_source' });
    const agents = await m.User.findAll({ where: { email: ['agent1@demo.local', 'agent2@demo.local'] } });
    const commit = await admin.post('/api/leads/import/commit').send({ importId: prev.body.data.importId, mapping: prev.body.data.suggestedMapping, assignment: { method: 'round_robin', userIds: agents.map((a) => a.id) } });
    expect(commit.status).toBe(200);
    expect(commit.body.data).toMatchObject({ total: 6, created: 3, duplicates: 2, invalid: 1 });
    const imported = await m.Lead.findAll({ where: { customer_name: ['Import One', 'Import Two', 'Import Three'] } });
    expect(new Set(imported.map((l) => l.assigned_user_id)).size).toBe(2);
    const bad = path.join(os.tmpdir(), 'evil.exe');
    fs.writeFileSync(bad, 'MZ');
    expect((await admin.post('/api/leads/import/preview').attach('file', bad)).status).toBe(400);
  });

  it('previews Excel (.xlsx) imports with the same column mapping', async () => {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Leads');
    ws.addRow(['Customer Name', 'Mobile Number', 'Company']); ws.addRow(['Excel Person', '9123400001', 'Excel Co']);
    const file = path.join(os.tmpdir(), `leads-${Date.now()}.xlsx`);
    await wb.xlsx.writeFile(file);
    const prev = await admin.post('/api/leads/import/preview').attach('file', file);
    expect(prev.status).toBe(200);
    expect(prev.body.data.suggestedMapping).toMatchObject({ 0: 'customer_name', 1: 'phone', 2: 'business_name' });
    const commit = await admin.post('/api/leads/import/commit').send({ importId: prev.body.data.importId, mapping: prev.body.data.suggestedMapping });
    expect(commit.body.data.created).toBe(1);
  });

  it('distributes by workload and audits assignment; exports CSV for admins', async () => {
    const leads = await m.Lead.findAll({ where: { assigned_user_id: null }, limit: 4 });
    const agents = await m.User.findAll({ where: { email: ['agent3@demo.local', 'agent4@demo.local'] } });
    const r = await admin.post('/api/leads/assign').send({ lead_ids: leads.map((l) => l.id), user_ids: agents.map((a) => a.id), method: 'workload' });
    expect(r.status).toBe(200);
    expect(r.body.data.assigned).toBe(leads.length);
    expect(await m.LeadAssignment.count({ where: { lead_id: leads.map((l) => l.id), method: 'workload' } })).toBe(leads.length);
    expect(await m.Notification.count({ where: { user_id: agents.map((a) => a.id), type: 'lead_assigned' } })).toBeGreaterThan(0);
    const exp = await admin.get('/api/leads/export?format=csv');
    expect(exp.status).toBe(200);
    expect(exp.headers['content-type']).toMatch(/text\/csv/);
    expect(exp.text.split('\n')[0]).toContain('Lead ID');
    const leaderTry = await leader.post('/api/leads/assign').send({ lead_ids: [leads[0].id], user_ids: [agents[1].id], method: 'manual' });
    expect(leaderTry.status).toBe(403); // agent4 is not in leader1's team
  });

  it('archives leads and removes them from campaign queues', async () => {
    const cl = await m.CampaignLead.findOne({ where: { status: 'pending' } });
    const sa = await login('superadmin@demo.local');
    expect((await sa.put(`/api/leads/${cl.lead_id}/archive`).send({ archived: true })).status).toBe(200);
    expect((await m.CampaignLead.findByPk(cl.id)).status).toBe('removed');
    expect((await m.Lead.findByPk(cl.lead_id)).is_archived).toBe(true);
  });
});
