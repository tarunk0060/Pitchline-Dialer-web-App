const { app, request, login } = require('./helpers');
const m = require('../src/models');
const { toCsv } = require('../src/services/exportService');
const { normalizePhone, maskPhone, redact } = require('../src/utils');

describe('settings, compliance helpers and platform utilities', () => {
  it('settings groups are permission-gated and validated', async () => {
    const sa = await login('superadmin@demo.local');
    const admin = await login('admin@demo.local');
    const agent = await login('agent1@demo.local');
    expect((await agent.put('/api/settings/group/calling').send({ require_disposition: false })).status).toBe(403);
    expect((await admin.put('/api/settings/group/calling').send({ calling_hours_start: '25:00' })).status).toBe(400);
    const ok = await admin.put('/api/settings/group/calling').send({ recording_disclosure_text: 'Calls are recorded.', unknown_key: 'ignored' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.recording_disclosure_text).toBe('Calls are recorded.');
    expect(ok.body.data.unknown_key).toBeUndefined();
    expect((await sa.put('/api/settings/group/security').send({ max_failed_logins: 6 })).status).toBe(200);
    const all = await agent.get('/api/settings');
    expect(all.body.data.editable.calling).toBe(false);
    expect(JSON.stringify(all.body.data)).not.toMatch(/client_secret|VONAGE_PASSWORD/i);
  });

  it('DNC propagates to leads and campaign queues and can be removed with history', async () => {
    const admin = await login('superadmin@demo.local');
    const cl = await m.CampaignLead.findOne({ where: { status: 'pending' }, include: [{ model: m.Lead, as: 'lead' }] });
    const r = await admin.post('/api/settings/dnc').send({ phone: cl.lead.phone_normalized, reason: 'Customer opted out' });
    expect(r.status).toBe(201);
    expect((await m.Lead.findByPk(cl.lead_id)).contact_permission).toBe('revoked');
    expect((await m.CampaignLead.findByPk(cl.id)).status).toBe('do_not_call');
    expect((await admin.del(`/api/settings/dnc/${r.body.data.id}`)).status).toBe(200);
    expect(await m.ContactPermission.count({ where: { phone_normalized: cl.lead.phone_normalized } })).toBeGreaterThanOrEqual(2);
  });

  it('custom stages and dispositions can be created and deactivated', async () => {
    const admin = await login('admin@demo.local');
    const st = await admin.post('/api/settings/stages').send({ name: 'Site Visit', color: '#123456', sort_order: 95 });
    expect(st.status).toBe(201);
    expect(st.body.data.key).toBe('site_visit');
    const d = await admin.post('/api/settings/dispositions').send({ name: 'Site visit booked', category: 'connected_positive', maps_to_stage_id: st.body.data.id, requires_follow_up: true });
    expect(d.status).toBe(201);
    expect((await admin.put(`/api/settings/dispositions/${d.body.data.id}`).send({ is_active: false })).body.data.is_active).toBe(false);
    const agent = await login('agent1@demo.local');
    const list = await agent.get('/api/calls/dispositions');
    expect(list.body.data.find((x) => x.name === 'Site visit booked')).toBeUndefined();
  });

  it('role permissions can be edited by super admin only and take effect', async () => {
    const sa = await login('superadmin@demo.local');
    const admin = await login('admin@demo.local');
    const role = await m.Role.findOne({ where: { key: 'sales_agent' }, include: [{ model: m.Permission, as: 'permissions' }] });
    const keys = role.permissions.map((p) => p.key);
    expect((await admin.put(`/api/org/roles/${role.id}/permissions`).send({ permissions: keys })).status).toBe(403);
    expect((await sa.put(`/api/org/roles/${role.id}/permissions`).send({ permissions: [...keys, 'contacts.manage'] })).status).toBe(200);
    const agent = await login('agent2@demo.local');
    expect(agent.user.permissions).toContain('contacts.manage');
    await sa.put(`/api/org/roles/${role.id}/permissions`).send({ permissions: keys });
  });

  it('serves a complete OpenAPI document', async () => {
    const r = await request(app).get('/api/docs/openapi.json');
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.paths).length).toBeGreaterThan(100);
    expect(r.body.paths['/calls/dial'].post.description).toMatch(/calls.make/);
  });

  it('utilities: phone normalisation, masking, log redaction and formula-safe CSV', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('09876543210')).toBe('+919876543210');
    expect(normalizePhone('+1 415 555 2671')).toBe('+14155552671');
    expect(normalizePhone('12345')).toBeNull();
    expect(maskPhone('+919876543210')).toBe('+91987XXXX210');
    expect(redact({ password: 'x', nested: { access_token: 'y', ok: 1 }, h: 'Bearer abc.def' })).toEqual({ password: '[REDACTED]', nested: { access_token: '[REDACTED]', ok: 1 }, h: 'Bearer [REDACTED]' });
    const csv = toCsv([{ key: 'a', label: 'A' }], [{ a: '=HYPERLINK("x")' }, { a: '-5' }, { a: 'a,b' }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('\r\n-5');
    expect(csv).toContain('"a,b"');
  });

  it('health check and 404 handling', async () => {
    expect((await request(app).get('/api/health')).body.data.status).toBe('ok');
    const r = await request(app).get('/api/does-not-exist');
    expect(r.status).toBe(404);
    expect(r.body.success).toBe(false);
  });
});
