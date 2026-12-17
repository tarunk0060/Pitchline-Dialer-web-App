import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Pencil, Play, Pause, Download } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Skeleton, ErrorMessage, StatusBadge, DataTable, Badge, Select, useUi, Tabs } from '../components/ui';
import CampaignForm from '../components/CampaignForm';
import { fmtDate, fmtDateTime, titleCase, daysAgoISO, todayISO } from '../utils/format';

export default function CampaignDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useUi();
  const { data: c, loading, error, reload } = useApi(`/campaigns/${id}`);
  const t = useTableState({ pageSize: 25 });
  const q = useApi(`/campaigns/${id}/leads`, t.params);
  const perf = useApi('/reports/campaign', { campaignId: id, from: daysAgoISO(29), to: todayISO() }, { enabled: can('reports.view_all') || can('reports.view_team') });
  const [edit, setEdit] = useState(false);
  const [tab, setTab] = useState('queue');
  if (loading && !c) return <Skeleton rows={8} />;
  if (error) return <ErrorMessage error={error} onRetry={reload} />;
  if (!c) return null;
  const setStatus = async (status) => { try { await api.put(`/campaigns/${c.id}`, { status }); toast(`Campaign ${status}`); reload(); } catch (e) { toast(errorMessage(e), 'error'); } };
  const p = perf.data && perf.data.rows[0];
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{c.name} <StatusBadge status={c.status} />{c.is_demo && <Badge tone="amber">Demo</Badge>}</span>} subtitle={c.description}
        actions={can('campaigns.manage') && <>
          {c.status === 'active' ? <button className="btn-secondary" onClick={() => setStatus('paused')}><Pause size={16} />Pause</button> : ['draft', 'paused'].includes(c.status) && <button className="btn-secondary" onClick={() => setStatus('active')}><Play size={16} />Activate</button>}
          <button className="btn-primary" onClick={() => setEdit(true)}><Pencil size={16} />Edit</button>
        </>} />
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <Card title="Schedule"><div className="space-y-1 text-sm"><div>{c.start_date ? fmtDate(c.start_date) : 'No start'} → {c.end_date ? fmtDate(c.end_date) : 'No end'}</div><div>{c.calling_hours_start}–{c.calling_hours_end} IST</div><div className="text-xs text-slate-500">Days: {(c.calling_days || []).map((d) => ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d]).join(', ')}</div></div></Card>
        <Card title="Rules"><div className="space-y-1 text-sm"><div>{c.max_attempts} attempts · retry after {c.retry_interval_minutes} min</div><div>{titleCase(c.dialing_mode)} mode · {titleCase(c.distribution_method)} distribution</div><div>Auto-dial: {c.auto_dial_enabled ? `on (${c.auto_dial_delay_seconds}s)` : 'off'} · Disposition {c.require_disposition ? 'required' : 'optional'}</div><div>Daily target: {c.daily_target}</div></div></Card>
        <Card title="Queue"><div className="grid grid-cols-2 gap-1 text-sm">{[['Total', c.queue.total], ['Ready', c.queue.ready], ['Pending', c.queue.pending], ['In progress', c.queue.inProgress], ['Completed', c.queue.completed], ['Exhausted', c.queue.exhausted], ['DNC', c.queue.doNotCall]].map(([l, v]) => <div key={l}><span className="text-slate-500">{l}: </span><b>{v}</b></div>)}</div></Card>
        <Card title="Team & script"><div className="text-sm"><div className="mb-1 flex flex-wrap gap-1">{c.agents.map((a) => <Badge key={a.id}>{a.first_name} {a.last_name}</Badge>)}</div><div className="text-xs text-slate-500">Script: {c.script ? c.script.name : 'Default'}</div><div className="text-xs text-slate-500">Dispositions: {c.dispositions.length ? c.dispositions.length : 'all active'}</div></div></Card>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'queue', label: 'Lead queue' }, ...(perf.data ? [{ value: 'perf', label: 'Performance (30 days)' }] : [])]} />
      {tab === 'queue' && <>
        <div className="mb-2 flex gap-2"><Select className="w-48" value={t.state.status || ''} onChange={(e) => t.set({ status: e.target.value })} placeholder="All statuses" options={['pending', 'in_progress', 'completed', 'exhausted', 'do_not_call']} aria-label="Queue status" /><Link to="/leads" className="btn-secondary">Add leads from Leads page</Link></div>
        <DataTable rows={q.data} meta={q.meta} loading={q.loading} error={q.error} onPage={t.setPage} columns={[
          { key: 'lead', label: 'Lead', render: (r) => r.lead ? <Link className="text-brand-700" to={`/leads/${r.lead.id}`}>{r.lead.customer_name}<span className="block text-xs text-slate-500">{r.lead.business_name} · {r.lead.phone}</span></Link> : '—' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'attempts', label: 'Attempts', render: (r) => `${r.attempts}/${c.max_attempts}` },
          { key: 'next_attempt_at', label: 'Next attempt', render: (r) => (r.next_attempt_at ? fmtDateTime(r.next_attempt_at) : '—') },
          { key: 'assignee', label: 'Assigned', render: (r) => (r.assignee ? r.assignee.first_name : 'Any agent') },
          { key: 'locked', label: 'Reserved', render: (r) => (r.locked_by_user_id ? <Badge tone="blue">In use</Badge> : '') },
        ]} />
      </>}
      {tab === 'perf' && p && <Card><div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-6">{Object.entries(p).filter(([k]) => k !== 'name').map(([k, v]) => <div key={k}><div className="text-xs text-slate-500">{titleCase(k)}</div><div className="text-lg font-semibold">{String(v)}</div></div>)}</div>
        {can('reports.export') && <button className="btn-secondary mt-3" onClick={() => downloadFile('/reports/campaign', { campaignId: id, from: daysAgoISO(29), to: todayISO(), format: 'xlsx' })}><Download size={14} />Export</button>}</Card>}
      <CampaignForm open={edit} onClose={() => setEdit(false)} campaign={c} onSaved={reload} />
    </div>
  );
}
