import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, DataTable, Field, Select, SearchBar, useUi, Skeleton } from '../components/ui';
import { daysAgoISO, todayISO } from '../utils/format';

export default function Reports() {
  const { can } = useAuth();
  const { toast } = useUi();
  const types = useApi('/reports');
  const [type, setType] = useState('call-detail');
  const [f, setF] = useState({ from: daysAgoISO(6), to: todayISO(), userId: '', campaignId: '', page: 1, pageSize: 25, sort: '', order: 'desc' });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  const [opts, setOpts] = useState({ users: [], campaigns: [] });
  useEffect(() => { Promise.all([api.get('/employees/options').catch(() => ({ data: { data: [] } })), api.get('/campaigns', { params: { pageSize: 200 } })]).then(([u, c]) => setOpts({ users: u.data.data, campaigns: c.data.data })).catch(() => {}); }, []);
  useEffect(() => setF((x) => ({ ...x, page: 1 })), [dq, type]);
  const params = Object.fromEntries(Object.entries({ ...f, search: dq }).filter(([, v]) => v !== ''));
  const { data, meta, loading, error, reload } = useApi(`/reports/${type}`, params);
  const exportAs = (format) => downloadFile(`/reports/${type}`, { ...params, format, page: undefined, pageSize: undefined }, `${type}.${format}`).catch((e) => toast(errorMessage(e), 'error'));
  if (!types.data) return <Skeleton rows={6} />;
  return (
    <div>
      <PageHeader title="Reports" subtitle="All metrics are computed from database records; definitions are shown below each report."
        actions={can('reports.export') && <><button className="btn-secondary" onClick={() => exportAs('csv')}><Download size={16} />CSV</button><button className="btn-secondary" onClick={() => exportAs('xlsx')}><Download size={16} />Excel</button></>} />
      <div className="card mb-3 grid gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Report" className="lg:col-span-2"><Select value={type} onChange={(e) => setType(e.target.value)} options={types.data.map((t) => ({ value: t.key, label: t.title }))} /></Field>
        <Field label="From"><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, page: 1 })} /></Field>
        <Field label="To"><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value, page: 1 })} /></Field>
        {(can('reports.view_team') || can('reports.view_all')) && <Field label="Employee"><Select value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value, page: 1 })} placeholder="All" options={opts.users.map((u) => ({ value: u.id, label: u.name }))} /></Field>}
        {['call-detail', 'campaign', 'disposition'].includes(type) && <Field label="Campaign"><Select value={f.campaignId} onChange={(e) => setF({ ...f, campaignId: e.target.value, page: 1 })} placeholder="All" options={opts.campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>}
      </div>
      <SearchBar value={q} onChange={setQ} placeholder="Search within report" className="mb-3 w-full sm:w-72" />
      <h2 className="mb-2 text-sm font-semibold">{data ? data.title : ''}</h2>
      <DataTable rowKey="__i" rows={data ? data.rows.map((r, i) => ({ ...r, __i: i })) : null} loading={loading} error={error} onRetry={reload} meta={meta} onPage={(p) => setF({ ...f, page: p })}
        sort={{ sort: f.sort, order: f.order }} onSort={(k) => setF({ ...f, sort: k, order: f.sort === k && f.order === 'desc' ? 'asc' : 'desc', page: 1 })}
        columns={(data ? data.columns : []).map((c) => ({ key: c.key, label: c.label, sortable: true, render: (r) => (r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '—' : String(r[c.key])) }))} />
      {data && <div className="card mt-3 p-3 text-xs text-slate-600 dark:text-slate-300"><div className="mb-1 font-semibold">Definitions</div><dl className="space-y-0.5">{Object.entries(data.definitions).map(([k, v]) => <div key={k}><dt className="inline font-medium">{k.replace(/_/g, ' ')}: </dt><dd className="inline">{v}</dd></div>)}</dl></div>}
    </div>
  );
}
