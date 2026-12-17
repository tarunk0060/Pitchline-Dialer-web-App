import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Phone, PhoneOff, PhoneIncoming, PhoneOutgoing, Mic, MicOff, Pause, Play, ArrowRightLeft, Grid3x3, X, Minimize2, Delete, RotateCcw, Disc3, Maximize2, Search, Headphones } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useCall } from '../context/CallContext';
import { useAuth } from '../context/AuthContext';
import { Badge, Modal, Field, Select, useUi, StatusBadge, Avatar, Toggle } from './ui';
import { CALL_STATE_LABEL, COUNTRY_CODES } from '../constants';
import { fmtDuration, fmtDateTime, toLocalInput, fromLocalInput } from '../utils/format';
import { useDebounce } from '../hooks/useApi';

/** Display-only clock derived from server timestamps (answered_at / started_at). It never changes call state. */
export function CallTimer({ call }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!call) return null;
  const from = call.answered_at || call.started_at;
  return <span className="tabular-nums">{fmtDuration((now - new Date(from).getTime()) / 1000)}</span>;
}

const STATE_TONE = { initiating: 'amber', ringing: 'amber', connected: 'green', on_hold: 'amber', ending: 'red', completed: 'slate', busy: 'red', unanswered: 'red', failed: 'red' };
export function CallStateBadge({ status }) { return <Badge tone={STATE_TONE[status] || 'slate'}>{CALL_STATE_LABEL[status] || status}</Badge>; }

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const LETTERS = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ', 0: '+' };

/** iPhone-style round keypad. */
export function Keypad({ onKey, small }) {
  const d = small ? 'h-11 w-11' : 'h-[62px] w-[62px]';
  return (
    <div className={`mx-auto grid w-fit grid-cols-3 ${small ? 'gap-x-4 gap-y-2' : 'gap-x-5 gap-y-3'}`}>
      {KEYS.map((k) => (
        <button key={k} type="button" onClick={() => onKey(k)} aria-label={`Key ${k}`}
          className={`flex ${d} select-none flex-col items-center justify-center rounded-full bg-black/[0.06] text-slate-900 transition-[background-color,transform] duration-100 ease-apple hover:bg-black/[0.09] active:scale-95 active:bg-black/[0.16] dark:bg-white/[0.12] dark:text-white dark:hover:bg-white/[0.16] dark:active:bg-white/[0.3]`}>
          <span className={`${small ? 'text-[18px]' : 'text-[28px]'} font-normal leading-none tracking-normal`}>{k}</span>
          {!small && LETTERS[k] && <span className="mt-0.5 text-[9px] font-semibold tracking-[0.18em] text-slate-500 dark:text-slate-300">{LETTERS[k]}</span>}
        </button>
      ))}
    </div>
  );
}

/** iOS in-call button: round glyph, label below; active state inverts. */
function ControlButton({ icon: Icon, label, onClick, enabled, reason, tone = 'secondary', active }) {
  const circle = tone === 'danger'
    ? 'bg-red-500 text-white group-hover:bg-red-400'
    : active ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-black/[0.06] text-slate-900 group-hover:bg-black/[0.1] dark:bg-white/[0.12] dark:text-white dark:group-hover:bg-white/[0.18]';
  return (
    <button type="button" onClick={onClick} disabled={!enabled} title={enabled ? label : reason || 'Not available'} aria-pressed={tone === 'danger' ? undefined : !!active}
      className="group flex flex-col items-center gap-1.5 text-[11px] font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-300">
      <span className={`flex h-12 w-12 items-center justify-center rounded-full transition-[background-color,transform] duration-150 ease-apple group-active:scale-95 ${circle}`}><Icon size={20} strokeWidth={2} aria-hidden /></span>
      {label}
    </button>
  );
}

