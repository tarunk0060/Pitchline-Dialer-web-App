import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import api, { errorMessage } from '../services/api';
import { Field, Modal, Select, useUi } from './ui';
import { PRIORITIES, REG_STATUSES } from '../constants';
import { titleCase } from '../utils/format';
import { useAuth } from '../context/AuthContext';

/** Create / edit lead. Only necessary fields are required (name + phone). */
export function LeadFormModal({ open, onClose, lead, onSaved }) {
  const { toast } = useUi();
  const { can } = useAuth();
  const [meta, setMeta] = useState({ stages: [], tags: [], services: [], sources: [] });
  const [users, setUsers] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState(null);
  const [dup, setDup] = useState(null);
  const { register, handleSubmit, reset, watch, setValue, formState: { isSubmitting, errors } } = useForm();
  useEffect(() => {
    if (!open) return;
    api.get('/leads/meta').then((r) => setMeta(r.data.data));
    if (can('leads.assign')) api.get('/employees/options').then((r) => setUsers(r.data.data)).catch(() => {});
    api.get('/campaigns', { params: { pageSize: 200 } }).then((r) => setCampaigns(r.data.data)).catch(() => {});
    setError(null); setDup(null);
    reset(lead ? { ...lead, phone: lead.phone && lead.phone.includes('X') ? '' : lead.phone, interested_services: lead.interested_services || [], tag_ids: (lead.tags || []).map((t) => String(t.id)), campaign_id: lead.campaign_id || '', assigned_user_id: lead.assigned_user_id || '' } : { priority: 'medium', contact_permission: 'unknown', business_registration_status: 'unknown', msme_registration_status: 'unknown', interested_services: [], tag_ids: [] });
  }, [open, lead]); // eslint-disable-line react-hooks/exhaustive-deps
  const services = watch('interested_services') || [];
  const checkDup = async (phone) => {
    if (!phone || (lead && !phone)) return;
    try { const r = await api.get('/leads/check-duplicate', { params: { phone } }); setDup(r.data.data.duplicate && (!lead || r.data.data.duplicate.id !== lead.id) ? r.data.data.duplicate : (r.data.data.valid ? null : { invalid: true })); } catch { /* ignore */ }
  };
  const onSubmit = async (v) => {
    setError(null);
    const body = { ...v };
    ['campaign_id', 'assigned_user_id', 'funding_requirement'].forEach((k) => { body[k] = body[k] === '' || body[k] === undefined || body[k] === null ? null : Number(body[k]); });
    body.tag_ids = (v.tag_ids || []).map(Number);
    if (!body.email) body.email = null;
    if (lead && !body.phone) delete body.phone;
    ['id', 'lead_code', 'stage', 'assignee', 'campaign', 'tags', 'created_at', 'updated_at', 'deleted_at', 'phone_normalized', 'calls', 'followUps', 'consultations', 'campaigns', 'dnc', 'contact', 'creator', 'is_demo', 'is_archived', 'archived_at', 'last_contacted_at', 'call_count', 'created_by', 'stage_id', 'follow_up_at'].forEach((k) => delete body[k]);
    if (!can('leads.assign')) delete body.assigned_user_id;
    try {
      const r = lead ? await api.put(`/leads/${lead.id}`, body) : await api.post('/leads', body);
      toast(lead ? 'Lead updated' : 'Lead created'); onSaved && onSaved(r.data.data); onClose();
    } catch (err) { setError(errorMessage(err)); }
  };
  return (
    <Modal open={open} onClose={onClose} title={lead ? `Edit ${lead.customer_name}` : 'New lead'} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={isSubmitting} onClick={handleSubmit(onSubmit)}>{isSubmitting ? 'Saving…' : 'Save lead'}</button></>}>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit(onSubmit)}>
        <Field label="Customer name *" error={errors.customer_name && 'Required'}><input className="input" {...register('customer_name', { required: true })} /></Field>
        <Field label={lead ? 'Phone (leave blank to keep)' : 'Phone *'} error={errors.phone ? 'Required' : dup ? (dup.invalid ? 'Invalid phone number' : `Duplicate of ${dup.customer_name} (${dup.lead_code})`) : null}><input className="input" inputMode="tel" {...register('phone', { required: !lead, onBlur: (e) => checkDup(e.target.value) })} placeholder="+91 98XXXXXXXX" /></Field>
        <Field label="Alternate phone"><input className="input" {...register('alternate_phone')} /></Field>
        <Field label="Email"><input className="input" type="email" {...register('email')} /></Field>
        <Field label="Business name"><input className="input" {...register('business_name')} /></Field>
        <Field label="Business type"><input className="input" {...register('business_type')} placeholder="Proprietorship, Pvt Ltd…" /></Field>
        <Field label="Industry"><input className="input" {...register('industry')} /></Field>
        <div className="grid grid-cols-2 gap-2"><Field label="City"><input className="input" {...register('city')} /></Field><Field label="State"><input className="input" {...register('state')} /></Field></div>
        <Field label="Business registration"><Select options={REG_STATUSES} {...register('business_registration_status')} /></Field>
        <Field label="MSME (Udyam) registration"><Select options={REG_STATUSES} {...register('msme_registration_status')} /></Field>
        <Field label="Annual turnover range"><Select placeholder="—" options={['< 40 Lakh', '40 Lakh - 1 Cr', '1 Cr - 5 Cr', '5 Cr - 25 Cr', '> 25 Cr']} {...register('annual_turnover_range')} /></Field>
        <Field label="Business age"><Select placeholder="—" options={['< 1 year', '1-3 years', '3-5 years', '5-10 years', '> 10 years']} {...register('business_age')} /></Field>
        <Field label="Funding requirement (₹)"><input className="input" type="number" min="0" {...register('funding_requirement')} /></Field>
        <Field label="Purpose of funding"><input className="input" {...register('funding_purpose')} /></Field>
        <Field label="Existing loan information" className="sm:col-span-2" hint="Optional. Do not record account numbers or other unnecessary sensitive details."><input className="input" {...register('existing_loan_info')} /></Field>
        <div className="sm:col-span-2"><span className="label">Interested services</span>
          <div className="flex flex-wrap gap-1">{meta.services.map((s) => { const on = services.includes(s); return <button type="button" key={s} onClick={() => setValue('interested_services', on ? services.filter((x) => x !== s) : [...services, s])} className={`chip ${on ? 'chip-on' : ''}`}>{s}</button>; })}</div>
        </div>
        <Field label="Lead source"><input className="input" list="lead-sources" {...register('lead_source')} /><datalist id="lead-sources">{meta.sources.map((s) => <option key={s} value={s} />)}</datalist></Field>
        <Field label="Priority"><Select options={PRIORITIES} {...register('priority')} /></Field>
        <Field label="Campaign"><Select placeholder="None" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} {...register('campaign_id')} /></Field>
        {can('leads.assign') && <Field label="Assigned employee"><Select placeholder="Unassigned" options={users.map((u) => ({ value: u.id, label: u.name }))} {...register('assigned_user_id')} /></Field>}
        <Field label="Contact permission" hint="Record consent; 'revoked' blocks calls"><Select options={['granted', 'pending', 'revoked', 'unknown']} {...register('contact_permission')} /></Field>
        <Field label="Tags"><select multiple className="input h-20" {...register('tag_ids')}>{meta.tags.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}</select></Field>
        {error && <div className="text-sm text-red-600 sm:col-span-2" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

/** Bulk assignment (manual / round-robin / workload). */
export function AssignModal({ open, onClose, leadIds, onDone }) {
  const { toast } = useUi();
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState([]);
  const [method, setMethod] = useState('round_robin');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { api.get('/employees/options').then((r) => setUsers(r.data.data.filter((u) => ['sales_agent', 'team_leader'].includes(u.role)))); setSelected([]); } }, [open]);
  const submit = async () => {
    setBusy(true);
    try { const r = await api.post('/leads/assign', { lead_ids: leadIds, user_ids: method === 'manual' ? selected.slice(0, 1) : selected, method }); toast(`${r.data.data.assigned} lead(s) assigned`); onDone && onDone(); onClose(); }
    catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Assign ${leadIds.length} lead(s)`} footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !selected.length} onClick={submit}>Assign</button></>}>
      <div className="space-y-3">
        <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)} options={[{ value: 'manual', label: 'Manual — one employee' }, { value: 'round_robin', label: 'Round-robin across selected' }, { value: 'workload', label: 'Workload-based (fewest open leads first)' }]} /></Field>
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {users.map((u) => (
            <label key={u.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
              <input type={method === 'manual' ? 'radio' : 'checkbox'} name="assignee" checked={selected.includes(u.id)} onChange={() => setSelected(method === 'manual' ? [u.id] : selected.includes(u.id) ? selected.filter((x) => x !== u.id) : [...selected, u.id])} />
              {u.name} <span className="text-xs text-slate-500">{u.employee_id} · {titleCase(u.role)}</span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}
