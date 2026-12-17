'use strict';
/**
 * MOCK telephony provider — DEMO ONLY. Simulates a provider that emits call events from the backend.
 * Events flow through exactly the same pipeline as real provider events (callService.applyProviderEvent),
 * so the UI never drives call state with its own timers.
 *
 * Deterministic outcomes for demos/tests, based on the last 4 digits of the dialled number:
 *   ...0000 → busy    ...1111 → unanswered    ...2222 → failed    anything else → answered after ~3 s
 */
const crypto = require('crypto');
const config = require('../../config');

const timers = new Map(); // providerCallId -> [timeouts]
const state = new Map(); // providerCallId -> { status, direction }
let sink = async () => {};

const ms = (n) => Math.max(5, Math.round(n * (config.mockCallSpeedFactor || 1)));
function schedule(id, delay, fn) {
  const t = setTimeout(() => { fn().catch(() => {}); }, ms(delay));
  if (t.unref) t.unref();
  timers.set(id, [...(timers.get(id) || []), t]);
}
function clear(id) { (timers.get(id) || []).forEach(clearTimeout); timers.delete(id); }
async function emit(id, status, extra = {}) {
  const s = state.get(id) || {};
  state.set(id, { ...s, status });
  if (['completed', 'busy', 'unanswered', 'failed'].includes(status)) { clear(id); state.delete(id); }
  await sink({ providerCallId: id, status, source: 'mock', occurredAt: new Date(), providerEventId: `${id}:${status}:${Date.now()}`, ...extra });
}

const provider = {
  name: 'mock',
  setEventSink(fn) { sink = fn; },

  async placeCall({ number }) {
    const id = `mock-${crypto.randomUUID()}`;
    state.set(id, { status: 'initiating', direction: 'outbound' });
    const tail = String(number).slice(-4);
    schedule(id, 800, () => emit(id, 'ringing'));
    if (tail === '0000') schedule(id, 2500, () => emit(id, 'busy', { endReason: 'user_busy' }));
    else if (tail === '1111') schedule(id, 12000, () => emit(id, 'unanswered', { endReason: 'no_answer' }));
    else if (tail === '2222') schedule(id, 1500, () => emit(id, 'failed', { endReason: 'network_failure' }));
    else {
      schedule(id, 3000, () => emit(id, 'connected'));
      schedule(id, 15 * 60 * 1000, () => emit(id, 'completed', { endReason: 'max_duration' }));
    }
    return { providerCallId: id };
  },

  async simulateIncoming({ extension, number }) {
    const id = `mock-in-${crypto.randomUUID()}`;
    state.set(id, { status: 'ringing', direction: 'inbound' });
    setImmediate(() => emit(id, 'ringing', { direction: 'inbound', extension, number }).catch(() => {}));
    schedule(id, 25000, () => emit(id, 'unanswered', { endReason: 'missed' }));
    return { providerCallId: id };
  },

  async hangup(call) {
    const s = state.get(call.provider_call_id);
    clear(call.provider_call_id);
    const final = s && ['connected', 'on_hold'].includes(s.status) ? 'completed' : 'unanswered';
    schedule(call.provider_call_id, 300, () => emit(call.provider_call_id, final, { endReason: 'agent_hangup' }));
  },
  async accept(call) {
    clear(call.provider_call_id);
    await emit(call.provider_call_id, 'connected');
    schedule(call.provider_call_id, 15 * 60 * 1000, () => emit(call.provider_call_id, 'completed', { endReason: 'max_duration' }));
  },
  async reject(call) { clear(call.provider_call_id); await emit(call.provider_call_id, 'unanswered', { endReason: 'rejected' }); },
  async hold(call) { await emit(call.provider_call_id, 'on_hold'); },
  async resume(call) { await emit(call.provider_call_id, 'connected'); },
  async mute() { /* simulated: state is stored on the call record */ },
  async sendDtmf() { /* simulated: recorded as a call event */ },
  async transfer(call) { clear(call.provider_call_id); await emit(call.provider_call_id, 'completed', { endReason: 'transferred' }); },

  _reset() { for (const id of timers.keys()) clear(id); state.clear(); },
};

module.exports = provider;
