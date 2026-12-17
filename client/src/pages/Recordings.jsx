import { useEffect, useState } from 'react';
import { Download, Star } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useTableState, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, DataTable, Field, Select, SearchBar, Modal, Badge, useUi, Notice } from '../components/ui';
import { AudioPlayer } from '../components/call';
import { fmtDateTime, fmtDuration, daysAgoISO, todayISO, titleCase } from '../utils/format';

function Review({ rec, onSaved }) {
  const { toast } = useUi();
  const [f, setF] = useState({ rating: 4, notes: '', criteria: { greeting: 4, disclosure: 4, discovery: 4, closing: 4 } });
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <div className="text-sm font-semibold">Add supervisor review</div>
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Quality rating">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" onClick={() => setF({ ...f, rating: n })} aria-label={`${n} stars`}><Star size={20} className={n <= f.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} /></button>)}</div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{Object.keys(f.criteria).map((k) => <Field key={k} label={titleCase(k)}><Select value={f.criteria[k]} onChange={(e) => setF({ ...f, criteria: { ...f.criteria, [k]: Number(e.target.value) } })} options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} /></Field>)}</div>
      <textarea className="input" placeholder="Review notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      <button className="btn-primary" onClick={async () => { try { await api.post(`/recordings/${rec.id}/reviews`, f); toast('Review saved'); onSaved(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save review</button>
    </div>
  );
}

export default function Recordings() {
  const { can } = useAuth();
  const { toast } = useUi();
  const t = useTableState({ sort: 'started_at', order: 'desc', from: daysAgoISO(13), to: todayISO() });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, meta, loading, error, reload } = useApi('/recordings', t.params);
  const [opts, setOpts] = useState({ users: [], campaigns: [] });
  const [sel, setSel] = useState(null);
  useEffect(() => { Promise.all([api.get('/employees/options').catch(() => ({ data: { data: [] } })), api.get('/campaigns', { params: { pageSize: 200 } })]).then(([u, c]) => setOpts({ users: u.data.data, campaigns: c.data.data })).catch(() => {}); }, []);
  const open = async (r) => { try { const d = await api.get(`/recordings/${r.id}`); setSel({ ...d.data.data, can_download: r.can_download }); } catch (e) { toast(errorMessage(e), 'error'); } };
  const f = t.state;
  return (
    <div>
      <PageHeader title="Call recordings" subtitle="Audio is streamed through the server; provider URLs and tokens never reach the browser." />
      <div className="card mb-3 grid gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="From"><input type="date" className="input" value={f.from || ''} onChange={(e) => t.set({ from: e.target.value })} /></Field>
        <Field label="To"><input type="date" className="input" value={f.to || ''} onChange={(e) => t.set({ to: e.target.value })} /></Field>
        {(can('recordings.view_team') || can('recordings.view_all')) && <Field label="Employee"><Select value={f.userId || ''} onChange={(e) => t.set({ userId: e.target.value })} placeholder="All" options={opts.users.map((u) => ({ value: u.id, label: u.name }))} /></Field>}
        <Field label="Campaign"><Select value={f.campaignId || ''} onChange={(e) => t.set({ campaignId: e.target.value })} placeholder="All" options={opts.campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Review status"><Select value={f.reviewed || ''} onChange={(e) => t.set({ reviewed: e.target.value })} placeholder="All" options={[{ value: 'true', label: 'Reviewed' }, { value: 'false', label: 'Not reviewed' }]} /></Field>
        <Field label="Customer"><SearchBar value={q} onChange={setQ} placeholder="Name or number" /></Field>
      </div>
      <DataTable rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={f} onSort={t.onSort} onRowClick={open} columns={[
        { key: 'started_at', label: 'Date', sortable: true, render: (r) => fmtDateTime(r.started_at) },
        { key: 'customer', label: 'Customer', render: (r) => <div>{r.lead ? r.lead.customer_name : '—'}<div className="text-xs text-slate-500">{r.direction === 'INBOUND' ? r.caller_id : r.dnis}</div></div> },
        { key: 'agent', label: 'Employee', render: (r) => (r.agent ? `${r.agent.first_name} ${r.agent.last_name || ''}` : '—') },
        { key: 'campaign', label: 'Campaign', render: (r) => (r.campaign ? r.campaign.name : '—') },
        { key: 'duration_ms', label: 'Duration', sortable: true, render: (r) => fmtDuration(r.duration_ms / 1000) },
        { key: 'provider', label: 'Source', render: (r) => (r.provider === 'mock' ? <Badge tone="amber">Demo</Badge> : <Badge>{r.provider === 'vonage_india' ? 'Vonage India' : 'Vonage'}</Badge>) },
        { key: 'rating', label: 'Quality', render: (r) => (r.avg_rating ? <span className="flex items-center gap-1"><Star size={14} className="fill-amber-400 text-amber-400" />{r.avg_rating}</span> : '—') },
      ]} />
      <Modal open={!!sel} onClose={() => setSel(null)} title="Recording" size="lg">
        {sel && (
          <div className="space-y-4 text-sm">
            {sel.provider === 'mock' && <Notice tone="amber">Demo recording: the audio is a synthetic tone, not a real conversation.</Notice>}
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[['Customer', sel.lead ? sel.lead.customer_name : '—'], ['Employee', sel.agent ? `${sel.agent.first_name} ${sel.agent.last_name || ''}` : '—'], ['Date', fmtDateTime(sel.started_at)], ['Duration', fmtDuration(sel.duration_ms / 1000)], ['Direction', titleCase(String(sel.direction || '').toLowerCase())], ['Extension', sel.extension_number || '—'], ['Call', sel.call ? `#${sel.call.id}` : 'Unmatched'], ['File', sel.file_name || '—']].map(([k, v]) => <div key={k}><div className="text-xs text-slate-500">{k}</div><div className="font-medium">{v}</div></div>)}</div>
            <AudioPlayer key={sel.id} recordingId={sel.id} durationMs={sel.duration_ms} />
            {sel.can_download && <button className="btn-secondary" onClick={() => downloadFile(`/recordings/${sel.id}/audio`, { download: true }, sel.file_name || 'recording').catch((e) => toast(errorMessage(e), 'error'))}><Download size={14} />Download (audited)</button>}
            <div><div className="mb-1 text-xs font-semibold uppercase text-slate-500">Reviews</div>
              {(sel.reviews || []).map((r) => <div key={r.id} className="mb-2 rounded border border-slate-100 p-2 dark:border-slate-800"><div className="flex items-center gap-2"><span className="flex">{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={12} className={n <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />)}</span><span className="text-xs text-slate-500">{r.reviewer ? r.reviewer.first_name : ''} · {fmtDateTime(r.created_at)}</span></div>{r.notes && <p className="mt-1">{r.notes}</p>}{r.criteria && <div className="mt-1 text-xs text-slate-500">{Object.entries(r.criteria).map(([k, v]) => `${titleCase(k)} ${v}`).join(' · ')}</div>}</div>)}
              {!(sel.reviews || []).length && <p className="text-slate-500">Not reviewed yet.</p>}
            </div>
            {can('recordings.review') && <Review rec={sel} onSaved={() => open(sel)} />}
          </div>
        )}
      </Modal>
    </div>
  );
}
