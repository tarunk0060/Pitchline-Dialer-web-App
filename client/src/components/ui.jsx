import { useEffect, useRef, useState, createContext, useContext, useCallback, forwardRef } from 'react';
import { X, AlertTriangle, Inbox, Loader2, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Search, CheckCircle2, Info, XCircle } from 'lucide-react';
import { STATUS_TONE } from '../constants';
import { titleCase } from '../utils/format';

/* Tinted capsules, like iOS status labels: soft fill, no outline. */
const TONES = {
  green: 'bg-green-500/[0.14] text-green-700 dark:bg-green-500/20 dark:text-green-400',
  red: 'bg-red-500/[0.12] text-red-700 dark:bg-red-500/20 dark:text-red-400',
  amber: 'bg-amber-500/[0.16] text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  blue: 'bg-brand-600/[0.1] text-brand-700 dark:bg-brand-500/20 dark:text-brand-300',
  slate: 'bg-black/[0.06] text-slate-600 dark:bg-white/[0.1] dark:text-slate-300',
};
const DOTS = { green: 'bg-green-500', red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-brand-500', slate: 'bg-slate-400' };

export function Badge({ tone = 'slate', children, className = '' }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[12px] font-medium leading-[1.35] ${TONES[tone] || TONES.slate} ${className}`}>{children}</span>;
}
export function StatusBadge({ status, label }) {
  if (!status) return <Badge>—</Badge>;
  const tone = STATUS_TONE[status] || 'slate';
  return <Badge tone={tone}><span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden />{label || titleCase(status)}</Badge>;
}
export function DemoBadge() { return <Badge tone="amber">Demo data</Badge>; }

/** Monogram avatar with the neutral Pitchline tint. */
export function Avatar({ name = '', size = 32, className = '', tint }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
  const bg = tint || 'linear-gradient(180deg, #13203A 0%, #2A3448 100%)';
  return <span className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${className}`} style={{ width: size, height: size, fontSize: size * 0.4, background: bg, letterSpacing: '0.01em' }} aria-hidden>{initials}</span>;
}

export function Card({ title, actions, children, className = '', bodyClass = 'p-5' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex min-h-[52px] items-center justify-between gap-2 border-b px-5 py-3 hairline">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900 dark:text-white">{title}</h2>
          <div className="flex items-center gap-2 text-[13px]">{actions}</div>
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

/* Dashboard stat glyphs: plain line icons with semantic Pitchline colours. */
const STAT_ICON = {
  blue: 'text-[#13203A] dark:text-slate-200',
  green: 'text-green-600 dark:text-green-400',
  red: 'text-red-600 dark:text-red-400',
  amber: 'text-amber-600 dark:text-amber-400',
  slate: 'text-slate-500 dark:text-slate-400',
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'blue', onClick }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={`card flex flex-col gap-3 p-4 text-left transition-transform duration-200 ease-apple ${onClick ? 'hover:-translate-y-0.5 active:scale-[0.98]' : ''}`}>
      <div className="flex items-center gap-2">
        {Icon && <Icon size={21} strokeWidth={1.8} className={STAT_ICON[tone] || STAT_ICON.blue} aria-hidden />}
        <div className="min-w-0 text-[13px] font-medium leading-tight text-slate-500 dark:text-slate-400">{label}</div>
      </div>
      <div>
        <div className="text-[26px] font-semibold leading-none tracking-[-0.025em] tabular-nums text-[#13203A] dark:text-white">{value ?? '—'}</div>
        {hint && <div className="mt-1.5 truncate text-[12px] text-slate-500 dark:text-slate-400">{hint}</div>}
      </div>
    </Comp>
  );
}

