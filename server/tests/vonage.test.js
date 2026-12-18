/**
 * Vonage integration unit tests with a stubbed global fetch. These verify request construction, token handling,
 * retry rules and response mapping against the DOCUMENTED API shapes. They do not prove live connectivity.
 */
const crypto = require('crypto');
const config = require('../src/config');
const auth = require('../src/integrations/vonage/auth');
const { request } = require('../src/integrations/vonage/httpClient');
const telephony = require('../src/integrations/vonage/telephony');
const callSync = require('../src/integrations/vonage/callSync');
const reports = require('../src/integrations/vonage/reports');
const vis = require('../src/integrations/vonage/integrationSuite');
const india = require('../src/integrations/vonage/callRecordingIndia');
const capabilities = require('../src/integrations/vonage/capabilities');
const { verifySignature } = require('../src/integrations/vonage/webhooks');
const { login } = require('./helpers');
const m = require('../src/models');

const realFetch = global.fetch;
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('Vonage integration layer (stubbed HTTP)', () => {
  let calls;
  beforeEach(async () => {
    calls = [];
    Object.assign(config.vonage, {
      clientId: 'ck', clientSecret: 'cs', username: 'integration.user', password: 'pw', accountId: '12345',
      apiBaseUrl: 'https://api.vonage.com', tokenUrl: 'https://api.vonage.com/token',
      apiEndpoints: {
        callRecording: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording/v1',
        callRecordingIndia: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording_india/v1',
        provisioning: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/provisioning/v1',
        reports: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/reports/v1',
        telephony: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/telephony/v3',
        vis: 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/vis/v1',
      },
    });
    auth._reset();
    await m.IntegrationToken.destroy({ where: {} });
  });
  afterEach(() => { global.fetch = realFetch; });
  afterAll(() => { Object.assign(config.vonage, { clientId: '', clientSecret: '', username: '', password: '', accountId: '' }); auth._reset(); });

  function stub(handler) {
    global.fetch = async (url, opts = {}) => { calls.push({ url: String(url), opts }); return handler(String(url), opts, calls.length); };
  }

  it('uses the documented password grant (username@vbc.prod) then reuses and persists the token encrypted', async () => {
    stub((url) => (url.endsWith('/token') ? json(200, { access_token: 'AT1', refresh_token: 'RT1', expires_in: 86400, token_type: 'Bearer' }) : json(200, { _embedded: { calls: [] } })));
    await telephony.listActiveCalls();
    await telephony.listActiveCalls();
    const tokenCalls = calls.filter((c) => c.url.endsWith('/token'));
    expect(tokenCalls).toHaveLength(1);
    const form = new URLSearchParams(tokenCalls[0].opts.body);
    expect(form.get('grant_type')).toBe('password');
    expect(form.get('scope')).toBe('openid');
    expect(form.get('username')).toBe('integration.user@vbc.prod');
    expect(calls[1].url).toBe('https://api.auth.prod.vonagenetworks.net/t/vbc.prod/telephony/v3/cc/accounts/12345/calls?page_size=100&order=desc');
    expect(calls[1].opts.headers.Authorization).toBe('Bearer AT1');
    const row = await m.IntegrationToken.findOne({ where: { provider: 'vonage' } });
    expect(row.access_token_enc).not.toContain('AT1');
  });

  it('appends the VBC tenant realm when the configured username contains an email domain', async () => {
    config.vonage.username = 'agent@gmail.com';
    stub((url) => (url.endsWith('/token') ? json(200, { access_token: 'AT1', refresh_token: 'RT1', expires_in: 86400 }) : json(200, { _embedded: { calls: [] } })));
    await telephony.listActiveCalls();
    const tokenCall = calls.find((c) => c.url.endsWith('/token'));
    expect(new URLSearchParams(tokenCall.opts.body).get('username')).toBe('agent@gmail.com@vbc.prod');
  });

  it('refreshes with the single-use refresh token when the access token expires', async () => {
    let n = 0;
    stub((url, opts) => {
      if (url.endsWith('/token')) { n += 1; return json(200, { access_token: `AT${n}`, refresh_token: `RT${n}`, expires_in: n === 1 ? 1 : 86400 }); }
      return json(200, {});
    });
    await telephony.getCall('abc');
    await telephony.getCall('abc');
    const forms = calls.filter((c) => c.url.endsWith('/token')).map((c) => new URLSearchParams(c.opts.body));
    expect(forms[1].get('grant_type')).toBe('refresh_token');
    expect(forms[1].get('refresh_token')).toBe('RT1');
  });

  it('never retries creating a call and flags uncertain outcomes; retries safe GETs on 503', async () => {
    stub((url, opts) => {
      if (url.endsWith('/token')) return json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 86400 });
      if (opts.method === 'POST') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return calls.filter((c) => !c.url.endsWith('/token')).length < 2 ? json(503, {}) : json(200, { ok: true });
    });
    await expect(telephony.createClickToDialCall({ fromExtension: '101', toNumber: '+919800000000' })).rejects.toMatchObject({ code: 'timeout', uncertain: true });
    const posts = calls.filter((c) => c.opts.method === 'POST' && !c.url.endsWith('/token'));
    expect(posts).toHaveLength(1);
    const body = JSON.parse(posts[0].opts.body);
    expect(body).toEqual({ from: { destination: '101', type: 'extension' }, to: { destination: '+919800000000', type: 'pstn' }, type: 'click2dial' });
    const r = await telephony.getCall('x');
    expect(r).toEqual({ ok: true });
  });

  it('re-authenticates once on 401 and maps 403 to a sanitised missing-permission error', async () => {
    let apiHits = 0;
    stub((url) => {
      if (url.endsWith('/token')) return json(200, { access_token: `AT${calls.length}`, refresh_token: 'RT', expires_in: 86400 });
      apiHits += 1;
      return apiHits === 1 ? json(401, {}) : json(403, { secret: 'x' });
    });
    await expect(reports.listCallLogs({})).rejects.toMatchObject({ code: 'missing_permission', status: 403 });
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(2);
  });

  it('refuses to send the bearer token to untrusted hosts (e.g. a forged download_url)', async () => {
    stub(() => json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 86400 }));
    await expect(request({ api: 'call_recording', path: 'https://evil.example.com/rec.mp3' })).rejects.toMatchObject({ code: 'untrusted_url' });
  });

  it('builds documented Reports and India recording requests and maps responses', async () => {
    stub((url) => (url.endsWith('/token') ? json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 86400 }) : json(200, { _embedded: { call_logs: [] } })));
    await reports.listCallLogs({ start: new Date('2026-12-01T00:00:00Z'), end: new Date('2026-12-02T00:00:00Z'), direction: 'Inbound' });
    const u = new URL(calls[1].url);
    expect(u.pathname).toBe('/t/vbc.prod/reports/v1/accounts/12345/call-logs');
    expect(u.searchParams.get('start:gte')).toBe('2026-12-01 00:00:00');
    await india.downloadAudio({ recordingId: 193228 });
    expect(calls[2].url).toBe('https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording_india/v1/api/audio/recording/193228');
    const log = reports.normalizeCallLog({ id: 9, start: '2026-12-01T10:00:00Z', end: '2026-12-01T10:02:00Z', length: 120, direction: 'Outbound', from: '101', to: '+919800000001', result: 'Answered', recorded: true, source_extension: 101 });
    expect(log).toMatchObject({ reportId: '9', status: 'completed', direction: 'outbound', extension: '101', lengthSeconds: 120, recorded: true });
    expect(reports.mapResult({ result: 'Missed', length: 0 })).toBe('unanswered');
    expect(reports.mapResult({ result: 'Busy' })).toBe('busy');
  });

  it('maps Telephony v3 statuses and VIS states', () => {
    const c = telephony.normalizeCall({ id: 'c1', direction: 'outbound', legs: [{ id: 'l1', status: 'on-call', state: 'held', from: { type: 'extension', destination: '101' } }, { id: 'l2', status: 'on-call', to: { type: 'pstn', destination: '+9198' } }] });
    expect(c.status).toBe('on_hold');
    expect(c.legs[0].extension).toBe('101');
    const flat = telephony.normalizeCall({ call_id: 'c3', direction: 'outbound', status: 'on-call', legs: [{ leg_id: 'l3', status: 'on-call', from: '405', to: '+919699999620' }] });
    expect(flat.legs[0]).toMatchObject({ id: 'l3', from: '405', to: '+919699999620' });
    expect(callSync.extensionForLeg(flat.legs[0], new Map([['405', 1]]))).toBe('405');
    expect(telephony.normalizeCall({ id: 'c2', status: 'ringing' }).status).toBe('ringing');
    expect(vis.mapState({ state: 'DETACHED', answerTime: 1 })).toBe('completed');
    expect(vis.mapState({ state: 'DETACHED' })).toBe('unanswered');
    expect(vis.mapState({ state: 'MISSED' })).toBe('unanswered');
    expect(vis.mapState({ state: 'REJECTED', direction: 'OUTBOUND' })).toBe('busy');
  });

  it('verifies VIS webhook HMAC-SHA256 signatures', () => {
    config.vonage.visWebhookSigningKey = 'k3y';
    const body = Buffer.from('{"id":"1","state":"RINGING"}');
    const sig = crypto.createHmac('sha256', 'k3y').update(body).digest('hex');
    expect(verifySignature(body, { 'x-anything': sig }).valid).toBe(true);
    expect(verifySignature(body, { 'x-anything': 'bad' }).valid).toBe(false);
    config.vonage.visWebhookSigningKey = '';
  });

  it('live-mode capabilities only enable documented controls', () => {
    const live = capabilities.resolve('live');
    expect(live.enabled).toMatchObject({ outbound: true, hangup: true, reject: true, accept: false, hold: false, mute: false, dtmf: false, transfer: false, listen: false, whisper: false, barge: false });
    expect(live.reasons.mute).toMatch(/Vonage device/);
  });

  it('live provider throws NOT_SUPPORTED for undocumented controls instead of simulating', async () => {
    const provider = require('../src/integrations/telephony/vonageProvider');
    await expect(provider.mute({})).rejects.toMatchObject({ status: 501, code: 'NOT_SUPPORTED' });
    await expect(provider.placeCall({ extension: null, number: '+91' })).rejects.toMatchObject({ code: 'NO_EXTENSION' });
  });
});

