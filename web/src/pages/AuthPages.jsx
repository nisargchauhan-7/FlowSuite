import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Layers } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorNote, Button, Input, Spinner, useToast } from '../components/ui.jsx';
import { ApiError, get, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useTheme } from '../lib/theme.jsx';
import { Moon, Sun } from 'lucide-react';

const pwRules = {
  required: 'Enter a password',
  minLength: { value: 8, message: 'Use at least 8 characters' },
  validate: (v) => (/[A-Za-z]/.test(v) && /\d/.test(v)) || 'Include a letter and a number',
};

function AuthLayout({ title, highlight, sub, children, footer }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <Link to="/" className="flex items-center gap-3 text-lg font-extrabold">
          <span className="grid h-11 w-11 place-items-center rounded-full" style={{ background: 'var(--ink)', color: 'var(--bg)' }}><Layers size={20} /></span>
          FlowSuite
        </Link>
        <div className="rise max-w-xl">
          <p className="eyebrow mb-5">Teams · Projects · Billing</p>
          <h1 className="display text-[clamp(3rem,5.6vw,5.2rem)]">
            Run your team.<br />Ship the <span className="hl">work.</span>
          </h1>
          <p className="mt-6 max-w-md text-[17px] text-soft">
            One workspace for people, customers, projects and subscriptions, with every organization&apos;s data kept strictly its own.
          </p>
        </div>
        <ul className="flex flex-wrap gap-2 text-[13px] font-bold">
          {['Isolated tenants', 'Role-based access', 'Live plan limits', 'Audit trail'].map((t) => <li key={t} className="chip">{t}</li>)}
        </ul>
      </section>
      <section className="relative grid place-items-center p-5 sm:p-10">
        <button className="icon-btn absolute right-5 top-5" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        <div className="glass-strong rise w-full max-w-[440px] rounded-[36px] p-7 sm:p-9">
          <Link to="/" className="mb-6 flex items-center gap-2.5 font-extrabold lg:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: 'var(--ink)', color: 'var(--bg)' }}><Layers size={17} /></span> FlowSuite
          </Link>
          <h2 className="display text-[2rem]">{title} {highlight && <span className="hl">{highlight}</span>}</h2>
          {sub && <p className="mt-2 text-sm text-soft">{sub}</p>}
          <div className="mt-6">{children}</div>
          {footer && <p className="mt-6 text-center text-sm text-soft">{footer}</p>}
        </div>
      </section>
    </div>
  );
}

const DEMO = import.meta.env.VITE_SHOW_DEMO === 'true';

