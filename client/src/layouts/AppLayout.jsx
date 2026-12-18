import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Moon, Sun, Menu, KeyRound, ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { NAV, AGENT_STATUS_OPTIONS } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCall } from '../context/CallContext';
import { GlobalDialer, IncomingCallPopup, DispositionModal } from '../components/call';
import { StatusBadge, Avatar } from '../components/ui';
import { BRAND, BrandIcon, Wordmark } from '../components/Brand';
import api from '../services/api';
import { fmtDateTime } from '../utils/format';

const GROUPS = [
  { label: null, paths: ['/', '/dialer'] },
  { label: 'Customers', paths: ['/leads', '/contacts', '/pipeline', '/follow-ups', '/consultations'] },
  { label: 'Calls', paths: ['/call-history', '/recordings', '/monitoring'] },
  { label: 'Business', paths: ['/campaigns', '/schemes', '/reports', '/employees'] },
  { label: 'General', paths: ['/notifications', '/settings'] },
];
const STATUS_DOT = { available: 'bg-green-500', busy: 'bg-red-500', break: 'bg-amber-500', lunch: 'bg-amber-500', meeting: 'bg-brand-500', on_call: 'bg-brand-500', after_call_work: 'bg-amber-500', offline: 'bg-slate-400' };

function useOutsideClose(ref, open, setOpen) {
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [ref, open, setOpen]);
}

