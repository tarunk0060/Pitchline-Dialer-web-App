import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api, { errorMessage } from '../services/api';
import { Badge } from '../components/ui';
import { BRAND, BrandIcon, Wordmark } from '../components/Brand';

/** Clean Pitchline sign-in: no card, centred app icon, large title, big stacked fields. */
export function AuthShell({ title, children }) {
  const [b, setB] = useState({ app_name: BRAND.name });
  useEffect(() => { api.get('/public/branding').then((r) => setB(r.data.data)).catch(() => {}); }, []);
  return (
    <div className="auth-shell relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 px-5 py-12 dark:bg-black">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(232,89,12,0.14),transparent)] blur-2xl dark:bg-[radial-gradient(closest-side,rgba(249,115,22,0.16),transparent)]" />
      <div className="relative w-full max-w-[380px] animate-sheet-in">
        <div className="mb-8 flex flex-col items-center text-center">
          {b.logo_path ? <>
            <img src={b.logo_path} alt="" className="mb-5 h-[72px] w-[72px] rounded-[18px] object-contain shadow-pop" />
            <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.03em]">{b.app_name}</h1>
          </> : <>
            <BrandIcon size={72} className="mb-6 shadow-[0_10px_24px_rgba(24,32,58,0.28)]" />
            <h1 className="mb-1"><Wordmark className="text-[40px]" /></h1>
          </>}
          <h2 className="mt-1.5 text-[17px] text-slate-500 dark:text-slate-400">{title}</h2>
          {b.company_name && <p className="mt-1 text-[13px] text-slate-400">{b.company_name}</p>}
          {b.mode === 'mock' && <Badge tone="amber" className="mt-3">Mock mode · demo data</Badge>}
        </div>
        {children}
      </div>
      <p className="relative mt-12 text-[12px] text-slate-400">Secure sign-in · Your session is encrypted</p>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { isSubmitting, errors } } = useForm();
  const onSubmit = async (v) => {
    setError(null);
    try { await login(v.email, v.password); navigate(loc.state && loc.state.from ? loc.state.from : '/', { replace: true }); }
    catch (err) { setError(errorMessage(err)); }
  };
  return (
    <AuthShell title="Sign in to your account">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="overflow-hidden rounded-xl bg-white shadow-card focus-within:ring-4 focus-within:ring-brand-600/15 dark:bg-white/[0.06] dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.12)]">
          <label className="sr-only" htmlFor="email">Work email</label>
          <input id="email" type="email" autoComplete="username" placeholder="Work email" className="block w-full bg-transparent px-4 py-3.5 text-[17px] placeholder-slate-400 focus:outline-none" aria-invalid={!!errors.email} {...register('email', { required: 'Email is required' })} />
          <div className="mx-4 h-px bg-black/[0.08] dark:bg-white/[0.1]" />
          <label className="sr-only" htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" placeholder="Password" className="block w-full bg-transparent px-4 py-3.5 text-[17px] placeholder-slate-400 focus:outline-none" aria-invalid={!!errors.password} {...register('password', { required: 'Password is required' })} />
        </div>
        {(errors.email || errors.password) && <p className="px-1 text-[13px] text-red-600 dark:text-red-400">{(errors.email || errors.password).message}</p>}
        {error && <p className="rounded-xl bg-red-500/[0.08] px-4 py-3 text-[14px] text-red-700 dark:bg-red-500/15 dark:text-red-300" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
        <div className="pt-1 text-center"><Link to="/forgot-password" className="text-[14px] hover:underline">Forgot password?</Link></div>
      </form>
      {import.meta.env.DEV && (
        <div className="mt-8 rounded-2xl bg-black/[0.04] p-4 text-[12px] text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
          <div className="mb-1 font-semibold">Development demo accounts (password Demo@12345)</div>
          superadmin@ · admin@ · leader1@ · agent1@ … agent6@ <span className="text-slate-400">demo.local</span>
        </div>
      )}
    </AuthShell>
  );
}
