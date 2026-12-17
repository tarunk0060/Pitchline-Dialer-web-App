import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LayoutGrid, Table2 } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Skeleton, ErrorMessage, Badge, DataTable, useUi } from '../components/ui';
import { fmtINR, fmtDateTime, titleCase } from '../utils/format';

export default function Pipeline() {
  const { can } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [view, setView] = useState('kanban');
  const { data, loading, error, reload, setData } = useApi('/leads/pipeline');
  const t = useTableState({ sort: 'updated_at', order: 'desc' });
  const table = useApi(view === 'table' ? '/leads' : null, t.params);
  const [drag, setDrag] = useState(null);
  const move = async (leadId, fromStage, toStage) => {
    if (fromStage === toStage || !can('leads.update')) return;
    const prev = data;
    setData((cols) => {
      const lead = cols.find((c) => c.stage.id === fromStage).leads.find((l) => l.id === leadId);
      return cols.map((c) => (c.stage.id === fromStage ? { ...c, total: c.total - 1, leads: c.leads.filter((l) => l.id !== leadId) } : c.stage.id === toStage ? { ...c, total: c.total + 1, leads: [lead, ...c.leads] } : c));
    });
    try { await api.put(`/leads/${leadId}/stage`, { stage_id: toStage, reason: 'Moved on pipeline board' }); }
    catch (e) { setData(prev); toast(errorMessage(e), 'error'); }
  };
  return (
    <div>
      <PageHeader title="Sales pipeline" subtitle="Drag cards between stages to update the lead status (history is recorded)."
        actions={<div className="segmented" role="tablist">{[['kanban', LayoutGrid, 'Board'], ['table', Table2, 'Table']].map(([v, I, l]) => <button key={v} role="tab" aria-selected={view === v} className={`segment flex items-center gap-1.5 ${view === v ? 'segment-active' : ''}`} onClick={() => setView(v)}><I size={14} />{l}</button>)}</div>} />
      {view === 'kanban' && (error ? <ErrorMessage error={error} onRetry={reload} /> : !data ? <Skeleton rows={8} /> : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {data.map((col) => (
            <div key={col.stage.id} className="flex w-72 shrink-0 flex-col rounded-xl bg-slate-100/70 dark:bg-slate-900/60" onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag) move(drag.id, drag.stage, col.stage.id); setDrag(null); }}>
              <div className="flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-2 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-full" style={{ background: col.stage.color }} />{col.stage.name}</div>
                <span className="text-xs text-slate-500">{col.total}{col.value ? ` · ${fmtINR(col.value)}` : ''}</span>
              </div>
              <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto px-2 pb-2">
                {col.leads.map((l) => (
                  <div key={l.id} draggable={can('leads.update')} onDragStart={() => setDrag({ id: l.id, stage: col.stage.id })} className="card cursor-grab p-3 active:cursor-grabbing">
                    <Link to={`/leads/${l.id}`} className="block text-sm font-medium hover:text-brand-700">{l.customer_name}</Link>
                    <div className="truncate text-xs text-slate-500">{l.business_name || '—'}</div>
                    <div className="mt-2 flex items-center justify-between text-xs"><Badge tone={l.priority === 'urgent' ? 'red' : l.priority === 'high' ? 'amber' : 'slate'}>{titleCase(l.priority)}</Badge><span className="text-slate-500">{l.funding_requirement ? fmtINR(l.funding_requirement) : ''}</span></div>
                    {l.assignee && <div className="mt-1 text-xs text-slate-400">{l.assignee.first_name}</div>}
                  </div>
                ))}
                {col.total > col.leads.length && <div className="text-center text-xs text-slate-500">+{col.total - col.leads.length} more (use table view)</div>}
              </div>
            </div>
          ))}
        </div>
      ))}
      {view === 'table' && <DataTable rows={table.data} meta={table.meta} loading={table.loading} error={table.error} onPage={t.setPage} sort={t.state} onSort={t.onSort} onRowClick={(l) => navigate(`/leads/${l.id}`)} columns={[
        { key: 'customer_name', label: 'Customer', sortable: true }, { key: 'business_name', label: 'Business', sortable: true },
        { key: 'stage', label: 'Stage', render: (l) => l.stage && l.stage.name }, { key: 'funding_requirement', label: 'Value', sortable: true, render: (l) => fmtINR(l.funding_requirement) },
        { key: 'assignee', label: 'Owner', render: (l) => (l.assignee ? l.assignee.first_name : '—') }, { key: 'updated_at', label: 'Updated', sortable: true, render: (l) => fmtDateTime(l.updated_at) },
      ]} />}
    </div>
  );
}
