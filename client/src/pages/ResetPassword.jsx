import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../services/api';
import { AuthShell } from './Login';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [state, setState] = useState({ busy: false, error: null, done: false });
  const submit = async (e) => {
    e.preventDefault();
    if (pw !== pw2) return setState({ ...state, error: 'Passwords do not match' });
    setState({ busy: true, error: null, done: false });
    try { await api.post('/auth/reset-password', { token: params.get('token'), password: pw }); setState({ busy: false, error: null, done: true }); }
    catch (err) { setState({ busy: false, error: errorMessage(err), done: false }); }
    return undefined;
  };
  return (
    <AuthShell title="Choose a new password">
      {state.done ? <div className="space-y-3 text-sm"><p>Your password has been reset. All existing sessions were signed out.</p><Link to="/login" className="btn-primary w-full">Sign in</Link></div> : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-xs text-slate-500">At least 8 characters with upper- and lower-case letters and a number.</p>
          <div><label className="label" htmlFor="pw">New password</label><input id="pw" type="password" autoComplete="new-password" required className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div><label className="label" htmlFor="pw2">Confirm password</label><input id="pw2" type="password" autoComplete="new-password" required className="input" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          {state.error && <p className="text-sm text-red-600" role="alert">{state.error}</p>}
          <button className="btn-primary w-full" disabled={state.busy || !params.get('token')}>Reset password</button>
        </form>
      )}
    </AuthShell>
  );
}
