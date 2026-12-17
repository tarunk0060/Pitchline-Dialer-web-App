import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorMessage } from '../services/api';

/** GET with params; re-fetches when params change. Returns { data, meta, loading, error, reload, setData }. */
export function useApi(url, params, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, meta: null, loading: Boolean(url && enabled), error: null });
  const key = JSON.stringify(params || {});
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!url || !enabled) return;
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await api.get(url, { params: JSON.parse(key) });
      if (n === seq.current) setState({ data: res.data.data, meta: res.data.meta || null, loading: false, error: null });
    } catch (err) {
      if (n === seq.current) setState((s) => ({ ...s, loading: false, error: errorMessage(err) }));
    }
  }, [url, key, enabled]);
  useEffect(() => { load(); }, [load]);
  const setData = (updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater }));
  return { ...state, reload: load, setData };
}

export function useDebounce(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Table state helper: page, sort, filters. */
export function useTableState(initial = {}) {
  const [state, setState] = useState({ page: 1, pageSize: 25, sort: undefined, order: undefined, ...initial });
  const set = (patch) => setState((s) => ({ ...s, ...patch, page: patch.page || 1 }));
  const onSort = (key) => setState((s) => ({ ...s, sort: key, order: s.sort === key && s.order === 'desc' ? 'asc' : 'desc', page: 1 }));
  const clean = Object.fromEntries(Object.entries(state).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  return { state, params: clean, set, onSort, setPage: (page) => setState((s) => ({ ...s, page })) };
}

/** Mutation helper with toast + error capture. */
export function useMutation() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn) => { setBusy(true); try { return await fn(); } finally { setBusy(false); } }, []);
  return { busy, run };
}
