'use strict';
/**
 * Call recordings: metadata lives in MySQL, audio stays with Vonage and is streamed through an authenticated
 * backend route. Provider URLs and tokens are never sent to the browser.
 */
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const { ApiError, paging, pageMeta, sorting, dateRange, maskPhone } = require('../utils');
const { settings, teamUserIds, audit } = require('./core');

const INCLUDE = [
  { model: m.User, as: 'agent', attributes: ['id', 'first_name', 'last_name', 'employee_id'] },
  { model: m.Lead, as: 'lead', attributes: ['id', 'lead_code', 'customer_name', 'business_name'] },
  { model: m.Campaign, as: 'campaign', attributes: ['id', 'name'] },
  { model: m.CallLog, as: 'call', attributes: ['id', 'call_uuid', 'direction', 'customer_number', 'status', 'talk_duration_seconds'] },
];

/** Recording visibility combines role permissions with the configurable recording access policy. */
async function scope(user) {
  const policy = await settings.get('recording_access');
  if (user.permissions.has('recordings.view_all')) return {};
  if (user.permissions.has('recordings.view_team') && policy.team_leaders_view_team !== false) return { user_id: { [Op.in]: await teamUserIds(user) } };
  if (user.permissions.has('recordings.view_own') && policy.agents_view_own !== false) return { user_id: user.id };
  return { id: -1 };
}

async function list(user, q) {
  const where = { ...(await scope(user)) };
  if (q.from || q.to) { const { start, end } = dateRange(q); where.started_at = { [Op.between]: [start, end] }; }
  if (q.userId) {
    if (where.user_id && where.user_id !== Number(q.userId) && !(where.user_id[Op.in] || []).includes(Number(q.userId))) throw ApiError.forbidden();
    where.user_id = Number(q.userId);
  }
  if (q.campaignId) where.campaign_id = Number(q.campaignId);
  if (q.leadId) where.lead_id = Number(q.leadId);
  if (q.reviewed === 'true') where.id = { [Op.in]: m.sequelize.literal('(SELECT recording_id FROM recording_reviews)') };
  if (q.reviewed === 'false') where.id = { [Op.notIn]: m.sequelize.literal('(SELECT recording_id FROM recording_reviews)') };
  const include = INCLUDE.map((i) => ({ ...i }));
  if (q.q) where[Op.or] = [{ '$lead.customer_name$': { [Op.like]: `%${q.q}%` } }, { '$lead.business_name$': { [Op.like]: `%${q.q}%` } }, { caller_id: { [Op.like]: `%${String(q.q).replace(/\D/g, '') || q.q}%` } }, { dnis: { [Op.like]: `%${String(q.q).replace(/\D/g, '') || q.q}%` } }];
  const p = paging(q);
  const { rows, count } = await m.CallRecording.findAndCountAll({
    where, include: [...include, { model: m.RecordingReview, as: 'reviews', attributes: ['id', 'rating'], separate: true }],
    limit: p.limit, offset: p.offset, distinct: true, subQuery: false,
    order: sorting(q, ['started_at', 'duration_ms'], ['started_at', 'DESC']),
  });
  const sec = await settings.get('security');
  const mask = sec.mask_phone_numbers && !user.permissions.has('phone.unmask');
  const policy = await settings.get('recording_access');
  return {
    rows: rows.map((r) => {
      const o = r.toJSON();
      if (mask) { o.caller_id = maskPhone(o.caller_id); o.dnis = maskPhone(o.dnis); if (o.call) o.call.customer_number = maskPhone(o.call.customer_number); }
      o.avg_rating = o.reviews && o.reviews.length ? Math.round((o.reviews.reduce((a, x) => a + (x.rating || 0), 0) / o.reviews.length) * 10) / 10 : null;
      o.can_download = canDownload(user, policy);
      return o;
    }),
    meta: pageMeta(p, count),
  };
}

function canDownload(user, policy) {
  return user.permissions.has('recordings.download') && (policy.download_roles || []).includes(user.role);
}

async function getAccessible(user, id) {
  const rec = await m.CallRecording.findOne({ where: { id, ...(await scope(user)) }, include: [...INCLUDE, { model: m.RecordingReview, as: 'reviews', include: [{ model: m.User, as: 'reviewer', attributes: ['id', 'first_name', 'last_name'] }] }] });
  if (!rec) throw ApiError.notFound('Recording not found or not accessible');
  return rec;
}

/** Demo audio (mock mode): a short synthetic tone sequence generated on the fly — clearly not a real call. */
function demoWav(seconds) {
  const rate = 8000; const n = Math.min(20, Math.max(2, seconds)) * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const t = i / rate; const seg = Math.floor(t * 2) % 4;
    const f = [440, 0, 523, 0][seg];
    buf.writeInt16LE(f ? Math.round(Math.sin(2 * Math.PI * f * t) * 6000) : 0, 44 + i * 2);
  }
  return buf;
}

/** Fetch audio for an accessible recording. Returns { buffer, contentType, fileName }. */
async function audio(user, id, { download = false, req } = {}) {
  const rec = await getAccessible(user, id);
  const policy = await settings.get('recording_access');
  if (download && !canDownload(user, policy)) throw ApiError.forbidden('Recording downloads are not permitted for your role');
  if (policy.audit_playback !== false || download) await audit(req, download ? 'recording.downloaded' : 'recording.played', 'call_recording', rec.id);
  if (rec.provider === 'mock') return { buffer: demoWav(Math.round(rec.duration_ms / 1000)), contentType: 'audio/wav', fileName: rec.file_name || `demo-${rec.id}.wav` };
  if (rec.provider_deleted) throw ApiError.notFound('The recording audio is no longer available at the provider');
  if (config.telephonyMode !== 'live') throw new ApiError(503, 'Provider recordings can only be played in live mode', 'LIVE_MODE_REQUIRED');
  let res;
  if (rec.provider === 'vonage_india') res = await require('../integrations/vonage/callRecordingIndia').downloadAudio({ recordingId: rec.provider_recording_id });
  else res = await require('../integrations/vonage/callRecording').downloadAudio({ downloadUrl: rec.provider_download_path });
  return { buffer: res.buffer, contentType: res.contentType || 'audio/mpeg', fileName: rec.file_name || `recording-${rec.id}.mp3` };
}

async function addReview(user, id, { rating, notes, criteria }) {
  const rec = await getAccessible(user, id);
  if (rec.user_id === user.id && !user.permissions.has('recordings.view_all')) throw ApiError.forbidden('You cannot review your own call');
  const review = await m.RecordingReview.create({ recording_id: rec.id, reviewer_id: user.id, rating: rating || null, notes: notes || null, criteria: criteria || null });
  await audit({ user }, 'recording.reviewed', 'call_recording', rec.id, { rating });
  return review;
}

module.exports = { list, getAccessible, audio, addReview, demoWav, canDownload, scope };
