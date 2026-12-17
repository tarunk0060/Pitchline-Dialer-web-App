import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Download, Phone, Disc3 } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useTableState, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, DataTable, Select, Field, Modal, StatusBadge, Badge, useUi, SearchBar } from '../components/ui';
import { AudioPlayer } from '../components/call';
import { fmtDateTime, fmtDuration, daysAgoISO, todayISO, titleCase } from '../utils/format';

export default function CallHistory() {
  const { can } = useAuth();
  const { dial, dialing } = useCall();
  const { toast } = useUi();
  const [sp] = useSearchParams();
  const t = useTableState({ sort: 'started_at', order: 'desc', from: daysAgoISO(6), to: todayISO(), status: sp.get('status') || '', direction: sp.get('direction') || '' });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, meta, loading, error, reload } = useApi('/calls', t.params);
  const [opts, setOpts] = useState({ users: [], campaigns: [], dispositions: [] });
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    Promise.all([api.get('/employees/options').catch(() => ({ data: { data: [] } })), api.get('/campaigns', { params: { pageSize: 200 } }), api.get('/calls/dispositions')])
      .then(([u, c, d]) => setOpts({ users: u.data.data, campaigns: c.data.data, dispositions: d.data.data })).catch(() => {});
    if (sp.get('callId')) api.get(`/calls/${sp.get('callId')}`).then((r) => setDetail(r.data.data)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const f = t.state;
  const columns = [
    { key: 'id', label: 'Call ID', render: (c) => <span className="font-mono text-xs">#{c.id}</span> },
    { key: 'started_at', label: 'Start', sortable: true, render: (c) => fmtDateTime(c.started_at, { seconds: true }) },
    { key: 'customer', label: 'Customer', render: (c) => <div><div className="font-medium">{c.customer_name || '—'}</div><div className="text-xs text-slate-500">{c.customer_number}</div></div> },
    { key: 'agent', label: 'Employee', render: (c) => (c.agent ? <div>{c.agent.first_name} {c.agent.last_name}<div className="text-xs text-slate-500">Ext {c.extension_number || '—'}</div></div> : '—') },
    { key: 'direction', label: 'Dir.', sortable: true, render: (c) => (c.direction === 'inbound' ? '↙ In' : '↗ Out') },
    { key: 'campaign', label: 'Campaign', render: (c) => (c.campaign ? c.campaign.name : '—') },
    { key: 'status', label: 'Status', sortable: true, render: (c) => <StatusBadge status={c.status} /> },
    { key: 'talk_duration_seconds', label: 'Talk', sortable: true, render: (c) => fmtDuration(c.talk_duration_seconds) },
    { key: 'total_duration_seconds', label: 'Total', sortable: true, render: (c) => fmtDuration(c.total_duration_seconds) },
    { key: 'disposition', label: 'Disposition', render: (c) => (c.disposition && c.disposition.type ? c.disposition.type.name : c.disposition_status === 'pending' ? <Badge tone="amber">Pending</Badge> : '—') },
    { key: 'rec', label: 'Rec.', render: (c) => (c.recording_available ? <Disc3 size={16} className="text-brand-600" aria-label="Recording available" /> : '') },
    { key: 'act', label: '', render: (c) => <button className="btn-ghost px-2 py-1" disabled={dialing} onClick={(e) => { e.stopPropagation(); dial({ callId: c.id }); }} title="Redial" aria-label="Redial"><Phone size={14} /></button> },
  ];
  return (
    <div>
      <PageHeader title="Call history" subtitle="Synchronised from provider events and the Vonage Reports API (live mode)"
        actions={can('calls.export') && <><button className="btn-secondary" onClick={() => downloadFile('/calls/export', { ...t.params, format: 'csv' }, 'call-history.csv').catch((e) => toast(errorMessage(e), 'error'))}><Download size={16} />CSV</button><button className="btn-secondary" onClick={() => downloadFile('/calls/export', { ...t.params, format: 'xlsx' }, 'call-history.xlsx').catch((e) => toast(errorMessage(e), 'error'))}><Download size={16} />Excel</button></>} />
      <div className="card mb-3 grid gap-3 p-3 sm:grid-cols-4 lg:grid-cols-8">
        <Field label="From"><input type="date" className="input" value={f.from || ''} onChange={(e) => t.set({ from: e.target.value })} /></Field>
        <Field label="To"><input type="date" className="input" value={f.to || ''} onChange={(e) => t.set({ to: e.target.value })} /></Field>
        {(can('calls.view_team') || can('calls.view_all')) && <Field label="Employee"><Select value={f.userId || ''} onChange={(e) => t.set({ userId: e.target.value })} placeholder="All" options={opts.users.map((u) => ({ value: u.id, label: u.name }))} /></Field>}
        <Field label="Campaign"><Select value={f.campaignId || ''} onChange={(e) => t.set({ campaignId: e.target.value })} placeholder="All" options={opts.campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Direction"><Select value={f.direction || ''} onChange={(e) => t.set({ direction: e.target.value })} placeholder="All" options={['inbound', 'outbound']} /></Field>
        <Field label="Status"><Select value={f.status || ''} onChange={(e) => t.set({ status: e.target.value })} placeholder="All" options={['completed', 'busy', 'unanswered', 'failed', 'connected', 'ringing']} /></Field>
        <Field label="Disposition"><Select value={f.dispositionTypeId || ''} onChange={(e) => t.set({ dispositionTypeId: e.target.value })} placeholder="All" options={opts.dispositions.map((d) => ({ value: d.id, label: d.name }))} /></Field>
        <Field label="Phone number"><input className="input" value={f.phone || ''} onChange={(e) => t.set({ phone: e.target.value })} placeholder="Digits" /></Field>
      </div>
      <SearchBar value={q} onChange={setQ} placeholder="Search customer, business or call ID" className="mb-3 w-full sm:w-80" />
      <DataTable columns={columns} rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={f} onSort={t.onSort} onRowClick={async (c) => { try { const r = await api.get(`/calls/${c.id}`); setDetail(r.data.data); } catch (e) { toast(errorMessage(e), 'error'); } }} />
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `Call #${detail.id}` : ''} size="lg">
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              {[['Provider call ID', detail.provider_call_id || '—'], ['Provider', detail.provider], ['Customer', detail.customer_name || '—'], ['Number', detail.customer_number], ['Employee', detail.agent ? `${detail.agent.first_name} ${detail.agent.last_name}` : '—'], ['Extension', detail.extension_number || '—'], ['Direction', titleCase(detail.direction)], ['Campaign', detail.campaign ? detail.campaign.name : '—'], ['Status', <StatusBadge key="s" status={detail.status} />], ['Start', fmtDateTime(detail.started_at, { seconds: true })], ['Answered', detail.answered_at ? fmtDateTime(detail.answered_at, { seconds: true }) : '—'], ['End', detail.ended_at ? fmtDateTime(detail.ended_at, { seconds: true }) : '—'], ['Ringing', fmtDuration(detail.ring_duration_seconds)], ['Talk', fmtDuration(detail.talk_duration_seconds)], ['Total', fmtDuration(detail.total_duration_seconds)], ['End reason', detail.end_reason || '—'], ['Disposition', detail.disposition && detail.disposition.type ? `${detail.disposition.type.name}${detail.disposition.sub_disposition ? ` / ${detail.disposition.sub_disposition}` : ''}` : titleCase(detail.disposition_status)], ['Source', titleCase(detail.sync_source)]].map(([k, v]) => <div key={k}><div className="text-xs text-slate-500">{k}</div><div className="break-all font-medium">{v}</div></div>)}
            </div>
            {detail.disposition && detail.disposition.notes && <div><div className="text-xs text-slate-500">Call notes</div><p className="whitespace-pre-wrap">{detail.disposition.notes}</p></div>}
            {detail.recordings && detail.recordings.length > 0 && <div><div className="mb-1 text-xs text-slate-500">Recording</div><AudioPlayer recordingId={detail.recordings[0].id} durationMs={detail.recordings[0].duration_ms} /></div>}
            {detail.lead && <Link to={`/leads/${detail.lead.id}`} className="text-brand-700">Open lead</Link>}
            <div><div className="mb-1 text-xs text-slate-500">Event trail</div><ol className="space-y-1 text-xs">{(detail.events || []).map((e) => <li key={e.id} className="flex gap-2"><span className="w-36 text-slate-500">{fmtDateTime(e.occurred_at, { seconds: true })}</span><span>{e.event_type === 'state_change' ? `${e.from_status || '—'} → ${e.to_status}` : e.event_type}</span><span className="text-slate-400">({e.source})</span></li>)}</ol></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
