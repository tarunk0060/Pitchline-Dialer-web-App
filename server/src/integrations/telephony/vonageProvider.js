'use strict';
/**
 * LIVE telephony provider backed by the Vonage Business Communications Telephony API v3.
 * Only documented operations are implemented. Unsupported controls throw a clear 501 error and are
 * also disabled in the UI through the capability matrix. Live mode NEVER falls back to simulation.
 */
const config = require('../../config');
const { ApiError } = require('../../utils');
const telephony = require('../vonage/telephony');

const unsupported = (what, alt) => new ApiError(501, `${what} is not available through the documented Vonage Business Communications APIs. ${alt}`, 'NOT_SUPPORTED');

function pickCallId(res) {
  if (!res || typeof res !== 'object') return null;
  return res.id || res.call_id || (res._embedded && (res._embedded.call?.id || res._embedded.id)) || (Array.isArray(res) && res[0] && res[0].id) || null;
}

const provider = {
  name: 'vonage',
  setEventSink() { /* live events arrive via polling (callSync) and VIS webhooks */ },

  async placeCall({ extension, number }) {
    if (!extension) throw new ApiError(422, 'Your account has no Vonage extension mapped. Ask an administrator to associate one in Employees.', 'NO_EXTENSION');
    const res = await telephony.createClickToDialCall({ fromExtension: extension, toNumber: number });
    // If Vonage does not echo an id, the poller links the call by extension + number (see callSync.js).
    return { providerCallId: pickCallId(res), raw: res };
  },
  async hangup(call) {
    if (!call.provider_call_id) throw new ApiError(409, 'The Vonage call id is not known yet. Hang up on your Vonage device.', 'NO_PROVIDER_ID');
    await telephony.deleteCall(call.provider_call_id);
  },
  async reject(call) { return provider.hangup(call); },
  async transfer(call, { target, targetType }) {
    if (!config.vonage.enableCallUpdateTransfer) throw unsupported('Call transfer', 'Transfer on your Vonage device.');
    await telephony.updateCall(call.provider_call_id, { to: { destination: String(target), type: targetType === 'extension' ? 'extension' : 'pstn' } });
  },
  async accept() { throw unsupported('Answering from the browser', 'Answer on your Vonage device or desktop/mobile app.'); },
  async hold() { throw unsupported('Hold', 'Use hold on your Vonage device.'); },
  async resume() { throw unsupported('Resume', 'Use your Vonage device.'); },
  async mute() { throw unsupported('Mute', 'Mute on your Vonage device.'); },
  async sendDtmf() { throw unsupported('DTMF', 'Use the keypad on your Vonage device.'); },
  async simulateIncoming() { throw new ApiError(400, 'Simulated calls are only available in mock mode.', 'MOCK_ONLY'); },
};

module.exports = provider;