/* iOS "large title" header */
export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.03em] text-slate-900 dark:text-white sm:text-[34px]">{title}</h1>
        {subtitle && <div className="mt-1.5 text-[15px] text-slate-500 dark:text-slate-400">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Spinner({ size = 18, className = '' }) { return <Loader2 size={size} className={`animate-spin text-slate-400 ${className}`} aria-label="Loading" />; }

export function Skeleton({ rows = 5, className = '' }) {
  return (
    <div className={`animate-pulse space-y-2.5 ${className}`} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.06]" style={{ opacity: 1 - i * 0.07 }} />)}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', message, action, icon: Icon = Inbox }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <span className="mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-black/[0.04] dark:bg-white/[0.06]"><Icon size={26} strokeWidth={1.6} className="text-slate-400 dark:text-slate-500" aria-hidden /></span>
      <div className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">{title}</div>
      {message && <div className="max-w-sm text-[14px] text-slate-500 dark:text-slate-400">{message}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorMessage({ error, onRetry }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-red-500/[0.08] p-3.5 text-[14px] text-red-700 dark:bg-red-500/15 dark:text-red-300">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1">{String(error)}</div>
      {onRetry && <button className="font-semibold hover:underline" onClick={onRetry}>Retry</button>}
    </div>
  );
}
export function Notice({ tone = 'blue', children }) {
  const c = { blue: 'bg-brand-600/[0.07] text-slate-700 dark:bg-brand-500/15 dark:text-slate-200', amber: 'bg-amber-500/[0.12] text-amber-900 dark:bg-amber-500/15 dark:text-amber-200' }[tone];
  const ic = tone === 'amber' ? 'text-amber-500' : 'text-brand-600 dark:text-brand-400';
  return <div className={`flex items-start gap-2.5 rounded-xl p-3.5 text-[14px] ${c}`}><Info size={16} className={`mt-0.5 shrink-0 ${ic}`} aria-hidden /><div>{children}</div></div>;
}

/** Sheet-style modal: blurred backdrop, rounded panel that springs in. */
export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose && onClose(); };
    document.addEventListener('keydown', onKey);
    setTimeout(() => ref.current && ref.current.focus(), 0);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center overflow-y-auto bg-black/25 p-4 pt-[8vh] backdrop-blur-[6px] dark:bg-black/50" onMouseDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`w-full ${width} animate-sheet-in overflow-hidden rounded-[20px] bg-white shadow-sheet outline-none dark:bg-[#1c1c1e] dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.12),0_30px_80px_-10px_rgba(0,0,0,0.8)]`}>
        <div className="flex items-center justify-between gap-3 px-6 pb-2 pt-5">
          <h2 className="text-[19px] font-semibold tracking-[-0.02em]">{title}</h2>
          {onClose && <button className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.05] text-slate-500 transition-colors hover:bg-black/[0.09] hover:text-slate-700 dark:bg-white/[0.1] dark:text-slate-400 dark:hover:bg-white/[0.15]" onClick={onClose} aria-label="Close"><X size={15} strokeWidth={2.4} /></button>}
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 pb-5 pt-2">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t px-6 py-4 hairline">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ confirm dialog (alert) + toasts (HUD) */
const UiContext = createContext(null);
const TOAST_ICON = { success: <CheckCircle2 size={18} className="shrink-0 text-green-400" />, error: <XCircle size={18} className="shrink-0 text-red-400" />, info: <Info size={18} className="shrink-0 text-brand-400" /> };

function AlertDialog({ state, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!state) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(false); };
    document.addEventListener('keydown', onKey);
    setTimeout(() => ref.current && ref.current.focus(), 0);
    return () => document.removeEventListener('keydown', onKey);
  }, [state, onClose]);
  if (!state) return null;
  return (
    <div className="fixed inset-0 z-[65] flex animate-fade-in items-center justify-center bg-black/25 p-4 backdrop-blur-[6px] dark:bg-black/50" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(false); }}>
      <div ref={ref} tabIndex={-1} role="alertdialog" aria-modal="true" aria-label={state.title || 'Please confirm'} className="glass-strong w-full max-w-[300px] animate-sheet-in overflow-hidden rounded-[18px] text-center shadow-sheet outline-none">
        <div className="px-5 pb-4 pt-5">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em]">{state.title || 'Please confirm'}</h2>
          {state.message && <p className="mt-1.5 text-[13px] leading-snug text-slate-600 dark:text-slate-300">{state.message}</p>}
        </div>
        <div className="grid grid-cols-2 border-t hairline">
          <button className="border-r py-3 text-[17px] text-brand-600 transition-colors hairline hover:bg-black/[0.04] dark:text-brand-400 dark:hover:bg-white/[0.06]" onClick={() => onClose(false)}>Cancel</button>
          <button className={`py-3 text-[17px] font-semibold transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06] ${state.danger ? 'text-red-500' : 'text-brand-600 dark:text-brand-400'}`} onClick={() => onClose(true)}>{state.confirmLabel || 'Confirm'}</button>
        </div>
      </div>
    </div>
  );
}

export function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const toast = useCallback((message, tone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => (t.some((x) => x.message === message) ? t : [...t, { id, message, tone }].slice(-3)));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);
  const confirm = useCallback((opts) => new Promise((resolve) => setConfirmState({ ...opts, resolve })), []);
  const close = useCallback((v) => { setConfirmState((s) => { if (s) s.resolve(v); return null; }); }, []);
  return (
    <UiContext.Provider value={{ toast, confirm }}>
      {children}
      <div className="pointer-events-none fixed bottom-6 left-1/2 z-[70] flex w-full max-w-sm -translate-x-1/2 flex-col-reverse items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-full animate-rise-in items-center gap-2.5 rounded-full bg-[#1c1c1e]/90 py-2.5 pl-3.5 pr-5 text-[14px] font-medium text-white shadow-pop backdrop-blur-xl dark:bg-[#2c2c2e]/90 dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.12),0_10px_30px_rgba(0,0,0,0.5)]">
            {TOAST_ICON[t.tone] || TOAST_ICON.success}<span className="min-w-0">{t.message}</span>
          </div>
        ))}
      </div>
      <AlertDialog state={confirmState} onClose={close} />
    </UiContext.Provider>
  );
}
export const useUi = () => useContext(UiContext);

