import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { setAccessToken, refreshSession, onAuthFailure } from '../services/api';
import { disconnectSocket } from '../services/socket';
import { setDisplayTimezone } from '../utils/format';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const applySession = useCallback((data) => { setAccessToken(data.accessToken); setUser(data.user); }, []);

  useEffect(() => {
    refreshSession().then((d) => setUser(d.user)).catch(() => setUser(null)).finally(() => setReady(true));
    return onAuthFailure(() => { setAccessToken(null); setUser(null); disconnectSocket(); });
  }, []);
  useEffect(() => { if (user) api.get('/settings').then((r) => setDisplayTimezone(r.data.data.timezone && r.data.data.timezone.display_timezone)).catch(() => {}); }, [user && user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback(async (email, password) => { const r = await api.post('/auth/login', { email, password }); applySession(r.data.data); return r.data.data.user; }, [applySession]);
  const logout = useCallback(async () => { try { await api.post('/auth/logout'); } catch { /* ignore */ } setAccessToken(null); setUser(null); disconnectSocket(); }, []);
  const refreshProfile = useCallback(async () => { const r = await api.get('/auth/me'); setUser(r.data.data); return r.data.data; }, []);

  const value = useMemo(() => {
    const perms = new Set(user ? user.permissions : []);
    return {
      user, ready, login, logout, refreshProfile, setUser,
      can: (p) => perms.has(p),
      canAny: (list) => !list || list.length === 0 || list.some((p) => perms.has(p)),
      isAdmin: perms.has('dashboard.admin'),
    };
  }, [user, ready, login, logout, refreshProfile]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
