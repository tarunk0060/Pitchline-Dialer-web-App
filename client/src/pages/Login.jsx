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
    <div className="auth-shell flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px] animate-sheet-in">
        <div className="mb-5 flex items-center gap-3 px-1">
          {b.logo_path ? <>
            <img src={b.logo_path} alt="" className="h-10 w-10 rounded-xl object-contain" />
            <span className="truncate text-[19px] font-semibold tracking-[-0.025em]">{b.app_name}</span>
          </> : <>
            <BrandIcon size={40} />
            <span><Wordmark className="text-[26px]" /><span className="mt-0.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Business calling workspace</span></span>
          </>}
        </div>
        <main className="card p-6 sm:p-8">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em]">{title}</h1>
          {b.company_name && <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400">{b.company_name}</p>}
          {b.mode === 'mock' && <Badge tone="amber" className="mt-3">Mock mode · demo data</Badge>}
          <div className="mt-5">{children}</div>
        </main>
        <p className="mt-5 text-center text-[12px] text-slate-500 dark:text-slate-400">Secure sign-in · Your session is encrypted</p>
      </div>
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
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-slate-700 dark:text-slate-300">Work email</span>
          <input id="email" type="email" autoComplete="username" placeholder="name@company.com" className="input input-lg" aria-invalid={!!errors.email} {...register('email', { required: 'Email is required' })} />
        </label>
        {errors.email && <p className="-mt-2 px-1 text-[13px] text-red-600 dark:text-red-400" role="alert">{errors.email.message}</p>}
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-slate-700 dark:text-slate-300">Password</span>
          <input id="password" type="password" autoComplete="current-password" placeholder="Enter your password" className="input input-lg" aria-invalid={!!errors.password} {...register('password', { required: 'Password is required' })} />
        </label>
        {errors.password && <p className="-mt-2 px-1 text-[13px] text-red-600 dark:text-red-400" role="alert">{errors.password.message}</p>}
        {error && <p className="rounded-xl bg-red-500/[0.08] px-4 py-3 text-[14px] text-red-700 dark:bg-red-500/15 dark:text-red-300" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
        <div className="pt-1 text-center"><Link to="/forgot-password" className="link text-[14px]">Forgot password?</Link></div>
      </form>
      {import.meta.env.DEV && (
        <div className="mt-6 border-t pt-4 text-[11px] leading-relaxed text-slate-500 hairline dark:text-slate-400">
          <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">Development demo accounts · Password Demo@12345</div>
          superadmin@ · admin@ · leader1@ · agent1@ … agent6@ <span className="text-slate-400">demo.local</span>
        </div>
      )}
    </AuthShell>
  );
}
