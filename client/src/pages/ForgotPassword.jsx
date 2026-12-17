import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../services/api';
import { AuthShell } from './Login';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { const r = await api.post('/auth/forgot-password', { email }); setDone(r.data.data); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Reset your password">
      {done ? (
        <div className="space-y-3 text-sm">
          <p>{done.message}</p>
          {done.devResetUrl && <p className="rounded-xl bg-amber-500/[0.12] p-3 text-[12px] text-amber-900 dark:text-amber-200">Development only — no email service is configured: <a className="break-all underline" href={done.devResetUrl}>open reset link</a></p>}
          <Link to="/login" className="btn-secondary w-full">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label" htmlFor="email">Work email</label><input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Request reset link'}</button>
          <Link to="/login" className="block text-center text-sm text-brand-700">Back to sign in</Link>
        </form>
      )}
    </AuthShell>
  );
}
