import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, FolderKanban, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { AvatarStack, Badge, Bar, Button, Empty, ErrorNote, Input, Modal, PageHeader, Pagination, Skeleton, Tabs, Textarea, useToast } from '../components/ui.jsx';
import { get, post, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, PROJECT_STATUS_LABEL } from '../lib/format.js';
import { toastError } from '../lib/queries.js';

function NewProject({ onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { register, handleSubmit, formState: { errors } } = useForm();
  const m = useMutation({
    mutationFn: (v) => post('/projects', { name: v.name, description: v.description || '', dueDate: v.dueDate || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); qc.invalidateQueries({ queryKey: ['usage'] }); toast('Project created'); onClose(); },
    onError: toastError(toast),
  });
  return (
    <Modal title="New project" onClose={onClose}>
      <form onSubmit={handleSubmit((v) => m.mutate(v))} className="space-y-4" noValidate>
        <Input label="Name" error={errors.name?.message} register={register('name', { required: 'Give the project a name', minLength: { value: 2, message: 'Too short' } })} />
        <Textarea label="Description" register={register('description')} />
        <Input label="Due date" type="date" register={register('dueDate')} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={m.isPending}>Create project</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Projects() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [page, setPage] = useState(1);
  const creating = params.get('new') === '1';

  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const { data, isLoading, error } = useQuery({
    queryKey: ['projects', status, dq, page],
    queryFn: () => get(`/projects${qs({ status, q: dq, page, limit: 9 })}`),
    placeholderData: (p) => p,
  });
  const closeNew = () => { params.delete('new'); setParams(params, { replace: true }); };

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Projects" highlight="in flight."
        sub={can('project:write') ? 'Plan work, assign people, and keep every project moving.' : 'The projects you have been added to.'}
        actions={can('project:write') && <Button onClick={() => setParams({ new: '1' })}><Plus size={16} /> New project</Button>} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Tabs label="Project status" value={status} onChange={(v) => { setStatus(v); setPage(1); }}
          tabs={[{ value: 'ACTIVE', label: 'Active' }, { value: 'ON_HOLD', label: 'On hold' }, { value: 'COMPLETED', label: 'Completed' }, ...(can('project:write') ? [{ value: 'ARCHIVED', label: 'Archived' }] : [])]} />
        <div className="relative ml-auto w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-soft" />
          <input className="input !pl-10" placeholder="Filter by name" aria-label="Filter projects by name" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorNote error={error} />
      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : data?.items.length ? (
        <>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((p, i) => {
              const pct = p.taskStats.total ? Math.round((p.taskStats.done / p.taskStats.total) * 100) : 0;
              return (
                <Link key={p.id} to={`/projects/${p.id}`} className="card rise group block transition hover:-translate-y-1" style={{ animationDelay: `${i * 40}ms` }}>
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <h2 className="text-lg font-extrabold leading-tight">{p.name}</h2>
                    <Badge tone={p.status === 'ACTIVE' ? 'accent' : 'soft'}>{PROJECT_STATUS_LABEL[p.status]}</Badge>
                  </div>
                  <p className="mb-5 line-clamp-2 min-h-[2.6em] text-sm text-soft">{p.description || 'No description yet.'}</p>
                  <div className="mb-1.5 flex justify-between text-xs font-bold"><span>{p.taskStats.done}/{p.taskStats.total} tasks done</span><span>{pct}%</span></div>
                  <Bar value={pct} label={`${p.name} progress`} />
                  <div className="mt-5 flex items-center justify-between">
                    <AvatarStack people={p.members} />
                    {p.dueDate && <span className="flex items-center gap-1.5 text-xs font-semibold text-soft"><CalendarDays size={14} /> {fmtDate(p.dueDate, { day: 'numeric', month: 'short' })}</span>}
                  </div>
                </Link>
              );
            })}
          </div>
          <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
        </>
      ) : (
        <div className="card"><Empty icon={FolderKanban} title={dq ? 'No matching projects' : 'No projects here yet'} action={can('project:write') && status === 'ACTIVE' && !dq ? <Button onClick={() => setParams({ new: '1' })}>Create a project</Button> : null}>
          {can('project:write') ? 'Projects group tasks, people and customers.' : 'A manager will add you to a project when work is assigned to you.'}
        </Empty></div>
      )}
      {creating && <NewProject onClose={closeNew} />}
    </>
  );
}
