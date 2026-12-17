import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import api, { errorMessage } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { PageHeader, Card, Tabs, Badge, EmptyState, Modal, Field, useUi, Pagination, Skeleton } from '../components/ui';
import { fmtDateTime, titleCase } from '../utils/format';

export default function Notifications() {
  const { can } = useAuth();
  const { notificationTick } = useCall();
  const { toast } = useUi();
  const [tab, setTab] = useState('all'); const [page, setPage] = useState(1);
  const { data, meta, loading, reload } = useApi('/notifications', { unread: tab === 'unread' ? 'true' : undefined, page, tick: notificationTick });
  const [ann, setAnn] = useState(null);
  return (
    <div>
      <PageHeader title="Notifications" actions={<>
        <button className="btn-secondary" onClick={async () => { await api.put('/notifications/read-all'); reload(); }}>Mark all as read</button>
        {can('notifications.announce') && <button className="btn-primary" onClick={() => setAnn({ title: '', body: '', roles: [] })}><Megaphone size={16} />Announcement</button>}
      </>} />
      <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread', count: meta ? meta.unread : undefined }]} />
      <Card bodyClass="p-0">
        {loading && !data ? <div className="p-4"><Skeleton /></div> : !data || !data.length ? <EmptyState title="No notifications" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.map((n) => (
              <li key={n.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${n.read_at ? '' : 'bg-brand-50/40 dark:bg-brand-500/5'}`}>
                <div className="min-w-0"><div className="flex items-center gap-2"><span className="text-sm font-medium">{n.title}</span><Badge>{titleCase(n.type)}</Badge>{n.is_demo && <Badge tone="amber">Demo</Badge>}</div>{n.body && <p className="text-sm text-slate-600 dark:text-slate-300">{n.body}</p>}<div className="text-xs text-slate-400">{fmtDateTime(n.created_at)}{n.link && <> · <Link className="text-brand-700" to={n.link}>Open</Link></>}</div></div>
                <button className="btn-ghost shrink-0 text-xs" onClick={async () => { await api.put(`/notifications/${n.id}/read`, null, { params: n.read_at ? { unread: true } : {} }); reload(); }}>{n.read_at ? 'Mark unread' : 'Mark read'}</button>
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      <Modal open={!!ann} onClose={() => setAnn(null)} title="Internal announcement" footer={<button className="btn-primary" disabled={!ann || !ann.title} onClick={async () => { try { const r = await api.post('/notifications/announce', { title: ann.title, body: ann.body, roles: ann.roles.length ? ann.roles : undefined }); toast(`Sent to ${r.data.data.recipients} people`); setAnn(null); reload(); } catch (e) { toast(errorMessage(e), 'error'); } }}>Send</button>}>
        {ann && <div className="space-y-3"><Field label="Title"><input className="input" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} /></Field><Field label="Message"><textarea className="input" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} /></Field>
          <div><span className="label">Audience (none = everyone)</span><div className="flex flex-wrap gap-3 text-sm">{['super_admin', 'admin', 'team_leader', 'sales_agent'].map((r) => <label key={r} className="flex items-center gap-1"><input type="checkbox" checked={ann.roles.includes(r)} onChange={() => setAnn({ ...ann, roles: ann.roles.includes(r) ? ann.roles.filter((x) => x !== r) : [...ann.roles, r] })} />{titleCase(r)}</label>)}</div></div></div>}
      </Modal>
    </div>
  );
}
