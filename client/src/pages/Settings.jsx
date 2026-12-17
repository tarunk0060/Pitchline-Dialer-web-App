import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Save, Plus, Pencil, Trash2, PlugZap, CheckCircle2, XCircle, RefreshCw, Webhook } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { PageHeader, Card, Field, Select, useUi, Modal, Badge, StatusBadge, DataTable, Notice, Skeleton, EmptyState, ErrorMessage } from '../components/ui';
import { fmtDateTime, titleCase } from '../utils/format';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const GROUPS = {
  company: { title: 'Company information', fields: [['name', 'Company name'], ['legal_name', 'Legal name'], ['address', 'Address', 'textarea'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website']] },
  branding: { title: 'Application branding', fields: [['app_name', 'Application name'], ['primary_color', 'Primary colour', 'color']] },
  timezone: { title: 'Time zone', fields: [['display_timezone', 'Display time zone', 'select', ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'UTC']]], note: 'All timestamps are stored in UTC and displayed in this time zone.' },
  calling: { title: 'Calling preferences & compliance', fields: [['default_country_code', 'Default country (ISO)'], ['require_disposition', 'Require disposition after calls', 'bool'], ['calling_hours_start', 'Default calling hours from', 'time'], ['calling_hours_end', 'Default calling hours to', 'time'], ['calling_days', 'Default calling days', 'days'], ['enforce_calling_hours_manual', 'Also enforce calling hours for manual calls', 'bool'], ['max_attempts_per_number_per_day', 'Max outbound attempts per number per day (0 = no limit)', 'number'], ['recording_disclosure_enabled', 'Show recording disclosure to agents', 'bool'], ['recording_disclosure_text', 'Recording disclosure text', 'textarea'], ['auto_dial_verified', 'Auto-dial verified: telephony setup and regulatory review completed (enables campaign auto-dial)', 'bool']] },
  campaign_defaults: { title: 'Campaign defaults', fields: [['max_attempts', 'Max attempts', 'number'], ['retry_interval_minutes', 'Retry interval (minutes)', 'number'], ['daily_target', 'Daily target', 'number'], ['auto_dial_delay_seconds', 'Auto-dial delay (s)', 'number']] },
  notifications: { title: 'Notification preferences', fields: [['callback_reminder_minutes', 'Callback reminder lead time (minutes)', 'number'], ['notify_team_leader_on_overdue', 'Notify team leader about overdue follow-ups', 'bool']] },
  recording_access: { title: 'Recording access policy', fields: [['agents_view_own', 'Agents can play their own recordings', 'bool'], ['team_leaders_view_team', 'Team leaders can play team recordings', 'bool'], ['download_roles', 'Roles allowed to download', 'multi', ['super_admin', 'admin', 'team_leader', 'sales_agent']], ['audit_playback', 'Audit every playback', 'bool']] },
  retention: { title: 'Data retention', fields: [['call_logs_days', 'Call logs (days)', 'number'], ['recordings_metadata_days', 'Recording metadata (days)', 'number'], ['audit_logs_days', 'Audit logs (days)', 'number'], ['notifications_days', 'Notifications (days)', 'number'], ['webhook_events_days', 'Webhook events (days)', 'number']], note: 'A nightly job deletes records older than these limits. Recording audio is stored by Vonage, not in this database; apply provider-side retention in your Vonage account.' },
  security: { title: 'Security', fields: [['max_failed_logins', 'Lock account after failed sign-ins', 'number'], ['lockout_minutes', 'Lockout duration (minutes)', 'number'], ['session_idle_timeout_minutes', 'Session idle timeout (minutes)', 'number'], ['password_min_length', 'Minimum password length', 'number'], ['mask_phone_numbers', 'Mask customer phone numbers for users without "phone.unmask"', 'bool']] },
};

function GroupForm({ group, values, editable, onSaved }) {
  const { toast } = useUi();
  const def = GROUPS[group];
  const [v, setV] = useState(values || {});
  useEffect(() => setV(values || {}), [values]);
  const save = async () => {
    const body = {};
    def.fields.forEach(([k, , type]) => { body[k] = type === 'number' ? Number(v[k]) : v[k]; });
    try { await api.put(`/settings/group/${group}`, body); toast('Settings saved'); onSaved(); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  return (
    <Card title={def.title} actions={editable && <button className="btn-primary" onClick={save}><Save size={14} />Save</button>}>
      {def.note && <div className="mb-3"><Notice>{def.note}</Notice></div>}
      {!editable && <div className="mb-3 text-xs text-amber-700">Read-only for your role.</div>}
      <div className="grid gap-3 md:grid-cols-2">
        {def.fields.map(([k, label, type, options]) => {
          const val = v[k];
          if (type === 'bool') return <label key={k} className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" disabled={!editable} checked={!!val} onChange={(e) => setV({ ...v, [k]: e.target.checked })} />{label}</label>;
          if (type === 'days') return <div key={k}><span className="label">{label}</span><div className="flex flex-wrap gap-1">{DAYS.map(([d, l]) => <button type="button" key={d} disabled={!editable} onClick={() => setV({ ...v, [k]: (val || []).includes(d) ? val.filter((x) => x !== d) : [...(val || []), d] })} className={`chip ${(val || []).includes(d) ? 'chip-on' : ''}`}>{l}</button>)}</div></div>;
          if (type === 'multi') return <div key={k}><span className="label">{label}</span><div className="flex flex-wrap gap-3 text-sm">{options.map((o) => <label key={o} className="flex items-center gap-1"><input type="checkbox" disabled={!editable} checked={(val || []).includes(o)} onChange={() => setV({ ...v, [k]: (val || []).includes(o) ? val.filter((x) => x !== o) : [...(val || []), o] })} />{titleCase(o)}</label>)}</div></div>;
          if (type === 'select') return <Field key={k} label={label}><Select disabled={!editable} value={val || ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} options={options.map((o) => ({ value: o, label: o }))} /></Field>;
          if (type === 'textarea') return <Field key={k} label={label} className="md:col-span-2"><textarea className="input" disabled={!editable} value={val || ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>;
          return <Field key={k} label={label}><input className="input" disabled={!editable} type={type === 'number' ? 'number' : type === 'time' ? 'time' : type === 'color' ? 'color' : 'text'} value={val ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>;
        })}
      </div>
    </Card>
  );
}

function Account() {
  const { user, refreshProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useUi();
  const [sp] = useSearchParams();
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [err, setErr] = useState(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Change password">
        {(sp.get('force') || user.must_change_password) && <div className="mb-3"><Notice tone="amber">You must set a new password before continuing.</Notice></div>}
        <div className="space-y-3">
          <Field label="Current password"><input type="password" autoComplete="current-password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New password" hint="8+ characters with upper- and lower-case letters and a number"><input type="password" autoComplete="new-password" className="input" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <Field label="Confirm new password"><input type="password" autoComplete="new-password" className="input" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button className="btn-primary" onClick={async () => { setErr(null); if (pw.newPassword !== pw.confirm) return setErr('Passwords do not match'); try { await api.post('/auth/change-password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword }); toast('Password changed'); setPw({ currentPassword: '', newPassword: '', confirm: '' }); await refreshProfile(); } catch (e) { setErr(errorMessage(e)); } return undefined; }}>Update password</button>
        </div>
      </Card>
      <Card title="Employee preferences">
        <div className="space-y-3 text-sm">
          <div><span className="font-medium">{user.full_name}</span> · {user.email} · {user.role && user.role.name}</div>
          <div>Vonage extension: {user.extension ? <span className="font-mono">{user.extension.extension_number}</span> : 'not mapped'}</div>
          <Field label="Theme"><Select value={theme} onChange={async (e) => { setTheme(e.target.value); await api.put('/auth/preferences', { theme: e.target.value }).catch(() => {}); }} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Field>
          <Field label="Default dialer country"><Select value={(user.preferences && user.preferences.defaultCountry) || 'IN'} onChange={async (e) => { await api.put('/auth/preferences', { defaultCountry: e.target.value }); await refreshProfile(); toast('Saved'); }} options={['IN', 'AE', 'US', 'GB', 'SG', 'NP', 'BD', 'LK', 'AU'].map((c) => ({ value: c, label: c }))} /></Field>
        </div>
      </Card>
    </div>
  );
}

function CrudList({ title, url, columns, fields, canEdit, emptyForm, toBody, note }) {
  const { toast } = useUi();
  const { data, loading, error, reload } = useApi(url);
  const [form, setForm] = useState(null);
  return (
    <Card title={title} actions={canEdit && <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setForm({ ...emptyForm })}><Plus size={14} />Add</button>} bodyClass="p-0">
      {note && <div className="p-3"><Notice>{note}</Notice></div>}
      {error && <div className="p-3"><ErrorMessage error={error} onRetry={reload} /></div>}
      {loading && !data ? <div className="p-4"><Skeleton /></div> : (
        <div className="overflow-x-auto"><table className="min-w-full"><thead><tr>{columns.map(([, l]) => <th key={l} className="th">{l}</th>)}<th className="th" /></tr></thead>
          <tbody>{(data || []).map((r) => <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800">{columns.map(([k, l, render]) => <td key={l} className="td whitespace-normal">{render ? render(r) : String(r[k] ?? '—')}</td>)}<td className="td">{canEdit && <button className="btn-ghost p-1" onClick={() => setForm({ ...emptyForm, ...r })} aria-label="Edit"><Pencil size={14} /></button>}</td></tr>)}</tbody></table></div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form && form.id ? `Edit ${title.toLowerCase()}` : `Add ${title.toLowerCase()}`} size="lg" footer={<button className="btn-primary" onClick={async () => { try { const body = toBody(form); if (form.id) await api.put(`${url}/${form.id}`, body); else await api.post(url, body); toast('Saved'); setForm(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button>}>
        {form && fields(form, setForm)}
      </Modal>
    </Card>
  );
}

function Dispositions({ canEdit }) {
  const stages = useApi('/settings/stages');
  return <CrudList title="Disposition" url="/settings/dispositions" canEdit={canEdit}
    emptyForm={{ name: '', category: 'other', sub_dispositions: [], requires_follow_up: false, marks_dnc: false, is_connected_outcome: false, campaign_lead_outcome: 'completed', maps_to_stage_id: '', sort_order: 100, is_active: true }}
    toBody={(f) => ({ name: f.name, category: f.category, sub_dispositions: (typeof f.sub_dispositions === 'string' ? f.sub_dispositions.split(',') : f.sub_dispositions || []).map((s) => s.trim()).filter(Boolean), requires_follow_up: !!f.requires_follow_up, marks_dnc: !!f.marks_dnc, is_connected_outcome: !!f.is_connected_outcome, campaign_lead_outcome: f.campaign_lead_outcome, maps_to_stage_id: f.maps_to_stage_id ? Number(f.maps_to_stage_id) : null, sort_order: Number(f.sort_order) || 0, is_active: !!f.is_active })}
    columns={[['name', 'Name'], ['category', 'Category', (r) => titleCase(r.category)], ['sub', 'Sub-dispositions', (r) => (r.sub_dispositions || []).join(', ') || '—'], ['outcome', 'Campaign outcome', (r) => titleCase(r.campaign_lead_outcome)], ['stage', 'Sets stage', (r) => (r.stage ? r.stage.name : '—')], ['flags', 'Flags', (r) => <>{r.requires_follow_up && <Badge tone="amber">Follow-up</Badge>} {r.marks_dnc && <Badge tone="red">DNC</Badge>}</>], ['active', 'Active', (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} />]]}
    fields={(f, set) => <div className="grid gap-3 md:grid-cols-2">
      <Field label="Name"><input className="input" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
      <Field label="Category"><Select value={f.category} onChange={(e) => set({ ...f, category: e.target.value })} options={['connected_positive', 'connected_negative', 'callback', 'not_connected', 'invalid', 'dnc', 'other']} /></Field>
      <Field label="Sub-dispositions (comma separated)" className="md:col-span-2"><input className="input" value={Array.isArray(f.sub_dispositions) ? f.sub_dispositions.join(', ') : f.sub_dispositions} onChange={(e) => set({ ...f, sub_dispositions: e.target.value })} /></Field>
      <Field label="Campaign lead outcome"><Select value={f.campaign_lead_outcome} onChange={(e) => set({ ...f, campaign_lead_outcome: e.target.value })} options={[{ value: 'completed', label: 'Completed (no more attempts)' }, { value: 'retry', label: 'Retry later' }, { value: 'dnc', label: 'Do not call' }]} /></Field>
      <Field label="Sets lead stage"><Select value={f.maps_to_stage_id || ''} onChange={(e) => set({ ...f, maps_to_stage_id: e.target.value })} placeholder="No change" options={(stages.data || []).map((s) => ({ value: s.id, label: s.name }))} /></Field>
      <Field label="Sort order"><input type="number" className="input" value={f.sort_order} onChange={(e) => set({ ...f, sort_order: e.target.value })} /></Field>
      <div className="space-y-1 text-sm">{[['requires_follow_up', 'Requires follow-up date'], ['marks_dnc', 'Adds number to Do Not Call list'], ['is_connected_outcome', 'Counts as a conversation'], ['is_active', 'Active']].map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={!!f[k]} onChange={(e) => set({ ...f, [k]: e.target.checked })} />{l}</label>)}</div>
    </div>} />;
}

function Stages({ canEdit }) {
  return <CrudList title="Lead stage" url="/settings/stages" canEdit={canEdit} note="Stages flagged “won” count as conversions; “qualified” stages count as qualified leads in dashboards."
    emptyForm={{ name: '', color: '#13203A', sort_order: 200, is_qualified: false, is_won: false, is_lost: false, is_closed: false, is_active: true }}
    toBody={(f) => ({ name: f.name, color: f.color, sort_order: Number(f.sort_order) || 0, is_qualified: !!f.is_qualified, is_won: !!f.is_won, is_lost: !!f.is_lost, is_closed: !!f.is_closed, is_active: !!f.is_active })}
    columns={[['sort_order', 'Order'], ['name', 'Stage', (r) => <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: r.color }} />{r.name}</span>], ['flags', 'Flags', (r) => <>{r.is_qualified && <Badge tone="blue">Qualified</Badge>} {r.is_won && <Badge tone="green">Won</Badge>} {r.is_lost && <Badge tone="red">Lost</Badge>} {r.is_closed && <Badge>Closed</Badge>}</>], ['active', 'Active', (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} />]]}
    fields={(f, set) => <div className="grid gap-3 md:grid-cols-3"><Field label="Name" className="md:col-span-2"><input className="input" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field><Field label="Colour"><input type="color" className="input h-10" value={f.color || '#13203A'} onChange={(e) => set({ ...f, color: e.target.value })} /></Field><Field label="Order"><input type="number" className="input" value={f.sort_order} onChange={(e) => set({ ...f, sort_order: e.target.value })} /></Field><div className="space-y-1 text-sm md:col-span-2">{[['is_qualified', 'Qualified'], ['is_won', 'Won / converted'], ['is_lost', 'Lost'], ['is_closed', 'Closed'], ['is_active', 'Active']].map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={!!f[k]} onChange={(e) => set({ ...f, [k]: e.target.checked })} />{l}</label>)}</div></div>} />;
}

function Scripts({ canEdit }) {
  return <CrudList title="Call script" url="/settings/scripts" canEdit={canEdit}
    emptyForm={{ name: '', content: '', faqs: [], objections: [], is_active: true }}
    toBody={(f) => ({ name: f.name, content: f.content, faqs: (f.faqs || []).filter((x) => x.question), objections: (f.objections || []).filter((x) => x.objection), is_active: !!f.is_active })}
    columns={[['name', 'Name'], ['faqs', 'FAQs', (r) => (r.faqs || []).length], ['objections', 'Objections', (r) => (r.objections || []).length], ['active', 'Active', (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} />]]}
    fields={(f, set) => <div className="space-y-3">
      <Field label="Name"><input className="input" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
      <Field label="Script"><textarea className="input min-h-[140px]" value={f.content} onChange={(e) => set({ ...f, content: e.target.value })} /></Field>
      {[['faqs', 'question', 'answer', 'FAQs'], ['objections', 'objection', 'response', 'Objection handling']].map(([key, a, b, label]) => (
        <div key={key}><span className="label">{label}</span>{(f[key] || []).map((x, i) => <div key={i} className="mb-1 grid grid-cols-2 gap-1"><input className="input" placeholder={titleCase(a)} value={x[a]} onChange={(e) => { const l = [...f[key]]; l[i] = { ...x, [a]: e.target.value }; set({ ...f, [key]: l }); }} /><input className="input" placeholder={titleCase(b)} value={x[b]} onChange={(e) => { const l = [...f[key]]; l[i] = { ...x, [b]: e.target.value }; set({ ...f, [key]: l }); }} /></div>)}<button className="btn-ghost text-xs" onClick={() => set({ ...f, [key]: [...(f[key] || []), { [a]: '', [b]: '' }] })}><Plus size={12} />Add</button></div>
      ))}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.is_active} onChange={(e) => set({ ...f, is_active: e.target.checked })} />Active</label>
    </div>} />;
}

function Dnc({ canEdit }) {
  const { toast, confirm } = useUi();
  const t = useTableState();
  const { data, meta, loading, reload } = useApi('/settings/dnc', t.params);
  const [form, setForm] = useState(null);
  return (
    <div className="space-y-3">
      <Notice>Numbers on the internal Do Not Call list cannot be dialled. Adding a number also revokes contact permission on matching leads and stops campaign attempts. Customers can also be added automatically through the “Do Not Call” disposition.</Notice>
      {canEdit && <button className="btn-primary" onClick={() => setForm({ phone: '', reason: '' })}><Plus size={14} />Add number</button>}
      <DataTable rows={data} meta={meta} loading={loading} onPage={t.setPage} columns={[['phone_normalized', 'Number'], ['reason', 'Reason'], ['source', 'Source', (r) => titleCase(r.source)], ['added', 'Added', (r) => `${fmtDateTime(r.created_at)}${r.addedBy ? ` by ${r.addedBy.first_name}` : ''}`], ['expires', 'Expires', (r) => (r.expires_at ? fmtDateTime(r.expires_at) : 'Never')], ['x', '', (r) => canEdit && <button className="btn-ghost p-1 text-red-600" aria-label="Remove" onClick={async () => { if (await confirm({ title: 'Remove from DNC?', message: 'Only remove a number when the customer has explicitly given permission again.', danger: true })) { await api.delete(`/settings/dnc/${r.id}`); reload(); } }}><Trash2 size={14} /></button>]].map(([key, label, render]) => ({ key, label, render }))} />
      <Modal open={!!form} onClose={() => setForm(null)} title="Add to Do Not Call list" size="sm" footer={<button className="btn-primary" onClick={async () => { try { await api.post('/settings/dnc', form); toast('Added'); setForm(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Add</button>}>
        {form && <div className="space-y-3"><Field label="Phone number"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field><Field label="Reason"><input className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field></div>}
      </Modal>
    </div>
  );
}

function Vonage({ canEdit, recordingValues, onSaved }) {
  const { toast, confirm } = useUi();
  const { data, loading, error, reload } = useApi('/settings/vonage/status');
  const [test, setTest] = useState(null); const [testing, setTesting] = useState(false);
  if (loading && !data) return <Skeleton rows={6} />;
  if (error) return <ErrorMessage error={error} onRetry={reload} />;
  const live = data.mode === 'live';
  const runSync = async (what) => { try { const r = await api.post(`/settings/vonage/sync/${what}`, {}); toast(`Sync complete: ${JSON.stringify(r.data.data)}`); reload(); } catch (e) { toast(errorMessage(e), 'error'); } };
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="Connection">
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt>Telephony mode</dt><dd><Badge tone={live ? 'green' : 'amber'}>{data.mode.toUpperCase()}</Badge></dd></div>
            <div className="flex justify-between"><dt>Credentials configured (server .env)</dt><dd>{data.auth.configured ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</dd></div>
            {!data.auth.configured && <div className="text-xs text-slate-500">Missing: {data.auth.missing.join(', ')}</div>}
            <div className="flex justify-between"><dt>Access token</dt><dd>{data.auth.hasToken ? `valid until ${fmtDateTime(data.auth.accessExpiresAt)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt>API base URL</dt><dd className="font-mono text-xs">{data.apiBaseUrl}</dd></div>
            <div className="flex justify-between"><dt>Recording API</dt><dd>{data.recordingApi === 'india' ? 'CallRecordingIndia' : 'CallRecording (global)'}</dd></div>
            <div className="flex justify-between"><dt>Call state polling</dt><dd>every {data.pollIntervalMs / 1000}s</dd></div>
            <div className="flex justify-between"><dt>VIS webhook</dt><dd className="text-xs">{data.webhook.publicUrlConfigured && data.webhook.pathSecretConfigured ? 'URL configured' : 'not configured'} · signing key {data.webhook.signingKeyConfigured ? 'set' : 'not set'} · header {data.webhook.signatureHeader}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">Secrets are configured only in server/.env and are never shown here. See docs/VONAGE_SETUP.md.</p>
        </Card>
        <Card title="Vonage API endpoints">
          <dl className="space-y-2 text-sm">
            {[
              ['Call recording', data.apiEndpoints?.callRecording],
              ['Call recording India', data.apiEndpoints?.callRecordingIndia],
              ['Provisioning', data.apiEndpoints?.provisioning],
              ['Reports', data.apiEndpoints?.reports],
              ['Telephony', data.apiEndpoints?.telephony],
              ['Vonage Integration Suite', data.apiEndpoints?.vis],
            ].map(([label, url]) => (
              <div key={label} className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-slate-600 dark:text-slate-300">{label}</dt>
                <dd className="min-w-0 break-all text-right font-mono text-[11px] text-slate-500">{url || '—'}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="API connection test" actions={canEdit && <button className="btn-primary" disabled={testing} onClick={async () => { setTesting(true); try { const r = await api.post('/settings/vonage/test'); setTest(r.data.data); } catch (e) { toast(errorMessage(e), 'error'); } finally { setTesting(false); } }}><PlugZap size={14} />{testing ? 'Testing…' : 'Test all APIs'}</button>}>
          {!test ? <p className="text-sm text-slate-500">Checks authentication and each of the six Vonage Business Communications APIs.</p> : (
            <div className="space-y-2">
              {test.message && <Notice tone="amber">{test.message}</Notice>}
              {test.results.map((r) => <div key={r.key} className="flex items-start gap-2 text-sm">{r.ok ? <CheckCircle2 size={16} className="mt-0.5 text-green-600" /> : <XCircle size={16} className="mt-0.5 text-red-600" />}<div><div className="font-medium">{r.label} {r.ok && <span className="text-xs text-slate-500">{r.latencyMs} ms</span>}</div>{!r.ok && <div className="text-xs text-slate-500">{r.code}{r.status ? ` (${r.status})` : ''}: {r.message}</div>}</div></div>)}
              <div className="text-xs text-slate-400">Tested {fmtDateTime(test.testedAt)}</div>
            </div>
          )}
        </Card>
      </div>
      {canEdit && <Card title="Synchronisation">
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={!live} onClick={() => runSync('reports')}><RefreshCw size={14} />Sync call history (Reports API)</button>
          <button className="btn-secondary" disabled={!live} onClick={() => runSync('recordings')}><RefreshCw size={14} />Sync recordings</button>
          <button className="btn-secondary" disabled={!live} onClick={() => runSync('devices')}><RefreshCw size={14} />Refresh device registration</button>
          <button className="btn-secondary" disabled={!live} onClick={async () => { if (await confirm({ title: 'Register VIS webhook?', message: 'Creates a CALL webhook subscription for the integration user at Vonage using PUBLIC_WEBHOOK_URL.' })) { try { const r = await api.post('/settings/vonage/webhook/register', { confirm: true }); toast(`Webhook ${r.data.data.existing ? 'already registered' : 'registered'}`); } catch (e) { toast(errorMessage(e), 'error'); } } }}><Webhook size={14} />Register VIS webhook</button>
        </div>
        {!live && <p className="mt-2 text-xs text-slate-500">Available when TELEPHONY_MODE=live.</p>}
        <GroupInline values={recordingValues} onSaved={onSaved} />
      </Card>}
      <Card title="Recent sync jobs" bodyClass="p-0">
        <table className="min-w-full"><thead><tr>{['Started', 'API', 'Operation', 'Status', 'Fetched', 'Created', 'Updated', 'Error'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{data.syncLogs.map((l) => <tr key={l.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{fmtDateTime(l.started_at)}</td><td className="td">{l.api}</td><td className="td">{l.operation}</td><td className="td"><StatusBadge status={l.status === 'success' ? 'completed' : l.status} label={titleCase(l.status)} /></td><td className="td">{l.records_fetched}</td><td className="td">{l.records_created}</td><td className="td">{l.records_updated}</td><td className="td max-w-xs truncate" title={l.error_message}>{l.error_message || ''}</td></tr>)}</tbody></table>
        {!data.syncLogs.length && <EmptyState title="No sync jobs yet" />}
      </Card>
      <Card title="Capability matrix" bodyClass="p-0">
        <div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr>{['Feature', 'Vonage API', 'Documented endpoint / SDK method', 'Permission', 'Status', 'Limitations', 'Fallback'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>{data.matrix.map((r) => <tr key={r.key} className="border-t border-slate-100 align-top dark:border-slate-800"><td className="td font-medium">{r.feature}</td><td className="td">{r.api}</td><td className="td whitespace-normal font-mono text-[11px]">{r.endpoint}</td><td className="td whitespace-normal">{r.permission}</td><td className="td">{data.capabilities.enabled[r.key] ? <Badge tone="green">Enabled</Badge> : <Badge tone="slate">Disabled</Badge>}</td><td className="td whitespace-normal">{r.limits}</td><td className="td whitespace-normal">{r.fallback}</td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}

function GroupInline({ values, onSaved }) {
  const { toast } = useUi();
  const [api_, setApi] = useState((values && values.recording_api) || '');
  return <div className="mt-3 flex flex-wrap items-end gap-2"><Field label="Recording API override"><Select value={api_} onChange={(e) => setApi(e.target.value)} placeholder="Use VONAGE_RECORDING_API" options={[{ value: 'india', label: 'CallRecordingIndia' }, { value: 'global', label: 'CallRecording (global)' }]} /></Field><button className="btn-secondary" onClick={async () => { try { await api.put('/settings/group/vonage', { recording_api: api_ || null }); toast('Saved'); onSaved(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button></div>;
}

function AuditLogs() {
  const t = useTableState({ pageSize: 50 });
  const { data, meta, loading } = useApi('/settings/audit-logs', t.params);
  return (
    <div>
      <input className="input mb-3 w-72" placeholder="Filter by action (e.g. recording, auth.login)" value={t.state.action || ''} onChange={(e) => t.set({ action: e.target.value })} aria-label="Filter by action" />
      <DataTable rows={data} meta={meta} loading={loading} onPage={t.setPage} columns={[
        { key: 'created_at', label: 'Time', render: (r) => fmtDateTime(r.created_at, { seconds: true }) },
        { key: 'user', label: 'User', render: (r) => (r.user ? `${r.user.first_name} ${r.user.last_name || ''}` : 'System') },
        { key: 'action', label: 'Action', render: (r) => <span className="font-mono text-xs">{r.action}</span> },
        { key: 'entity', label: 'Entity', render: (r) => (r.entity_type ? `${r.entity_type}${r.entity_id ? ` #${r.entity_id}` : ''}` : '—') },
        { key: 'ip_address', label: 'IP' },
        { key: 'details', label: 'Details', render: (r) => <span className="block max-w-md truncate text-xs" title={r.details ? JSON.stringify(r.details) : ''}>{r.details ? JSON.stringify(r.details) : ''}</span> },
      ]} />
    </div>
  );
}

function Branding({ values, editable, onSaved }) {
  const { toast } = useUi();
  return (
    <div className="space-y-4">
      <GroupForm group="company" values={values.company} editable={editable} onSaved={onSaved} />
      <GroupForm group="branding" values={values.branding} editable={editable} onSaved={onSaved} />
      <Card title="Company logo">
        <div className="flex items-center gap-4">{values.branding.logo_path ? <img src={values.branding.logo_path} alt="Company logo" className="h-12 rounded border border-slate-200 bg-white p-1" /> : <span className="text-sm text-slate-500">No logo uploaded</span>}
          {editable && <input type="file" accept=".png,.jpg,.jpeg,.svg,.webp" onChange={async (e) => { const fd = new FormData(); fd.append('file', e.target.files[0]); try { await api.post('/settings/branding/logo', fd); toast('Logo updated'); onSaved(); } catch (err) { toast(errorMessage(err), 'error'); } }} aria-label="Upload logo" />}</div>
      </Card>
    </div>
  );
}

export default function Settings() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'account';
  const { data, reload } = useApi('/settings');
  const tabs = [
    ['account', 'My account'], ['company', 'Company & branding'], ['calling', 'Calling'], ['timezone', 'Time zone'], ['campaign_defaults', 'Campaign defaults'], ['notifications', 'Notifications'],
    ['dispositions', 'Dispositions'], ['stages', 'Lead stages'], ['scripts', 'Call scripts'], ['dnc', 'Do Not Call'], ['vonage', 'Vonage integration'],
    ['recording_access', 'Recording access'], ['retention', 'Data retention'], ['security', 'Security'], ...(can('audit.view') ? [['audit', 'Audit logs']] : []),
  ];
  const ed = data ? data.editable : {};
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="card h-fit p-2" aria-label="Settings sections">{tabs.map(([v, l]) => <button key={v} onClick={() => setSp({ tab: v })} className={`block w-full rounded-md px-3 py-2 text-left text-sm ${tab === v ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{l}</button>)}</nav>
        <div>
          {tab === 'account' && <Account />}
          {!data && tab !== 'account' ? <Skeleton rows={6} /> : data && (
            <>
              {tab === 'company' && <Branding values={data} editable={ed.company} onSaved={reload} />}
              {GROUPS[tab] && !['company', 'branding'].includes(tab) && <GroupForm group={tab} values={data[tab]} editable={ed[tab]} onSaved={reload} />}
              {tab === 'dispositions' && <Dispositions canEdit={can('dispositions.manage')} />}
              {tab === 'stages' && <Stages canEdit={can('stages.manage')} />}
              {tab === 'scripts' && <Scripts canEdit={can('scripts.manage')} />}
              {tab === 'dnc' && <Dnc canEdit={can('dnc.manage')} />}
              {tab === 'vonage' && <Vonage canEdit={can('settings.vonage')} recordingValues={data.vonage} onSaved={reload} />}
              {tab === 'audit' && <AuditLogs />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
