import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import api, { errorMessage } from '../services/api';
import { connectSocket } from '../services/socket';
import { useAuth } from './AuthContext';
import { useUi } from '../components/ui';
import { ACTIVE_STATES } from '../constants';

/**
 * Global call state. The UI never advances call states with timers: every state comes from the server
 * (REST responses and Socket.IO `call:update` / `call:incoming` events generated from provider events).
 */
const CallContext = createContext(null);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/[x]/g, () => ((Math.random() * 16) | 0).toString(16)));

export function CallProvider({ children }) {
  const { user, can } = useAuth();
  const { toast } = useUi();
  const [activeCall, setActiveCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [undisposed, setUndisposed] = useState([]);
  const [capabilities, setCapabilities] = useState(null);
  const [agentStatus, setAgentStatus] = useState(user ? user.availability_status : 'offline');
  const [dialing, setDialing] = useState(false);
  const [socketState, setSocketState] = useState('disconnected');
  const [notificationTick, setNotificationTick] = useState(0);
  const [lastEnded, setLastEnded] = useState(null);
  const dialLock = useRef(false);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const r = await api.get('/calls/current');
      setActiveCall(r.data.data.active);
      setUndisposed(r.data.data.undisposed);
      if (r.data.data.active && r.data.data.active.direction === 'inbound' && r.data.data.active.status === 'ringing') setIncoming(r.data.data.active);
    } catch { /* handled by interceptor */ }
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    setAgentStatus(user.availability_status);
    api.get('/calls/capabilities').then((r) => setCapabilities(r.data.data)).catch(() => {});
    refresh();
    const s = connectSocket();
    const onUpdate = (c) => {
      if (c.user_id !== user.id) return;
      if (ACTIVE_STATES.includes(c.status)) { setActiveCall(c); }
      else {
        setActiveCall((cur) => (cur && cur.id === c.id ? null : cur));
        setIncoming((cur) => (cur && cur.id === c.id ? null : cur));
        if (c.disposition_status === 'pending') { setUndisposed((list) => [c, ...list.filter((x) => x.id !== c.id)]); setLastEnded(c); }
        else setUndisposed((list) => list.filter((x) => x.id !== c.id));
      }
      if (c.direction === 'inbound' && c.status !== 'ringing') setIncoming((cur) => (cur && cur.id === c.id ? null : cur));
    };
    const onIncoming = (c) => { setIncoming(c); setActiveCall(c); };
    const onStatus = (p) => { if (p.userId === user.id) setAgentStatus(p.status); };
    const onNotification = (n) => { setNotificationTick((t) => t + 1); if (n && n.type !== 'incoming_call') toast(n.title, 'info'); };
    s.on('connect', () => { setSocketState('connected'); refresh(); });
    s.on('disconnect', () => setSocketState('disconnected'));
    s.on('connect_error', () => setSocketState('error'));
    s.on('call:update', onUpdate); s.on('call:incoming', onIncoming); s.on('agent:status', onStatus); s.on('notification', onNotification);
    return () => { s.off('call:update', onUpdate); s.off('call:incoming', onIncoming); s.off('agent:status', onStatus); s.off('notification', onNotification); };
  }, [user, refresh, toast]);

  /** Start a call. Guarded against double clicks and repeated submissions (client + server idempotency). */
  const dial = useCallback(async (target) => {
    if (dialLock.current || activeCall) { toast(activeCall ? 'You already have an active call' : 'Call already being placed', 'error'); return null; }
    if (!can('calls.make')) return null;
    dialLock.current = true; setDialing(true);
    try {
      const r = await api.post('/calls/dial', { ...target, clientRequestId: uuid() });
      setActiveCall(r.data.data);
      return r.data.data;
    } catch (err) {
      toast(errorMessage(err), 'error');
      return null;
    } finally { dialLock.current = false; setDialing(false); }
  }, [activeCall, can, toast]);

  const action = useCallback(async (callId, act, body = {}) => {
    try { const r = await api.post(`/calls/${callId}/actions/${act}`, body); if (ACTIVE_STATES.includes(r.data.data.status)) setActiveCall(r.data.data); return r.data.data; }
    catch (err) { toast(errorMessage(err), 'error'); return null; }
  }, [toast]);

  const setStatus = useCallback(async (status) => {
    try { await api.put('/org/me/status', { status }); setAgentStatus(status); } catch (err) { toast(errorMessage(err), 'error'); }
  }, [toast]);

  const markDisposed = useCallback((id) => { setUndisposed((l) => l.filter((c) => c.id !== id)); setLastEnded((c) => (c && c.id === id ? null : c)); }, []);

  return (
    <CallContext.Provider value={{ activeCall, incoming, setIncoming, undisposed, capabilities, agentStatus, setStatus, dial, dialing, action, refresh, socketState, notificationTick, lastEnded, setLastEnded, markDisposed }}>
      {children}
    </CallContext.Provider>
  );
}

export const useCall = () => useContext(CallContext);
