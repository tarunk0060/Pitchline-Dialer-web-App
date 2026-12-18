import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Phone, Play, Pause, Square, SkipForward, RotateCcw, Save, CalendarPlus, Building2, MapPin, Factory, IndianRupee, History, BookOpen, HelpCircle, ShieldAlert, Megaphone, Flag } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useCall } from '../context/CallContext';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Tabs, Badge, StatusBadge, EmptyState, Skeleton, Field, Select, useUi, Notice, Modal, Avatar } from '../components/ui';
import { CallControls, CallStateBadge, CallTimer, DispositionForm, ContactPadPanel, Keypad, RecordingIndicator } from '../components/call';
import { fmtDateTime, fmtDuration, fmtINR, titleCase, toLocalInput, fromLocalInput } from '../utils/format';
import { ACTIVE_STATES, COUNTRY_CODES } from '../constants';

const draftKey = (id) => `bd-notes-${id}`;
const readDraft = (id) => { try { return window.sessionStorage.getItem(draftKey(id)) || ''; } catch { return ''; } };
const writeDraft = (id, v) => { try { window.sessionStorage.setItem(draftKey(id), v); } catch { /* storage unavailable */ } };

function InfoRow({ icon: Icon, label, value }) {
  return <div className="flex items-start gap-2 py-1 text-sm"><Icon size={14} className="mt-0.5 shrink-0 text-slate-400" /><span className="w-28 shrink-0 text-slate-500">{label}</span><span className="min-w-0 break-words font-medium">{value || '—'}</span></div>;
}

