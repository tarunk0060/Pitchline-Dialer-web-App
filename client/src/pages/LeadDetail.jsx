import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Phone, Pencil, Archive, ArchiveRestore, StickyNote, CalendarPlus, Briefcase, MessageSquare, PhoneCall, ArrowRightLeft, UserPlus, Clock } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, Card, Skeleton, ErrorMessage, Badge, StatusBadge, Tabs, useUi, Select, Notice, EmptyState, Field, Modal } from '../components/ui';
import { LeadFormModal } from '../components/forms';
import { fmtDateTime, fmtINR, titleCase, fmtDuration, toLocalInput, fromLocalInput } from '../utils/format';

const ICONS = { note: StickyNote, status: ArrowRightLeft, assignment: UserPlus, call: PhoneCall, follow_up: Clock, consultation: Briefcase };

export default function LeadDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { dial, dialing } = useCall();
  const { toast, confirm } = useUi();
  const { data: lead, loading, error, reload } = useApi(`/leads/${id}`);
  const { data: timeline, reload: reloadTimeline } = useApi(`/leads/${id}/timeline`);
  const { data: meta } = useApi('/leads/meta');
  const [tab, setTab] = useState('activity');
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState(false);
  const [fu, setFu] = useState(null);
  if (loading && !lead) return <Skeleton rows={10} />;
  if (error) return <ErrorMessage error={error} onRetry={reload} />;
  if (!lead) return null;
  const refresh = () => { reload(); reloadTimeline(); };
  const changeStage = async (stageId) => { try { await api.put(`/leads/${lead.id}/stage`, { stage_id: Number(stageId) }); toast('Status updated'); refresh(); } catch (err) { toast(errorMessage(err), 'error'); } };
  const fields = [
    ['Phone', lead.phone], ['Alternate phone', lead.alternate_phone], ['Email', lead.email], ['Business', lead.business_name], ['Business type', lead.business_type], ['Industry', lead.industry],
    ['City / State', [lead.city, lead.state].filter(Boolean).join(', ')], ['Business registration', titleCase(lead.business_registration_status)], ['MSME registration', titleCase(lead.msme_registration_status)],
    ['Turnover range', lead.annual_turnover_range], ['Business age', lead.business_age], ['Funding requirement', fmtINR(lead.funding_requirement)], ['Purpose', lead.funding_purpose],
    ['Existing loans', lead.existing_loan_info], ['Interested services', (lead.interested_services || []).join(', ')], ['Source', lead.lead_source], ['Campaign', lead.campaign && lead.campaign.name],
    ['Assigned to', lead.assignee ? `${lead.assignee.first_name} ${lead.assignee.last_name || ''}` : 'Unassigned'], ['Priority', titleCase(lead.priority)], ['Follow-up', lead.follow_up_at ? fmtDateTime(lead.follow_up_at) : '—'],
    ['Contact permission', <StatusBadge key="cp" status={lead.contact_permission} />], ['Created', `${fmtDateTime(lead.created_at)}${lead.creator ? ` by ${lead.creator.first_name}` : ''}`], ['Updated', fmtDateTime(lead.updated_at)],
  ];
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{lead.customer_name} <span className="font-mono text-sm font-normal text-slate-500">{lead.lead_code}</span>{lead.is_demo && <Badge tone="amber">Demo</Badge>}{lead.is_archived && <Badge>Archived</Badge>}</span>}
        subtitle={lead.business_name}
        actions={<>
          <button className="btn-success" disabled={dialing || lead.contact_permission === 'revoked' || lead.dnc} onClick={() => dial({ leadId: lead.id })}><Phone size={16} />Call</button>
          {can('followups.manage_own') && <button className="btn-secondary" onClick={() => setFu({ title: `Follow up with ${lead.customer_name}`, due: toLocalInput(new Date(Date.now() + 86400000)) })}><CalendarPlus size={16} />Follow-up</button>}
          {can('leads.update') && <button className="btn-secondary" onClick={() => setEdit(true)}><Pencil size={16} />Edit</button>}
          {can('leads.archive') && <button className="btn-secondary" onClick={async () => { if (await confirm({ title: lead.is_archived ? 'Restore lead?' : 'Archive lead?', message: lead.is_archived ? 'The lead will be visible again.' : 'Archived leads are hidden and removed from campaign queues.' })) { await api.put(`/leads/${lead.id}/archive`, { archived: !lead.is_archived }); refresh(); } }}>{lead.is_archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}{lead.is_archived ? 'Restore' : 'Archive'}</button>}
        </>} />
      {(lead.dnc || lead.contact_permission === 'revoked') && <div className="mb-3"><Notice tone="amber">Calling is blocked: {lead.dnc ? 'the number is on the internal Do Not Call list' : 'contact permission has been revoked'}.</Notice></div>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-4">
          <Card title="Status">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: lead.stage && lead.stage.color }} />
              {can('leads.update') && meta ? <Select value={lead.stage_id} onChange={(e) => changeStage(e.target.value)} options={meta.stages.map((s) => ({ value: s.id, label: s.name }))} aria-label="Lead status" /> : <span className="font-medium">{lead.stage && lead.stage.name}</span>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">{(lead.tags || []).map((t) => <Badge key={t.id} tone="blue">{t.name}</Badge>)}</div>
          </Card>
          <Card title="Details"><dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">{fields.map(([k, v]) => <div key={k} className="grid grid-cols-[140px_1fr] gap-2 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="break-words font-medium">{v || '—'}</dd></div>)}</dl></Card>
          <Card title="Campaigns">{lead.campaigns.length ? <ul className="space-y-1 text-sm">{lead.campaigns.map((c) => <li key={c.id} className="flex justify-between"><Link className="text-brand-700" to={`/campaigns/${c.campaign_id}`}>{c.campaign && c.campaign.name}</Link><span><StatusBadge status={c.status} /> <span className="text-xs text-slate-500">{c.attempts} attempts</span></span></li>)}</ul> : <p className="text-sm text-slate-500">Not in any campaign</p>}</Card>
        </div>
        <div className="space-y-4">
          <Card title="Add note">
            <div className="flex gap-2"><textarea className="input min-h-[60px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a note…" /><button className="btn-primary self-start" disabled={!note.trim()} onClick={async () => { try { await api.post(`/leads/${lead.id}/notes`, { body: note }); setNote(''); reloadTimeline(); } catch (err) { toast(errorMessage(err), 'error'); } }}>Add</button></div>
          </Card>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'activity', label: 'Activity history' }, { value: 'calls', label: 'Calls', count: lead.calls.length }, { value: 'followups', label: 'Follow-ups', count: lead.followUps.length }, { value: 'consultations', label: 'Consultations', count: lead.consultations.length }]} />
          {tab === 'activity' && (
            <Card bodyClass="p-0">
              <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                {(timeline || []).map((i, idx) => { const I = ICONS[i.type] || MessageSquare; return (
                  <li key={idx} className="flex gap-3 px-4 py-3"><span className="mt-0.5 rounded-full bg-slate-100 p-1.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><I size={14} /></span>
                    <div className="min-w-0 flex-1"><div className="text-sm font-medium">{i.title}</div>{i.body && <div className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{i.body}</div>}<div className="text-xs text-slate-400">{fmtDateTime(i.at)}{i.by ? ` · ${i.by}` : ''}</div></div></li>); })}
                {timeline && !timeline.length && <li><EmptyState title="No activity yet" /></li>}
              </ol>
            </Card>
          )}
          {tab === 'calls' && <Card bodyClass="p-0"><table className="min-w-full"><thead><tr><th className="th">Time</th><th className="th">Dir.</th><th className="th">Status</th><th className="th">Talk</th><th className="th">Agent</th><th className="th">Disposition</th></tr></thead><tbody>{lead.calls.map((c) => <tr key={c.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td"><Link className="text-brand-700" to={`/call-history?callId=${c.id}`}>{fmtDateTime(c.started_at)}</Link></td><td className="td">{c.direction}</td><td className="td"><StatusBadge status={c.status} /></td><td className="td">{fmtDuration(c.talk_duration_seconds)}</td><td className="td">{c.agent && c.agent.first_name}</td><td className="td">{c.disposition && c.disposition.type ? c.disposition.type.name : '—'}</td></tr>)}</tbody></table>{!lead.calls.length && <EmptyState title="No calls" />}</Card>}
          {tab === 'followups' && <Card bodyClass="p-0"><ul className="divide-y divide-slate-100 dark:divide-slate-800">{lead.followUps.map((f) => <li key={f.id} className="flex justify-between px-4 py-2 text-sm"><span>{f.title}<span className="block text-xs text-slate-500">{fmtDateTime(f.due_at)}</span></span><StatusBadge status={f.status} /></li>)}</ul>{!lead.followUps.length && <EmptyState title="No follow-ups" />}</Card>}
          {tab === 'consultations' && <Card bodyClass="p-0"><ul className="divide-y divide-slate-100 dark:divide-slate-800">{lead.consultations.map((c) => <li key={c.id} className="flex justify-between px-4 py-2 text-sm"><Link className="text-brand-700" to={`/consultations?id=${c.id}`}>{c.scheduled_at ? fmtDateTime(c.scheduled_at) : 'Unscheduled'} · {titleCase(c.mode)}</Link><StatusBadge status={c.status} /></li>)}</ul>{!lead.consultations.length && <EmptyState title="No consultations" action={can('consultations.manage') && <Link className="btn-secondary" to={`/consultations?new=${lead.id}`}>Create consultation</Link>} />}</Card>}
        </div>
      </div>
      <LeadFormModal open={edit} onClose={() => setEdit(false)} lead={lead} onSaved={refresh} />
      <Modal open={!!fu} onClose={() => setFu(null)} title="Schedule follow-up" size="sm" footer={<><button className="btn-secondary" onClick={() => setFu(null)}>Cancel</button><button className="btn-primary" onClick={async () => { try { await api.post('/follow-ups', { lead_id: lead.id, title: fu.title, due_at: fromLocalInput(fu.due), priority: fu.priority || 'medium' }); toast('Follow-up scheduled'); setFu(null); refresh(); } catch (err) { toast(errorMessage(err), 'error'); } }}>Schedule</button></>}>
        {fu && <div className="space-y-3"><Field label="Title"><input className="input" value={fu.title} onChange={(e) => setFu({ ...fu, title: e.target.value })} /></Field><Field label="Due (IST)"><input type="datetime-local" className="input" value={fu.due} onChange={(e) => setFu({ ...fu, due: e.target.value })} /></Field><Field label="Priority"><Select value={fu.priority || 'medium'} onChange={(e) => setFu({ ...fu, priority: e.target.value })} options={['low', 'medium', 'high', 'urgent']} /></Field></div>}
      </Modal>
    </div>
  );
}