export function Login() {
  const { login, verifyTwoFactor } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [error, setError] = useState(null);
  const [challenge, setChallenge] = useState(null); // set after the password step when 2FA is on
  const [useRecovery, setUseRecovery] = useState(false);
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm();
  const codeForm = useForm();
  // The screen swaps to the code step, so move the keyboard focus to its field.
  useEffect(() => { if (challenge) document.getElementById('login-code')?.focus(); }, [challenge]);
  const goHome = () => navigate(location.state?.from || '/', { replace: true });

  const submit = handleSubmit(async ({ email, password }) => {
    setError(null);
    try {
      const r = await login(email, password);
      if (r?.twoFactorRequired) setChallenge(r.challengeToken);
      else goHome();
    } catch (e) {
      setError(e);
    }
  });
  const submitCode = codeForm.handleSubmit(async ({ code }) => {
    setError(null);
    try {
      const { recoveryCodesLeft } = await verifyTwoFactor(challenge, code.trim());
      if (recoveryCodesLeft !== undefined) toast({ title: 'Recovery code used', body: `You have ${recoveryCodesLeft} left. Turn two-factor off and on in Settings to get new ones.` });
      goHome();
    } catch (e) {
      setError(e);
      if (e.code === 'INVALID_CHALLENGE') setChallenge(null);
    }
  });
  const fill = (email) => { setValue('email', email); setValue('password', 'Passw0rd!'); };

  if (challenge) {
    return (
      <AuthLayout key="two-factor" title="Two-step" highlight="check." sub={useRecovery ? 'Enter one of your saved recovery codes. Each works once.' : 'Open your authenticator app and enter the 6-digit code.'}
        footer={<button type="button" className="font-extrabold underline" onClick={() => { setChallenge(null); setError(null); }}>Back to sign in</button>}>
        <form onSubmit={submitCode} className="space-y-4" noValidate>
          <ErrorNote error={error} />
          <Input label={useRecovery ? 'Recovery code' : 'Authentication code'} id="login-code" autoComplete="one-time-code" inputMode={useRecovery ? 'text' : 'numeric'}
            error={codeForm.formState.errors.code?.message} register={codeForm.register('code', { required: 'Enter the code' })} />
          <Button type="submit" className="w-full" loading={codeForm.formState.isSubmitting}>Verify and sign in <ArrowRight size={16} /></Button>
          <button type="button" className="block w-full text-center text-[13px] font-bold underline" onClick={() => { setUseRecovery((v) => !v); codeForm.reset(); setError(null); }}>
            {useRecovery ? 'Use my authenticator app instead' : 'Use a recovery code instead'}
          </button>
        </form>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout key="sign-in" title="Welcome" highlight="back." sub="Sign in to your workspace." footer={<>New to FlowSuite? <Link to="/register" className="font-extrabold underline">Create a workspace</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorNote error={error} />
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} register={register('email', { required: 'Enter your email' })} />
        <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} register={register('password', { required: 'Enter your password' })} />
        <div className="flex justify-end"><Link to="/forgot-password" className="text-[13px] font-bold underline">Forgot password?</Link></div>
        <Button type="submit" className="w-full" loading={isSubmitting}>Sign in <ArrowRight size={16} /></Button>
      </form>
      {DEMO && (
        <div className="mt-6 rounded-3xl p-4 text-[13px]" style={{ border: '1.5px dashed var(--line)' }}>
          <p className="mb-2 font-extrabold">Demo accounts <span className="font-medium text-soft">(password Passw0rd!)</span></p>
          <div className="flex flex-wrap gap-2">
            {['owner', 'admin', 'manager', 'member'].map((r) => <button key={r} type="button" className="chip cursor-pointer" onClick={() => fill(`${r}@acme.test`)}>{r}@acme</button>)}
            <button type="button" className="chip cursor-pointer" onClick={() => fill('owner@globex.test')}>owner@globex (other tenant)</button>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { status } = useAuth();
  const [state, setState] = useState(token ? 'working' : 'missing');
  const [message, setMessage] = useState('');
  const ran = useRef(false);
  useEffect(() => {
    if (!token || ran.current) return; // the link is single-use, so only call once even in StrictMode
    ran.current = true;
    post('/auth/verify-email', { token }).then(() => setState('ok')).catch((e) => { setState('error'); setMessage(e.message); });
  }, [token]);
  const home = status === 'authed' ? '/' : '/login';
  return (
    <AuthLayout title={state === 'ok' ? 'Email' : 'Confirming'} highlight={state === 'ok' ? 'confirmed.' : 'your email.'}>
      {state === 'working' && <div className="py-6"><Spinner label="Confirming your email" /></div>}
      {state === 'ok' && <><p className="mb-5 text-sm text-soft" role="status">Thanks. Your email address is confirmed.</p><Link to={home} className="btn btn-primary w-full">Continue</Link></>}
      {state === 'missing' && <><p className="mb-5 text-sm text-soft">This link is missing its token. Open the link from your email again.</p><Link to={home} className="btn btn-ghost w-full">Back</Link></>}
      {state === 'error' && <><ErrorNote error={{ message }} /><p className="my-4 text-sm text-soft">Sign in and use “Resend email” on the banner to get a fresh link.</p><Link to={home} className="btn btn-primary w-full">Continue</Link></>}
    </AuthLayout>
  );
}

export function Register() {
  const { register: signup } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await signup({ name: v.name, email: v.email, password: v.password, ...(v.organizationName ? { organizationName: v.organizationName } : {}) });
      navigate('/', { replace: true });
    } catch (e) {
      setError(e);
    }
  });
  return (
    <AuthLayout title="Start your" highlight="workspace." sub="Free plan: 3 seats, 2 projects. Upgrade any time." footer={<>Already have an account? <Link to="/login" className="font-extrabold underline">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorNote error={error} />
        <Input label="Your name" autoComplete="name" error={errors.name?.message} register={register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Too short' } })} />
        <Input label="Workspace name (optional)" placeholder="Acme Studio" error={errors.organizationName?.message} register={register('organizationName', { minLength: { value: 2, message: 'Too short' } })} />
        <Input label="Work email" type="email" autoComplete="email" error={errors.email?.message} register={register('email', { required: 'Enter your email', pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter a valid email' } })} />
        <Input label="Password" type="password" autoComplete="new-password" hint="8+ characters with a letter and a number" error={errors.password?.message} register={register('password', pwRules)} />
        <Button type="submit" className="w-full" loading={isSubmitting}>Create workspace <ArrowRight size={16} /></Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPassword() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const submit = handleSubmit(async ({ email }) => {
    setError(null);
    try {
      setResult(await post('/auth/forgot-password', { email }));
    } catch (e) {
      setError(e);
    }
  });
  return (
    <AuthLayout title="Reset your" highlight="password." sub="We will generate a time-limited reset link." footer={<Link to="/login" className="font-extrabold underline">Back to sign in</Link>}>
      {result ? (
        <div className="space-y-4 text-sm">
          <p className="font-bold">{result.message}</p>
          {result.devResetUrl ? (
            <div className="rounded-3xl p-4" style={{ border: '1.5px dashed var(--accent)' }}>
              <p className="mb-2 text-soft">Email delivery is not configured in this environment, so here is your link:</p>
              <a className="btn btn-primary btn-sm" href={result.devResetUrl}>Open reset link</a>
            </div>
          ) : (
            <p className="text-soft">If the address is registered, the link has been issued.</p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorNote error={error} />
          <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} register={register('email', { required: 'Enter your email' })} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const token = params.get('token');
  const submit = handleSubmit(async ({ password }) => {
    setError(null);
    try {
      await post('/auth/reset-password', { token, password });
      navigate('/login', { replace: true, state: { reset: true } });
    } catch (e) {
      setError(e);
    }
  });
  return (
    <AuthLayout title="Choose a new" highlight="password." sub="You will be signed out everywhere else.">
      {!token ? <ErrorNote error={new Error('This link is missing its token. Request a new one.')} /> : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorNote error={error} />
          <Input label="New password" type="password" autoComplete="new-password" hint="8+ characters with a letter and a number" error={errors.password?.message} register={register('password', pwRules)} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Update password</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { adopt } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const preview = useQuery({ queryKey: ['invite', token], queryFn: () => get(`/invites/${token}`), enabled: Boolean(token), retry: false });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const tokens = await post(`/invites/${token}/accept`, { password: v.password, ...(v.name ? { name: v.name } : {}) });
      await adopt(tokens);
      navigate('/', { replace: true });
    } catch (e) {
      setError(e);
    }
  });
  const p = preview.data;
  return (
    <AuthLayout title="Join" highlight={p ? p.organizationName : 'a workspace'} sub={p ? `${p.invitedBy || 'A teammate'} invited you as ${p.role}.` : undefined}>
      {!token || preview.isError ? (
        <ErrorNote error={new ApiError(404, { error: { message: 'This invitation is invalid, expired, or was already used. Ask for a new link.' } })} />
      ) : preview.isLoading ? <Spinner /> : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorNote error={error} />
          <Input label="Email" value={p.email} readOnly disabled />
          {!p.existingAccount && <Input label="Your name" autoComplete="name" error={errors.name?.message} register={register('name', { required: 'Enter your name' })} />}
          <Input label={p.existingAccount ? 'Your existing password' : 'Choose a password'} type="password" autoComplete={p.existingAccount ? 'current-password' : 'new-password'} hint={p.existingAccount ? 'You already have an account, so sign in to join.' : '8+ characters with a letter and a number'} error={errors.password?.message} register={register('password', p.existingAccount ? { required: 'Enter your password' } : pwRules)} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Join workspace <ArrowRight size={16} /></Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function NoWorkspace() {
  const { reload, logout, session } = useAuth();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm();
  const submit = handleSubmit(async ({ name }) => {
    setError(null);
    try {
      await post('/org', { name });
      await reload();
    } catch (e) {
      setError(e);
    }
  });
  return (
    <AuthLayout title="You are not in a" highlight="workspace." sub={`Signed in as ${session.user.email}. Create a new workspace, or ask for an invite link.`} footer={<button className="cursor-pointer font-extrabold underline" onClick={logout}>Sign out</button>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorNote error={error} />
        <Input label="Workspace name" error={errors.name?.message} register={register('name', { required: 'Enter a name', minLength: { value: 2, message: 'Too short' } })} />
        <Button type="submit" className="w-full" loading={isSubmitting}>Create workspace</Button>
      </form>
    </AuthLayout>
  );
}
