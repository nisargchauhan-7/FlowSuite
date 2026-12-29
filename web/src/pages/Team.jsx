import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { Avatar, Badge, Bar, Button, ErrorNote, Input, Modal, PageHeader, Select, Skeleton, useToast } from '../components/ui.jsx';
import { del, get, patch, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, limitText } from '../lib/format.js';
import { toastError, useUsage } from '../lib/queries.js';

const ROLE_NOTE = {
  Owner: 'Full control, including billing',
  Admin: 'Manages people, projects and settings',
  Manager: 'Runs projects and tasks',
  Member: 'Works on assigned tasks',
};

function InviteModal({ onClose, roles }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [link, setLink] = useState(null);
  const { register, handleSubmit, formState: { errors } } = useForm({ defaultValues: { role: 'Member' } });
  const m = useMutation({
    mutationFn: (v) => post('/org/invites', v),
    onSuccess: (inv) => { qc.invalidateQueries({ queryKey: ['members'] }); qc.invalidateQueries({ queryKey: ['usage'] }); setLink(inv.inviteUrl); },
    onError: toastError(toast),
  });
  const copy = async () => { await navigator.clipboard?.writeText(link); toast('Invite link copied'); };
  return (
    <Modal title={link ? 'Invite created' : 'Invite a teammate'} onClose={onClose}>
      {link ? (
        <div className="space-y-4">
          <p className="text-sm text-soft">Email delivery is not wired up in this build, so share this single-use link yourself. It expires in 7 days.</p>
          <input readOnly className="input" aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Done</Button><Button onClick={copy}><Copy size={16} /> Copy link</Button></div>
        </div>
      ) : (
        <form onSubmit={handleSubmit((v) => m.mutate(v))} className="space-y-4" noValidate>
          <Input label="Email" type="email" error={errors.email?.message} register={register('email', { required: 'Enter an email address' })} />
          <Select label="Role" register={register('role')}>{roles.map((r) => <option key={r} value={r}>{r} · {ROLE_NOTE[r]}</option>)}</Select>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Create invite</Button></div>
        </form>
      )}
    </Modal>
  );
}

export default function Team() {
  const { session, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [shown, setShown] = useState(null);
  const members = useQuery({ queryKey: ['members'], queryFn: () => get('/org/members') });
  const usage = useUsage();
  const invite = can('members:invite');
  const manage = can('members:manage');
  const inviting = params.get('invite') === '1';
  const roles = session.role === 'Owner' ? ['Admin', 'Manager', 'Member'] : ['Manager', 'Member'];

  const refresh = () => { qc.invalidateQueries({ queryKey: ['members'] }); qc.invalidateQueries({ queryKey: ['usage'] }); };
  const role = useMutation({ mutationFn: ({ userId, role: r }) => patch(`/org/members/${userId}`, { role: r }), onSuccess: () => { toast('Role updated'); refresh(); }, onError: toastError(toast) });
  const remove = useMutation({ mutationFn: (userId) => del(`/org/members/${userId}`), onSuccess: () => { toast('Member removed'); refresh(); }, onError: toastError(toast) });
  const revoke = useMutation({ mutationFn: (id) => del(`/org/invites/${id}`), onSuccess: () => { toast('Invite revoked'); refresh(); }, onError: toastError(toast) });
  const regen = useMutation({ mutationFn: (id) => post(`/org/invites/${id}/regenerate`), onSuccess: (inv) => { setShown(inv); refresh(); }, onError: toastError(toast) });

  const seats = usage.data?.seats;
  const closeInvite = () => { params.delete('invite'); setParams(params, { replace: true }); };

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Your" highlight="team." sub="Roles decide what each person can see and change."
        actions={invite && <Button onClick={() => setParams({ invite: '1' })}><UserPlus size={16} /> Invite</Button>} />

      {seats && (
        <div className="card mb-6 flex flex-wrap items-center gap-5">
          <div className="min-w-[200px] flex-1">
            <div className="mb-1.5 flex justify-between text-sm font-bold"><span>Seats used</span><span>{seats.used} of {limitText(seats.limit)}</span></div>
            <Bar value={seats.limit == null ? 8 : Math.min(100, Math.round((seats.used / seats.limit) * 100))} label="Seats used" />
            <p className="mt-2 text-xs text-soft">{seats.members} member{seats.members === 1 ? '' : 's'} and {seats.pendingInvites} pending invite{seats.pendingInvites === 1 ? '' : 's'} count toward your plan.</p>
          </div>
        </div>
      )}
      <ErrorNote error={members.error} />
      {members.isLoading ? <Skeleton className="h-64" /> : (
        <>
          <section className="card mb-6 overflow-x-auto !p-0" aria-label="Members">
            <table className="w-full text-left text-sm">
              <thead><tr className="text-xs uppercase tracking-wider text-soft"><th className="p-4">Person</th><th className="p-4">Role</th><th className="p-4">Joined</th>{manage && <th className="p-4"><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {members.data.members.map((m) => (
                  <tr key={m.userId} className="border-t" style={{ borderColor: 'var(--line)' }}>
                    <td className="p-4"><span className="flex items-center gap-3"><Avatar name={m.name} size={34} /><span><span className="block font-bold">{m.name}{m.isYou && <span className="ml-2 chip chip-soft">You</span>}</span><span className="text-xs text-soft">{m.email}</span></span></span></td>
                    <td className="p-4">
                      {manage && m.role !== 'Owner' ? (
                        <select className="input !w-auto !py-1.5" aria-label={`Role for ${m.name}`} value={m.role} onChange={(e) => role.mutate({ userId: m.userId, role: e.target.value })}>
                          {['Admin', 'Manager', 'Member'].map((r) => <option key={r}>{r}</option>)}
                        </select>
                      ) : <Badge tone={m.role === 'Owner' ? 'accent' : 'soft'}>{m.role}</Badge>}
                    </td>
                    <td className="p-4">{fmtDate(m.joinedAt)}</td>
                    {manage && <td className="p-4 text-right">{m.role !== 'Owner' && <button className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => confirm(`Remove ${m.name}? Their tasks become unassigned.`) && remove.mutate(m.userId)}><Trash2 size={16} /></button>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {invite && members.data.invites.length > 0 && (
            <section className="card" aria-labelledby="inv-h">
              <h2 id="inv-h" className="mb-4 text-lg font-extrabold">Pending invites</h2>
              <ul className="space-y-3">
                {members.data.invites.map((i) => (
                  <li key={i.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
                    <span><span className="block text-sm font-bold">{i.email}</span><span className="text-xs text-soft">{i.role} · {i.expired ? 'Expired' : `expires ${fmtDate(i.expiresAt)}`}</span></span>
                    <span className="flex gap-2">
                      <Button size="sm" variant="ghost" loading={regen.isPending} onClick={() => regen.mutate(i.id)}><RefreshCw size={14} /> New link</Button>
                      <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>Revoke</Button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {inviting && invite && <InviteModal roles={roles} onClose={closeInvite} />}
      {shown && (
        <Modal title="New invite link" onClose={() => setShown(null)}>
          <p className="mb-3 text-sm text-soft">Share this link with {shown.email}. The previous link no longer works.</p>
          <input readOnly className="input mb-4" aria-label="Invite link" value={shown.inviteUrl} onFocus={(e) => e.target.select()} />
          <div className="flex justify-end"><Button onClick={async () => { await navigator.clipboard?.writeText(shown.inviteUrl); toast('Invite link copied'); }}><Copy size={16} /> Copy link</Button></div>
        </Modal>
      )}
    </>
  );
}
