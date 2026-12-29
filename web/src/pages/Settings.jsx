import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, KeyRound, Laptop, Lock, MailCheck, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { Badge, Button, Empty, ErrorNote, Input, Modal, PageHeader, Select, Skeleton, useToast } from '../components/ui.jsx';
import { del, get, patch, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, fmtDateTime, timeAgo } from '../lib/format.js';
import { toastError } from '../lib/queries.js';

const pwRules = {
  required: 'Enter a new password',
  minLength: { value: 8, message: 'Use at least 8 characters' },
  validate: (v) => (/[A-Za-z]/.test(v) && /\d/.test(v)) || 'Include a letter and a number',
};

function Section({ title, sub, children }) {
  return (
    <section className="card mb-6" aria-label={title}>
      <h2 className="text-lg font-extrabold">{title}</h2>
      {sub && <p className="mb-4 mt-1 text-sm text-soft">{sub}</p>}
      {!sub && <div className="mb-4" />}
      {children}
    </section>
  );
}

function Profile() {
  const { session, reload } = useAuth();
  const toast = useToast();
  const { register, handleSubmit, formState: { errors } } = useForm({ defaultValues: { name: session.user.name } });
  const m = useMutation({ mutationFn: (v) => patch('/auth/me', v), onSuccess: async () => { await reload(); toast('Profile saved'); }, onError: toastError(toast) });
  return (
    <Section title="Profile">
      <form onSubmit={handleSubmit((v) => m.mutate(v))} className="grid max-w-xl gap-4 sm:grid-cols-2" noValidate>
        <Input label="Name" error={errors.name?.message} register={register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Too short' } })} />
        <Input label="Email" value={session.user.email} readOnly disabled />
        <div className="sm:col-span-2"><Button type="submit" loading={m.isPending}>Save profile</Button></div>
      </form>
    </Section>
  );
}

function Password() {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors } } = useForm();
  const m = useMutation({
    mutationFn: (v) => post('/auth/change-password', v),
    onSuccess: () => { toast('Password changed. Other devices were signed out.'); reset(); },
    onError: toastError(toast),
  });
  return (
    <Section title="Password" sub="Changing it signs you out everywhere else.">
      <form onSubmit={handleSubmit((v) => m.mutate(v))} className="grid max-w-xl gap-4 sm:grid-cols-2" noValidate>
        <Input label="Current password" type="password" autoComplete="current-password" error={errors.currentPassword?.message} register={register('currentPassword', { required: 'Enter your current password' })} />
        <Input label="New password" type="password" autoComplete="new-password" error={errors.newPassword?.message} register={register('newPassword', pwRules)} />
        <div className="sm:col-span-2"><Button type="submit" loading={m.isPending}>Change password</Button></div>
      </form>
    </Section>
  );
}

