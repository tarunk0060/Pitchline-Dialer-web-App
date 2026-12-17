export const TZ = 'Asia/Kolkata';
let displayTz = TZ;
export const setDisplayTimezone = (tz) => { if (tz) displayTz = tz; };

export function fmtDateTime(v, opts = {}) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { timeZone: displayTz, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', ...(opts.year ? { year: 'numeric' } : {}), ...(opts.seconds ? { second: '2-digit' } : {}) });
}
export function fmtDate(v) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString('en-IN', { timeZone: displayTz, day: '2-digit', month: 'short', year: 'numeric' });
}
export function fmtTime(v) { return v ? new Date(v).toLocaleTimeString('en-IN', { timeZone: displayTz, hour: '2-digit', minute: '2-digit' }) : '—'; }
export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
export function fmtHuman(sec) {
  const s = Math.round(Number(sec) || 0); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
export const fmtINR = (v) => (v === null || v === undefined || v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);
export const fmtNum = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-IN'));
export const fullName = (u) => (u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.name || '' : '');
export const titleCase = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
/** Local datetime-input value (YYYY-MM-DDTHH:mm) in the display time zone. */
export function toLocalInput(date = new Date()) {
  const d = new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: displayTz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => parts.find((p) => p.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
/** Convert a datetime-local value entered in the display time zone (IST by default) to ISO UTC. */
export function fromLocalInput(value) {
  if (!value) return null;
  const guess = new Date(`${value}:00Z`);
  const offsetMin = (new Date(guess.toLocaleString('en-US', { timeZone: displayTz })) - new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }))) / 60000;
  return new Date(guess.getTime() - offsetMin * 60000).toISOString();
}
export const todayISO = () => toLocalInput().slice(0, 10);
export const daysAgoISO = (n) => toLocalInput(new Date(Date.now() - n * 86400000)).slice(0, 10);
