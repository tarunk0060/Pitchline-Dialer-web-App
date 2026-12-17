import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Phone, Check, X, CalendarClock, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, Tabs, DataTable, Badge, StatusBadge, Modal, Field, Select, useUi, Card } from '../components/ui';
import { fmtDateTime, fmtTime, toLocalInput, fromLocalInput, titleCase } from '../utils/format';

function Reschedule({ item, onClose, onSaved }) {
  const { toast } = useUi();
  const [due, setDue] = useState(item ? toLocalInput(item.due_at) : '');
  if (!item) return null;
  return (
    <Modal open onClose={onClose} title="Reschedule follow-up" size="sm" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={async () => { try { await api.put(`/follow-ups/${item.id}`, { due_at: fromLocalInput(due) }); toast('Rescheduled'); onSaved(); onClose(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button></>}>
      <Field label="New time (IST)"><input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
    </Modal>
  );
}

function Calendar({ onPick }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const from = new Date(month.getFullYear(), month.getMonth(), 1); const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59);
  const { data } = useApi('/follow-ups', { from: from.toISOString(), to: to.toISOString(), pageSize: 500 });
  const byDay = useMemo(() => (data || []).reduce((a, f) => { const k = new Date(f.due_at).toLocaleDateString('en-CA'); (a[k] = a[k] || []).push(f); return a; }, {}), [data]);
  const start = (from.getDay() + 6) % 7; const days = to.getDate();
  const cells = [...Array(start).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  return (
    <Card title={month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} actions={<><button className="btn-ghost p-1" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft size={16} /></button><button className="btn-ghost p-1" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight size={16} /></button></>}>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1 text-center font-semibold text-slate-500">{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const k = d.toLocaleDateString('en-CA'); const items = byDay[k] || [];
          return (
            <div key={i} className="min-h-[86px] rounded border border-slate-100 p-1 dark:border-slate-800">
              <div className="mb-1 text-right text-slate-400">{d.getDate()}</div>
              {items.slice(0, 3).map((f) => <button key={f.id} onClick={() => onPick(f)} className={`mb-0.5 block w-full truncate rounded px-1 text-left ${f.status === 'completed' ? 'bg-green-50 text-green-800 dark:bg-green-500/10' : f.status === 'cancelled' ? 'bg-slate-100 line-through dark:bg-slate-800' : new Date(f.due_at) < new Date() ? 'bg-red-50 text-red-800 dark:bg-red-500/10' : 'bg-amber-50 text-amber-900 dark:bg-amber-500/10'}`}>{fmtTime(f.due_at)} {f.title}</button>)}
              {items.length > 3 && <div className="text-slate-400">+{items.length - 3}</div>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default function FollowUps() {
  const { can } = useAuth();
  const { dial, dialing } = useCall();
  const { toast } = useUi();
  const [sp, setSp] = useSearchParams();
  const view = sp.get('view') || 'today';
  const [page, setPage] = useState(1);
  const counts = useApi('/follow-ups/counts');
  const list = useApi(view === 'calendar' ? null : '/follow-ups', { view, page, pageSize: 50 });
  const [resched, setResched] = useState(null);
  const [create, setCreate] = useState(null);
  const [picked, setPicked] = useState(null);
  useEffect(() => setPage(1), [view]);
  const reloadAll = () => { list.reload(); counts.reload(); };
  const update = async (f, body, msg) => { try { await api.put(`/follow-ups/${f.id}`, body); toast(msg); reloadAll(); } catch (e) { toast(errorMessage(e), 'error'); } };
  const c = counts.data || {};
  const columns = [
    { key: 'due_at', label: 'Due', render: (f) => <span className={f.status === 'pending' && new Date(f.due_at) < new Date() ? 'font-medium text-red-600' : ''}>{fmtDateTime(f.due_at)}</span> },
    { key: 'title', label: 'Follow-up', render: (f) => <div><div className="font-medium">{f.title}</div>{f.notes && <div className="max-w-sm truncate text-xs text-slate-500">{f.notes}</div>}</div> },
    { key: 'lead', label: 'Customer', render: (f) => (f.lead ? <Link className="text-brand-700" to={`/leads/${f.lead.id}`}>{f.lead.customer_name}<span className="block text-xs text-slate-500">{f.lead.business_name}</span></Link> : '—') },
    { key: 'owner', label: 'Owner', render: (f) => (f.owner ? f.owner.first_name : '—') },
    { key: 'priority', label: 'Priority', render: (f) => <Badge tone={f.priority === 'urgent' ? 'red' : f.priority === 'high' ? 'amber' : 'slate'}>{titleCase(f.priority)}</Badge> },
    { key: 'status', label: 'Status', render: (f) => <StatusBadge status={f.status} /> },
    { key: 'actions', label: '', render: (f) => f.status === 'pending' ? <div className="flex gap-1">
      {f.lead && <button className="btn-success px-2 py-1" disabled={dialing} onClick={() => dial({ leadId: f.lead.id })} aria-label="Call"><Phone size={14} /></button>}
      <button className="btn-secondary px-2 py-1" onClick={() => update(f, { status: 'completed' }, 'Marked completed')} aria-label="Complete"><Check size={14} /></button>
      <button className="btn-secondary px-2 py-1" onClick={() => setResched(f)} aria-label="Reschedule"><CalendarClock size={14} /></button>
      <button className="btn-secondary px-2 py-1" onClick={() => update(f, { status: 'cancelled' }, 'Cancelled')} aria-label="Cancel"><X size={14} /></button>
    </div> : f.status === 'cancelled' || f.status === 'completed' ? <button className="btn-ghost text-xs" onClick={() => update(f, { status: 'pending' }, 'Reopened')}>Reopen</button> : null },
  ];
  return (
    <div>
      <PageHeader title="Follow-ups & callbacks" subtitle="Reminders are generated by the server scheduler before each callback." actions={can('followups.manage_own') && <button className="btn-primary" onClick={() => setCreate({ title: '', due: toLocalInput(new Date(Date.now() + 3600000)), priority: 'medium' })}><Plus size={16} />New follow-up</button>} />
      <Tabs value={view} onChange={(v) => setSp({ view: v })} tabs={[{ value: 'today', label: 'Today', count: c.today }, { value: 'upcoming', label: 'Upcoming', count: c.upcoming }, { value: 'overdue', label: 'Overdue', count: c.overdue }, { value: 'completed', label: 'Completed', count: c.completed }, { value: 'calendar', label: 'Calendar' }]} />
      {view === 'calendar' ? <Calendar onPick={setPicked} /> : <DataTable columns={columns} rows={list.data} meta={list.meta} loading={list.loading} error={list.error} onRetry={list.reload} onPage={setPage} />}
      <Reschedule item={resched} onClose={() => setResched(null)} onSaved={reloadAll} />
      <Modal open={!!picked} onClose={() => setPicked(null)} title={picked ? picked.title : ''} size="sm">{picked && <div className="space-y-2 text-sm"><div>{fmtDateTime(picked.due_at)} · <StatusBadge status={picked.status} /></div>{picked.lead && <Link className="text-brand-700" to={`/leads/${picked.lead.id}`}>{picked.lead.customer_name}</Link>}{picked.notes && <p>{picked.notes}</p>}</div>}</Modal>
      <Modal open={!!create} onClose={() => setCreate(null)} title="New follow-up" size="sm" footer={<><button className="btn-secondary" onClick={() => setCreate(null)}>Cancel</button><button className="btn-primary" disabled={!create || !create.title} onClick={async () => { try { await api.post('/follow-ups', { title: create.title, notes: create.notes, due_at: fromLocalInput(create.due), priority: create.priority }); toast('Follow-up created'); setCreate(null); reloadAll(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Create</button></>}>
        {create && <div className="space-y-3"><Field label="Title"><input className="input" value={create.title} onChange={(e) => setCreate({ ...create, title: e.target.value })} /></Field><Field label="Due (IST)"><input type="datetime-local" className="input" value={create.due} onChange={(e) => setCreate({ ...create, due: e.target.value })} /></Field><Field label="Priority"><Select value={create.priority} onChange={(e) => setCreate({ ...create, priority: e.target.value })} options={['low', 'medium', 'high', 'urgent']} /></Field><Field label="Notes"><textarea className="input" value={create.notes || ''} onChange={(e) => setCreate({ ...create, notes: e.target.value })} /></Field><p className="text-xs text-slate-500">To link a follow-up to a customer, create it from the lead page or during a call.</p></div>}
      </Modal>
    </div>
  );
}
