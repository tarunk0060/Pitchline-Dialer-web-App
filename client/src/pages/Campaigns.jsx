import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, DataTable, StatusBadge, Select, Badge } from '../components/ui';
import { Progress } from '../components/Charts';
import CampaignForm from '../components/CampaignForm';
import { fmtDate, titleCase } from '../utils/format';

export default function Campaigns() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const t = useTableState({ sort: 'created_at', order: 'desc' });
  const { data, meta, loading, error, reload } = useApi('/campaigns', t.params);
  const [open, setOpen] = useState(false);
  const columns = [
    { key: 'name', label: 'Campaign', sortable: true, render: (c) => <div><div className="font-medium">{c.name}</div><div className="max-w-xs truncate text-xs text-slate-500">{c.description}</div></div> },
    { key: 'status', label: 'Status', sortable: true, render: (c) => <StatusBadge status={c.status} /> },
    { key: 'priority', label: 'Priority', sortable: true, render: (c) => titleCase(c.priority) },
    { key: 'mode', label: 'Mode', render: (c) => <Badge tone="blue">{titleCase(c.dialing_mode)}</Badge> },
    { key: 'dates', label: 'Dates', render: (c) => `${c.start_date ? fmtDate(c.start_date) : '—'} → ${c.end_date ? fmtDate(c.end_date) : '—'}` },
    { key: 'hours', label: 'Hours (IST)', render: (c) => `${c.calling_hours_start}–${c.calling_hours_end}` },
    { key: 'agents', label: 'Agents', render: (c) => c.agentCount },
    { key: 'queue', label: 'Queue progress', render: (c) => <div className="w-40"><div className="mb-1 text-xs text-slate-500">{c.queue.completed + c.queue.exhausted + c.queue.doNotCall}/{c.queue.total} done · {c.queue.ready} ready</div><Progress value={c.queue.total ? ((c.queue.completed + c.queue.exhausted + c.queue.doNotCall) / c.queue.total) * 100 : 0} tone="green" /></div> },
  ];
  return (
    <div>
      <PageHeader title="Campaigns" subtitle="Outbound sales campaigns with calling rules and lead queues" actions={can('campaigns.manage') && <button className="btn-primary" onClick={() => setOpen(true)}><Plus size={16} />New campaign</button>} />
      <div className="mb-3"><Select className="w-48" value={t.state.status || ''} onChange={(e) => t.set({ status: e.target.value })} placeholder="All statuses" options={['draft', 'active', 'paused', 'completed', 'archived']} aria-label="Status filter" /></div>
      <DataTable columns={columns} rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={t.state} onSort={t.onSort} onRowClick={(c) => navigate(`/campaigns/${c.id}`)} />
      <CampaignForm open={open} onClose={() => setOpen(false)} onSaved={(c) => navigate(`/campaigns/${c.id}`)} />
    </div>
  );
}
