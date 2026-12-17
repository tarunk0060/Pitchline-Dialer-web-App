import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Upload, FileDown, Save } from 'lucide-react';
import api, { downloadFile, errorMessage } from '../services/api';
import { useApi, useTableState, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, DataTable, StatusBadge, Modal, Field, Select, useUi, SearchBar, Tabs, Card, EmptyState } from '../components/ui';
import { fmtDateTime, toLocalInput, fromLocalInput, titleCase, fmtINR } from '../utils/format';

const DOC_STATUSES = ['required', 'requested', 'received', 'verified', 'rejected'];

function ConsultationEditor({ id, leadId, onClose, onSaved }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [c, setC] = useState(null);
  const [tab, setTab] = useState('profile');
  const [users, setUsers] = useState([]); const [services, setServices] = useState([]); const [schemes, setSchemes] = useState([]);
  const [newDoc, setNewDoc] = useState({ name: '', file: null });
  const [app, setApp] = useState(null);
  const load = async () => {
    if (id) { const r = await api.get(`/consultations/${id}`); setC({ ...r.data.data, scheduled_local: r.data.data.scheduled_at ? toLocalInput(r.data.data.scheduled_at) : '' }); }
    else setC({ lead_id: Number(leadId), status: 'scheduled', mode: 'phone', scheduled_local: toLocalInput(new Date(Date.now() + 86400000)), duration_minutes: 30, document_checklist: [{ name: 'PAN card', status: 'required' }, { name: 'GST registration', status: 'required' }, { name: 'Bank statements (12 months)', status: 'required' }, { name: 'Udyam registration', status: 'required' }], interested_services: [] });
  };
  useEffect(() => {
    load().catch((e) => toast(errorMessage(e), 'error'));
    api.get('/employees/options').then((r) => setUsers(r.data.data)).catch(() => {});
    api.get('/leads/meta').then((r) => setServices(r.data.data.services)).catch(() => {});
    api.get('/schemes').then((r) => setSchemes(r.data.data)).catch(() => {});
  }, [id, leadId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return null;
  const editable = can('consultations.manage');
  const save = async () => {
    const body = { lead_id: c.lead_id, consultant_user_id: c.consultant_user_id ? Number(c.consultant_user_id) : null, scheduled_at: c.scheduled_local ? fromLocalInput(c.scheduled_local) : null, duration_minutes: c.duration_minutes ? Number(c.duration_minutes) : null, mode: c.mode, status: c.status, business_profile: c.business_profile || null, growth_requirements: c.growth_requirements || null, funding_requirements: c.funding_requirements || null, interested_services: c.interested_services || [], notes: c.notes || null, internal_remarks: c.internal_remarks || null, document_checklist: c.document_checklist || [], application_status: c.application_status };
    try { const r = id ? await api.put(`/consultations/${id}`, body) : await api.post('/consultations', body); toast('Consultation saved'); onSaved && onSaved(r.data.data); if (id) load(); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value });
  const ta = (k, label) => <Field label={label}><textarea className="input min-h-[80px]" value={c[k] || ''} onChange={set(k)} disabled={!editable} /></Field>;
  return (
    <Modal open onClose={onClose} title={c.lead ? `Consultation — ${c.lead.customer_name}` : 'New consultation'} size="xl" footer={editable && <button className="btn-primary" onClick={save}><Save size={14} />Save</button>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'profile', label: 'Profile & requirements' }, { value: 'checklist', label: 'Documents' }, ...(id ? [{ value: 'applications', label: 'Applications' }, { value: 'timeline', label: 'Timeline' }] : [])]} />
      {tab === 'profile' && (
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Appointment (IST)"><input type="datetime-local" className="input" value={c.scheduled_local} onChange={set('scheduled_local')} disabled={!editable} /></Field>
          <Field label="Mode"><Select value={c.mode} onChange={set('mode')} options={['phone', 'video', 'in_person']} disabled={!editable} /></Field>
          <Field label="Consultant"><Select value={c.consultant_user_id || ''} onChange={set('consultant_user_id')} placeholder="Me" options={users.map((u) => ({ value: u.id, label: u.name }))} disabled={!editable} /></Field>
          <Field label="Status"><Select value={c.status} onChange={set('status')} options={['scheduled', 'completed', 'cancelled', 'no_show']} disabled={!editable} /></Field>
          <Field label="Application status"><Select value={c.application_status || 'not_started'} onChange={set('application_status')} options={['not_started', 'preparing', 'submitted', 'under_review', 'approved', 'rejected']} disabled={!editable} /></Field>
          <Field label="Duration (min)"><input type="number" className="input" value={c.duration_minutes || ''} onChange={set('duration_minutes')} disabled={!editable} /></Field>
          <div className="md:col-span-3"><span className="label">Interested services</span><div className="flex flex-wrap gap-1">{services.map((s) => { const on = (c.interested_services || []).includes(s); return <button type="button" disabled={!editable} key={s} onClick={() => setC({ ...c, interested_services: on ? c.interested_services.filter((x) => x !== s) : [...(c.interested_services || []), s] })} className={`chip ${on ? 'chip-on' : ''}`}>{s}</button>; })}</div></div>
          <div className="md:col-span-3 grid gap-3 md:grid-cols-3">{ta('business_profile', 'Customer business profile')}{ta('growth_requirements', 'Business growth requirements')}{ta('funding_requirements', 'Funding requirements')}</div>
          <div className="md:col-span-3 grid gap-3 md:grid-cols-2">{ta('notes', 'Consultation notes')}{ta('internal_remarks', 'Internal remarks (not shared with customer)')}</div>
        </div>
      )}
      {tab === 'checklist' && (
        <div className="space-y-4">
          <div><div className="label">Document requirements checklist</div>
            {(c.document_checklist || []).map((d, i) => (
              <div key={i} className="mb-1 flex gap-2"><input className="input" value={d.name} disabled={!editable} onChange={(e) => { const l = [...c.document_checklist]; l[i] = { ...d, name: e.target.value }; setC({ ...c, document_checklist: l }); }} /><Select className="w-40" value={d.status} disabled={!editable} onChange={(e) => { const l = [...c.document_checklist]; l[i] = { ...d, status: e.target.value }; setC({ ...c, document_checklist: l }); }} options={DOC_STATUSES} />{editable && <button className="btn-ghost" onClick={() => setC({ ...c, document_checklist: c.document_checklist.filter((_, j) => j !== i) })}>Remove</button>}</div>
            ))}
            {editable && <button className="btn-secondary mt-1" onClick={() => setC({ ...c, document_checklist: [...(c.document_checklist || []), { name: '', status: 'required' }] })}><Plus size={14} />Add item</button>}
          </div>
          {id && (
            <div><div className="label">Customer documents ({(c.documents || []).length})</div>
              <ul className="mb-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">{(c.documents || []).map((d) => <li key={d.id} className="flex items-center justify-between py-1.5"><span>{d.name} <span className="text-xs text-slate-500">{d.original_name}</span></span><span className="flex items-center gap-2">{editable ? <Select className="w-32 py-1" value={d.status} onChange={async (e) => { await api.put(`/consultations/documents/item/${d.id}`, { status: e.target.value }); load(); }} options={DOC_STATUSES} /> : <StatusBadge status={d.status} />}{d.has_file && <button className="btn-ghost p-1" onClick={() => downloadFile(`/consultations/documents/item/${d.id}/file`, {}, d.original_name)} aria-label="Download"><FileDown size={14} /></button>}</span></li>)}</ul>
              {editable && <div className="flex flex-wrap items-end gap-2"><Field label="Document name"><input className="input" value={newDoc.name} onChange={(e) => setNewDoc({ ...newDoc, name: e.target.value })} /></Field><input type="file" accept=".pdf,.jpg,.jpeg,.png" className="text-xs" onChange={(e) => setNewDoc({ ...newDoc, file: e.target.files[0] })} aria-label="Document file" /><button className="btn-secondary" disabled={!newDoc.name} onClick={async () => { const fd = new FormData(); fd.append('name', newDoc.name); fd.append('consultation_id', String(id)); if (newDoc.file) fd.append('file', newDoc.file); try { await api.post(`/consultations/documents/${c.lead_id}`, fd); setNewDoc({ name: '', file: null }); load(); } catch (e) { toast(errorMessage(e), 'error'); } }}><Upload size={14} />Add document</button></div>}
              <p className="mt-1 text-xs text-slate-500">PDF/JPG/PNG up to the configured size. Collect only documents needed for the service.</p>
            </div>
          )}
        </div>
      )}
      {tab === 'applications' && (
        <div className="space-y-3">
          <table className="min-w-full text-sm"><thead><tr><th className="th">Type</th><th className="th">Scheme</th><th className="th">Lender / agency</th><th className="th">Reference</th><th className="th">Status</th><th className="th">Requested</th><th className="th">Approved</th><th className="th" /></tr></thead>
            <tbody>{(c.applications || []).map((a) => <tr key={a.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{a.application_type}</td><td className="td">{a.scheme ? a.scheme.name : '—'}</td><td className="td">{a.lender_or_agency || '—'}</td><td className="td">{a.reference_number || '—'}</td><td className="td"><StatusBadge status={a.status} /></td><td className="td">{fmtINR(a.amount_requested)}</td><td className="td">{fmtINR(a.amount_approved)}</td><td className="td">{editable && <button className="btn-ghost text-xs" onClick={() => setApp(a)}>Edit</button>}</td></tr>)}</tbody></table>
          {!(c.applications || []).length && <EmptyState title="No applications tracked yet" />}
          {editable && <button className="btn-secondary" onClick={() => setApp({ application_type: '', status: 'draft' })}><Plus size={14} />Track application</button>}
          {app && (
            <Card title={app.id ? 'Edit application' : 'New application'}>
              <div className="grid gap-2 md:grid-cols-3">
                <Field label="Application type *"><input className="input" value={app.application_type || ''} onChange={(e) => setApp({ ...app, application_type: e.target.value })} /></Field>
                <Field label="Scheme"><Select value={app.scheme_id || ''} onChange={(e) => setApp({ ...app, scheme_id: e.target.value })} placeholder="None" options={schemes.map((s) => ({ value: s.id, label: s.name }))} /></Field>
                <Field label="Lender / agency"><input className="input" value={app.lender_or_agency || ''} onChange={(e) => setApp({ ...app, lender_or_agency: e.target.value })} /></Field>
                <Field label="Reference no."><input className="input" value={app.reference_number || ''} onChange={(e) => setApp({ ...app, reference_number: e.target.value })} /></Field>
                <Field label="Status"><Select value={app.status} onChange={(e) => setApp({ ...app, status: e.target.value })} options={['draft', 'submitted', 'under_review', 'approved', 'rejected', 'disbursed', 'withdrawn']} /></Field>
                <Field label="Amount requested (₹)"><input type="number" className="input" value={app.amount_requested || ''} onChange={(e) => setApp({ ...app, amount_requested: e.target.value })} /></Field>
                <Field label="Amount approved (₹)"><input type="number" className="input" value={app.amount_approved || ''} onChange={(e) => setApp({ ...app, amount_approved: e.target.value })} /></Field>
                <Field label="Remarks" className="md:col-span-2"><input className="input" value={app.remarks || ''} onChange={(e) => setApp({ ...app, remarks: e.target.value })} /></Field>
              </div>
              <div className="mt-2 flex gap-2"><button className="btn-primary" disabled={!app.application_type} onClick={async () => { const body = { lead_id: c.lead_id, consultation_id: id, application_type: app.application_type, scheme_id: app.scheme_id ? Number(app.scheme_id) : null, lender_or_agency: app.lender_or_agency || null, reference_number: app.reference_number || null, status: app.status, amount_requested: app.amount_requested ? Number(app.amount_requested) : null, amount_approved: app.amount_approved ? Number(app.amount_approved) : null, remarks: app.remarks || null, ...(app.status === 'submitted' && !app.submitted_at ? { submitted_at: new Date().toISOString() } : {}) }; try { if (app.id) await api.put(`/consultations/applications/${app.id}`, body); else await api.post('/consultations/applications', body); setApp(null); load(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save application</button><button className="btn-secondary" onClick={() => setApp(null)}>Cancel</button></div>
            </Card>
          )}
        </div>
      )}
      {tab === 'timeline' && <ol className="space-y-2 text-sm">{(c.timeline || []).map((i, k) => <li key={k} className="border-l-2 border-brand-200 pl-3"><div className="font-medium">{i.title}</div>{i.body && <div className="text-slate-600 dark:text-slate-300">{i.body}</div>}<div className="text-xs text-slate-400">{fmtDateTime(i.at)}{i.by ? ` · ${i.by}` : ''}</div></li>)}</ol>}
    </Modal>
  );
}

export default function Consultations() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const t = useTableState({ sort: 'scheduled_at', order: 'desc' });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, meta, loading, error, reload } = useApi('/consultations', t.params);
  const [leadPick, setLeadPick] = useState(null); const [leadQ, setLeadQ] = useState(''); const dlq = useDebounce(leadQ); const [leadOpts, setLeadOpts] = useState([]);
  useEffect(() => { if (leadPick !== null && dlq.length >= 2) api.get('/leads', { params: { q: dlq, pageSize: 10 } }).then((r) => setLeadOpts(r.data.data)); }, [dlq, leadPick]);
  const openId = sp.get('id'); const newLead = sp.get('new');
  return (
    <div>
      <PageHeader title="Consultations" subtitle="Business growth and funding consultations (separate from telephony)" actions={can('consultations.manage') && <button className="btn-primary" onClick={() => setLeadPick('')}><Plus size={16} />New consultation</button>} />
      <div className="mb-3 flex flex-wrap gap-2"><SearchBar value={q} onChange={setQ} className="w-full sm:w-72" placeholder="Search customer or business" /><Select className="w-48" value={t.state.status || ''} onChange={(e) => t.set({ status: e.target.value })} placeholder="All statuses" options={['scheduled', 'completed', 'cancelled', 'no_show']} aria-label="Status" /></div>
      <DataTable rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={t.state} onSort={t.onSort} onRowClick={(c) => setSp({ id: c.id })} columns={[
        { key: 'scheduled_at', label: 'Appointment', sortable: true, render: (c) => (c.scheduled_at ? fmtDateTime(c.scheduled_at) : '—') },
        { key: 'lead', label: 'Customer', render: (c) => (c.lead ? <Link className="text-brand-700" to={`/leads/${c.lead.id}`} onClick={(e) => e.stopPropagation()}>{c.lead.customer_name}<span className="block text-xs text-slate-500">{c.lead.business_name}</span></Link> : '—') },
        { key: 'consultant', label: 'Consultant', render: (c) => (c.consultant ? `${c.consultant.first_name} ${c.consultant.last_name || ''}` : '—') },
        { key: 'mode', label: 'Mode', render: (c) => titleCase(c.mode) },
        { key: 'status', label: 'Status', sortable: true, render: (c) => <StatusBadge status={c.status} /> },
        { key: 'application_status', label: 'Application', render: (c) => titleCase(c.application_status) },
        { key: 'services', label: 'Services', render: (c) => (c.interested_services || []).join(', ') || '—' },
      ]} />
      {leadPick !== null && (
        <Modal open onClose={() => setLeadPick(null)} title="Select customer" size="sm">
          <SearchBar value={leadQ} onChange={setLeadQ} placeholder="Search leads" />
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">{leadOpts.map((l) => <li key={l.id}><button className="w-full px-2 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => { setLeadPick(null); setSp({ new: l.id }); }}>{l.customer_name}<span className="block text-xs text-slate-500">{l.business_name}</span></button></li>)}</ul>
        </Modal>
      )}
      {(openId || newLead) && <ConsultationEditor key={openId || `new-${newLead}`} id={openId} leadId={newLead} onClose={() => setSp({})} onSaved={(c) => { reload(); if (!openId && c) setSp({ id: c.id }); }} />}
    </div>
  );
}
