import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Headphones, MessageSquareMore, PhoneForwarded, PhoneIncoming } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi } from '../hooks/useApi';
import { getSocket } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, Tabs, StatusBadge, Card, Skeleton, ErrorMessage, Badge, useUi, Field, Select, Modal, EmptyState, StatCard } from '../components/ui';
import { CallStateBadge } from '../components/call';
import { Progress } from '../components/Charts';
import { fmtHuman, fmtDuration, fmtDateTime } from '../utils/format';

function Since({ from }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return from ? <span className="tabular-nums">{fmtDuration((now - new Date(from).getTime()) / 1000)}</span> : '—';
}

function Board() {
  const { data, loading, error, reload, setData } = useApi('/monitoring/agents');
  const { capabilities } = useCall();
  const { can } = useAuth();
  const { toast } = useUi();
  useEffect(() => {
    const s = getSocket(); if (!s) return undefined;
    const onStatus = (p) => setData((rows) => (rows || []).map((r) => (r.id === p.userId ? { ...r, availability: p.status, availabilitySince: p.since } : r)));
    const onCall = (c) => setData((rows) => (rows || []).map((r) => (r.id === c.user_id ? { ...r, currentCall: c.is_active ? { id: c.id, status: c.status, direction: c.direction, startedAt: c.started_at, answeredAt: c.answered_at } : null } : r)));
    s.on('agent:status', onStatus); s.on('call:update', onCall);
    const t = setInterval(reload, 30000);
    return () => { s.off('agent:status', onStatus); s.off('call:update', onCall); clearInterval(t); };
  }, [reload, setData]);
  if (loading && !data) return <Skeleton rows={8} />;
  if (error) return <ErrorMessage error={error} onRetry={reload} />;
  const count = (s) => data.filter((r) => s.includes(r.availability)).length;
  const reasons = (capabilities && capabilities.reasons) || {};
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Online" value={data.filter((r) => r.availability !== 'offline').length} tone="green" />
        <StatCard label="Available" value={count(['available'])} tone="green" />
        <StatCard label="On call" value={data.filter((r) => r.currentCall).length} />
        <StatCard label="After-call work" value={count(['after_call_work'])} tone="amber" />
        <StatCard label="Break / lunch" value={count(['break', 'lunch'])} tone="amber" />
      </div>
      <div className="card overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800">
          <thead className="bg-slate-50 dark:bg-slate-900/60"><tr>{['Employee', 'Ext.', 'Department', 'Availability', 'Logged in', 'Current call', 'Calls today', 'Talk time', 'Campaign', 'Follow-ups', 'Target', 'Supervise'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.map((r) => (
              <tr key={r.id}>
                <td className="td"><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{r.employee_id} · {r.role}</div></td>
                <td className="td"><span className="font-mono">{r.extension || '—'}</span>{r.extension && <div className="text-[11px] text-slate-500" title="Vonage device registration (separate from app availability)">device: {r.deviceStatus}</div>}</td>
                <td className="td">{r.department || '—'}</td>
                <td className="td"><StatusBadge status={r.availability} /><div className="text-[11px] text-slate-500"><Since from={r.availabilitySince} /></div></td>
                <td className="td">{r.loginSince ? <Since from={r.loginSince} /> : '—'}</td>
                <td className="td">{r.currentCall ? <div className="flex items-center gap-1">{r.currentCall.direction === 'inbound' ? <PhoneIncoming size={12} /> : <PhoneForwarded size={12} />}<CallStateBadge status={r.currentCall.status} /> <Since from={r.currentCall.answeredAt || r.currentCall.startedAt} /></div> : '—'}</td>
                <td className="td tabular-nums">{r.callsToday} <span className="text-xs text-slate-500">({r.connectedToday} conn.)</span></td>
                <td className="td">{fmtHuman(r.talkSeconds)}</td>
                <td className="td">{r.campaign || '—'}{r.sessionStatus && <div className="text-[11px] text-slate-500">session {r.sessionStatus}</div>}</td>
                <td className="td">{r.pendingFollowUps}{r.overdueFollowUps > 0 && <Badge tone="red" className="ml-1">{r.overdueFollowUps} overdue</Badge>}</td>
                <td className="td w-32">{r.dailyTarget ? <><div className="text-xs">{r.outboundToday}/{r.dailyTarget}</div><Progress value={r.targetProgress} /></> : '—'}</td>
                <td className="td"><div className="flex gap-1">{[['listen', Headphones], ['whisper', MessageSquareMore], ['barge', PhoneForwarded]].map(([k, I]) => <button key={k} className="btn-ghost p-1" disabled title={`${k}: ${reasons[k] || 'Not available'}`} aria-label={`${k} unavailable`}><I size={14} /></button>)}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && <EmptyState title="No agents in your scope" />}
      </div>
      <p className="text-xs text-slate-500">Call listening, whispering and barging are not offered by the documented Vonage Business Communications APIs available to this account, so they are shown as unavailable. Application availability (set by agents) is different from Vonage device registration.</p>
      {can('calls.mock_incoming') && capabilities && capabilities.demo && <SimulateIncoming agents={data} onDone={() => toast('Simulated incoming call sent', 'info')} />}
    </div>
  );
}

function SimulateIncoming({ agents, onDone }) {
  const { toast } = useUi();
  const [userId, setUserId] = useState('');
  return <Card title="Mock mode tools"><div className="flex flex-wrap items-end gap-2"><Field label="Simulate incoming call to"><Select value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Select agent" options={agents.filter((a) => a.availability !== 'offline').map((a) => ({ value: a.id, label: a.name }))} /></Field><button className="btn-secondary" disabled={!userId} onClick={async () => { try { await api.post('/calls/mock/incoming', { userId: Number(userId) }); onDone(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Send demo call</button></div></Card>;
}

function Escalations() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { data, reload } = useApi('/monitoring/escalations');
  const [res, setRes] = useState(null);
  return (
    <Card bodyClass="p-0">
      <table className="min-w-full"><thead><tr><th className="th">Raised</th><th className="th">By</th><th className="th">Customer</th><th className="th">Reason</th><th className="th">Status</th><th className="th" /></tr></thead>
        <tbody>{(data || []).map((e) => <tr key={e.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{fmtDateTime(e.created_at)}</td><td className="td">{e.raiser ? e.raiser.first_name : ''}</td><td className="td">{e.lead ? e.lead.customer_name : '—'}</td><td className="td whitespace-normal">{e.reason}{e.resolution_notes && <div className="text-xs text-slate-500">→ {e.resolution_notes}</div>}</td><td className="td"><StatusBadge status={e.status} /></td><td className="td">{can('escalations.approve') && e.status === 'open' && <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setRes({ id: e.id, status: 'approved', notes: '' })}>Resolve</button>}</td></tr>)}</tbody></table>
      {data && !data.length && <EmptyState title="No escalations" />}
      <Modal open={!!res} onClose={() => setRes(null)} title="Resolve escalation" size="sm" footer={<button className="btn-primary" onClick={async () => { try { await api.put(`/monitoring/escalations/${res.id}`, { status: res.status, resolution_notes: res.notes || null }); setRes(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button>}>
        {res && <div className="space-y-3"><Field label="Decision"><Select value={res.status} onChange={(e) => setRes({ ...res, status: e.target.value })} options={['approved', 'rejected']} /></Field><Field label="Notes"><textarea className="input" value={res.notes} onChange={(e) => setRes({ ...res, notes: e.target.value })} /></Field></div>}
      </Modal>
    </Card>
  );
}

export default function Monitoring() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'live';
  return (
    <div>
      <PageHeader title="Live monitoring" subtitle="Real-time employee activity via Socket.IO" />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v })} tabs={[{ value: 'live', label: 'Live board' }, { value: 'escalations', label: 'Escalations' }]} />
      {tab === 'live' ? <Board /> : <Escalations />}
    </div>
  );
}
