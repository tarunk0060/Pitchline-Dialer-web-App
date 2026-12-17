'use strict';
const crypto = require('crypto');
const { parsePhoneNumberFromString } = require('libphonenumber-js');
const { DateTime } = require('luxon');
const config = require('../config');

/* ------------------------------------------------------------------ errors & responses */
class ApiError extends Error {
  constructor(status, message, code = 'ERROR', details) {
    super(message);
    this.status = status; this.code = code; this.details = details; this.expose = true;
  }
  static badRequest(msg, details) { return new ApiError(400, msg, 'BAD_REQUEST', details); }
  static unauthorized(msg = 'Authentication required') { return new ApiError(401, msg, 'UNAUTHORIZED'); }
  static forbidden(msg = 'You do not have permission to perform this action') { return new ApiError(403, msg, 'FORBIDDEN'); }
  static notFound(msg = 'Resource not found') { return new ApiError(404, msg, 'NOT_FOUND'); }
  static conflict(msg, details) { return new ApiError(409, msg, 'CONFLICT', details); }
  static unavailable(msg, code = 'UNAVAILABLE') { return new ApiError(503, msg, code); }
}

/** Consistent envelope: { success, data, meta?, message? } */
const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
const created = (res, data) => ok(res, data, undefined, 201);

/** Wrap async route handlers so rejections reach the central error handler. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ pagination & sorting */
function paging(query, { defaultSize = 25, maxSize = 200 } = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, parseInt(query.pageSize || query.page_size, 10) || defaultSize));
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}
function pageMeta({ page, pageSize }, total) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
/** Whitelisted sort: ?sort=field&order=asc|desc */
function sorting(query, allowed, fallback = ['created_at', 'DESC']) {
  const field = allowed.includes(query.sort) ? query.sort : fallback[0];
  const dir = String(query.order || '').toLowerCase() === 'asc' ? 'ASC' : String(query.order || '').toLowerCase() === 'desc' ? 'DESC' : fallback[1];
  return [[field, dir]];
}

/* ------------------------------------------------------------------ phone numbers */
/** Normalise to E.164. Defaults to India. Returns null when invalid. */
function normalizePhone(raw, defaultCountry = 'IN') {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/[^\d+]/g, '');
  if (!s) return null;
  const p = parsePhoneNumberFromString(s.startsWith('00') ? `+${s.slice(2)}` : s, defaultCountry);
  if (!p || !p.isValid()) return null;
  return p.number; // E.164
}
function maskPhone(e164) {
  if (!e164) return e164;
  const s = String(e164);
  if (s.length <= 6) return '******';
  return `${s.slice(0, s.length - 7)}XXXX${s.slice(-3)}`;
}

/* ------------------------------------------------------------------ hashing & encryption */
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
function encKey() { return crypto.createHash('sha256').update(config.encryptionKey || 'unset').digest(); }
function encrypt(plain) {
  if (plain === null || plain === undefined) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}
function decrypt(payload) {
  if (!payload) return null;
  try {
    const [iv, tag, data] = payload.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch { return null; }
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/* ------------------------------------------------------------------ time (stored UTC, displayed in APP_TIMEZONE) */
const TZ = () => config.appTimezone;
/** Start/end (UTC Date) of the local day containing `date` in the display time zone. */
function dayBounds(date = new Date(), tz = TZ()) {
  const d = DateTime.fromJSDate(date).setZone(tz);
  return { start: d.startOf('day').toUTC().toJSDate(), end: d.endOf('day').toUTC().toJSDate() };
}
/** Parse ?from=YYYY-MM-DD&to=YYYY-MM-DD as local dates → UTC range. Defaults to last `days` days. */
function dateRange(query, days = 7, tz = TZ()) {
  const now = DateTime.now().setZone(tz);
  const from = query.from ? DateTime.fromISO(query.from, { zone: tz }) : now.minus({ days: days - 1 });
  const to = query.to ? DateTime.fromISO(query.to, { zone: tz }) : now;
  if (!from.isValid || !to.isValid) throw ApiError.badRequest('Invalid date range');
  return { start: from.startOf('day').toUTC().toJSDate(), end: to.endOf('day').toUTC().toJSDate() };
}
function localParts(date, tz = TZ()) {
  const d = DateTime.fromJSDate(date).setZone(tz);
  return { weekday: d.weekday, hhmm: d.toFormat('HH:mm'), date: d.toISODate(), hour: d.hour };
}

/* ------------------------------------------------------------------ logging with redaction */
const SENSITIVE = /(password|secret|token|authorization|cookie|signing_?key|client_?secret|access_token|refresh_token)/i;
function redact(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    return out;
  }
  if (typeof value === 'string') return value.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer [REDACTED]');
  return value;
}
const logger = {
  log(level, msg, meta) {
    if (config.isTest && level !== 'error') return;
    const line = { t: new Date().toISOString(), level, msg, ...(meta ? { meta: redact(meta) } : {}) };
    (level === 'error' ? console.error : console.log)(JSON.stringify(line));
  },
  info(m, meta) { this.log('info', m, meta); },
  warn(m, meta) { this.log('warn', m, meta); },
  error(m, meta) { this.log('error', m, meta); },
};

/** Raw SQL replacements: format Date values as UTC 'YYYY-MM-DD HH:mm:ss.SSS' (Sequelize would use the process time zone). */
function sqlDates(rep = {}) {
  const out = {};
  for (const [k, v] of Object.entries(rep)) out[k] = v instanceof Date ? v.toISOString().replace('T', ' ').replace('Z', '') : v;
  return out;
}

const pick = (obj, keys) => keys.reduce((a, k) => (obj[k] !== undefined ? { ...a, [k]: obj[k] } : a), {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = {
  ApiError, ok, created, asyncHandler, paging, pageMeta, sorting, normalizePhone, maskPhone,
  sha256, randomToken, sqlDates, encrypt, decrypt, safeEqual, dayBounds, dateRange, localParts, redact, logger, pick, sleep,
};