function Sidebar({ mobileOpen, setMobileOpen }) {
  const { canAny } = useAuth();
  const { collapsed, setCollapsed } = useTheme();
  const [branding, setBranding] = useState({ app_name: BRAND.name });
  useEffect(() => { api.get('/public/branding').then((r) => setBranding(r.data.data)).catch(() => {}); }, []);
  const items = NAV.filter((n) => canAny(n.any));
  const grouped = GROUPS.map((g) => ({ ...g, items: g.paths.map((p) => items.find((i) => i.to === p)).filter(Boolean) }));
  const leftovers = items.filter((i) => !GROUPS.some((g) => g.paths.includes(i.to)));
  if (leftovers.length) grouped.push({ label: 'More', items: leftovers });
  const mini = collapsed;
  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-[44] animate-fade-in bg-black/30 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar-surface fixed inset-y-0 left-0 z-[45] flex w-[298px] flex-col border-r backdrop-blur-2xl backdrop-saturate-150 transition-[width,transform,background-color] duration-300 ease-spring hairline ${mini ? 'lg:w-[67px]' : 'lg:w-[226px]'} ${mobileOpen ? 'translate-x-0 shadow-sheet' : '-translate-x-full lg:translate-x-0'}`}>
        <div className={`flex h-12 shrink-0 items-center gap-3 ${mini ? 'lg:justify-center lg:px-0' : ''} px-5`}>
          {branding.logo_path ? <>
            <img src={branding.logo_path} alt="" className="h-10 w-10 rounded-[11px] object-contain" />
            <span className={`truncate text-[18px] font-semibold tracking-[-0.02em] ${mini ? 'lg:hidden' : ''}`}>{branding.app_name}</span>
          </> : <>
            <BrandIcon size={36} className={mini ? '' : 'lg:hidden'} />
            <Wordmark className={`text-[26px] ${mini ? 'lg:hidden' : ''}`} />
          </>}
        </div>
        <nav className="flex-1 overflow-y-auto px-2.5 pt-[7px] pb-4" aria-label="Main">
          {grouped.filter((g) => g.items.length).map((g, gi) => (
            <div key={g.label || gi} className={gi ? 'mt-5' : ''}>
              {g.label && <div className={`mb-1.5 px-3 text-xs font-semibold text-slate-400 dark:text-slate-500 ${mini ? 'lg:hidden' : ''}`}>{g.label}</div>}
              {g.label && mini && <div className="mx-auto mb-2.5 hidden h-px w-7 bg-[var(--border)] lg:block" />}
              <div className="space-y-[1.2px]">
                {g.items.map(({ to, label, icon: Icon }) => (
                  <NavLink key={to} to={to} end={to === '/'} onClick={() => setMobileOpen(false)} title={mini ? label : undefined}
                    className={({ isActive }) => `group flex h-[34px] items-center gap-3 rounded-[8px] px-2.5 text-[14px] font-medium transition-colors duration-150 ${mini ? 'lg:justify-center lg:px-0' : ''} ${isActive ? 'bg-brand-600 text-white dark:bg-brand-500 dark:text-[#1D1D1F]' : 'text-slate-800 surface-hover dark:text-slate-200'}`}>
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-brand-700/[0.08] bg-brand-50 text-brand-700 dark:border-brand-400/[0.16] dark:bg-brand-500/[0.16] dark:text-brand-300"><Icon size={14} strokeWidth={2.3} aria-hidden /></span>
                    <span className={`truncate ${mini ? 'lg:hidden' : ''}`}>{label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <button className={`hidden h-11 shrink-0 items-center gap-2.5 border-t px-5 text-[13px] font-medium text-slate-500 transition-colors hairline hover:text-slate-900 dark:hover:text-white lg:flex ${mini ? 'justify-center px-0' : ''}`} onClick={() => setCollapsed(!collapsed)} aria-label="Toggle sidebar">
          {mini ? <PanelLeftOpen size={19} /> : <><PanelLeftClose size={19} />Hide sidebar</>}
        </button>
      </aside>
    </>
  );
}

function NotificationBell() {
  const { notificationTick } = useCall();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ rows: [], unread: 0 });
  const ref = useRef(null);
  const load = () => api.get('/notifications', { params: { pageSize: 8 } }).then((r) => setData({ rows: r.data.data, unread: r.data.meta.unread })).catch(() => {});
  useEffect(() => { load(); }, [notificationTick]);
  useOutsideClose(ref, open, setOpen);
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative h-7 w-7 p-0" onClick={() => setOpen(!open)} aria-label={`Notifications (${data.unread} unread)`}>
        <Bell size={15} />{data.unread > 0 && <span className="absolute -right-1 -top-0.5 min-w-[16px] rounded-full bg-red-500 px-1 text-center text-[9px] font-semibold leading-4 text-white ring-2 ring-[var(--surface-elevated)]">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="popover absolute right-0 z-50 mt-2 w-[360px] max-w-[calc(100vw-2rem)] origin-top-right overflow-hidden">
          <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
            <span className="text-[15px] font-semibold tracking-[-0.015em]">Notifications</span>
            <button className="text-[13px] font-medium text-brand-600 hover:underline dark:text-brand-400" onClick={async () => { await api.put('/notifications/read-all'); load(); }}>Mark all read</button>
          </div>
          <ul className="max-h-96 overflow-y-auto px-1.5">
            {data.rows.map((n) => (
              <li key={n.id}>
                <Link to={n.link || '/notifications'} onClick={() => { setOpen(false); if (!n.read_at) api.put(`/notifications/${n.id}/read`).then(load); }} className="flex gap-2.5 rounded-lg px-2.5 py-2.5 transition-colors surface-hover">
                  <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-brand-500'}`} aria-label={n.read_at ? undefined : 'Unread'} />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium leading-snug">{n.title}</span>
                    {n.body && <span className="line-clamp-2 block text-[13px] leading-snug text-slate-500 dark:text-slate-400">{n.body}</span>}
                    <span className="mt-0.5 block text-[12px] text-slate-400">{fmtDateTime(n.created_at)}</span>
                  </span>
                </Link>
              </li>
            ))}
            {!data.rows.length && <li className="px-3 py-8 text-center text-[13px] text-slate-500">You’re all caught up</li>}
          </ul>
          <Link to="/notifications" onClick={() => setOpen(false)} className="mt-1 block border-t py-2.5 text-center text-[13px] font-medium text-brand-600 hairline surface-hover dark:text-brand-400">Show all</Link>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutsideClose(ref, open, setOpen);
  const name = user.full_name || `${user.first_name || ''} ${user.last_name || ''}`;
  const item = 'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[14px] transition-colors hover:bg-brand-600 hover:text-white dark:hover:bg-brand-500 dark:hover:text-[#1D1D1F]';
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2 transition-colors surface-hover" onClick={() => setOpen(!open)} aria-label="User menu" aria-expanded={open}>
        <Avatar name={name} size={24} />
        <span className="hidden text-left leading-tight sm:block"><span className="block text-[11px] font-semibold text-slate-900 dark:text-slate-100">{user.full_name}</span><span className="block text-[10px] text-slate-500 dark:text-slate-400">{user.role && user.role.name}{user.extension ? ` · Ext ${user.extension.extension_number}` : ''}</span></span>
        <ChevronDown size={12} className="hidden text-slate-400 sm:block" />
      </button>
      {open && (
        <div className="popover absolute right-0 z-50 mt-2 w-60 origin-top-right p-1.5">
          <div className="flex items-center gap-3 px-2.5 pb-3 pt-2">
            <Avatar name={name} size={40} />
            <div className="min-w-0"><div className="truncate text-[14px] font-semibold">{user.full_name}</div><div className="truncate text-[12px] text-slate-500 dark:text-slate-400">{user.email || (user.role && user.role.name)}</div></div>
          </div>
          <div className="mx-2.5 mb-1.5 h-px bg-[var(--border)]" />
          <button className={item} onClick={() => { setOpen(false); navigate('/settings?tab=account'); }}><KeyRound size={15} />My account</button>
          <button className={item} onClick={async () => { await logout(); navigate('/login'); }}><LogOut size={15} />Sign out</button>
        </div>
      )}
    </div>
  );
}

