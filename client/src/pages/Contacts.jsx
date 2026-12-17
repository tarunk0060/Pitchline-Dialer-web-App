import { useEffect, useState } from 'react';
import { Plus, Phone, Pencil, Trash2 } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi, useDebounce, useTableState } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, DataTable, SearchBar, Modal, Field, useUi } from '../components/ui';

const EMPTY = { name: '', phone: '', alternate_phone: '', email: '', company_name: '', designation: '', city: '', state: '', notes: '' };

export default function Contacts() {
  const { can } = useAuth();
  const { dial, dialing } = useCall();
  const { toast, confirm } = useUi();
  const t = useTableState({ sort: 'name', order: 'asc' });
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  useEffect(() => { t.set({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, meta, loading, error, reload } = useApi('/contacts', t.params);
  const [form, setForm] = useState(null); const [err, setErr] = useState(null);
  const save = async () => {
    setErr(null);
    try {
      const body = { ...form }; delete body.id;
      Object.keys(body).forEach((k) => { if (!(k in EMPTY)) delete body[k]; });
      if (form.id && body.phone && body.phone.includes('X')) delete body.phone;
      if (form.id) await api.put(`/contacts/${form.id}`, body); else await api.post('/contacts', body);
      toast('Contact saved'); setForm(null); reload();
    } catch (e) { setErr(errorMessage(e)); }
  };
  const columns = [
    { key: 'name', label: 'Name', sortable: true, render: (c) => <div><div className="font-medium">{c.name}</div><div className="text-xs text-slate-500">{c.designation}</div></div> },
    { key: 'company_name', label: 'Company', sortable: true },
    { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'city', label: 'City' },
    { key: 'actions', label: '', render: (c) => <div className="flex gap-1">
      <button className="btn-success px-2 py-1" disabled={dialing} onClick={() => dial({ contactId: c.id })} aria-label={`Call ${c.name}`}><Phone size={14} /></button>
      {can('contacts.manage') && <><button className="btn-ghost px-2 py-1" onClick={() => setForm({ ...EMPTY, ...c })} aria-label="Edit"><Pencil size={14} /></button>
        <button className="btn-ghost px-2 py-1 text-red-600" aria-label="Delete" onClick={async () => { if (await confirm({ title: 'Delete contact?', message: c.name, danger: true, confirmLabel: 'Delete' })) { await api.delete(`/contacts/${c.id}`); reload(); } }}><Trash2 size={14} /></button></>}
    </div> },
  ];
  return (
    <div>
      <PageHeader title="Contacts" subtitle="Company contacts directory (partners, lenders, CAs, vendors)" actions={can('contacts.manage') && <button className="btn-primary" onClick={() => setForm({ ...EMPTY })}><Plus size={16} />New contact</button>} />
      <SearchBar value={q} onChange={setQ} className="mb-3 w-full sm:w-80" placeholder="Search name, company, phone" />
      <DataTable columns={columns} rows={data} meta={meta} loading={loading} error={error} onRetry={reload} onPage={t.setPage} sort={t.state} onSort={t.onSort} />
      <Modal open={!!form} onClose={() => setForm(null)} title={form && form.id ? 'Edit contact' : 'New contact'} footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary" onClick={save}>Save</button></>}>
        {form && <div className="grid gap-3 sm:grid-cols-2">
          {[['name', 'Name *'], ['phone', form.id ? 'Phone (leave masked to keep)' : 'Phone *'], ['alternate_phone', 'Alternate phone'], ['email', 'Email'], ['company_name', 'Company'], ['designation', 'Designation'], ['city', 'City'], ['state', 'State']].map(([k, l]) => <Field key={k} label={l}><input className="input" value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>)}
          <Field label="Notes" className="sm:col-span-2"><textarea className="input" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          {err && <p className="text-sm text-red-600 sm:col-span-2">{err}</p>}
        </div>}
      </Modal>
    </div>
  );
}
