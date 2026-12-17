import { useEffect, useState } from 'react';
import { Plus, KeyRound, Pencil, RefreshCw, Link2 } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi, useTableState, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Tabs, DataTable, StatusBadge, Badge, Modal, Field, Select, useUi, SearchBar, Card, Notice } from '../components/ui';
import { fmtDateTime, titleCase } from '../utils/format';

function EmployeeForm({ employee, onClose, onSaved }) {
  const { toast } = useUi();
  const [f, setF] = useState(null); const [opts, setOpts] = useState({ roles: [], teams: [], departments: [], extensions: [] }); const [err, setErr] = useState(null); const [temp, setTemp] = useState(null);
  useEffect(() => {
    Promise.all([api.get('/org/roles'), api.get('/org/teams'), api.get('/org/departments'), api.get('/org/extensions').catch(() => ({ data: { data: [] } }))]).then(([r, t, d, e]) => setOpts({ roles: r.data.data, teams: t.data.data, departments: d.data.data, extensions: e.data.data }));
    setF(employee ? { ...employee, extension_id: employee.extension ? employee.extension.id : '' } : { employee_id: '', first_name: '', last_name: '', email: '', phone: '', role_id: '', department_id: '', team_id: '', daily_call_target: 60, extension_id: '' });
  }, [employee]);
  if (!f) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setErr(null);
    const n = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    try {
      if (employee) {
        await api.put(`/employees/${employee.id}`, { first_name: f.first_name, last_name: f.last_name || null, email: f.email, phone: f.phone || null, role_id: n(f.role_id), department_id: n(f.department_id), team_id: n(f.team_id), daily_call_target: Number(f.daily_call_target) || 0 });
        if (String(f.extension_id || '') !== String(employee.extension ? employee.extension.id : '')) await api.put(`/employees/${employee.id}/extension`, { extension_id: n(f.extension_id) });
        toast('Employee updated'); onSaved(); onClose();
      } else {
        const r = await api.post('/employees', { employee_id: f.employee_id, first_name: f.first_name, last_name: f.last_name || null, email: f.email, phone: f.phone || null, role_id: n(f.role_id), department_id: n(f.department_id), team_id: n(f.team_id), daily_call_target: Number(f.daily_call_target) || 0, extension_id: n(f.extension_id) });
        onSaved(); setTemp(r.data.data.temporaryPassword);
      }
    } catch (e) { setErr(errorMessage(e)); }
  };
  if (temp) return <Modal open onClose={onClose} title="Employee created" size="sm" footer={<button className="btn-primary" onClick={onClose}>Done</button>}><p className="text-sm">Share this one-time temporary password securely. The employee must change it at first sign-in.</p><p className="mt-3 rounded bg-slate-100 p-3 text-center font-mono text-lg dark:bg-slate-800">{temp}</p></Modal>;
  const freeExt = opts.extensions.filter((x) => !x.user_id || (employee && x.user_id === employee.id));
  return (
    <Modal open onClose={onClose} title={employee ? `Edit ${employee.first_name}` : 'Add employee'} size="lg" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save</button></>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Employee ID *"><input className="input" value={f.employee_id} onChange={set('employee_id')} disabled={!!employee} /></Field>
        <Field label="Email *"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="First name *"><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
        <Field label="Last name"><input className="input" value={f.last_name || ''} onChange={set('last_name')} /></Field>
        <Field label="Phone"><input className="input" value={f.phone || ''} onChange={set('phone')} /></Field>
        <Field label="Role *"><Select value={f.role_id || ''} onChange={set('role_id')} placeholder="Select role" options={opts.roles.map((r) => ({ value: r.id, label: r.name }))} /></Field>
        <Field label="Department"><Select value={f.department_id || ''} onChange={set('department_id')} placeholder="None" options={opts.departments.map((d) => ({ value: d.id, label: d.name }))} /></Field>
        <Field label="Team (team leader)"><Select value={f.team_id || ''} onChange={set('team_id')} placeholder="None" options={opts.teams.map((t) => ({ value: t.id, label: `${t.name}${t.leader ? ` — ${t.leader.first_name}` : ''}` }))} /></Field>
        <Field label="Daily calling target"><input type="number" min="0" className="input" value={f.daily_call_target} onChange={set('daily_call_target')} /></Field>
        <Field label="Vonage extension" hint="Local association only — nothing is changed at Vonage"><Select value={f.extension_id || ''} onChange={set('extension_id')} placeholder="None" options={freeExt.map((x) => ({ value: x.id, label: `${x.extension_number}${x.display_name ? ` — ${x.display_name}` : ''}` }))} /></Field>
        {err && <p className="text-sm text-red-600 md:col-span-2" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

function EmployeesTab() {
  const { can } = useAuth();
  const { toast, confirm } = useUi();
  const t = useTableState({ sort: 'first_name', order: 'asc' });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, meta, loading, error, reload } = useApi('/employees', t.params);
  const [edit, setEdit] = useState(undefined);
  const [pw, setPw] = useState(null);
  const manage = can('employees.manage');
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBar value={q} onChange={setQ} className="w-full sm:w-72" placeholder="Search name, email, employee ID" />
        <Select className="w-40" value={t.state.status || ''} onChange={(e) => t.set({ status: e.target.value })} placeholder="All statuses" options={['active', 'inactive']} aria-label="Status" />
        {manage && <button className="btn-primary ml-auto" onClick={() => setEdit(null)}><Plus size={16} />Add employee</button>}
      </div>
      <DataTable rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={t.state} onSort={t.onSort} columns={[
        { key: 'employee_id', label: 'Emp. ID', sortable: true, render: (u) => <span className="font-mono text-xs">{u.employee_id}</span> },
        { key: 'first_name', label: 'Name', sortable: true, render: (u) => <div><div className="font-medium">{u.full_name}{u.is_demo && <Badge tone="amber" className="ml-1">Demo</Badge>}</div><div className="text-xs text-slate-500">{u.email}</div></div> },
        { key: 'role', label: 'Role', render: (u) => u.role && u.role.name },
        { key: 'team', label: 'Team / dept.', render: (u) => <div>{u.team ? u.team.name : '—'}<div className="text-xs text-slate-500">{u.department ? u.department.name : ''}</div></div> },
        { key: 'extension', label: 'Extension', render: (u) => (u.extension ? <span className="font-mono">{u.extension.extension_number}</span> : <span className="text-slate-400">None</span>) },
        { key: 'daily_call_target', label: 'Daily target' },
        { key: 'availability_status', label: 'Availability', render: (u) => <StatusBadge status={u.availability_status} /> },
        { key: 'status', label: 'Account', render: (u) => <StatusBadge status={u.status} /> },
        { key: 'last_login_at', label: 'Last login', sortable: true, render: (u) => fmtDateTime(u.last_login_at) },
        { key: 'act', label: '', render: (u) => <div className="flex gap-1">
          {(manage || can('teams.manage_targets')) && <button className="btn-ghost px-2 py-1" onClick={() => setEdit(u)} aria-label="Edit"><Pencil size={14} /></button>}
          {manage && <button className="btn-ghost px-2 py-1" onClick={async () => { if (await confirm({ title: 'Reset password?', message: `A temporary password will be generated for ${u.full_name} and all their sessions will be signed out.` })) { try { const r = await api.post(`/employees/${u.id}/reset-password`, {}); setPw(r.data.data.temporaryPassword); } catch (e) { toast(errorMessage(e), 'error'); } } }} aria-label="Reset password"><KeyRound size={14} /></button>}
          {manage && <button className="btn-ghost px-2 py-1 text-xs" onClick={async () => { const to = u.status === 'active' ? 'inactive' : 'active'; if (await confirm({ title: `${to === 'inactive' ? 'Deactivate' : 'Activate'} ${u.full_name}?`, message: to === 'inactive' ? 'They will be signed out and cannot sign in. Their leads stay assigned until you reassign them.' : 'They will be able to sign in again.', danger: to === 'inactive' })) { try { await api.put(`/employees/${u.id}`, { status: to }); reload(); } catch (e) { toast(errorMessage(e), 'error'); } } }}>{u.status === 'active' ? 'Deactivate' : 'Activate'}</button>}
        </div> },
      ]} />
      {edit !== undefined && (manage ? <EmployeeForm employee={edit} onClose={() => setEdit(undefined)} onSaved={reload} /> : edit && <TargetOnly employee={edit} onClose={() => setEdit(undefined)} onSaved={reload} />)}
      <Modal open={!!pw} onClose={() => setPw(null)} title="Temporary password" size="sm" footer={<button className="btn-primary" onClick={() => setPw(null)}>Done</button>}><p className="text-sm">Share securely; the employee must change it at next sign-in.</p><p className="mt-3 rounded bg-slate-100 p-3 text-center font-mono text-lg dark:bg-slate-800">{pw}</p></Modal>
    </>
  );
}