function Header({ onMenu }) {
  const { can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { agentStatus, setStatus, activeCall, socketState } = useCall();
  const locked = activeCall || ['on_call'].includes(agentStatus);
  const known = AGENT_STATUS_OPTIONS.some((o) => o.value === agentStatus);
  const live = socketState === 'connected';
  return (
    <header className="glass sticky top-0 z-20 flex h-10 items-center gap-1.5 border-b px-4 hairline lg:px-6">
      <button className="btn-ghost h-7 w-7 p-0 lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu size={16} /></button>
      <div className="flex-1" />
      <span title={live ? 'Real-time updates connected' : 'Real-time updates disconnected'} className="mr-1 hidden items-center gap-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 md:flex">
        <span className="relative flex h-2 w-2">{live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-50" />}<span className={`relative inline-flex h-2 w-2 rounded-full ${live ? 'bg-green-500' : 'bg-red-500'}`} /></span>
        {live ? 'Live' : 'Offline'}
      </span>
      <span className="sr-only md:hidden">{live ? 'Real-time updates connected' : 'Real-time updates disconnected'}</span>
      {can('calls.make') && (
        locked || agentStatus === 'after_call_work' ? <StatusBadge status={agentStatus} /> : (
          <div className="relative">
            <span className={`pointer-events-none absolute left-3 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full ${STATUS_DOT[agentStatus] || 'bg-slate-400'}`} aria-hidden />
            <select className="status-select h-7 cursor-pointer appearance-none rounded-full pl-7 pr-7 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/20" value={known ? agentStatus : ''} onChange={(e) => setStatus(e.target.value)} aria-label="Availability status">
              {!known && <option value="">{agentStatus}</option>}
              {AGENT_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden />
          </div>
        )
      )}
      <button className="btn-ghost h-7 w-7 p-0" onClick={toggleTheme} aria-label="Toggle dark mode">{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
      <NotificationBell />
      <div className="mx-1 hidden h-5 w-px bg-[var(--border)] sm:block" />
      <UserMenu />
    </header>
  );
}

export default function AppLayout() {
  const { collapsed } = useTheme();
  const { capabilities } = useCall();
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <Sidebar mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
      <div className={`transition-[padding] duration-300 ease-spring ${collapsed ? 'lg:pl-[67px]' : 'lg:pl-[226px]'}`}>
        {capabilities && capabilities.demo && <div className="flex items-center justify-center gap-2 bg-amber-500/[0.14] px-4 py-1.5 text-center text-[12px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />Mock mode — calls, incoming calls, recordings and dashboard figures are simulated demonstration data. No real calls are placed.</div>}
        <Header onMenu={() => setMobileOpen(true)} />
        <main className="mx-auto max-w-[1600px] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pt-8"><Outlet /></main>
      </div>
      <GlobalDialer />
      <IncomingCallPopup />
      <DispositionModal />
    </div>
  );
}
