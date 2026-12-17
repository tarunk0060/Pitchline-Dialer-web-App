import axios from 'axios';

/**
 * Axios instance. The access token lives in memory only; the refresh token is an httpOnly cookie
 * scoped to /api/auth. On a 401 the client refreshes once (single-flight) and replays the request.
 */
let accessToken = null;
let refreshing = null;
const listeners = new Set();

export const setAccessToken = (t) => { accessToken = t; };
export const getAccessToken = () => accessToken;
export const onAuthFailure = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '/api', withCredentials: true, headers: { 'X-Requested-With': 'XMLHttpRequest' } });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

export async function refreshSession() {
  if (!refreshing) {
    refreshing = axios.post(`${api.defaults.baseURL}/auth/refresh`, {}, { withCredentials: true, headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      .then((r) => { setAccessToken(r.data.data.accessToken); return r.data.data; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

api.interceptors.response.use((r) => r, async (error) => {
  const original = error.config || {};
  const status = error.response && error.response.status;
  const url = original.url || '';
  if (status === 401 && !original._retried && !url.includes('/auth/login') && !url.includes('/auth/refresh')) {
    original._retried = true;
    try {
      await refreshSession();
      return api(original);
    } catch (e) {
      listeners.forEach((fn) => fn());
      return Promise.reject(error);
    }
  }
  return Promise.reject(error);
});

/** Human-readable error message from an API error. */
export function errorMessage(err, fallback = 'Something went wrong') {
  const e = err && err.response && err.response.data && err.response.data.error;
  if (e) {
    if (e.details && Array.isArray(e.details) && e.details.length) return `${e.message}: ${e.details.map((d) => (d.field ? `${d.field} — ${d.message}` : d.message)).join('; ')}`;
    return e.message;
  }
  if (err && err.message === 'Network Error') return 'Cannot reach the server. Check your connection.';
  return (err && err.message) || fallback;
}

/** Download a file from an authenticated endpoint. */
export async function downloadFile(url, params, fallbackName = 'download') {
  const res = await api.get(url, { params, responseType: 'blob' });
  const cd = res.headers['content-disposition'] || '';
  const match = /filename="?([^";]+)"?/.exec(cd);
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href; a.download = match ? match[1] : fallbackName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export default api;
