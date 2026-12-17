import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Upload, Download, UserPlus, Phone, Filter, Megaphone } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useDebounce, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, DataTable, SearchBar, Select, Badge, Modal, Field, useUi, Notice } from '../components/ui';
import { LeadFormModal, AssignModal } from '../components/forms';
import { fmtDateTime, fmtINR, titleCase } from '../utils/format';
import { PRIORITIES } from '../constants';

function ImportWizard({ open, onClose, onDone }) {
  const { toast } = useUi();
  const [step, setStep] = useState(1);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [opts, setOpts] = useState({ duplicateStrategy: 'skip', campaignId: '', method: 'round_robin', userIds: [] });
  const [users, setUsers] = useState([]); const [campaigns, setCampaigns] = useState([]);
  const [result, setResult] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setStep(1); setPreview(null); setResult(null); setError(null);
    api.get('/employees/options').then((r) => setUsers(r.data.data.filter((u) => ['sales_agent', 'team_leader'].includes(u.role)))).catch(() => {});
    api.get('/campaigns', { params: { pageSize: 200 } }).then((r) => setCampaigns(r.data.data)).catch(() => {});
  }, [open]);
  const upload = async (file) => {
    setBusy(true); setError(null);
    const fd = new FormData(); fd.append('file', file);
    try { const r = await api.post('/leads/import/preview', fd); setPreview(r.data.data); setMapping(r.data.data.suggestedMapping); setStep(2); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const commit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.post('/leads/import/commit', { importId: preview.importId, mapping, duplicateStrategy: opts.duplicateStrategy, campaignId: opts.campaignId ? Number(opts.campaignId) : null, assignment: opts.userIds.length ? { method: opts.method, userIds: opts.userIds.map(Number) } : null });
      setResult(r.data.data); setStep(3); toast(`${r.data.data.created} leads imported`); onDone && onDone();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const mapped = Object.values(mapping);
  return (
    <Modal open={open} onClose={onClose} title="Import leads (CSV / Excel)" size="xl"
      footer={step === 2 ? <><button className="btn-secondary" onClick={() => setStep(1)}>Back</button><button className="btn-primary" disabled={busy || !mapped.includes('phone') || !mapped.includes('customer_name')} onClick={commit}>{busy ? 'Importing…' : `Import ${preview.totalRows} rows`}</button></> : <button className="btn-secondary" onClick={onClose}>Close</button>}>
      {error && <div className="mb-3 text-sm text-red-600" role="alert">{error}</div>}
      {step === 1 && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">Upload a .csv or .xlsx file with a header row (max 20,000 rows). You will preview the data and map columns before anything is saved.</p>
          <input type="file" accept=".csv,.xlsx" onChange={(e) => e.target.files[0] && upload(e.target.files[0])} disabled={busy} className="block text-sm" aria-label="Choose file" />
          <Notice>Phone numbers are validated (India +91 assumed when missing), duplicates are detected in the file and against existing leads, and numbers on the Do Not Call list are flagged.</Notice>
        </div>
      )}
      {step === 2 && preview && (
        <div className="space-y-4">
          <div className="text-sm"><b>{preview.fileName}</b> · {preview.totalRows} data rows. Map each column to a lead field (customer name and phone are required).</div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="min-w-full text-xs">
              <thead><tr>{preview.headers.map((h, i) => (
                <th key={i} className="th align-top normal-case"><div className="mb-1 font-semibold text-slate-700 dark:text-slate-200">{h}</div>
                  <select className="input py-1 text-xs" value={mapping[i] || ''} onChange={(e) => setMapping({ ...mapping, [i]: e.target.value || undefined })} aria-label={`Map ${h}`}>
                    <option value="">— ignore —</option>{preview.fields.map((f) => <option key={f} value={f} disabled={mapped.includes(f) && mapping[i] !== f}>{titleCase(f)}</option>)}
                  </select></th>))}</tr></thead>
              <tbody>{preview.sample.slice(0, 8).map((r, ri) => <tr key={ri} className="border-t border-slate-100 dark:border-slate-800">{preview.headers.map((_, ci) => <td key={ci} className="td max-w-[180px] truncate">{r[ci]}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Existing duplicates"><Select value={opts.duplicateStrategy} onChange={(e) => setOpts({ ...opts, duplicateStrategy: e.target.value })} options={[{ value: 'skip', label: 'Skip duplicates' }, { value: 'update', label: 'Update existing lead' }]} /></Field>
            <Field label="Add to campaign"><Select value={opts.campaignId} onChange={(e) => setOpts({ ...opts, campaignId: e.target.value })} placeholder="None" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>
            <Field label="Distribution"><Select value={opts.method} onChange={(e) => setOpts({ ...opts, method: e.target.value })} options={[{ value: 'round_robin', label: 'Round-robin' }, { value: 'workload', label: 'Workload-based' }, { value: 'manual', label: 'Manual (first selected)' }]} /></Field>
            <Field label="Assign to (optional)"><select multiple className="input h-24" value={opts.userIds} onChange={(e) => setOpts({ ...opts, userIds: [...e.target.selectedOptions].map((o) => o.value) })}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
          </div>
        </div>
      )}
      {step === 3 && result && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{[['Rows', result.total], ['Created', result.created], ['Updated', result.updated], ['Duplicates', result.duplicates], ['Invalid', result.invalid]].map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 p-3 text-center dark:bg-slate-800"><div className="text-xs text-slate-500">{l}</div><div className="text-lg font-semibold">{v}</div></div>)}</div>
          {result.dnc > 0 && <Notice tone="amber">{result.dnc} imported number(s) are on the Do Not Call list and were marked as permission revoked.</Notice>}
          {result.errors.length > 0 && <div className="max-h-56 overflow-y-auto rounded border border-slate-200 text-xs dark:border-slate-800"><table className="min-w-full"><tbody>{result.errors.map((e, i) => <tr key={i} className="border-b border-slate-100 dark:border-slate-800"><td className="td">Row {e.row}</td><td className="td">{e.message}</td></tr>)}</tbody></table></div>}
        </div>
      )}
    </Modal>
  );
}

export default function Leads() {
  const { can } = useAuth();
  const { dial, dialing } = useCall();
  const { toast } = useUi();
  const navigate = useNavigate();
  const t = useTableState({ sort: 'created_at', order: 'desc' });
  const [q, setQ] = useState('');
  const dq = useDebounce(q);
  const [showFilters, setShowFilters] = useState(false);
  const [meta, setMeta] = useState({ stages: [], tags: [], sources: [] });
  const [users, setUsers] = useState([]); const [campaigns, setCampaigns] = useState([]);
  const [selected, setSelected] = useState([]);
  const [modal, setModal] = useState(null);
  const [toCampaign, setToCampaign] = useState('');
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.get('/leads/meta').then((r) => setMeta(r.data.data)).catch(() => {});
    api.get('/employees/options').then((r) => setUsers(r.data.data)).catch(() => {});
    api.get('/campaigns', { params: { pageSize: 200 } }).then((r) => setCampaigns(r.data.data)).catch(() => {});
  }, []);
  const { data, meta: pageMeta, loading, error, reload } = useApi('/leads', t.params);
  const f = t.state;
  const columns = [
    { key: 'lead_code', label: 'Lead ID', render: (l) => <Link className="font-mono text-xs text-brand-700" to={`/leads/${l.id}`} onClick={(e) => e.stopPropagation()}>{l.lead_code}</Link> },
    { key: 'customer_name', label: 'Customer', sortable: true, render: (l) => <div><div className="font-medium">{l.customer_name}</div><div className="text-xs text-slate-500">{l.phone}</div></div> },
    { key: 'business_name', label: 'Business', sortable: true, render: (l) => <div><div>{l.business_name || '—'}</div><div className="text-xs text-slate-500">{[l.industry, l.city].filter(Boolean).join(' · ')}</div></div> },
    { key: 'stage', label: 'Status', render: (l) => l.stage && <span className="inline-flex items-center gap-1 text-xs font-medium"><span className="h-2 w-2 rounded-full" style={{ background: l.stage.color }} />{l.stage.name}</span> },
    { key: 'priority', label: 'Priority', sortable: true, render: (l) => <Badge tone={l.priority === 'urgent' ? 'red' : l.priority === 'high' ? 'amber' : 'slate'}>{titleCase(l.priority)}</Badge> },
    { key: 'funding_requirement', label: 'Funding', sortable: true, render: (l) => fmtINR(l.funding_requirement) },
    { key: 'assignee', label: 'Assigned', render: (l) => (l.assignee ? `${l.assignee.first_name} ${l.assignee.last_name || ''}` : <span className="text-slate-400">Unassigned</span>) },
    { key: 'campaign', label: 'Campaign', render: (l) => (l.campaign ? l.campaign.name : '—') },
    { key: 'follow_up_at', label: 'Follow-up', sortable: true, render: (l) => (l.follow_up_at ? fmtDateTime(l.follow_up_at) : '—') },
    { key: 'created_at', label: 'Created', sortable: true, render: (l) => fmtDateTime(l.created_at) },
    { key: 'actions', label: '', render: (l) => (l.contact_permission === 'revoked' ? <Badge tone="red">DNC</Badge> : <button className="btn-success px-2 py-1" disabled={dialing} onClick={(e) => { e.stopPropagation(); dial({ leadId: l.id }); }} aria-label={`Call ${l.customer_name}`}><Phone size={14} /></button>) },
  ];
  return (
    <div>
      <PageHeader title="Leads" subtitle="Lightweight CRM for sales leads"
        actions={<>
          {can('leads.export') && <button className="btn-secondary" onClick={() => downloadFile('/leads/export', { ...t.params, format: 'xlsx', page: undefined, pageSize: undefined }, 'leads.xlsx').catch((e) => toast(errorMessage(e), 'error'))}><Download size={16} />Export</button>}
          {can('leads.import') && <button className="btn-secondary" onClick={() => setModal('import')}><Upload size={16} />Import</button>}
          {can('leads.create') && <button className="btn-primary" onClick={() => setModal('create')}><Plus size={16} />New lead</button>}
        </>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBar value={q} onChange={setQ} placeholder="Search name, business, phone, lead ID" className="w-full sm:w-80" />
        <Select className="w-auto" value={f.stageId || ''} onChange={(e) => t.set({ stageId: e.target.value })} placeholder="All statuses" options={meta.stages.map((s) => ({ value: s.id, label: s.name }))} aria-label="Status filter" />
        {can('leads.assign') && <Select className="w-auto" value={f.assignedUserId || ''} onChange={(e) => t.set({ assignedUserId: e.target.value })} placeholder="All employees" options={[{ value: 'none', label: 'Unassigned' }, ...users.map((u) => ({ value: u.id, label: u.name }))]} aria-label="Employee filter" />}
        <button className="btn-ghost" onClick={() => setShowFilters(!showFilters)}><Filter size={14} />More filters</button>
        <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived === 'true'} onChange={(e) => t.set({ archived: e.target.checked ? 'true' : '' })} />Archived</label>
      </div>
      {showFilters && (
        <div className="card mb-3 grid gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Campaign"><Select value={f.campaignId || ''} onChange={(e) => t.set({ campaignId: e.target.value })} placeholder="All" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Priority"><Select value={f.priority || ''} onChange={(e) => t.set({ priority: e.target.value })} placeholder="All" options={PRIORITIES} /></Field>
          <Field label="Source"><Select value={f.source || ''} onChange={(e) => t.set({ source: e.target.value })} placeholder="All" options={meta.sources.map((s) => ({ value: s, label: s }))} /></Field>
          <Field label="Tag"><Select value={f.tagId || ''} onChange={(e) => t.set({ tagId: e.target.value })} placeholder="All" options={meta.tags.map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label="Contact permission"><Select value={f.contactPermission || ''} onChange={(e) => t.set({ contactPermission: e.target.value })} placeholder="All" options={['granted', 'pending', 'revoked', 'unknown']} /></Field>
          <Field label="City"><input className="input" value={f.city || ''} onChange={(e) => t.set({ city: e.target.value })} /></Field>
        </div>
      )}
      {selected.length > 0 && (
        <div className="card mb-3 flex flex-wrap items-center gap-2 p-2 text-sm">
          <span className="px-2 font-medium">{selected.length} selected</span>
          {can('leads.assign') && <button className="btn-secondary" onClick={() => setModal('assign')}><UserPlus size={14} />Assign / reassign</button>}
          {can('campaigns.manage') && <><Select className="w-48" value={toCampaign} onChange={(e) => setToCampaign(e.target.value)} placeholder="Add to campaign…" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} /><button className="btn-secondary" disabled={!toCampaign} onClick={async () => { try { const r = await api.post(`/campaigns/${toCampaign}/leads`, { lead_ids: selected }); toast(`${r.data.data.added} added to campaign`); setSelected([]); } catch (err) { toast(errorMessage(err), 'error'); } }}><Megaphone size={14} />Add</button></>}
          <button className="btn-ghost" onClick={() => setSelected([])}>Clear</button>
        </div>
      )}
      <DataTable columns={columns} rows={data} loading={loading} error={error} onRetry={reload} meta={pageMeta} onPage={t.setPage} sort={f} onSort={t.onSort} onRowClick={(l) => navigate(`/leads/${l.id}`)} selectable={can('leads.assign') || can('campaigns.manage')} selected={selected} onSelect={setSelected} />
      <LeadFormModal open={modal === 'create'} onClose={() => setModal(null)} onSaved={reload} />
      <ImportWizard open={modal === 'import'} onClose={() => setModal(null)} onDone={reload} />
      <AssignModal open={modal === 'assign'} onClose={() => setModal(null)} leadIds={selected} onDone={() => { setSelected([]); reload(); }} />
    </div>
  );
}