function RecoveryCodes({ codes, onDone }) {
  const toast = useToast();
  const text = codes.join('\n');
  const copy = async () => { await navigator.clipboard?.writeText(text); toast('Recovery codes copied'); };
  const save = () => {
    const url = URL.createObjectURL(new Blob([`FlowSuite recovery codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: 'flowsuite-recovery-codes.txt' }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <Modal title="Save your recovery codes" onClose={onDone}>
      <p className="mb-3 text-sm text-soft">If you lose your phone, each of these codes lets you sign in once. They are shown only now, so store them somewhere safe (a password manager is ideal).</p>
      <ul className="glass mb-4 grid grid-cols-2 gap-2 rounded-2xl p-4 font-mono text-sm" aria-label="Recovery codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={save}><Download size={16} /> Download</Button>
        <Button variant="ghost" onClick={copy}><Copy size={16} /> Copy</Button>
        <Button onClick={onDone}>I have saved them</Button>
      </div>
    </Modal>
  );
}

function Security() {
  const { session, reload } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState(null); // { secret, qrDataUrl }
  const [codes, setCodes] = useState(null);
  const [disabling, setDisabling] = useState(false);
  const verified = session.user.emailVerified !== false;
  const on = Boolean(session.user.twoFactorEnabled);

  const resend = useMutation({ mutationFn: () => post('/auth/resend-verification'), onSuccess: () => toast({ title: 'Confirmation email sent', body: `Check ${session.user.email}.` }), onError: toastError(toast) });
  const start = useMutation({ mutationFn: () => post('/auth/2fa/setup'), onSuccess: setSetup, onError: toastError(toast) });
  const enable = useForm();
  const confirmEnable = useMutation({
    mutationFn: (v) => post('/auth/2fa/enable', { code: v.code.trim() }),
    onSuccess: async (r) => { setSetup(null); enable.reset(); setCodes(r.recoveryCodes); await reload(); },
    onError: toastError(toast),
  });
  const off = useForm();
  const disable = useMutation({
    mutationFn: (v) => post('/auth/2fa/disable', { password: v.password, code: v.code.trim() }),
    onSuccess: async () => { setDisabling(false); off.reset(); toast('Two-factor sign-in turned off'); await reload(); },
    onError: toastError(toast),
  });

  return (
    <Section title="Security" sub="Protect your account with a confirmed email and a second sign-in step.">
      <div className="space-y-4">
        <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <span className="flex items-center gap-3 text-sm"><MailCheck size={18} aria-hidden /><span><span className="block font-bold">Email address</span><span className="text-soft">{session.user.email} · {verified ? 'confirmed' : 'not confirmed yet'}</span></span></span>
          {!verified && <Button size="sm" variant="ghost" loading={resend.isPending} onClick={() => resend.mutate()}>Resend confirmation</Button>}
        </div>
        <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <span className="flex items-center gap-3 text-sm"><ShieldCheck size={18} aria-hidden /><span><span className="block font-bold">Two-factor sign-in {on && <Badge>On</Badge>}</span><span className="text-soft">{on ? 'You enter a code from your authenticator app after your password.' : 'Use an authenticator app such as Google Authenticator, 1Password or Authy.'}</span></span></span>
          {on ? <Button size="sm" variant="ghost" onClick={() => setDisabling(true)}>Turn off</Button> : <Button size="sm" loading={start.isPending} onClick={() => start.mutate()}>Set up</Button>}
        </div>
      </div>

      {setup && (
        <Modal title="Set up two-factor sign-in" onClose={() => setSetup(null)}>
          <form onSubmit={enable.handleSubmit((v) => confirmEnable.mutate(v))} className="space-y-4" noValidate>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-soft">
              <li>Open your authenticator app and scan this code.</li>
              <li>Enter the 6-digit code it shows to finish.</li>
            </ol>
            <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={224} height={224} className="mx-auto rounded-2xl" />
            <p className="text-center text-xs text-soft">Cannot scan? Enter this key by hand:<br /><code className="select-all break-all font-mono text-[13px] font-bold">{setup.secret}</code></p>
            <Input label="6-digit code" inputMode="numeric" autoComplete="one-time-code" error={enable.formState.errors.code?.message} register={enable.register('code', { required: 'Enter the code from your app', pattern: { value: /^\s*\d{6}\s*$/, message: 'The code is 6 digits' } })} />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setSetup(null)}>Cancel</Button><Button type="submit" loading={confirmEnable.isPending}>Turn on</Button></div>
          </form>
        </Modal>
      )}
      {codes && <RecoveryCodes codes={codes} onDone={() => { setCodes(null); toast('Two-factor sign-in is on'); }} />}
      {disabling && (
        <Modal title="Turn off two-factor sign-in?" onClose={() => setDisabling(false)}>
          <form onSubmit={off.handleSubmit((v) => disable.mutate(v))} className="space-y-4" noValidate>
            <Input label="Your password" type="password" autoComplete="current-password" error={off.formState.errors.password?.message} register={off.register('password', { required: 'Enter your password' })} />
            <Input label="Authenticator or recovery code" autoComplete="one-time-code" error={off.formState.errors.code?.message} register={off.register('code', { required: 'Enter a code' })} />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setDisabling(false)}>Cancel</Button><Button type="submit" loading={disable.isPending}>Turn off</Button></div>
          </form>
        </Modal>
      )}
    </Section>
  );
}

function Sessions() {
  const toast = useToast();
  const qc = useQueryClient();
  const { logout } = useAuth();
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => get('/auth/sessions') });
  const revoke = useMutation({ mutationFn: (id) => del(`/auth/sessions/${id}`), onSuccess: () => { toast('Device signed out'); qc.invalidateQueries({ queryKey: ['sessions'] }); }, onError: toastError(toast) });
  const all = useMutation({ mutationFn: () => post('/auth/logout-all'), onSuccess: () => logout(), onError: toastError(toast) });
  return (
    <Section title="Devices" sub="Where you are signed in right now.">
      <ErrorNote error={q.error} />
      {q.isLoading ? <Skeleton className="h-24" /> : (
        <ul className="space-y-3">
          {q.data?.items.map((s) => (
            <li key={s.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
              <span className="flex min-w-0 items-center gap-3"><Laptop size={18} /><span className="min-w-0"><span className="block truncate text-sm font-bold">{s.userAgent}{s.current && <span className="ml-2 chip chip-accent">This device</span>}</span><span className="text-xs text-soft">{s.ip} · active {timeAgo(s.lastUsedAt)}</span></span></span>
              {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4"><Button variant="ghost" loading={all.isPending} onClick={() => all.mutate()}>Sign out of all devices</Button></div>
    </Section>
  );
}

function Workspace() {
  const { session, reload, can } = useAuth();
  const toast = useToast();
  const { register, handleSubmit, formState: { errors } } = useForm({ defaultValues: { name: session.organization.name } });
  const m = useMutation({ mutationFn: (v) => patch('/org', v), onSuccess: async () => { await reload(); toast('Workspace renamed'); }, onError: toastError(toast) });
  return (
    <Section title="Workspace" sub={can('org:update') ? 'The name your team sees.' : 'Only the Owner can rename the workspace.'}>
      <form onSubmit={handleSubmit((v) => m.mutate(v))} className="flex max-w-xl flex-wrap items-end gap-3" noValidate>
        <div className="min-w-[220px] flex-1"><Input label="Workspace name" disabled={!can('org:update')} error={errors.name?.message} register={register('name', { required: 'Enter a name', minLength: { value: 2, message: 'Too short' } })} /></div>
        {can('org:update') && <Button type="submit" loading={m.isPending}>Rename</Button>}
      </form>
    </Section>
  );
}

function ApiKeys() {
  const { entitled } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [created, setCreated] = useState(null);
  const enabled = entitled('API_ACCESS');
  const keys = useQuery({ queryKey: ['apikeys'], queryFn: () => get('/api-keys') });
  const { register, handleSubmit, reset, formState: { errors } } = useForm({ defaultValues: { scope: 'read' } });
  const create = useMutation({
    mutationFn: (v) => post('/api-keys', v),
    onSuccess: (k) => { setCreated(k); reset(); qc.invalidateQueries({ queryKey: ['apikeys'] }); },
    onError: toastError(toast),
  });
  const revoke = useMutation({ mutationFn: (id) => del(`/api-keys/${id}`), onSuccess: () => { toast('Key revoked'); qc.invalidateQueries({ queryKey: ['apikeys'] }); }, onError: toastError(toast) });

  return (
    <Section title="API keys" sub="Server-to-server access to your workspace data. Requests count toward your monthly API limit.">
      {!enabled ? (
        <Empty icon={Lock} title="API keys start on the Starter plan" action={<Link to="/billing" className="btn btn-primary">See plans</Link>}>Upgrade to create keys for scripts and integrations.</Empty>
      ) : (
        <>
          <form onSubmit={handleSubmit((v) => create.mutate(v))} className="mb-5 flex max-w-2xl flex-wrap items-end gap-3" noValidate>
            <div className="min-w-[200px] flex-1"><Input label="Key name" error={errors.name?.message} register={register('name', { required: 'Name the key', minLength: { value: 2, message: 'Too short' } })} /></div>
            <div className="w-40"><Select label="Scope" register={register('scope')}><option value="read">Read only</option><option value="write">Read and write</option></Select></div>
            <Button type="submit" loading={create.isPending}><KeyRound size={16} /> Create</Button>
          </form>
          {keys.data?.items.length ? (
            <ul className="space-y-3">
              {keys.data.items.map((k) => (
                <li key={k.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
                  <span><span className="block text-sm font-bold">{k.name} <Badge>{k.scope}</Badge> {k.revokedAt && <Badge tone="accent">Revoked</Badge>}</span>
                    <span className="font-mono text-xs text-soft">{k.prefix}… · created {fmtDate(k.createdAt)} · {k.lastUsedAt ? `used ${timeAgo(k.lastUsedAt)}` : 'never used'}</span></span>
                  {!k.revokedAt && <Button size="sm" variant="ghost" onClick={() => confirm(`Revoke ${k.name}? Anything using it stops working.`) && revoke.mutate(k.id)}>Revoke</Button>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-soft">No keys yet. Send it as <code>Authorization: Bearer fsk_…</code>.</p>}
        </>
      )}
      {created && (
        <Modal title="Copy your key now" onClose={() => setCreated(null)}>
          <p className="mb-3 text-sm text-soft">This is the only time the full key is shown. Store it somewhere safe.</p>
          <input readOnly className="input mb-4 font-mono" aria-label="API key" value={created.secret} onFocus={(e) => e.target.select()} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setCreated(null)}>Done</Button><Button onClick={async () => { await navigator.clipboard?.writeText(created.secret); toast('Key copied'); }}><Copy size={16} /> Copy</Button></div>
        </Modal>
      )}
    </Section>
  );
}

function Danger() {
  const { session, logout } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, watch, formState: { errors } } = useForm();
  const m = useMutation({ mutationFn: (v) => del('/org', v), onSuccess: () => logout(), onError: toastError(toast) });
  const name = session.organization.name;
  return (
    <Section title="Danger zone" sub="Deleting the workspace permanently removes its projects, tasks, customers, members and audit log.">
      <Button variant="ghost" onClick={() => setOpen(true)}>Delete workspace…</Button>
      {open && (
        <Modal title="Delete this workspace?" onClose={() => setOpen(false)}>
          <form onSubmit={handleSubmit((v) => m.mutate(v))} className="space-y-4" noValidate>
            <Input label={`Type "${name}" to confirm`} error={errors.confirmName?.message} register={register('confirmName', { validate: (v) => v === name || 'The name does not match' })} />
            <Input label="Your password" type="password" error={errors.password?.message} register={register('password', { required: 'Enter your password' })} />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={m.isPending} disabled={watch('confirmName') !== name}>Delete forever</Button></div>
          </form>
        </Modal>
      )}
    </Section>
  );
}

export default function Settings() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader eyebrow="Account" title="Settings" highlight="& security." sub={`Signed in ${fmtDateTime(new Date())}`} />
      <Profile />
      <Password />
      <Security />
      <Sessions />
      <Workspace />
      {can('apikeys:manage') && <ApiKeys />}
      {can('org:delete') && <Danger />}
    </>
  );
}
