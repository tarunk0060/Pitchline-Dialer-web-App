'use strict';
/**
 * VonageIntegrationSuite webhook receiver (POST /api/webhooks/vonage/vis/:secret).
 *
 * Authentication:
 *  1. Unguessable path secret (WEBHOOK_PATH_SECRET) — our own control, always required.
 *  2. HMAC-SHA256 of the raw body using the signingKey registered with POST /webhooks (VONAGE_VIS_WEBHOOK_SIGNING_KEY).
 *     The VIS documentation names HMAC_SHA256 but does not document the header name/encoding. Set
 *     VONAGE_VIS_SIGNATURE_HEADER once confirmed; until then every header is compared (hex and base64) in constant time.
 * Idempotency: each delivery is stored in webhook_events with a unique key; replays are acknowledged and ignored.
 * The payload schema is not documented, so only the documented call-record fields are read
 * (id, externalId, userId, direction, phoneNumber, state, startTime, answerTime, endTime).
 */
const crypto = require('crypto');
const { UniqueConstraintError } = require('sequelize');
const config = require('../../config');
const { safeEqual, logger } = require('../../utils');
const { mapState } = require('./integrationSuite');

function verifySignature(rawBody, headers) {
  const key = config.vonage.visWebhookSigningKey;
  if (!key) return { valid: null, reason: 'no signing key configured' };
  const mac = crypto.createHmac('sha256', key).update(rawBody || Buffer.alloc(0));
  const digest = mac.digest();
  const candidates = [digest.toString('hex'), digest.toString('base64'), `sha256=${digest.toString('hex')}`];
  const values = config.vonage.visSignatureHeader ? [headers[config.vonage.visSignatureHeader]] : Object.values(headers);
  const valid = values.filter(Boolean).some((v) => candidates.some((c) => safeEqual(String(v).trim(), c)));
  return { valid, reason: valid ? 'ok' : 'signature mismatch' };
}

function records(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.events)) return payload.events;
  if (payload && payload.data && typeof payload.data === 'object') return [].concat(payload.data);
  return payload ? [payload] : [];
}

async function handle({ rawBody, headers, body }) {
  const { WebhookEvent, VonageExtension, CallLog, Op } = require('../../models');
  const callService = require('../../services/callService');
  const sig = verifySignature(rawBody, headers);
  const idem = `vis:${crypto.createHash('sha256').update(rawBody || JSON.stringify(body || {})).digest('hex')}`;
  let evt;
  try {
    evt = await WebhookEvent.create({ provider: 'vonage_vis', idempotency_key: idem, event_type: 'CALL', signature_valid: sig.valid, payload: body, status: 'received' });
  } catch (err) {
    if (err instanceof UniqueConstraintError) return { status: 200, result: 'duplicate' };
    throw err;
  }
  if (sig.valid === false) {
    await evt.update({ status: 'ignored', error: 'Invalid signature', processed_at: new Date() });
    return { status: 401, result: 'invalid_signature' };
  }
  let processed = 0;
  try {
    for (const rec of records(body)) {
      const status = mapState(rec);
      if (!status) continue;
      const ids = [rec.id, rec.externalId].filter(Boolean).map(String);
      let call = ids.length ? await CallLog.findOne({ where: { provider: 'vonage', provider_call_id: { [Op.in]: ids } } }) : null;
      const occurredAt = new Date(rec.endTime || rec.answerTime || rec.startTime || Date.now());
      if (!call && String(rec.direction).toUpperCase() === 'INBOUND' && ['ringing', 'connected', 'initiating'].includes(status)) {
        const ext = rec.userId ? await VonageExtension.findOne({ where: { vonage_user_id: String(rec.userId) } }) : null;
        call = await callService.createInbound({ provider: 'vonage', providerCallId: ids[0], extension: ext ? ext.extension_number : null, number: rec.phoneNumber, occurredAt: new Date(rec.startTime || Date.now()) });
      }
      if (!call) continue;
      await callService.transition(call.id, status, { source: 'vis_webhook', occurredAt, payload: { state: rec.state, id: rec.id }, idempotencyKey: `vis:${ids[0]}:${rec.state}:${occurredAt.getTime()}` });
      processed += 1;
    }
    await evt.update({ status: processed ? 'processed' : 'ignored', processed_at: new Date() });
  } catch (err) {
    logger.error('vis webhook processing failed', { error: err.message });
    await evt.update({ status: 'failed', error: String(err.message).slice(0, 500), processed_at: new Date() });
  }
  return { status: 200, result: 'accepted', processed };
}

module.exports = { handle, verifySignature };
