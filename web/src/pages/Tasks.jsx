import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, CalendarClock, CheckSquare, Plus, Search, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CalendarView from '../components/CalendarView.jsx';
import TaskModal from '../components/TaskModal.jsx';
import { ChecklistBadge, LabelChips } from '../components/TaskExtras.jsx';
import { Badge, Button, Empty, ErrorNote, PageHeader, Pagination, Skeleton, Tabs, useToast } from '../components/ui.jsx';
import { del, get, post, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, isOverdue, PRIORITY_LABEL, STATUS_LABEL } from '../lib/format.js';
import { toastError, useProjectOptions } from '../lib/queries.js';

function SavedFilters({ current, onApply }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const list = useQuery({ queryKey: ['saved-filters'], queryFn: () => get('/saved-filters') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['saved-filters'] });
  const save = useMutation({ mutationFn: () => post('/saved-filters', { name: name.trim(), query: current }), onSuccess: () => { toast('Filter saved'); setNaming(false); setName(''); refresh(); }, onError: toastError(toast) });
  const remove = useMutation({ mutationFn: (id) => del(`/saved-filters/${id}`), onSuccess: () => { toast('Filter deleted'); refresh(); }, onError: toastError(toast) });
  const dirty = current.q || current.status || current.label || (current.scope && current.scope !== 'all');
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Saved filters">
      {list.data?.items.map((f) => (
        <span key={f.id} className="chip chip-outline !gap-0 !pr-1">
          <button className="cursor-pointer pr-1.5" onClick={() => onApply(f.query)}><Bookmark size={12} className="mr-1 inline" aria-hidden />{f.name}</button>
          <button className="icon-btn !h-6 !w-6" aria-label={`Delete saved filter ${f.name}`} onClick={() => remove.mutate(f.id)}><X size={12} /></button>
        </span>
      ))}
      {naming ? (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(); }}>
          <input className="input !w-44 !py-1.5 text-sm" aria-label="Name for this filter" placeholder="Filter name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} ref={(el) => el?.focus()} />
          <Button type="submit" size="sm" loading={save.isPending} disabled={!name.trim()}>Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>Cancel</Button>
        </form>
      ) : (
        <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setNaming(true)} title={dirty ? 'Save the current filters' : 'Pick a filter first'}><Bookmark size={14} /> Save this filter</Button>
      )}
    </div>
  );
}

export default function Tasks() {
  const { can } = useAuth();
  const [view, setView] = useState('list');
  const [scope, setScope] = useState('all');
  const [status, setStatus] = useState('');
  const [label, setLabel] = useState('');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [page, setPage] = useState(1);
  const [range, setRange] = useState(null);
  const [editing, setEditing] = useState(null);
  const projects = useProjectOptions();
  const labels = useQuery({ queryKey: ['tasks', 'labels'], queryFn: () => get('/tasks/labels'), staleTime: 60_000 });

  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const filters = { q: dq, status, mine: scope === 'mine' ? 'true' : undefined, overdue: scope === 'overdue' ? 'true' : undefined, label: label || undefined };
  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', 'list', scope, status, dq, label, page],
    queryFn: () => get(`/tasks${qs({ page, limit: 15, ...filters })}`),
    placeholderData: (p) => p,
    enabled: view === 'list',
  });
  const cal = useQuery({
    queryKey: ['tasks', 'calendar', scope, status, dq, label, range?.from, range?.to],
    queryFn: () => get(`/tasks${qs({ limit: 100, ...filters, dueFrom: range.from, dueTo: range.to })}`),
    placeholderData: (p) => p,
    enabled: view === 'calendar' && Boolean(range),
  });
  const onRange = useCallback((from, to) => setRange((r) => (r?.from === from && r?.to === to ? r : { from, to })), []);
  const apply = (f) => { setScope(f.scope || 'all'); setStatus(f.status || ''); setLabel(f.label || ''); setQ(f.q || ''); setDq(f.q || ''); setPage(1); };

  return (
    <>
      <PageHeader eyebrow="Workspace" title="All" highlight="tasks."
        sub={can('task:update') ? 'Every task across your projects.' : 'The tasks assigned to you.'}
        actions={can('task:create') && projects.data?.items.length > 0 && <Button onClick={() => setEditing('new')}><Plus size={16} /> New task</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs label="Scope" value={scope} onChange={(v) => { setScope(v); setPage(1); }}
          tabs={[{ value: 'all', label: 'All' }, { value: 'mine', label: 'Mine' }, { value: 'overdue', label: 'Overdue' }]} />
        <select className="input !w-auto" aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Any status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input !w-auto" aria-label="Filter by label" value={label} onChange={(e) => { setLabel(e.target.value); setPage(1); }}>
          <option value="">Any label</option>
          {labels.data?.items.map((l) => <option key={l.name} value={l.name}>{l.name} ({l.count})</option>)}
        </select>
        <Tabs label="View" value={view} onChange={setView} tabs={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]} />
        <div className="relative ml-auto w-full sm:w-64">
          <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-soft" />
          <input className="input !pl-10" placeholder="Search titles" aria-label="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <SavedFilters current={{ q: dq, status, scope, label }} onApply={apply} />

      {view === 'calendar' ? (
        <>
          <ErrorNote error={cal.error} />
          <CalendarView tasks={cal.data?.items ?? []} onOpen={setEditing} onRange={onRange} />
          {cal.data && cal.data.total > cal.data.items.length && <p className="mt-3 text-xs text-soft">Showing the first {cal.data.items.length} of {cal.data.total} tasks due this month. Narrow the filters to see the rest.</p>}
        </>
      ) : (
        <>
          <ErrorNote error={error} />
          {isLoading ? <Skeleton className="h-72" /> : data?.items.length ? (
            <>
              <div className="card overflow-x-auto !p-0">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Tasks matching the current filters</caption>
                  <thead><tr className="text-xs uppercase tracking-wider text-soft"><th scope="col" className="p-4">Task</th><th scope="col" className="p-4">Project</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">Priority</th><th scope="col" className="p-4">Assignee</th><th scope="col" className="p-4">Due</th></tr></thead>
                  <tbody>
                    {data.items.map((t) => (
                      <tr key={t.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
                        <td className="p-4 font-bold"><button className="cursor-pointer text-left hover:underline" onClick={() => setEditing(t)}>{t.title}</button>
                          {(t.labels?.length > 0 || t.checklist?.length > 0) && <span className="mt-1.5 flex flex-wrap gap-1.5 font-normal"><LabelChips labels={t.labels} /><ChecklistBadge task={t} /></span>}</td>
                        <td className="p-4">{t.project ? <Link className="underline-offset-2 hover:underline" to={`/projects/${t.project.id}`}>{t.project.name}</Link> : '—'}</td>
                        <td className="p-4">{STATUS_LABEL[t.status]}</td>
                        <td className="p-4">{PRIORITY_LABEL[t.priority]}</td>
                        <td className="p-4">{t.assignee?.name ?? '—'}</td>
                        <td className="p-4">{isOverdue(t) ? <Badge tone="accent" icon={CalendarClock}>{fmtDate(t.dueDate)}</Badge> : fmtDate(t.dueDate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
            </>
          ) : <div className="card"><Empty icon={CheckSquare} title="No tasks match">Try another filter, or create a task from a project.</Empty></div>}
        </>
      )}
      {editing && <TaskModal task={editing === 'new' ? null : editing} projects={projects.data?.items} onClose={() => setEditing(null)} />}
    </>
  );
}
