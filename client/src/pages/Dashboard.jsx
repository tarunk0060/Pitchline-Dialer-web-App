import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Phone, PhoneIncoming, PhoneOutgoing, PhoneCall, PhoneMissed, PhoneOff, Clock, Timer, Users, Star, CheckCircle2, CalendarClock, AlertTriangle, Briefcase, Trophy, Target, Activity, Coffee, UserCheck, Megaphone, Percent } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { useApi } from '../hooks/useApi';
import { PageHeader, StatCard, Card, Skeleton, ErrorMessage, StatusBadge, Tabs, Select, EmptyState, Badge } from '../components/ui';
import { LineChartCard, BarChartCard, DonutChart, Funnel, Progress } from '../components/Charts';
import { fmtHuman, fmtDateTime, fmtTime, fmtNum, daysAgoISO, todayISO } from '../utils/format';
import api from '../services/api';

function AgentDashboard() {
  const { data, loading, error, reload } = useApi('/reports/dashboard/agent');
  const { dial, dialing, agentStatus, undisposed } = useCall();
  useEffect(() => { const t = setInterval(reload, 60000); return () => clearInterval(t); }, [reload]);
  if (loading && !data) return <Skeleton rows={10} />;
  if (error) return <ErrorMessage error={error} onRetry={reload} />;
  const s = data.stats;
  return (
    <div className="space-y-4">
      {undisposed.length > 0 && <Link to="/dialer?tab=undisposed" className="block rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"><AlertTriangle size={14} className="mr-1 inline" />{undisposed.length} call{undisposed.length > 1 ? 's are' : ' is'} waiting for a disposition.</Link>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8">
        <StatCard label="Calls today" value={s.totalCalls} icon={Phone} />
        <StatCard label="Incoming" value={s.incoming} icon={PhoneIncoming} />
        <StatCard label="Outgoing" value={s.outgoing} icon={PhoneOutgoing} />
        <StatCard label="Connected" value={s.connected} icon={PhoneCall} tone="green" />
        <StatCard label="Missed" value={s.missed} icon={PhoneMissed} tone="red" />
        <StatCard label="Unanswered" value={s.unanswered} icon={PhoneOff} tone="red" />
        <StatCard label="Talk time" value={fmtHuman(s.talkTime)} icon={Clock} />
        <StatCard label="Avg duration" value={fmtHuman(s.avgTalk)} icon={Timer} hint="per connected call" />
        <StatCard label="Assigned leads" value={s.assignedLeads} icon={Users} />
        <StatCard label="Interested" value={s.interested} icon={Star} tone="green" />
        <StatCard label="Qualified" value={s.qualified} icon={CheckCircle2} tone="green" />
        <StatCard label="Pending callbacks" value={s.pendingCallbacks} icon={CalendarClock} tone="amber" />
        <StatCard label="Overdue follow-ups" value={s.overdueFollowUps} icon={AlertTriangle} tone="red" />
        <StatCard label="Consultations done" value={s.completedConsultations} icon={Briefcase} />
        <StatCard label="Converted" value={s.converted} icon={Trophy} tone="green" />
        <div className="card p-4"><div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Target size={14} />Daily target</div>
          {s.dailyTarget ? <><div className="mt-1 text-xl font-semibold tabular-nums">{s.outgoing}/{s.dailyTarget}</div><Progress value={s.targetProgress} tone={s.targetProgress >= 100 ? 'green' : 'brand'} /></> : <div className="mt-1 text-sm text-slate-500">No target set</div>}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Weekly performance" className="xl:col-span-2"><LineChartCard data={data.weekly.map((w) => ({ ...w, day: w.date.slice(5) }))} xKey="day" series={[{ key: 'calls', label: 'Calls', color: 'var(--accent)' }, { key: 'connected', label: 'Connected', color: 'var(--success)' }, { key: 'talkMinutes', label: 'Talk minutes', color: 'var(--text-secondary)' }]} /></Card>
        <Card title="My status"><div className="space-y-3 text-sm"><div className="flex items-center justify-between"><span>Availability</span><StatusBadge status={agentStatus} /></div><p className="text-xs text-slate-500">Application availability is separate from your Vonage device registration. Change it from the header.</p><Link to="/dialer" className="btn-primary w-full"><Phone size={16} />Open dialer</Link></div></Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Today's leads" actions={<Link to="/leads" className="text-xs text-brand-700">All leads</Link>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.todaysLeads.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <Link to={`/leads/${l.id}`} className="min-w-0"><div className="truncate text-sm font-medium">{l.customer_name}</div><div className="truncate text-xs text-slate-500">{l.business_name} · {l.stage && l.stage.name}</div></Link>
                <button className="btn-success px-2 py-1" disabled={dialing} onClick={() => dial({ leadId: l.id })} aria-label={`Call ${l.customer_name}`}><Phone size={14} /></button>
              </li>
            ))}
            {!data.todaysLeads.length && <li><EmptyState title="No leads for today" /></li>}
          </ul>
        </Card>
        <Card title="Upcoming callbacks" actions={<Link to="/follow-ups" className="text-xs text-brand-700">All follow-ups</Link>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.upcomingCallbacks.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{f.title}</div><div className={`text-xs ${new Date(f.due_at) < new Date() ? 'text-red-600' : 'text-slate-500'}`}>{fmtDateTime(f.due_at)}</div></div>
                {f.lead && <button className="btn-success px-2 py-1" disabled={dialing} onClick={() => dial({ leadId: f.lead.id })} aria-label="Call"><Phone size={14} /></button>}
              </li>
            ))}
            {!data.upcomingCallbacks.length && <li><EmptyState title="No pending callbacks" /></li>}
          </ul>
        </Card>
        <Card title="Recent calls" actions={<Link to="/call-history" className="text-xs text-brand-700">History</Link>} bodyClass="p-0">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentCalls.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{c.lead ? c.lead.customer_name : c.customer_number}</div><div className="text-xs text-slate-500">{c.direction === 'inbound' ? '↙ In' : '↗ Out'} · {fmtTime(c.started_at)} · {c.disposition && c.disposition.type ? c.disposition.type.name : '—'}</div></div>
                <StatusBadge status={c.status} />
              </li>
            ))}
            {!data.recentCalls.length && <li><EmptyState title="No calls yet" /></li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function AdminDashboard() {
  const [f, setF] = useState({ from: daysAgoISO(6), to: todayISO(), userId: '', departmentId: '', campaignId: '' });
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const { data, loading, error, reload } = useApi('/reports/dashboard/admin', params);
  const [opts, setOpts] = useState({ users: [], departments: [], campaigns: [] });
  useEffect(() => {
    Promise.all([api.get('/employees/options'), api.get('/org/departments'), api.get('/campaigns', { params: { pageSize: 200 } })])
      .then(([u, d, c]) => setOpts({ users: u.data.data, departments: d.data.data, campaigns: c.data.data })).catch(() => {});
  }, []);
  useEffect(() => { const t = setInterval(reload, 60000); return () => clearInterval(t); }, [reload]);
  const s = data && data.stats; const c = data && data.charts;
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs"><span className="label">From</span><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="text-xs"><span className="label">To</span><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="text-xs"><span className="label">Employee</span><Select value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })} placeholder="All" options={opts.users.map((u) => ({ value: u.id, label: u.name }))} /></label>
        <label className="text-xs"><span className="label">Department</span><Select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} placeholder="All" options={opts.departments.map((d) => ({ value: d.id, label: d.name }))} /></label>
        <label className="text-xs"><span className="label">Campaign</span><Select value={f.campaignId} onChange={(e) => setF({ ...f, campaignId: e.target.value })} placeholder="All" options={opts.campaigns.map((x) => ({ value: x.id, label: x.name }))} /></label>
      </div>
      {error && <ErrorMessage error={error} onRetry={reload} />}
      {!data ? <Skeleton rows={10} /> : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Total employees" value={s.totalEmployees} icon={Users} />
            <StatCard label="Online" value={s.onlineEmployees} icon={Activity} tone="green" />
            <StatCard label="Available" value={s.availableEmployees} icon={UserCheck} tone="green" />
            <StatCard label="On calls" value={s.onCall} icon={PhoneCall} />
            <StatCard label="On break" value={s.onBreak} icon={Coffee} tone="amber" />
            <StatCard label="Active campaigns" value={s.activeCampaigns} icon={Megaphone} />
            <StatCard label="Calls today" value={s.today.totalCalls} icon={Phone} hint={`${s.today.incoming} in · ${s.today.outgoing} out`} />
            <StatCard label="Connected today" value={s.today.connected} icon={PhoneCall} tone="green" />
            <StatCard label="Missed today" value={s.today.missed} icon={PhoneMissed} tone="red" />
            <StatCard label="Connection rate (period)" value={`${s.period.connectionRate}%`} icon={Percent} hint={data.definitions.connectionRate} />
            <StatCard label="Avg talk (period)" value={fmtHuman(s.period.avgTalk)} icon={Timer} />
            <StatCard label="Calls (period)" value={fmtNum(s.period.totalCalls)} icon={Phone} hint={`${s.period.incoming} in · ${s.period.outgoing} out`} />
            <StatCard label="Total leads" value={fmtNum(s.totalLeads)} icon={Users} />
            <StatCard label="Qualified leads" value={s.qualifiedLeads} icon={CheckCircle2} tone="green" />
            <StatCard label="Converted customers" value={s.convertedCustomers} icon={Trophy} tone="green" />
            <StatCard label="Pending follow-ups" value={s.pendingFollowUps} icon={CalendarClock} tone="amber" />
            <StatCard label="Overdue follow-ups" value={s.overdueFollowUps} icon={AlertTriangle} tone="red" />
            <StatCard label="Unanswered (period)" value={s.period.unanswered} icon={PhoneOff} tone="red" />
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
                <Card title="Calls by day"><BarChartCard data={c.callsByDay.map((d) => ({ ...d, day: d.date.slice(5) }))} xKey="day" series={[{ key: 'inbound', label: 'Incoming', color: 'var(--accent)' }, { key: 'outbound', label: 'Outgoing', color: 'var(--text-secondary)' }]} stacked /></Card>
                <Card title="Connection trend (%)"><LineChartCard data={c.callsByDay.map((d) => ({ ...d, day: d.date.slice(5) }))} xKey="day" series={[{ key: 'connectionRate', label: 'Connection rate %', color: 'var(--success)' }, { key: 'connected', label: 'Connected calls', color: 'var(--text-secondary)' }]} /></Card>
            <Card title="Disposition distribution"><DonutChart data={c.dispositions} nameKey="name" valueKey="count" /></Card>
            <Card title="Hourly calling activity (IST)"><BarChartCard data={c.hourly.filter((h) => h.hour >= 7 && h.hour <= 22).map((h) => ({ ...h, label: `${h.hour}:00` }))} xKey="label" series={[{ key: 'calls', label: 'Calls' }, { key: 'connected', label: 'Connected', color: 'var(--success)' }]} /></Card>
            <Card title="Employee performance"><BarChartCard layout="vertical" height={Math.max(220, c.employees.length * 34)} data={c.employees} xKey="name" series={[{ key: 'calls', label: 'Calls' }, { key: 'connected', label: 'Connected', color: 'var(--success)' }]} /></Card>
            <Card title="Campaign performance"><BarChartCard layout="vertical" height={Math.max(220, c.campaigns.length * 34)} data={c.campaigns} xKey="name" series={[{ key: 'calls', label: 'Calls' }, { key: 'connected', label: 'Connected', color: 'var(--success)' }]} /></Card>
            <Card title="Sales conversion funnel (leads created in period)"><Funnel data={c.funnel} /></Card>
            <Card title="Lead source performance" bodyClass="p-0">
              <table className="min-w-full text-sm"><thead><tr><th className="th">Source</th><th className="th">Leads</th><th className="th">Qualified</th><th className="th">Converted</th><th className="th">Conv. %</th></tr></thead>
                <tbody>{c.leadSources.map((l) => <tr key={l.source} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{l.source}</td><td className="td">{l.leads}</td><td className="td">{l.qualified}</td><td className="td">{l.converted}</td><td className="td">{l.conversionRate}%</td></tr>)}</tbody></table>
              {!c.leadSources.length && <EmptyState title="No leads created in this period" />}
            </Card>
          </div>
          <details className="card p-3 text-xs text-slate-600 dark:text-slate-300"><summary className="cursor-pointer font-medium">Metric definitions</summary><dl className="mt-2 grid gap-1 md:grid-cols-2">{Object.entries(data.definitions).map(([k, v]) => <div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline">{v}</dd></div>)}</dl></details>
        </>
      )}
      {loading && data && <div className="text-xs text-slate-400">Refreshing…</div>}
    </div>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const team = can('dashboard.admin') || can('reports.view_team');
  const agent = can('calls.make');
  const [tab, setTab] = useState(team ? 'team' : 'me');
  return (
    <div>
      <PageHeader title={`Welcome, ${user.first_name}`} subtitle={<>All figures are calculated from database records. {user.is_demo && <Badge tone="amber">Demo account</Badge>}</>} />
      {team && agent && <Tabs value={tab} onChange={setTab} tabs={[{ value: 'me', label: 'My day' }, { value: 'team', label: can('dashboard.admin') ? 'Company' : 'My team' }]} />}
      {tab === 'team' && team ? <AdminDashboard /> : <AgentDashboard />}
    </div>
  );
}