/* ------------------------------------------------------------------ form helpers */
export function Field({ label, error, children, hint, className = '' }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1.5 block text-[12px] text-slate-500 dark:text-slate-400">{hint}</span>}
      {error && <span className="mt-1.5 block text-[12px] text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}
export const Select = forwardRef(function Select({ options, placeholder, className = '', ...props }, ref) {
  return (
    <select ref={ref} className={`input ${className}`} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{titleCase(o)}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
});

/** iOS switch. Pass checked/onChange like a checkbox. */
export function Toggle({ checked, onChange, label, disabled, className = '' }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-3 text-[14px] ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${className}`}>
      <input type="checkbox" role="switch" className="switch" checked={!!checked} disabled={disabled} onChange={onChange} />
      {label && <span>{label}</span>}
    </label>
  );
}

export function SearchBar({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <Search size={15} strokeWidth={2.2} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
      <input className="input input-filled pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

/** Segmented control (iOS UISegmentedControl). */
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-5">
      <div className="segmented" role="tablist">
        {tabs.map((t) => (
          <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} className={`segment ${value === t.value ? 'segment-active' : ''}`}>
            {t.label}{t.count !== undefined && <span className="ml-1.5 tabular-nums text-slate-400">{t.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ data table */
export function Pagination({ meta, onPage }) {
  if (!meta || meta.totalPages <= 1) return meta ? <div className="px-4 py-3 text-[12px] text-slate-500 dark:text-slate-400">{meta.total} record{meta.total === 1 ? '' : 's'}</div> : null;
  const nav = 'flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-black/[0.06] disabled:pointer-events-none disabled:opacity-30 dark:text-slate-300 dark:hover:bg-white/[0.1]';
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2.5 text-[12px] text-slate-500 dark:text-slate-400">
      <span>Page {meta.page} of {meta.totalPages} · {meta.total} records</span>
      <div className="flex gap-1">
        <button className={nav} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page"><ChevronLeft size={16} strokeWidth={2.2} /></button>
        <button className={nav} disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Next page"><ChevronRight size={16} strokeWidth={2.2} /></button>
      </div>
    </div>
  );
}

/**
 * columns: [{ key, label, render?(row), sortable?, className? }]
 * sort: { sort, order } ; onSort(key)
 */
export function DataTable({ columns, rows, loading, error, onRetry, meta, onPage, sort, onSort, empty, onRowClick, rowKey = 'id', selectable, selected = [], onSelect }) {
  const allIds = (rows || []).map((r) => r[rowKey]);
  const allSelected = selectable && allIds.length > 0 && allIds.every((id) => selected.includes(id));
  return (
    <div className="card overflow-hidden">
      {error && <div className="p-3"><ErrorMessage error={error} onRetry={onRetry} /></div>}
      <div className="overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b hairline">
            <tr>
              {selectable && <th className="th w-10"><input type="checkbox" aria-label="Select all" checked={allSelected} onChange={() => onSelect(allSelected ? selected.filter((s) => !allIds.includes(s)) : [...new Set([...selected, ...allIds])])} /></th>}
              {columns.map((c) => (
                <th key={c.key} className={`th ${c.className || ''}`}>
                  {c.sortable && onSort ? (
                    <button className={`inline-flex items-center gap-1 transition-colors hover:text-slate-900 dark:hover:text-white ${sort && sort.sort === c.key ? 'text-slate-900 dark:text-white' : ''}`} onClick={() => onSort(c.key)}>
                      {c.label}{sort && sort.sort === c.key && (sort.order === 'asc' ? <ChevronUp size={13} strokeWidth={2.4} /> : <ChevronDown size={13} strokeWidth={2.4} />)}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            {loading && !rows?.length ? (
              <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className="p-4"><Skeleton rows={6} /></td></tr>
            ) : !rows || rows.length === 0 ? (
              <tr><td colSpan={columns.length + (selectable ? 1 : 0)}>{empty || <EmptyState />}</td></tr>
            ) : rows.map((r) => {
              const isSel = selectable && selected.includes(r[rowKey]);
              return (
                <tr key={r[rowKey]} className={`transition-colors ${isSel ? 'bg-brand-600/[0.06] dark:bg-brand-500/[0.12]' : ''} ${onRowClick ? 'cursor-pointer hover:bg-black/[0.025] dark:hover:bg-white/[0.04]' : ''} ${loading ? 'opacity-60' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                  {selectable && <td className="td" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Select row" checked={isSel} onChange={() => onSelect(selected.includes(r[rowKey]) ? selected.filter((s) => s !== r[rowKey]) : [...selected, r[rowKey]])} /></td>}
                  {columns.map((c) => <td key={c.key} className={`td ${c.className || ''}`}>{c.render ? c.render(r) : (r[c.key] ?? '—')}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {meta && <div className="border-t hairline"><Pagination meta={meta} onPage={onPage} /></div>}
    </div>
  );
}