describe('VIS webhook endpoint', () => {
  it('requires the path secret, stores events idempotently and acknowledges duplicates', async () => {
    const { app, request: req } = require('./helpers');
    config.vonage.webhookPathSecret = 's3cret-path';
    const payload = { id: 'vis-call-1', state: 'RINGING', direction: 'INBOUND', phoneNumber: '+919811111199', startTime: Date.now() };
    expect((await req(app).post('/api/webhooks/vonage/vis/wrong').send(payload)).status).toBe(404);
    const a = await req(app).post('/api/webhooks/vonage/vis/s3cret-path').send(payload);
    const b = await req(app).post('/api/webhooks/vonage/vis/s3cret-path').send(payload);
    expect(a.status).toBe(200); expect(b.body.result).toBe('duplicate');
    expect(await m.WebhookEvent.count({ where: { provider: 'vonage_vis' } })).toBe(1);
    expect(await m.CallLog.count({ where: { provider: 'vonage', provider_call_id: 'vis-call-1', direction: 'inbound' } })).toBe(1);
    config.vonage.webhookPathSecret = '';
  });

  it('API connection test reports missing credentials without calling Vonage in mock mode', async () => {
    const sa = await login('superadmin@demo.local');
    const r = await sa.post('/api/settings/vonage/test');
    expect(r.status).toBe(200);
    expect(r.body.data.configured).toBe(false);
    expect(r.body.data.missing).toContain('VONAGE_CLIENT_ID');
    const admin = await login('admin@demo.local');
    expect((await admin.post('/api/settings/vonage/test')).status).toBe(403);
  });
});
