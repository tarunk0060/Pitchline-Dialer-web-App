import { useEffect, useState } from 'react';
import api, { errorMessage } from '../services/api';
import { Modal, Field, Select, useUi } from './ui';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];

export default function CampaignForm({ open, onClose, campaign, onSaved }) {
  const { toast } = useUi();
  const [f, setF] = useState(null);
  const [agents, setAgents] = useState([]); const [scripts, setScripts] = useState([]); const [dispositions, setDispositions] = useState([]);
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    api.get('/employees/options').then((r) => setAgents(r.data.data.filter((u) => ['sales_agent', 'team_leader'].includes(u.role))));
    api.get('/settings/scripts').then((r) => setScripts(r.data.data)).catch(() => {});
    api.get('/calls/dispositions').then((r) => setDispositions(r.data.data));
    setF(campaign ? { ...campaign, agent_ids: (campaign.agents || []).map((a) => a.id), disposition_ids: (campaign.dispositions || []).map((d) => d.id), script_id: campaign.script_id || '' }
      : { name: '', description: '', status: 'draft', priority: 'medium', start_date: '', end_date: '', calling_hours_start: '09:00', calling_hours_end: '20:00', calling_days: [1, 2, 3, 4, 5, 6], max_attempts: 3, retry_interval_minutes: 120, daily_target: 60, dialing_mode: 'preview', auto_dial_enabled: false, auto_dial_delay_seconds: 10, require_disposition: true, distribution_method: 'round_robin', script_id: '', agent_ids: [], disposition_ids: [] });
  }, [open, campaign]);
  if (!f) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    setBusy(true); setErr(null);
    const body = {
      name: f.name, description: f.description || null, status: f.status, priority: f.priority, start_date: f.start_date || null, end_date: f.end_date || null,
      calling_hours_start: f.calling_hours_start, calling_hours_end: f.calling_hours_end, calling_days: f.calling_days.map(Number), max_attempts: Number(f.max_attempts),
      retry_interval_minutes: Number(f.retry_interval_minutes), daily_target: Number(f.daily_target), dialing_mode: f.dialing_mode, auto_dial_enabled: !!f.auto_dial_enabled,
      auto_dial_delay_seconds: Number(f.auto_dial_delay_seconds), require_disposition: !!f.require_disposition, distribution_method: f.distribution_method,
      script_id: f.script_id ? Number(f.script_id) : null, agent_ids: f.agent_ids.map(Number), disposition_ids: f.disposition_ids.map(Number),
    };
    try { const r = campaign ? await api.put(`/campaigns/${campaign.id}`, body) : await api.post('/campaigns', body); toast('Campaign saved'); onSaved && onSaved(r.data.data); onClose(); }
    catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const toggle = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  return (
    <Modal open={open} onClose={onClose} title={campaign ? `Edit ${campaign.name}` : 'New campaign'} size="xl" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !f.name} onClick={save}>Save campaign</button></>}>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Name *" className="md:col-span-2"><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')} options={['draft', 'active', 'paused', 'completed', 'archived']} /></Field>
        <Field label="Description" className="md:col-span-3"><textarea className="input" value={f.description || ''} onChange={set('description')} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={set('priority')} options={['low', 'medium', 'high', 'urgent']} /></Field>
        <Field label="Start date"><input type="date" className="input" value={f.start_date || ''} onChange={set('start_date')} /></Field>
        <Field label="End date"><input type="date" className="input" value={f.end_date || ''} onChange={set('end_date')} /></Field>
        <Field label="Calling hours from (IST)"><input type="time" className="input" value={f.calling_hours_start} onChange={set('calling_hours_start')} /></Field>
        <Field label="Calling hours to (IST)"><input type="time" className="input" value={f.calling_hours_end} onChange={set('calling_hours_end')} /></Field>
        <div><span className="label">Calling days</span><div className="flex flex-wrap gap-1">{DAYS.map(([d, l]) => <button type="button" key={d} onClick={() => toggle('calling_days', d)} className={`chip ${f.calling_days.includes(d) ? 'chip-on' : ''}`}>{l}</button>)}</div></div>
        <Field label="Max attempts per lead"><input type="number" min="1" max="20" className="input" value={f.max_attempts} onChange={set('max_attempts')} /></Field>
        <Field label="Retry interval (minutes)"><input type="number" min="5" className="input" value={f.retry_interval_minutes} onChange={set('retry_interval_minutes')} /></Field>
        <Field label="Daily calling target"><input type="number" min="0" className="input" value={f.daily_target} onChange={set('daily_target')} /></Field>
        <Field label="Dialing mode"><Select value={f.dialing_mode} onChange={set('dialing_mode')} options={[{ value: 'preview', label: 'Preview' }, { value: 'power', label: 'Power' }]} /></Field>
        <Field label="Lead distribution"><Select value={f.distribution_method} onChange={set('distribution_method')} options={[{ value: 'manual', label: 'Manual' }, { value: 'round_robin', label: 'Round-robin' }, { value: 'workload', label: 'Workload-based' }]} /></Field>
        <Field label="Call script"><Select value={f.script_id} onChange={set('script_id')} placeholder="Default script" options={scripts.map((s) => ({ value: s.id, label: s.name }))} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.require_disposition} onChange={set('require_disposition')} />Require disposition before next lead</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.auto_dial_enabled} onChange={set('auto_dial_enabled')} disabled={f.dialing_mode !== 'power'} />Auto-dial in power mode</label>
        <Field label="Auto-dial delay (s)" hint="Only works after an admin sets “auto-dial verified” in Settings → Calling"><input type="number" min="3" max="120" className="input" value={f.auto_dial_delay_seconds} onChange={set('auto_dial_delay_seconds')} disabled={!f.auto_dial_enabled} /></Field>
        <div className="md:col-span-3"><span className="label">Assigned employees ({f.agent_ids.length})</span><div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded border border-slate-200 p-2 dark:border-slate-800 md:grid-cols-4">{agents.map((a) => <label key={a.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.agent_ids.includes(a.id)} onChange={() => toggle('agent_ids', a.id)} />{a.name}</label>)}</div></div>
        <div className="md:col-span-3"><span className="label">Campaign dispositions (none selected = all active dispositions)</span><div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded border border-slate-200 p-2 dark:border-slate-800 md:grid-cols-4">{dispositions.map((d) => <label key={d.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.disposition_ids.includes(d.id)} onChange={() => toggle('disposition_ids', d.id)} />{d.name}</label>)}</div></div>
        {err && <p className="text-sm text-red-600 md:col-span-3" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}
