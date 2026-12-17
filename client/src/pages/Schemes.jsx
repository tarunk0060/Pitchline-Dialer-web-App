import { useState } from 'react';
import { Plus, ExternalLink, Pencil, Calculator, Trash2 } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, Modal, Field, useUi, SearchBar, EmptyState, Badge, Notice, Skeleton } from '../components/ui';
import { fmtDate, fmtINR } from '../utils/format';

const EMPTY = { name: '', administering_body: '', description: '', eligibility: '', required_documents: '', benefits: '', official_source_url: 'https://', last_verified_at: '', is_active: true };

/** Standard reducing-balance EMI (computed locally; same formula as GET /api/schemes/tools/emi). */
export function calcEmi(P, annualRate, n) {
  const r = annualRate / 12 / 100;
  if (!(P > 0) || !(n > 0) || annualRate < 0) return null;
  const emi = r === 0 ? P / n : (P * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  return { emi, total: emi * n, interest: emi * n - P };
}

function EmiCalculator() {
  const [v, setV] = useState({ principal: 1000000, rate: 12, months: 60 });
  const r = calcEmi(Number(v.principal), Number(v.rate), Number(v.months));
  return (
    <Card title={<span className="flex items-center gap-2"><Calculator size={16} />Loan EMI calculator</span>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Loan amount (₹)"><input type="number" min="0" className="input" value={v.principal} onChange={(e) => setV({ ...v, principal: e.target.value })} /></Field>
        <Field label="Interest rate (% per year)"><input type="number" min="0" step="0.05" className="input" value={v.rate} onChange={(e) => setV({ ...v, rate: e.target.value })} /></Field>
        <Field label="Tenure (months)"><input type="number" min="1" className="input" value={v.months} onChange={(e) => setV({ ...v, months: e.target.value })} /></Field>
      </div>
      {r ? <div className="mt-3 grid grid-cols-3 gap-3 text-center">{[['Monthly EMI', r.emi], ['Total interest', r.interest], ['Total payment', r.total]].map(([l, x]) => <div key={l} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">{l}</div><div className="text-lg font-semibold tabular-nums">{fmtINR(Math.round(x))}</div></div>)}</div> : <p className="mt-3 text-sm text-red-600">Enter a positive amount and tenure.</p>}
      <p className="mt-3 text-xs text-slate-500">Assumptions: fixed annual rate, monthly reducing-balance EMI = P·r·(1+r)ⁿ / ((1+r)ⁿ − 1) with r = annual rate ÷ 12 ÷ 100. Excludes processing fees, insurance, taxes and prepayments. Indicative only — the lender’s sanction letter is authoritative.</p>
    </Card>
  );
}

export default function Schemes() {
  const { can } = useAuth();
  const { toast, confirm } = useUi();
  const [q, setQ] = useState(''); const dq = useDebounce(q);
  const { data, loading, reload } = useApi('/schemes', { q: dq, active: can('schemes.manage') ? 'all' : undefined });
  const [form, setForm] = useState(null); const [err, setErr] = useState(null);
  const save = async () => {
    setErr(null);
    const body = { ...form }; ['id', 'created_at', 'updated_at', 'deleted_at', 'created_by'].forEach((k) => delete body[k]);
    if (!body.last_verified_at) body.last_verified_at = null;
    try { if (form.id) await api.put(`/schemes/${form.id}`, body); else await api.post('/schemes', body); toast('Scheme saved'); setForm(null); reload(); } catch (e) { setErr(errorMessage(e)); }
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Funding schemes" subtitle="Administrator-maintained knowledge base. Every entry must cite its official government source." actions={can('schemes.manage') && <button className="btn-primary" onClick={() => setForm({ ...EMPTY })}><Plus size={16} />Add scheme</button>} />
      <Notice tone="amber">Scheme rules, eligibility and benefits change. Verify details on the official source before advising a customer, and keep the “last verified” date current. No schemes are pre-loaded by the application.</Notice>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <SearchBar value={q} onChange={setQ} placeholder="Search schemes" className="w-full sm:w-72" />
          {loading && !data ? <Skeleton rows={4} /> : !data || !data.length ? <Card><EmptyState title="No schemes added yet" message={can('schemes.manage') ? 'Add schemes with their official source link and last verification date.' : 'Ask an administrator to add verified schemes.'} /></Card> : data.map((s) => (
            <Card key={s.id} title={<span className="flex items-center gap-2">{s.name}{!s.is_active && <Badge>Inactive</Badge>}</span>} actions={<>
              <a className="btn-ghost px-2 py-1 text-xs" href={s.official_source_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Official source</a>
              {can('schemes.manage') && <><button className="btn-ghost px-2 py-1" onClick={() => setForm({ ...EMPTY, ...s, last_verified_at: s.last_verified_at || '' })} aria-label="Edit"><Pencil size={14} /></button><button className="btn-ghost px-2 py-1 text-red-600" aria-label="Delete" onClick={async () => { if (await confirm({ title: 'Delete scheme?', message: s.name, danger: true })) { await api.delete(`/schemes/${s.id}`); reload(); } }}><Trash2 size={14} /></button></>}
            </>}>
              <div className="space-y-2 text-sm">
                {s.administering_body && <div className="text-xs text-slate-500">{s.administering_body}</div>}
                {s.description && <p className="whitespace-pre-wrap">{s.description}</p>}
                {[['Eligibility', s.eligibility], ['Required documents', s.required_documents], ['Funding / benefit', s.benefits]].filter(([, v]) => v).map(([k, v]) => <div key={k}><div className="text-xs font-semibold uppercase text-slate-500">{k}</div><p className="whitespace-pre-wrap">{v}</p></div>)}
                <div className={`text-xs ${s.last_verified_at ? 'text-slate-500' : 'text-amber-700'}`}>Last verified: {s.last_verified_at ? fmtDate(s.last_verified_at) : 'not recorded'}</div>
              </div>
            </Card>
          ))}
        </div>
        <EmiCalculator />
      </div>
      <Modal open={!!form} onClose={() => setForm(null)} title={form && form.id ? 'Edit scheme' : 'Add scheme'} size="lg" footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary" onClick={save}>Save</button></>}>
        {form && <div className="grid gap-3 md:grid-cols-2">
          <Field label="Scheme name *"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Administering body"><input className="input" value={form.administering_body || ''} onChange={(e) => setForm({ ...form, administering_body: e.target.value })} /></Field>
          <Field label="Official government source (https) *" className="md:col-span-2"><input className="input" value={form.official_source_url} onChange={(e) => setForm({ ...form, official_source_url: e.target.value })} /></Field>
          {[['description', 'Description'], ['eligibility', 'Eligibility requirements'], ['required_documents', 'Required documents'], ['benefits', 'Funding or benefit information']].map(([k, l]) => <Field key={k} label={l} className="md:col-span-2"><textarea className="input min-h-[70px]" value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>)}
          <Field label="Last verification date"><input type="date" className="input" value={form.last_verified_at || ''} onChange={(e) => setForm({ ...form, last_verified_at: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />Active</label>
          {err && <p className="text-sm text-red-600 md:col-span-2">{err}</p>}
        </div>}
      </Modal>
    </div>
  );
}
