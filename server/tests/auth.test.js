const { app, request, login } = require('./helpers');
const m = require('../src/models');
const authService = require('../src/services/authService');

describe('authentication', () => {
  afterAll(async () => { await m.User.update({ status: 'active', failed_login_attempts: 0, locked_until: null }, { where: { email: ['agent6@demo.local', 'agent5@demo.local'] } }); });

  it('logs in, returns profile with permissions and sets an httpOnly refresh cookie', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@demo.local', password: 'Demo@12345' });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.role.key).toBe('admin');
    expect(res.body.data.user.permissions).toContain('employees.manage');
    expect(res.body.data.user).not.toHaveProperty('password_hash');
    const cookie = res.headers['set-cookie'].join(';');
    expect(cookie).toMatch(/bd_refresh=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('rejects wrong password with a generic message and tracks failed attempts', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'agent5@demo.local', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
    const u = await m.User.findOne({ where: { email: 'agent5@demo.local' } });
    expect(u.failed_login_attempts).toBe(1);
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@demo.local', password: 'x' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.message).toBe('Invalid email or password');
  });

  it('locks the account after repeated failures', async () => {
    for (let i = 0; i < 5; i += 1) await request(app).post('/api/auth/login').send({ email: 'agent6@demo.local', password: 'bad' });
    const res = await request(app).post('/api/auth/login').send({ email: 'agent6@demo.local', password: 'Demo@12345' });
    expect(res.status).toBe(423);
    expect(await m.AuditLog.count({ where: { action: 'auth.account_locked' } })).toBeGreaterThan(0);
  });

  it('refresh requires the CSRF header and rotates the refresh token; reuse ends the session', async () => {
    const s = await login('leader1@demo.local');
    const noHeader = await request(app).post('/api/auth/refresh').set('Cookie', s.cookie);
    expect(noHeader.status).toBe(403);
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', s.cookie).set('X-Requested-With', 'XMLHttpRequest');
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', s.cookie).set('X-Requested-With', 'XMLHttpRequest');
    expect(replay.status).toBe(401);
    const r2 = await request(app).post('/api/auth/refresh').set('Cookie', r1.headers['set-cookie']).set('X-Requested-With', 'XMLHttpRequest');
    expect(r2.status).toBe(401); // whole session revoked after token reuse
  });

  it('protects routes and logs out (agent goes offline)', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-token')).status).toBe(401);
    const u4 = await m.User.findOne({ where: { email: 'agent4@demo.local' } });
    await m.UserSession.update({ ended_at: new Date() }, { where: { user_id: u4.id, ended_at: null } }); // other test files may hold sessions
    const s = await login('agent4@demo.local');
    expect((await s.get('/api/auth/me')).body.data.email).toBe('agent4@demo.local');
    expect((await m.User.findByPk(s.user.id)).availability_status).toBe('available');
    expect((await s.post('/api/auth/logout')).status).toBe(200);
    expect((await m.User.findByPk(s.user.id)).availability_status).toBe('offline');
    const refresh = await request(app).post('/api/auth/refresh').set('Cookie', s.cookie).set('X-Requested-With', 'XMLHttpRequest');
    expect(refresh.status).toBe(401);
  });

  it('forgot/reset password workflow enforces policy and single use', async () => {
    const generic = await request(app).post('/api/auth/forgot-password').send({ email: 'unknown@demo.local' });
    expect(generic.status).toBe(200);
    const { token } = await authService.forgotPassword('agent3@demo.local');
    const weak = await request(app).post('/api/auth/reset-password').send({ token, password: 'password1' });
    expect(weak.status).toBe(400);
    const okRes = await request(app).post('/api/auth/reset-password').send({ token, password: 'NewPass123' });
    expect(okRes.status).toBe(200);
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'NewPass123' })).status).toBe(400);
    await login('agent3@demo.local', 'NewPass123');
    await request(app).post('/api/auth/login').send({ email: 'agent3@demo.local', password: 'NewPass123' });
    const { token: t2 } = await authService.forgotPassword('agent3@demo.local');
    await request(app).post('/api/auth/reset-password').send({ token: t2, password: 'Demo@12345' });
  });

  it('deactivated employees cannot sign in and existing tokens stop working', async () => {
    const admin = await login('admin@demo.local');
    const agent = await login('agent5@demo.local');
    const res = await admin.put(`/api/employees/${agent.user.id}`).send({ status: 'inactive' });
    expect(res.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'agent5@demo.local', password: 'Demo@12345' })).status).toBe(403);
    await admin.put(`/api/employees/${agent.user.id}`).send({ status: 'active' });
  });

  it('there is no public registration endpoint; only admins create employees', async () => {
    expect((await request(app).post('/api/auth/register').send({})).status).toBe(404);
    const agent = await login('agent1@demo.local');
    const roles = await m.Role.findAll();
    const agentRole = roles.find((r) => r.key === 'sales_agent');
    expect((await agent.post('/api/employees').send({ employee_id: 'X1', first_name: 'X', email: 'x@demo.local', role_id: agentRole.id })).status).toBe(403);
    const admin = await login('admin@demo.local');
    const created = await admin.post('/api/employees').send({ employee_id: 'EMP900', first_name: 'New', last_name: 'Hire', email: 'newhire@demo.local', role_id: agentRole.id });
    expect(created.status).toBe(201);
    expect(created.body.data.temporaryPassword).toBeTruthy();
    const sa = roles.find((r) => r.key === 'super_admin');
    expect((await admin.post('/api/employees').send({ employee_id: 'EMP901', first_name: 'Evil', email: 'evil@demo.local', role_id: sa.id })).status).toBe(403);
    const first = await login('newhire@demo.local', created.body.data.temporaryPassword);
    expect(first.user.must_change_password).toBe(true);
  });
});