/** Three-column workspace shown during (and right after) a call. */
export function CallWorkspace({ call }) {
  const { toast } = useUi();
  const [lead, setLead] = useState(null);
  const [meta, setMeta] = useState(null);
  const [script, setScript] = useState(null);
  const [notes, setNotes] = useState(() => readDraft(call.id));
  const [requirements, setRequirements] = useState('');
  const [scriptTab, setScriptTab] = useState('script');
  const [fu, setFu] = useState({ title: '', due: toLocalInput(new Date(Date.now() + 86400000)) });
  const [edit, setEdit] = useState({});
  const [escalate, setEscalate] = useState(false);
  const [reason, setReason] = useState('');
  const loadLead = useCallback(() => { if (call.lead_id) api.get(`/leads/${call.lead_id}`).then((r) => { setLead(r.data.data); setEdit({ business_name: r.data.data.business_name || '', industry: r.data.data.industry || '', city: r.data.data.city || '', funding_requirement: r.data.data.funding_requirement || '', funding_purpose: r.data.data.funding_purpose || '', interested_services: r.data.data.interested_services || [] }); }).catch(() => setLead(null)); }, [call.lead_id]);
  useEffect(() => { loadLead(); }, [loadLead]);
  useEffect(() => {
    api.get('/leads/meta').then((r) => setMeta(r.data.data)).catch(() => {});
    const loadScript = async () => {
      if (call.campaign_id) { const c = await api.get(`/campaigns/${call.campaign_id}`).catch(() => null); if (c && c.data.data.script) return setScript(c.data.data.script); }
      const all = await api.get('/settings/scripts').catch(() => null);
      return setScript(all ? all.data.data.find((s) => s.is_active) : null);
    };
    loadScript();
  }, [call.campaign_id]);
  useEffect(() => { writeDraft(call.id, notes); }, [call.id, notes]);

  const saveNote = async (text, label) => {
    if (!lead || !text.trim()) return;
    try { await api.post(`/leads/${lead.id}/notes`, { body: label ? `${label}: ${text}` : text }, { params: { callId: call.id } }); toast('Saved to lead history'); }
    catch (err) { toast(errorMessage(err), 'error'); }
  };
  const saveLead = async () => {
    try { await api.put(`/leads/${lead.id}`, { ...edit, funding_requirement: edit.funding_requirement === '' ? null : Number(edit.funding_requirement) }); toast('Lead updated'); loadLead(); }
    catch (err) { toast(errorMessage(err), 'error'); }
  };
  const scheduleFollowUp = async () => {
    try { await api.post('/follow-ups', { lead_id: lead ? lead.id : null, title: fu.title || `Follow up${lead ? ` with ${lead.customer_name}` : ''}`, due_at: fromLocalInput(fu.due) }); toast('Follow-up scheduled'); setFu({ ...fu, title: '' }); }
    catch (err) { toast(errorMessage(err), 'error'); }
  };
  const active = ACTIVE_STATES.includes(call.status);
  const prioritizeCall = active || call.disposition_status === 'pending';
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
      {/* Left: customer */}
      <div className={`space-y-4 ${prioritizeCall ? 'order-last xl:order-none' : ''}`}>
        <Card title="Customer">
          <div className="mb-2"><div className="text-lg font-semibold">{call.customer_name || 'Unknown caller'}</div><div className="font-mono text-sm text-slate-500">{call.customer_number}</div></div>
          {lead ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <InfoRow icon={Building2} label="Company" value={lead.business_name} />
              <InfoRow icon={Factory} label="Industry" value={lead.industry} />
              <InfoRow icon={MapPin} label="Location" value={[lead.city, lead.state].filter(Boolean).join(', ')} />
              <InfoRow icon={Megaphone} label="Campaign" value={lead.campaign && lead.campaign.name} />
              <div className="flex items-center gap-2 py-1.5 text-sm"><Flag size={14} className="text-slate-400" /><span className="w-28 text-slate-500">Lead status</span>{lead.stage && <Badge tone="blue">{lead.stage.name}</Badge>}</div>
              <div className="pt-2"><Link to={`/leads/${lead.id}`} className="text-xs font-medium text-brand-700">Open full lead record</Link></div>
              {lead.dnc && <Notice tone="amber">This number is on the Do Not Call list.</Notice>}
            </div>
          ) : <p className="text-sm text-slate-500">{call.lead_id ? 'Loading…' : 'No lead is linked to this number.'}</p>}
        </Card>
        <Card title="Previous calls" bodyClass="p-0">
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {(lead ? lead.calls : []).filter((c) => c.id !== call.id).map((c) => (
              <li key={c.id} className="px-4 py-2 text-sm"><div className="flex justify-between"><span>{c.direction === 'inbound' ? '↙' : '↗'} {fmtDateTime(c.started_at)}</span><StatusBadge status={c.status} /></div><div className="text-xs text-slate-500">{c.agent ? `${c.agent.first_name}` : ''} · {fmtDuration(c.talk_duration_seconds)} · {c.disposition && c.disposition.type ? c.disposition.type.name : 'No disposition'}</div></li>
            ))}
            {(!lead || lead.calls.filter((c) => c.id !== call.id).length === 0) && <li className="px-4 py-4 text-center text-xs text-slate-500">No previous calls</li>}
          </ul>
        </Card>
      </div>

      {/* Centre: call */}
      <div className={`space-y-4 ${prioritizeCall ? 'order-first xl:order-none xl:sticky xl:top-14 xl:self-start' : ''}`}>
        <Card title={<span className="flex items-center gap-2">{call.direction === 'inbound' ? 'Incoming call' : 'Outgoing call'} <CallStateBadge status={call.status} /> <RecordingIndicator call={call} /></span>} actions={active && ['connected', 'on_hold'].includes(call.status) ? <span className="text-lg"><CallTimer call={call} /></span> : <span className="text-sm text-slate-500">{fmtDuration(call.talk_duration_seconds)} talk</span>}>
          {active ? (
            <>
              <div className="mb-4 flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <Avatar name={call.customer_name || '#'} size={44} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold">{call.customer_name || 'Unknown caller'}</div>
                  <div className="truncate font-mono text-[12px] text-slate-500 dark:text-slate-400">{call.customer_number}</div>
                </div>
              </div>
              <CallControls call={call} />
            </>
          ) : call.disposition_status === 'pending' ? <DispositionForm call={call} compact /> : <p className="text-sm text-slate-500">Call ended · disposition {call.disposition_status.replace('_', ' ')}.</p>}
          {active && <button className="btn-ghost mt-2 text-xs" onClick={() => setEscalate(true)}><ShieldAlert size={14} />Escalate to team leader</button>}
        </Card>
        <Card title="Conversation notes" actions={<button className="btn-secondary px-2 py-1 text-xs" disabled={!lead || !notes.trim()} onClick={() => saveNote(notes, 'Call note')}><Save size={14} />Save now</button>}>
          <textarea className="input min-h-[110px]" placeholder="Notes are kept as a draft automatically and can be saved without ending the call." value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Conversation notes" />
          <div className="mt-3"><label className="label">Consultation requirements</label>
            <div className="flex gap-2"><textarea className="input min-h-[60px]" value={requirements} onChange={(e) => setRequirements(e.target.value)} placeholder="e.g. needs working capital for new orders, wants subsidy guidance" /><button className="btn-secondary self-start" disabled={!lead || !requirements.trim()} onClick={() => { saveNote(requirements, 'Consultation requirements'); setRequirements(''); }}>Save</button></div>
          </div>
        </Card>
        <Card title="Guidance" bodyClass="p-0">
          <div className="px-4 pt-4"><div className="segmented flex" role="tablist">
            {[['script', 'Script', BookOpen], ['faq', 'FAQs', HelpCircle], ['objections', 'Objections', ShieldAlert]].map(([k, l, I]) => <button key={k} role="tab" aria-selected={scriptTab === k} onClick={() => setScriptTab(k)} className={`segment flex items-center justify-center gap-1.5 ${scriptTab === k ? 'segment-active' : ''}`}><I size={13} />{l}</button>)}
          </div></div>
          <div className="max-h-72 overflow-y-auto p-4 text-sm">
            {!script ? <p className="text-slate-500">No call script configured. Admins can add scripts in Settings → Scripts.</p> : scriptTab === 'script' ? <pre className="whitespace-pre-wrap font-sans">{script.content}</pre>
              : scriptTab === 'faq' ? (script.faqs || []).map((f, i) => <div key={i} className="mb-3"><div className="font-medium">{f.question}</div><div className="text-slate-600 dark:text-slate-300">{f.answer}</div></div>)
                : (script.objections || []).map((o, i) => <div key={i} className="mb-3"><div className="font-medium">“{o.objection}”</div><div className="text-slate-600 dark:text-slate-300">{o.response}</div></div>)}
          </div>
        </Card>
      </div>

      {/* Right: business, follow-up, update */}
      <div className="space-y-4">
        <Card title="Business & funding">
          {lead ? (
            <div className="space-y-2">
              <InfoRow icon={Building2} label="Business type" value={lead.business_type} />
              <InfoRow icon={Factory} label="Turnover" value={lead.annual_turnover_range} />
              <InfoRow icon={History} label="Business age" value={lead.business_age} />
              <InfoRow icon={Flag} label="MSME / Udyam" value={titleCase(lead.msme_registration_status)} />
              <InfoRow icon={IndianRupee} label="Funding need" value={lead.funding_requirement ? fmtINR(lead.funding_requirement) : null} />
              <InfoRow icon={IndianRupee} label="Purpose" value={lead.funding_purpose} />
              <InfoRow icon={IndianRupee} label="Existing loans" value={lead.existing_loan_info} />
            </div>
          ) : <p className="text-sm text-slate-500">—</p>}
        </Card>
        {lead && (
          <Card title="Update lead information">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Business name" className="col-span-2"><input className="input" value={edit.business_name} onChange={(e) => setEdit({ ...edit, business_name: e.target.value })} /></Field>
              <Field label="Industry"><input className="input" value={edit.industry} onChange={(e) => setEdit({ ...edit, industry: e.target.value })} /></Field>
              <Field label="City"><input className="input" value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field>
              <Field label="Funding requirement (₹)"><input className="input" type="number" min="0" value={edit.funding_requirement} onChange={(e) => setEdit({ ...edit, funding_requirement: e.target.value })} /></Field>
              <Field label="Purpose"><input className="input" value={edit.funding_purpose} onChange={(e) => setEdit({ ...edit, funding_purpose: e.target.value })} /></Field>
              <div className="col-span-2"><span className="label">Interested services</span>
                <div className="flex flex-wrap gap-1">{(meta ? meta.services : []).map((s) => { const on = (edit.interested_services || []).includes(s); return <button type="button" key={s} onClick={() => setEdit({ ...edit, interested_services: on ? edit.interested_services.filter((x) => x !== s) : [...(edit.interested_services || []), s] })} className={`chip ${on ? 'chip-on' : ''}`}>{s}</button>; })}</div>
              </div>
            </div>
            <button className="btn-primary mt-3 w-full" onClick={saveLead}><Save size={14} />Save lead</button>
          </Card>
        )}
        <Card title="Schedule follow-up">
          <div className="space-y-2">
            <input className="input" placeholder="Title (optional)" value={fu.title} onChange={(e) => setFu({ ...fu, title: e.target.value })} />
            <input type="datetime-local" className="input" value={fu.due} onChange={(e) => setFu({ ...fu, due: e.target.value })} aria-label="Follow-up time (IST)" />
            <button className="btn-secondary w-full" onClick={scheduleFollowUp}><CalendarPlus size={14} />Schedule</button>
          </div>
        </Card>
      </div>
      <Modal open={escalate} onClose={() => setEscalate(false)} title="Escalate to team leader" size="sm" footer={<><button className="btn-secondary" onClick={() => setEscalate(false)}>Cancel</button><button className="btn-primary" disabled={!reason.trim()} onClick={async () => { try { await api.post('/monitoring/escalations', { lead_id: call.lead_id, call_id: call.id, reason }); toast('Escalation sent'); setEscalate(false); setReason(''); } catch (err) { toast(errorMessage(err), 'error'); } }}>Send</button></>}>
        <textarea className="input min-h-[90px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What needs approval or help?" />
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ campaign session (preview / power) */
function CampaignDialing() {
  const { toast } = useUi();
  const { dial, dialing, activeCall, undisposed, capabilities } = useCall();
  const [campaigns, setCampaigns] = useState(null);
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState('preview');
  const [cur, setCur] = useState(null);
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState(null);
  const timer = useRef(null);
  const load = useCallback(() => api.get('/campaigns/sessions/current').then((r) => setCur(r.data.data)).catch(() => setCur(null)), []);
  useEffect(() => { api.get('/campaigns', { params: { status: 'active', pageSize: 100 } }).then((r) => setCampaigns(r.data.data)).catch(() => setCampaigns([])); load(); }, [load]);
  const session = cur && cur.session;
  const cl = cur && cur.campaignLead;
  const call = async (fn) => { setBusy(true); try { await fn(); } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); } };
  const next = (skip) => call(async () => { const r = await api.post(`/campaigns/sessions/${session.id}/next`, null, { params: skip ? { skip: true } : {} }); setCur((prev) => ({ ...r.data.data, session: { ...r.data.data.session, campaign: prev && prev.session ? prev.session.campaign : null } })); if (!r.data.data.campaignLead) toast('No eligible leads in the queue right now', 'info'); });

  // Power mode: once the disposition is submitted, load the next eligible lead automatically.
  const prevUndisposed = useRef(undisposed.length);
  useEffect(() => {
    if (session && session.status === 'active' && session.mode === 'power' && !activeCall && prevUndisposed.current > 0 && undisposed.length === 0) next(false);
    prevUndisposed.current = undisposed.length;
  }, [undisposed.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Optional auto-dial (disabled unless the campaign enables it AND an admin verified the telephony setup).
  useEffect(() => {
    clearInterval(timer.current); setCountdown(null);
    if (!cur || !cur.autoDial || !cur.autoDial.enabled || !cl || activeCall || session.status !== 'active' || cl.attempts > 0) return undefined;
    let n = cur.autoDial.delaySeconds; setCountdown(n);
    timer.current = setInterval(() => { n -= 1; setCountdown(n); if (n <= 0) { clearInterval(timer.current); setCountdown(null); dial({ campaignLeadId: cl.id }); } }, 1000);
    return () => clearInterval(timer.current);
  }, [cl && cl.id, activeCall, session && session.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (campaigns === null) return <Skeleton rows={4} />;
  if (!session) {
    return (
      <Card title="Start a campaign session">
        {!campaigns.length ? <EmptyState title="No active campaigns assigned to you" /> : (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Campaign"><Select value={selected} onChange={(e) => setSelected(e.target.value)} placeholder="Select campaign" options={campaigns.map((c) => ({ value: c.id, label: `${c.name} (${c.queue.ready} ready)` }))} /></Field>
            <Field label="Mode"><Select value={mode} onChange={(e) => setMode(e.target.value)} options={[{ value: 'preview', label: 'Preview — review, then call' }, { value: 'power', label: 'Power — next lead loads after disposition' }]} /></Field>
            <button className="btn-primary" disabled={!selected || busy} onClick={() => call(async () => { const s = await api.post(`/campaigns/${selected}/sessions`, { mode }); await api.post(`/campaigns/sessions/${s.data.data.id}/next`).catch(() => {}); await load(); })}><Play size={16} />Start session</button>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">Predictive dialing is not used. Automatic dialing stays off unless the campaign enables it and an administrator has verified the telephony setup.</p>
      </Card>
    );
  }
  const s = cur.stats;
  const lastAttemptFailed = cl && cl.attempts > 0 && !activeCall;
  return (
    <div className="space-y-4">
      <Card title={<span className="flex items-center gap-2">{cur.session.campaign ? cur.session.campaign.name : 'Campaign'} <StatusBadge status={session.status} /> <Badge tone="blue">{titleCase(session.mode)}</Badge></span>}
        actions={<>
          {session.status === 'active' ? <button className="btn-secondary" disabled={busy} onClick={() => call(async () => { await api.post(`/campaigns/sessions/${session.id}/pause`); await load(); })}><Pause size={14} />Pause</button>
            : <button className="btn-secondary" disabled={busy} onClick={() => call(async () => { await api.post(`/campaigns/sessions/${session.id}/resume`); await load(); })}><Play size={14} />Resume</button>}
          <button className="btn-secondary" disabled={busy || !!activeCall} onClick={() => call(async () => { await api.post(`/campaigns/sessions/${session.id}/stop`); setCur(null); })}><Square size={14} />Stop</button>
        </>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[['Remaining', s.pending + s.inProgress], ['Ready now', s.ready], ['Completed calls (session)', session.calls_completed], ['Completed leads', s.completed], ['Exhausted / DNC', s.exhausted + s.doNotCall]].map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"><div className="text-xs text-slate-500">{l}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>)}
        </div>
      </Card>
      {undisposed.length > 0 && <Notice tone="amber">Submit the disposition for your last call to continue (<Link className="underline" to="/dialer?tab=undisposed">open</Link>).</Notice>}
      {!cl ? (
        <Card><EmptyState title="No lead reserved" message="Load the next eligible lead from the queue." action={<button className="btn-primary" disabled={busy || session.status !== 'active' || undisposed.length > 0} onClick={() => next(false)}><SkipForward size={16} />Next lead</button>} /></Card>
      ) : (
        <Card title="Lead preview" actions={<>
          <button className="btn-secondary" disabled={busy || !!activeCall || session.status !== 'active'} onClick={() => next(true)}><SkipForward size={14} />Skip</button>
          {lastAttemptFailed ? <button className="btn-secondary" disabled={dialing || !!activeCall} onClick={() => dial({ campaignLeadId: cl.id })} title="Retry is allowed only after the campaign retry interval"><RotateCcw size={14} />Retry call</button> : null}
          <button className="btn-success" disabled={dialing || !!activeCall || session.status !== 'active' || undisposed.length > 0} onClick={() => { clearInterval(timer.current); setCountdown(null); dial({ campaignLeadId: cl.id }); }}><Phone size={16} />{countdown !== null ? `Calling in ${countdown}s` : 'Call now'}</button>
          {countdown !== null && <button className="btn-ghost" onClick={() => { clearInterval(timer.current); setCountdown(null); }}>Cancel auto-dial</button>}
        </>}>
          <div className="grid gap-4 md:grid-cols-3">
            <div><div className="text-lg font-semibold">{cl.lead.customer_name}</div><div className="font-mono text-sm text-slate-500">{cl.lead.phone}</div><div className="mt-1 flex flex-wrap gap-1">{cl.lead.stage && <Badge tone="blue">{cl.lead.stage.name}</Badge>}<Badge>{titleCase(cl.lead.priority)} priority</Badge><Badge>Attempt {cl.attempts + 1} of {cl.campaign.max_attempts}</Badge></div></div>
            <div className="text-sm"><InfoRow icon={Building2} label="Business" value={cl.lead.business_name} /><InfoRow icon={Factory} label="Industry" value={cl.lead.industry} /><InfoRow icon={MapPin} label="Location" value={[cl.lead.city, cl.lead.state].filter(Boolean).join(', ')} /></div>
            <div className="text-sm"><InfoRow icon={IndianRupee} label="Funding need" value={cl.lead.funding_requirement ? fmtINR(cl.lead.funding_requirement) : null} /><InfoRow icon={IndianRupee} label="Purpose" value={cl.lead.funding_purpose} /><InfoRow icon={History} label="Last contacted" value={cl.lead.last_contacted_at ? fmtDateTime(cl.lead.last_contacted_at) : 'Never'} /></div>
          </div>
          <Link to={`/leads/${cl.lead.id}`} className="mt-2 inline-block text-xs font-medium text-brand-700">Full lead record</Link>
        </Card>
      )}
      {capabilities && capabilities.mode === 'live' && <p className="text-xs text-slate-500">Live mode: Vonage rings your extension first; answer it to connect the customer.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function Dialer() {
  const { activeCall, undisposed, dial, dialing, capabilities } = useCall();
  const { can, user } = useAuth();
  const { toast } = useUi();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || (activeCall ? 'workspace' : 'manual'));
  const [viewCall, setViewCall] = useState(null);
  const [country, setCountry] = useState('IN');
  const [number, setNumber] = useState('');
  useEffect(() => { if (activeCall) { setTab('workspace'); setViewCall(activeCall); } }, [activeCall && activeCall.id]);
  useEffect(() => { if (activeCall && viewCall && activeCall.id === viewCall.id) setViewCall(activeCall); }, [activeCall]); // keep latest state
  useEffect(() => { const id = params.get('call'); if (id && (!viewCall || String(viewCall.id) !== id)) api.get(`/calls/${id}`).then((r) => { setViewCall(r.data.data); setTab('workspace'); }).catch(() => {}); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const dialCode = (COUNTRY_CODES.find((c) => c.code === country) || COUNTRY_CODES[0]).dial;
  const current = activeCall || viewCall;
  const tabs = [{ value: 'manual', label: 'Manual dialer' }, ...(can('campaigns.work') ? [{ value: 'campaign', label: 'Preview / Power dialer' }] : []), { value: 'workspace', label: 'Call workspace' }, { value: 'undisposed', label: 'Undisposed calls', count: undisposed.length }];
  return (
    <div>
      <PageHeader title="Dialer" subtitle={capabilities ? (capabilities.demo ? 'Mock mode: calls are simulated for demonstration.' : `Live mode via Vonage click-to-dial from extension ${user.extension ? user.extension.extension_number : '(not mapped)'}.`) : ''}
        actions={capabilities && capabilities.demo && can('calls.mock_incoming') && <button className="btn-secondary" onClick={async () => { try { await api.post('/calls/mock/incoming', {}); toast('Simulated incoming call on its way', 'info'); } catch (err) { toast(errorMessage(err), 'error'); } }}>Simulate incoming call</button>} />
      <Tabs tabs={tabs} value={tab} onChange={(v) => { setTab(v); setParams({ tab: v }); }} />
      {tab === 'manual' && (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <Card title="Manual dial">
            <div className="space-y-3">
              <div className="flex gap-2">
                <select className="input w-28" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country code">{COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.name} {c.dial}</option>)}</select>
                <input className="input font-mono text-lg" inputMode="tel" value={number} onChange={(e) => setNumber(e.target.value.replace(/[^\d+]/g, ''))} placeholder="98XXXXXXXX" aria-label="Phone number" onKeyDown={(e) => { if (e.key === 'Enter' && number) dial({ phone: number.startsWith('+') ? number : `${dialCode}${number}` }); }} />
              </div>
              <Keypad onKey={(k) => setNumber((n) => n + k)} />
              <div className="grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={() => setNumber('')}>Clear</button><button className="btn-success" disabled={!number || dialing || !!activeCall} onClick={() => dial({ phone: number.startsWith('+') ? number : `${dialCode}${number.replace(/^0+/, '')}` })}><Phone size={16} />{dialing ? 'Placing…' : 'Call'}</button></div>
              <p className="text-xs text-slate-500">Numbers are validated and checked against the Do Not Call list before dialing. India (+91) is the default country code.</p>
            </div>
          </Card>
          <div className="space-y-4">
            {current ? <Card title="Current call"><div className="flex items-center justify-between"><div><div className="font-semibold">{current.customer_name || current.customer_number}</div><CallStateBadge status={current.status} /></div><button className="btn-primary" onClick={() => setTab('workspace')}>Open workspace</button></div></Card> : <Card><EmptyState icon={Phone} title="No active call" message="Dial a number, call a lead from Leads, or start a campaign session." /></Card>}
            <ContactPadPanel />
          </div>
        </div>
      )}
      {tab === 'campaign' && <CampaignDialing />}
      {tab === 'workspace' && (current ? <CallWorkspace key={current.id} call={current} /> : <Card><EmptyState title="No call selected" message="The workspace opens automatically when a call starts." /></Card>)}
      {tab === 'undisposed' && (
        <Card title="Calls awaiting disposition" bodyClass="p-0">
          {!undisposed.length ? <EmptyState title="All calls have been dispositioned" /> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {undisposed.map((c) => <UndisposedRow key={c.id} call={c} />)}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

function UndisposedRow({ call }) {
  const [open, setOpen] = useState(false);
  const { markDisposed } = useCall();
  const { toast } = useUi();
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><div className="font-medium">{call.customer_name || call.customer_number}</div><div className="text-xs text-slate-500">{fmtDateTime(call.started_at)} · {call.direction} · <CallStateBadge status={call.status} /> · {fmtDuration(call.talk_duration_seconds)} {call.campaign ? `· ${call.campaign.name}` : ''}</div></div>
        <div className="flex gap-2">
          {!call.campaign_id && <button className="btn-ghost text-xs" onClick={async () => { try { await api.post(`/calls/${call.id}/disposition/skip`); markDisposed(call.id); } catch (err) { toast(errorMessage(err), 'error'); } }}>Not required</button>}
          <button className="btn-primary" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Dispose'}</button>
        </div>
      </div>
      {open && <div className="mt-3"><DispositionForm call={call} onDone={() => setOpen(false)} /></div>}
    </li>
  );
}