/** Call controls. Each control is enabled only when the telephony capability matrix allows it. */
export function CallControls({ call }) {
  const { action, capabilities } = useCall();
  const [showPad, setShowPad] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [target, setTarget] = useState({ target: '', targetType: 'extension' });
  if (!call) return null;
  const en = (capabilities && capabilities.enabled) || {};
  const why = (capabilities && capabilities.reasons) || {};
  const live = ['connected', 'on_hold'].includes(call.status);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-5 gap-1">
        <ControlButton icon={call.is_muted ? MicOff : Mic} label={call.is_muted ? 'Unmute' : 'Mute'} active={call.is_muted} enabled={en.mute && live} reason={why.mute} onClick={() => action(call.id, call.is_muted ? 'unmute' : 'mute')} />
        <ControlButton icon={call.status === 'on_hold' ? Play : Pause} label={call.status === 'on_hold' ? 'Resume' : 'Hold'} active={call.status === 'on_hold'} enabled={en.hold && live} reason={why.hold} onClick={() => action(call.id, call.status === 'on_hold' ? 'resume' : 'hold')} />
        <ControlButton icon={ArrowRightLeft} label="Transfer" enabled={en.transfer && live} reason={why.transfer} onClick={() => setTransferOpen(true)} />
        <ControlButton icon={Grid3x3} label="Keypad" enabled={en.dtmf && call.status === 'connected'} reason={why.dtmf} active={showPad} onClick={() => setShowPad((v) => !v)} />
        <ControlButton icon={PhoneOff} label="End" tone="danger" enabled={en.hangup && call.status !== 'ending'} reason={why.hangup} onClick={() => action(call.id, 'hangup')} />
      </div>
      {showPad && en.dtmf && <div className="animate-pop-in"><Keypad small onKey={(k) => action(call.id, 'dtmf', { digits: k })} /></div>}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer call" size="sm"
        footer={<><button className="btn-secondary" onClick={() => setTransferOpen(false)}>Cancel</button><button className="btn-primary" disabled={!target.target} onClick={async () => { await action(call.id, 'transfer', target); setTransferOpen(false); }}>Transfer</button></>}>
        <div className="space-y-3">
          <Field label="Transfer to"><Select value={target.targetType} onChange={(e) => setTarget({ ...target, targetType: e.target.value })} options={[{ value: 'extension', label: 'Extension' }, { value: 'pstn', label: 'Phone number' }]} /></Field>
          <Field label={target.targetType === 'extension' ? 'Extension number' : 'Phone number'}><input className="input" value={target.target} onChange={(e) => setTarget({ ...target, target: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ floating global dialer */
const DIAL_TABS = [['keypad', 'Keypad'], ['search', 'Contacts'], ['recent', 'Recents']];

export function GlobalDialer() {
  const { activeCall, dial, dialing, capabilities, undisposed } = useCall();
  const { can, user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState((user && user.preferences && user.preferences.defaultCountry) || 'IN');
  const [number, setNumber] = useState('');
  const [tab, setTab] = useState('keypad');
  const [q, setQ] = useState('');
  const dq = useDebounce(q, 250);
  const [results, setResults] = useState([]);
  const [recent, setRecent] = useState([]);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (activeCall && !open) { autoOpened.current = true; setOpen(true); }
    if (!activeCall && autoOpened.current) { autoOpened.current = false; setOpen(false); }
  }, [activeCall && activeCall.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab !== 'search' || dq.length < 2) { setResults([]); return; }
    api.get('/contacts/search', { params: { q: dq } }).then((r) => setResults(r.data.data)).catch(() => setResults([]));
  }, [dq, tab]);
  useEffect(() => { if (open && tab === 'recent') api.get('/calls', { params: { pageSize: 10 } }).then((r) => setRecent(r.data.data)).catch(() => {}); }, [open, tab]);
  if (!can('calls.make')) return null;
  const dialCode = (COUNTRY_CODES.find((c) => c.code === country) || COUNTRY_CODES[0]).dial;
  const full = number.startsWith('+') ? number : `${dialCode}${number.replace(/^0+/, '')}`;
  const startManual = async () => { const c = await dial({ phone: full }); if (c) setNumber(''); };
  const iconBtn = 'flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-black/[0.06] hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.1] dark:hover:text-white';

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={`fixed bottom-6 right-6 z-40 flex h-12 animate-pop-in items-center gap-2 rounded-full pl-4 pr-5 text-[14px] font-semibold text-white shadow-pop transition-transform duration-200 ease-apple hover:scale-[1.03] active:scale-[0.97] ${activeCall ? 'bg-green-500' : 'bg-brand-600 dark:bg-brand-500'}`} aria-label="Open dialer">
        <Phone size={18} fill="currentColor" strokeWidth={0} />{activeCall ? <span className="tabular-nums">{CALL_STATE_LABEL[activeCall.status]} · <CallTimer call={activeCall} /></span> : 'Dialer'}
        {undisposed.length > 0 && <span className="ml-0.5 min-w-[20px] rounded-full bg-white px-1.5 text-center text-[12px] leading-5 text-slate-900">{undisposed.length}</span>}
      </button>
    );
  }
  return (
    <div className="glass-strong fixed bottom-6 right-6 z-40 w-[340px] max-w-[calc(100vw-2rem)] origin-bottom-right animate-sheet-in overflow-hidden rounded-[26px] shadow-sheet dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.12),0_30px_80px_-10px_rgba(0,0,0,0.8)]" role="region" aria-label="Dialer">
      <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
        <div className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em]">{activeCall ? 'Call' : 'Phone'} {capabilities && capabilities.demo && <Badge tone="amber">Mock</Badge>}</div>
        <div className="flex gap-0.5">
          <button className={iconBtn} title="Open dialer page" onClick={() => navigate('/dialer')} aria-label="Open dialer page"><Maximize2 size={14} /></button>
          <button className={iconBtn} onClick={() => setOpen(false)} aria-label="Minimise dialer"><Minimize2 size={14} /></button>
        </div>
      </div>
      {activeCall ? (
        <div className="space-y-5 px-5 pb-5 pt-2">
          <div className="flex flex-col items-center text-center">
            <Avatar name={activeCall.customer_name || '#'} size={64} className="mb-3" />
            <div className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{activeCall.customer_name || activeCall.customer_number}</div>
            {activeCall.customer_name && <div className="mt-0.5 text-[14px] tabular-nums text-slate-500 dark:text-slate-400">{activeCall.customer_number}</div>}
            <div className="mt-2 flex items-center justify-center gap-2 text-[14px] text-slate-500 dark:text-slate-400">
              {['connected', 'on_hold'].includes(activeCall.status) ? <><CallTimer call={activeCall} />{activeCall.status === 'on_hold' && <CallStateBadge status={activeCall.status} />}</> : <CallStateBadge status={activeCall.status} />}
            </div>
            <div className="mt-1 text-[12px] text-slate-400">{activeCall.direction === 'inbound' ? 'Incoming call' : 'Outgoing call'}</div>
            {capabilities && capabilities.mode === 'live' && activeCall.status === 'initiating' && <p className="mt-3 rounded-xl bg-black/[0.04] px-3 py-2 text-[12px] text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">Vonage is ringing your extension first — pick up your Vonage device/app to connect the customer.</p>}
          </div>
          <CallControls call={activeCall} />
          <Link to={`/dialer?call=${activeCall.id}`} className="btn-secondary w-full">Open call workspace</Link>
        </div>
      ) : (
        <div className="px-4 pb-4 pt-2">
          <div className="segmented mb-3 flex w-full" role="tablist">
            {DIAL_TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={`segment ${tab === t ? 'segment-active' : ''}`} onClick={() => setTab(t)}>{l}</button>)}
          </div>
          {tab === 'keypad' && (
            <div>
              <div className="mb-3 flex items-center gap-1.5">
                <select className="h-8 shrink-0 cursor-pointer appearance-none rounded-full bg-black/[0.05] px-3 text-[13px] font-medium text-slate-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/20 dark:bg-white/[0.1] dark:text-slate-200" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country code">{COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} {c.dial}</option>)}</select>
                <input className="h-12 min-w-0 flex-1 bg-transparent text-center text-[28px] font-normal tabular-nums tracking-[0.01em] text-slate-900 placeholder:text-[17px] placeholder:text-slate-400 focus:outline-none dark:text-white" inputMode="tel" placeholder="Enter number" value={number} onChange={(e) => setNumber(e.target.value.replace(/[^\d+*#]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && number) startManual(); }} aria-label="Phone number" />
              </div>
              <Keypad onKey={(k) => setNumber((n) => n + k)} />
              <div className="mx-auto mt-4 grid w-fit grid-cols-3 items-center gap-x-5">
                <span className="w-[62px]" />
                <button className="flex h-[62px] w-[62px] items-center justify-center rounded-full bg-green-500 text-white shadow-[0_4px_14px_rgba(52,199,89,0.35)] transition-[transform,background-color,opacity] duration-150 ease-apple hover:bg-[#30d158] active:scale-95 disabled:opacity-40 disabled:shadow-none" disabled={!number || dialing} onClick={startManual} aria-label={dialing ? 'Placing call…' : 'Call'} title={dialing ? 'Placing call…' : 'Call'}>
                  {dialing ? <span className="h-6 w-6 animate-spin rounded-full border-[2.5px] border-white/40 border-t-white" /> : <Phone size={26} fill="currentColor" strokeWidth={0} />}
                </button>
                {number ? <button className="flex h-[62px] w-[62px] items-center justify-center text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200" onClick={() => setNumber((n) => n.slice(0, -1))} aria-label="Delete digit"><Delete size={24} /></button> : <span className="w-[62px]" />}
              </div>
            </div>
          )}
          {tab === 'search' && (
            <div className="space-y-2">
              <div className="relative"><Search size={14} strokeWidth={2.2} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className="input input-filled pl-8" placeholder="Name, business or number" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search contacts" /></div>
              <ul className="max-h-72 overflow-y-auto">
                {results.map((r) => (
                  <li key={`${r.type}-${r.id}`} className="flex items-center gap-3 rounded-xl px-1.5 py-2 transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]">
                    <Avatar name={r.name} size={34} />
                    <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium">{r.name}</div><div className="truncate text-[12px] text-slate-500 dark:text-slate-400">{r.company || r.type} · {r.phone}</div></div>
                    <button className="flex h-8 w-8 items-center justify-center rounded-full bg-green-500 text-white transition-transform active:scale-95 disabled:opacity-40" disabled={dialing} onClick={() => dial(r.type === 'lead' ? { leadId: r.id } : { contactId: r.id })} aria-label={`Call ${r.name}`}><Phone size={14} fill="currentColor" strokeWidth={0} /></button>
                  </li>
                ))}
                {dq.length >= 2 && !results.length && <li className="py-6 text-center text-[13px] text-slate-500">No results</li>}
                {dq.length < 2 && <li className="py-6 text-center text-[13px] text-slate-400">Search by name, business or number</li>}
              </ul>
            </div>
          )}
          {tab === 'recent' && (
            <ul className="-mx-1 max-h-80 divide-y divide-black/[0.06] overflow-y-auto dark:divide-white/[0.08]">
              {recent.map((c) => {
                const missed = ['unanswered', 'failed', 'busy'].includes(c.status) && c.direction === 'inbound';
                return (
                  <li key={c.id} className="flex items-center justify-between gap-2 px-1 py-2.5">
                    <div className="min-w-0">
                      <div className={`truncate text-[15px] font-medium ${missed ? 'text-red-500' : ''}`}>{c.customer_name || c.customer_number}</div>
                      <div className="flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400">{c.direction === 'inbound' ? <PhoneIncoming size={11} /> : <PhoneOutgoing size={11} />} {fmtDateTime(c.started_at)} <StatusBadge status={c.status} /></div>
                    </div>
                    <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-brand-600 transition-colors hover:bg-brand-600/10 disabled:opacity-40 dark:text-brand-400" title="Redial" disabled={dialing} onClick={() => dial({ callId: c.id })} aria-label="Redial"><RotateCcw size={16} /></button>
                  </li>
                );
              })}
              {!recent.length && <li className="py-6 text-center text-[13px] text-slate-500">No recent calls</li>}
            </ul>
          )}
          {undisposed.length > 0 && <Link to="/dialer?tab=undisposed" className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/[0.14] px-3 py-2 text-center text-[12px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-300"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />{undisposed.length} call{undisposed.length > 1 ? 's' : ''} awaiting disposition</Link>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ incoming call banner (iOS compact call style) */
export function IncomingCallPopup() {
  const { incoming, action, capabilities, setIncoming } = useCall();
  if (!incoming || incoming.status !== 'ringing') return null;
  const en = (capabilities && capabilities.enabled) || {};
  const round = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35';
  return (
    <div className="fixed left-1/2 top-3 z-[60] w-[420px] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 animate-drop-in rounded-[30px] bg-[#1c1c1e]/92 p-2.5 pl-3 text-white shadow-sheet backdrop-blur-2xl dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.14),0_30px_80px_-10px_rgba(0,0,0,0.8)]" role="alertdialog" aria-label="Incoming call">
      <div className="flex items-center gap-3">
        <Avatar name={incoming.customer_name || '?'} size={44} />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-medium text-white/60">Incoming call{capabilities && capabilities.demo ? ' · demo' : ''}</div>
          <div className="truncate text-[16px] font-semibold leading-tight tracking-[-0.015em]">{incoming.customer_name || 'Unknown caller'}</div>
          <div className="truncate text-[12px] text-white/60">{incoming.customer_number}{incoming.lead && incoming.lead.business_name ? ` · ${incoming.lead.business_name}` : ''}</div>
        </div>
        <button className={`${round} bg-red-500 hover:bg-red-400`} disabled={!en.reject} title={en.reject ? 'Reject' : capabilities && capabilities.reasons.reject} onClick={() => action(incoming.id, 'reject')} aria-label="Reject"><PhoneOff size={19} /></button>
        <button className={`${round} bg-green-500 hover:bg-[#30d158]`} disabled={!en.accept} title={en.accept ? 'Accept' : capabilities && capabilities.reasons.accept} onClick={() => action(incoming.id, 'accept')} aria-label="Accept"><Phone size={19} fill="currentColor" strokeWidth={0} className="animate-ring" /></button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 px-1 pb-0.5 text-[12px]">
        <span className="min-w-0 text-white/55">{!en.accept ? 'Answer on your Vonage device or desktop app. This updates automatically.' : ''}</span>
        <span className="flex shrink-0 items-center gap-3">
          {incoming.lead && <Link to={`/leads/${incoming.lead.id}`} className="font-medium text-[#64b5ff] hover:underline">View record</Link>}
          <button className="font-medium text-white/70 hover:text-white" onClick={() => setIncoming(null)} aria-label="Hide">Hide</button>
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ disposition form */
export function DispositionForm({ call, onDone, compact }) {
  const { toast } = useUi();
  const { markDisposed } = useCall();
  const [types, setTypes] = useState([]);
  const [stages, setStages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [f, setF] = useState({ disposition_type_id: '', sub_disposition: '', notes: '', interest_level: 'none', follow_up_required: false, follow_up_at: toLocalInput(new Date(Date.now() + 86400000)), updated_stage_id: '' });
  useEffect(() => {
    api.get('/calls/dispositions', { params: call.campaign_id ? { campaignId: call.campaign_id } : {} }).then((r) => setTypes(r.data.data));
    api.get('/leads/meta').then((r) => setStages(r.data.data.stages)).catch(() => {});
    try { const draft = window.sessionStorage.getItem(`bd-notes-${call.id}`); if (draft) setF((x) => ({ ...x, notes: draft })); } catch { /* ignore */ }
  }, [call.id, call.campaign_id]);
  const type = types.find((t) => String(t.id) === String(f.disposition_type_id));
  useEffect(() => { if (type) setF((x) => ({ ...x, follow_up_required: type.requires_follow_up || x.follow_up_required, sub_disposition: '' })); }, [type && type.id]);
  const groups = useMemo(() => types.reduce((a, t) => { (a[t.category] = a[t.category] || []).push(t); return a; }, {}), [types]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await api.post(`/calls/${call.id}/disposition`, {
        disposition_type_id: Number(f.disposition_type_id), sub_disposition: f.sub_disposition || null, notes: f.notes || null, interest_level: f.interest_level,
        follow_up_required: f.follow_up_required, follow_up_at: f.follow_up_required ? fromLocalInput(f.follow_up_at) : null, updated_stage_id: f.updated_stage_id ? Number(f.updated_stage_id) : null,
      });
      try { window.sessionStorage.removeItem(`bd-notes-${call.id}`); } catch { /* ignore */ }
      markDisposed(call.id); toast('Disposition saved'); onDone && onDone();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 rounded-2xl bg-black/[0.035] p-4 text-[13px] font-medium text-slate-800 dark:bg-white/[0.06] dark:text-slate-200 sm:grid-cols-4">
        <div><span className="mb-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">Call ID</span>#{call.id}</div>
        <div><span className="mb-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">Customer</span>{call.customer_name || call.customer_number}</div>
        <div><span className="mb-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">Outcome</span><CallStateBadge status={call.status} /></div>
        <div><span className="mb-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">Talk time</span>{fmtDuration(call.talk_duration_seconds)}</div>
      </div>
      <div className={`grid gap-3 ${compact ? '' : 'sm:grid-cols-2'}`}>
        <Field label="Disposition *">
          <select className="input" required value={f.disposition_type_id} onChange={(e) => setF({ ...f, disposition_type_id: e.target.value })}>
            <option value="">Select outcome…</option>
            {Object.entries(groups).map(([cat, list]) => <optgroup key={cat} label={cat.replace(/_/g, ' ')}>{list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
          </select>
        </Field>
        <Field label="Sub-disposition">
          <select className="input" value={f.sub_disposition} onChange={(e) => setF({ ...f, sub_disposition: e.target.value })} disabled={!type || !(type.sub_dispositions || []).length}>
            <option value="">—</option>{type && (type.sub_dispositions || []).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Customer interest"><Select value={f.interest_level} onChange={(e) => setF({ ...f, interest_level: e.target.value })} options={['none', 'low', 'medium', 'high']} /></Field>
        <Field label="Update lead status" hint={type && type.maps_to_stage_id ? 'Leave empty to apply the disposition default' : undefined}>
          <select className="input" value={f.updated_stage_id} onChange={(e) => setF({ ...f, updated_stage_id: e.target.value })} disabled={!call.lead_id}>
            <option value="">{call.lead_id ? 'No change / default' : 'No linked lead'}</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Call notes"><textarea className="input min-h-[80px]" value={f.notes} onChange={(e) => { setF({ ...f, notes: e.target.value }); try { window.sessionStorage.setItem(`bd-notes-${call.id}`, e.target.value); } catch { /* ignore */ } }} maxLength={5000} /></Field>
      <div className="flex flex-wrap items-end gap-3">
        <Toggle className="pb-2" checked={f.follow_up_required} onChange={(e) => setF({ ...f, follow_up_required: e.target.checked })} label="Follow-up required" />
        {f.follow_up_required && <Field label="Next follow-up (IST)"><input type="datetime-local" className="input" value={f.follow_up_at} onChange={(e) => setF({ ...f, follow_up_at: e.target.value })} required /></Field>}
      </div>
      {error && <div className="text-sm text-red-600" role="alert">{error}</div>}
      <div className="flex justify-end gap-2">{onDone && <button type="button" className="btn-secondary" onClick={onDone}>Later</button>}<button className="btn-primary" disabled={busy || !f.disposition_type_id}>{busy ? 'Saving…' : 'Save disposition'}</button></div>
    </form>
  );
}

/** Opens automatically after a call ends while a disposition is pending. */
export function DispositionModal() {
  const { lastEnded, setLastEnded } = useCall();
  if (!lastEnded) return null;
  return (
    <Modal open title="Call outcome" onClose={() => setLastEnded(null)} size="lg">
      <DispositionForm call={lastEnded} onDone={() => setLastEnded(null)} />
    </Modal>
  );
}

/* ------------------------------------------------------------------ audio player (blob via authenticated API) */
export function AudioPlayer({ recordingId, durationMs }) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const [rate, setRate] = useState(1);
  const [loading, setLoading] = useState(false);
  const [el, setEl] = useState(null);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  useEffect(() => { if (el) el.playbackRate = rate; }, [rate, el]);
  const load = async () => {
    setLoading(true); setError(null);
    try { const r = await api.get(`/recordings/${recordingId}/audio`, { responseType: 'blob' }); setSrc(URL.createObjectURL(r.data)); }
    catch (err) { setError(errorMessage(err, 'Could not load the recording')); } finally { setLoading(false); }
  };
  if (!src) return <div className="flex items-center gap-2"><button className="btn-secondary" onClick={load} disabled={loading}><Headphones size={16} />{loading ? 'Loading…' : 'Play recording'}</button>{durationMs ? <span className="text-xs text-slate-500">{fmtDuration(durationMs / 1000)}</span> : null}{error && <span className="text-xs text-red-600">{error}</span>}</div>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <audio ref={setEl} src={src} controls autoPlay className="h-9 max-w-full flex-1" aria-label="Call recording" />
      <label className="flex items-center gap-1 text-xs text-slate-500">Speed
        <select className="input w-20 py-1" value={rate} onChange={(e) => setRate(Number(e.target.value))}>{[0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}</select>
      </label>
    </div>
  );
}

export function RecordingIndicator({ call }) {
  if (!call) return null;
  return call.recording_available ? <Badge tone="blue"><Disc3 size={12} />Recording</Badge> : null;
}

/* ------------------------------------------------------------------ optional Open ContactPad embed (live mode) */
export function ContactPadPanel() {
  const [state, setState] = useState('idle');
  useEffect(() => {
    if (import.meta.env.VITE_VONAGE_CONTACTPAD_ENABLED !== 'true') return undefined;
    if (window.VonageDialer) { setState('ready'); return undefined; }
    setState('loading');
    const s = document.createElement('script');
    s.src = 'https://apps.gunify.vonage.com/cti/common/vonage.dialer.sdk.js';
    s.setAttribute('data-provider', 'uc');
    s.onload = () => {
      window.VonageDialer.init({ provider: 'uc' }, (dialer) => {
        setState('ready');
        dialer.setOnDialerEvent((event) => {
          if (['CALL_START', 'CALL_ANSWER', 'CALL_END'].includes(event.type)) api.post('/calls/contactpad-events', { type: event.type, data: event.data }).catch(() => {});
        });
      });
    };
    s.onerror = () => setState('error');
    document.body.appendChild(s);
    return undefined;
  }, []);
  if (import.meta.env.VITE_VONAGE_CONTACTPAD_ENABLED !== 'true') return null;
  return (
    <div className="card p-4">
      <div className="mb-2 text-[15px] font-semibold">Vonage ContactPad {state === 'error' && <span className="text-xs text-red-600">failed to load</span>}</div>
      <p className="mb-2 text-xs text-slate-500">Sign in with your VBC account. ContactPad controls your Vonage devices (it is not a browser softphone).</p>
      <div className="vonage-dialer-container" style={{ width: '100%', height: 420 }} />
    </div>
  );
}