function TargetOnly({ employee, onClose, onSaved }) {
  const { toast } = useUi();
  const [v, setV] = useState(employee.daily_call_target);
  return <Modal open onClose={onClose} title={`Daily target — ${employee.full_name}`} size="sm" footer={<button className="btn-primary" onClick={async () => { try { await api.put(`/employees/${employee.id}`, { daily_call_target: Number(v) }); onSaved(); onClose(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button>}><Field label="Outbound calls per day"><input type="number" min="0" className="input" value={v} onChange={(e) => setV(e.target.value)} /></Field></Modal>;
}

function TeamsTab() {
  const { can } = useAuth();
  const { toast } = useUi();
  const teams = useApi('/org/teams'); const depts = useApi('/org/departments'); const users = useApi('/employees/options');
  const [team, setTeam] = useState(null); const [dept, setDept] = useState(null);
  const manage = can('departments.manage');
  const leaders = (users.data || []).filter((u) => ['team_leader', 'admin', 'super_admin'].includes(u.role));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Teams" actions={manage && <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setTeam({ name: '', department_id: '', leader_user_id: '', daily_call_target: 0 })}><Plus size={14} />Team</button>} bodyClass="p-0">
        <table className="min-w-full"><thead><tr><th className="th">Team</th><th className="th">Leader</th><th className="th">Department</th><th className="th">Daily target</th><th className="th" /></tr></thead>
          <tbody>{(teams.data || []).map((t) => <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{t.name}</td><td className="td">{t.leader ? `${t.leader.first_name} ${t.leader.last_name || ''}` : '—'}</td><td className="td">{t.department ? t.department.name : '—'}</td><td className="td">{t.daily_call_target}</td><td className="td"><button className="btn-ghost p-1" onClick={() => setTeam({ ...t, department_id: t.department_id || '', leader_user_id: t.leader_user_id || '' })} aria-label="Edit team"><Pencil size={14} /></button></td></tr>)}</tbody></table>
      </Card>
      <Card title="Departments" actions={manage && <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setDept({ name: '', description: '' })}><Plus size={14} />Department</button>} bodyClass="p-0">
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">{(depts.data || []).map((d) => <li key={d.id} className="flex items-center justify-between px-4 py-2 text-sm"><span><b>{d.name}</b> <span className="text-slate-500">{d.description}</span></span>{manage && <button className="btn-ghost p-1" onClick={() => setDept(d)} aria-label="Edit department"><Pencil size={14} /></button>}</li>)}</ul>
      </Card>
      <Modal open={!!team} onClose={() => setTeam(null)} title={team && team.id ? 'Edit team' : 'New team'} size="sm" footer={<button className="btn-primary" onClick={async () => { const body = manage ? { name: team.name, department_id: team.department_id ? Number(team.department_id) : null, leader_user_id: team.leader_user_id ? Number(team.leader_user_id) : null, daily_call_target: Number(team.daily_call_target) || 0 } : { daily_call_target: Number(team.daily_call_target) || 0 }; try { if (team.id) await api.put(`/org/teams/${team.id}`, body); else await api.post('/org/teams', body); setTeam(null); teams.reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button>}>
        {team && <div className="space-y-3"><Field label="Name"><input className="input" value={team.name} disabled={!manage} onChange={(e) => setTeam({ ...team, name: e.target.value })} /></Field><Field label="Team leader"><Select value={team.leader_user_id} disabled={!manage} onChange={(e) => setTeam({ ...team, leader_user_id: e.target.value })} placeholder="None" options={leaders.map((u) => ({ value: u.id, label: u.name }))} /></Field><Field label="Department"><Select value={team.department_id} disabled={!manage} onChange={(e) => setTeam({ ...team, department_id: e.target.value })} placeholder="None" options={(depts.data || []).map((d) => ({ value: d.id, label: d.name }))} /></Field><Field label="Team daily call target"><input type="number" className="input" value={team.daily_call_target} onChange={(e) => setTeam({ ...team, daily_call_target: e.target.value })} /></Field></div>}
      </Modal>
      <Modal open={!!dept} onClose={() => setDept(null)} title="Department" size="sm" footer={<button className="btn-primary" onClick={async () => { try { if (dept.id) await api.put(`/org/departments/${dept.id}`, { name: dept.name, description: dept.description || null }); else await api.post('/org/departments', { name: dept.name, description: dept.description || null }); setDept(null); depts.reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Save</button>}>
        {dept && <div className="space-y-3"><Field label="Name"><input className="input" value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} /></Field><Field label="Description"><input className="input" value={dept.description || ''} onChange={(e) => setDept({ ...dept, description: e.target.value })} /></Field></div>}
      </Modal>
    </div>
  );
}

function ExtensionsTab() {
  const { toast, confirm } = useUi();
  const { data, reload } = useApi('/org/extensions');
  const caps = useApi('/calls/capabilities');
  const [preview, setPreview] = useState(null); const [manual, setManual] = useState(null);
  const live = caps.data && caps.data.mode === 'live';
  return (
    <div className="space-y-3">
      <Notice>Extensions are read from the Vonage Provisioning API (read-only). Associating an extension with an employee only changes this application; nothing is created or modified at Vonage.</Notice>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!live} title={live ? '' : 'Requires TELEPHONY_MODE=live'} onClick={async () => { try { const r = await api.get('/org/extensions/preview-sync'); setPreview(r.data.data); } catch (e) { toast(errorMessage(e), 'error'); } }}><RefreshCw size={14} />Retrieve from Vonage</button>
        <button className="btn-secondary" onClick={() => setManual({ extension_number: '', display_name: '' })}><Plus size={14} />Add manually</button>
      </div>
      <DataTable rows={data} columns={[
        { key: 'extension_number', label: 'Extension', render: (x) => <span className="font-mono">{x.extension_number}</span> },
        { key: 'display_name', label: 'Vonage user' }, { key: 'login_name', label: 'Login' },
        { key: 'user', label: 'Mapped employee', render: (x) => (x.user ? `${x.user.first_name} ${x.user.last_name || ''} (${x.user.employee_id})` : <span className="text-slate-400">Unassigned</span>) },
        { key: 'device_registration_status', label: 'Device', render: (x) => <StatusBadge status={x.device_registration_status} /> },
        { key: 'last_synced_at', label: 'Synced', render: (x) => (x.is_demo ? <Badge tone="amber">Demo</Badge> : fmtDateTime(x.last_synced_at)) },
      ]} />
      <Modal open={!!preview} onClose={() => setPreview(null)} title="Extensions available in Vonage" size="lg" footer={<><button className="btn-secondary" onClick={() => setPreview(null)}>Cancel</button><button className="btn-primary" onClick={async () => { if (!(await confirm({ title: 'Import extensions?', message: 'This saves the listed extensions to the local directory. Vonage is not modified.' }))) return; try { const r = await api.post('/org/extensions/sync', { confirm: true }); toast(`Imported: ${r.data.data.created} new, ${r.data.data.updated} updated`); setPreview(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}><Link2 size={14} />Import into directory</button></>}>
        {preview && <table className="min-w-full text-sm"><thead><tr><th className="th">Extension</th><th className="th">User</th><th className="th">Email</th><th className="th">Handsets</th><th className="th" /></tr></thead><tbody>{preview.map((e) => <tr key={e.extension_number} className="border-t border-slate-100 dark:border-slate-800"><td className="td font-mono">{e.extension_number}</td><td className="td">{e.display_name}</td><td className="td">{e.email}</td><td className="td">{(e.handsets || []).length}</td><td className="td">{e.isNew && <Badge tone="green">New</Badge>}</td></tr>)}</tbody></table>}
      </Modal>
      <Modal open={!!manual} onClose={() => setManual(null)} title="Add extension" size="sm" footer={<button className="btn-primary" onClick={async () => { try { await api.post('/org/extensions/manual', manual); setManual(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Add</button>}>
        {manual && <div className="space-y-3"><Field label="Extension number"><input className="input" value={manual.extension_number} onChange={(e) => setManual({ ...manual, extension_number: e.target.value })} /></Field><Field label="Display name"><input className="input" value={manual.display_name} onChange={(e) => setManual({ ...manual, display_name: e.target.value })} /></Field></div>}
      </Modal>
    </div>
  );
}

function RolesTab() {
  const { can } = useAuth();
  const { toast } = useUi();
  const roles = useApi('/org/roles'); const perms = useApi(can('roles.manage') ? '/org/permissions' : null);
  const [edit, setEdit] = useState({});
  const modules = (perms.data || []).reduce((a, p) => { (a[p.module] = a[p.module] || []).push(p.key); return a; }, {});
  const has = (r, k) => (edit[r.id] || r.permissions.map((p) => p.key)).includes(k);
  const toggle = (r, k) => { const cur = edit[r.id] || r.permissions.map((p) => p.key); setEdit({ ...edit, [r.id]: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] }); };
  if (!can('roles.manage')) return <Card>{(roles.data || []).map((r) => <div key={r.id} className="mb-3"><div className="font-semibold">{r.name}</div><div className="text-xs text-slate-500">{r.permissions.map((p) => p.key).join(', ')}</div></div>)}</Card>;
  return (
    <Card bodyClass="p-0">
      <div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr><th className="th">Permission</th>{(roles.data || []).map((r) => <th key={r.id} className="th text-center">{r.name}{edit[r.id] && r.key !== 'super_admin' && <button className="btn-primary mt-1 block px-2 py-0.5 text-xs normal-case" onClick={async () => { try { await api.put(`/org/roles/${r.id}/permissions`, { permissions: edit[r.id] }); toast(`${r.name} permissions saved`); const e = { ...edit }; delete e[r.id]; setEdit(e); roles.reload(); } catch (err) { toast(errorMessage(err), 'error'); } }}>Save</button>}</th>)}</tr></thead>
        <tbody>{Object.entries(modules).map(([mod, keys]) => [<tr key={mod} className="bg-slate-50 dark:bg-slate-900"><td colSpan={10} className="px-3 py-1 font-semibold uppercase text-slate-500">{titleCase(mod)}</td></tr>, ...keys.map((k) => <tr key={k} className="border-t border-slate-100 dark:border-slate-800"><td className="td font-mono text-xs">{k}</td>{(roles.data || []).map((r) => <td key={r.id} className="td text-center"><input type="checkbox" aria-label={`${r.name} ${k}`} checked={has(r, k)} disabled={r.key === 'super_admin'} onChange={() => toggle(r, k)} /></td>)}</tr>)])}</tbody></table></div>
    </Card>
  );
}

export default function Employees() {
  const { can } = useAuth();
  const [tab, setTab] = useState('employees');
  return (
    <div>
      <PageHeader title="Employees" subtitle="Admin-controlled accounts, teams, Vonage extension mapping and roles" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'employees', label: 'Employees' }, { value: 'teams', label: 'Teams & departments' }, ...(can('extensions.manage') ? [{ value: 'extensions', label: 'Vonage extensions' }] : []), { value: 'roles', label: 'Roles & permissions' }]} />
      {tab === 'employees' && <EmployeesTab />}
      {tab === 'teams' && <TeamsTab />}
      {tab === 'extensions' && <ExtensionsTab />}
      {tab === 'roles' && <RolesTab />}
    </div>
  );
}
