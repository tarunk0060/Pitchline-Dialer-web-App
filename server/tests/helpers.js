const request = require('supertest');
const { createApp } = require('../src/app');

const app = createApp();
const PASSWORD = 'Demo@12345';

async function login(email, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body.data.accessToken;
  const cookie = res.headers['set-cookie'];
  const as = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);
  return { token, cookie, user: res.body.data.user, get: (u) => as('get', u), post: (u) => as('post', u), put: (u) => as('put', u), del: (u) => as('delete', u) };
}

async function waitFor(fn, { timeout = 5000, interval = 25 } = {}) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error('waitFor timed out');
}

module.exports = { app, request, login, waitFor, PASSWORD };
