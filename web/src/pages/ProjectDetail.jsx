import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, CalendarClock, List, Plus, RotateCcw, SquareKanban } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import CalendarView from '../components/CalendarView.jsx';
import TaskModal from '../components/TaskModal.jsx';
import { ChecklistBadge, LabelChips } from '../components/TaskExtras.jsx';
import { Avatar, AvatarStack, Badge, Bar, Button, Empty, ErrorNote, PageHeader, Select, Skeleton, Tabs, useToast } from '../components/ui.jsx';
import { get, patch, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, isOverdue, PRIORITY_LABEL, PROJECT_STATUS_LABEL, STATUS_LABEL } from '../lib/format.js';
import { toastError, useMembers } from '../lib/queries.js';

const COLUMNS = ['TODO', 'IN_PROGRESS', 'DONE'];

function TaskCard({ task, onOpen, draggable }) {
  return (
    <button
      draggable={draggable}
      onDragStart={(e) => e.dataTransfer.setData('text/task', task.id)}
      onClick={() => onOpen(task)}
      className="glass w-full cursor-pointer rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
    >
      <span className="block text-sm font-bold">{task.title}</span>
      <span className="mt-3 flex flex-wrap items-center gap-2">
        <Badge tone={task.priority === 'HIGH' ? 'accent' : 'soft'}>{PRIORITY_LABEL[task.priority]}</Badge>
        {isOverdue(task) && <Badge tone="accent" icon={CalendarClock}>Overdue</Badge>}
        {task.dueDate && !isOverdue(task) && <span className="text-xs font-semibold text-soft">{fmtDate(task.dueDate, { day: 'numeric', month: 'short' })}</span>}
        <ChecklistBadge task={task} />
        {task.assignee && <span className="ml-auto"><Avatar name={task.assignee.name} size={24} /></span>}
      </span>
      {task.labels?.length > 0 && <span className="mt-2 flex flex-wrap gap-1.5"><LabelChips labels={task.labels} /></span>}
    </button>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const members = useMembers();
  const [view, setView] = useState('board');
  const [editing, setEditing] = useState(null); // task | 'new'
  const [over, setOver] = useState(null);

  const project = useQuery({ queryKey: ['projects', id], queryFn: () => get(`/projects/${id}`) });
  const tasks = useQuery({ queryKey: ['tasks', 'project', id], queryFn: () => get(`/tasks?projectId=${id}&limit=100`) });
  const p = project.data;
  const canMove = can('task:status');
  const writable = can('project:write') && p?.status !== 'ARCHIVED';

  const refresh = () => { qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['projects'] }); qc.invalidateQueries({ queryKey: ['usage'] }); };
  const move = useMutation({
    mutationFn: ({ taskId, status }) => patch(`/tasks/${taskId}`, { status }),
    onSuccess: refresh,
    onError: toastError(toast),
  });
  const lifecycle = useMutation({
    mutationFn: (action) => post(`/projects/${id}/${action}`),
    onSuccess: () => { toast('Project updated'); refresh(); },
    onError: toastError(toast),
  });
  const setStatus = useMutation({
    mutationFn: (status) => patch(`/projects/${id}`, { status }),
    onSuccess: refresh,
    onError: toastError(toast),
  });
  const setMembers = useMutation({
    mutationFn: (memberIds) => patch(`/projects/${id}`, { memberIds }),
    onSuccess: refresh,
    onError: toastError(toast),
  });

  if (project.isLoading) return <Skeleton className="h-96" />;
  if (project.error) return <><Link to="/projects" className="btn btn-ghost btn-sm mb-4"><ArrowLeft size={14} /> Projects</Link><ErrorNote error={project.error} /></>;

  const items = tasks.data?.items ?? [];
  const pct = p.taskStats.total ? Math.round((p.taskStats.done / p.taskStats.total) * 100) : 0;
  const drop = (status) => (e) => {
    e.preventDefault();
    setOver(null);
    const taskId = e.dataTransfer.getData('text/task');
    const t = items.find((x) => x.id === taskId);
    if (t && t.status !== status) move.mutate({ taskId, status });
  };
  const memberIds = p.members.map((m) => m.id);

  return (
    <>
      <Link to="/projects" className="btn btn-ghost btn-sm mb-4"><ArrowLeft size={14} /> Projects</Link>
      <PageHeader eyebrow={PROJECT_STATUS_LABEL[p.status]} title={p.name} sub={p.description || undefined}
        actions={<>
          {writable && <Button onClick={() => setEditing('new')}><Plus size={16} /> New task</Button>}
          {can('project:write') && (p.status === 'ARCHIVED'
            ? <Button variant="ghost" loading={lifecycle.isPending} onClick={() => lifecycle.mutate('restore')}><RotateCcw size={16} /> Restore</Button>
            : <Button variant="ghost" loading={lifecycle.isPending} onClick={() => lifecycle.mutate('archive')}><Archive size={16} /> Archive</Button>)}
        </>} />

      <div className="card mb-6 grid gap-5 md:grid-cols-[1fr_auto_auto] md:items-center">
        <div>
          <div className="mb-1.5 flex justify-between text-xs font-bold"><span>{p.taskStats.done} of {p.taskStats.total} tasks done</span><span>{pct}%</span></div>
          <Bar value={pct} label="Project progress" />
        </div>
        <div className="flex items-center gap-3 text-sm font-semibold text-soft">
          <AvatarStack people={p.members} />
          {p.dueDate && <span>Due {fmtDate(p.dueDate)}</span>}
        </div>
        {writable && (
          <div className="w-44">
            <Select label="Status" value={p.status} onChange={(e) => setStatus.mutate(e.target.value)}>
              {['ACTIVE', 'ON_HOLD', 'COMPLETED'].map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABEL[s]}</option>)}
            </Select>
          </div>
        )}
      </div>

      {writable && members.data && (
        <details className="card mb-6">
          <summary className="cursor-pointer text-sm font-extrabold">Project members ({p.members.length})</summary>
          <p className="mb-3 mt-2 text-xs text-soft">Members only see projects they belong to. Assigning a task adds the assignee automatically.</p>
          <div className="flex flex-wrap gap-2">
            {members.data.members.map((m) => {
              const on = memberIds.includes(m.userId);
              return (
                <button key={m.userId} aria-pressed={on} className={`chip cursor-pointer ${on ? 'chip-accent' : 'chip-outline'}`}
                  onClick={() => setMembers.mutate(on ? memberIds.filter((x) => x !== m.userId) : [...memberIds, m.userId])}>
                  {m.name}
                </button>
              );
            })}
          </div>
        </details>
      )}

      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-lg font-extrabold">Tasks</h2>
        <Tabs label="View" value={view} onChange={setView} tabs={[{ value: 'board', label: 'Board' }, { value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]} />
      </div>
      <ErrorNote error={tasks.error} />

      {view === 'calendar' ? (
        <CalendarView tasks={items} onOpen={setEditing} />
      ) : view === 'board' ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {COLUMNS.map((s) => {
            const col = items.filter((t) => t.status === s);
            return (
              <section key={s} aria-label={STATUS_LABEL[s]} className={`kanban-col card !p-4 min-h-[220px] ${over === s ? 'drag-over' : ''}`}
                onDragOver={(e) => { if (canMove) { e.preventDefault(); setOver(s); } }} onDragLeave={() => setOver(null)} onDrop={drop(s)}>
                <h3 className="mb-3 flex items-center justify-between text-sm font-extrabold"><span>{STATUS_LABEL[s]}</span><span className="chip chip-soft">{col.length}</span></h3>
                <div className="space-y-3">
                  {col.map((t) => <TaskCard key={t.id} task={t} draggable={canMove} onOpen={setEditing} />)}
                  {!col.length && <p className="py-6 text-center text-xs text-soft">{canMove ? 'Drop tasks here' : 'Nothing here'}</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : items.length ? (
        <div className="card overflow-x-auto !p-0">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs uppercase tracking-wider text-soft"><th className="p-4">Task</th><th className="p-4">Status</th><th className="p-4">Priority</th><th className="p-4">Assignee</th><th className="p-4">Due</th></tr></thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id} className="cursor-pointer border-t hover:brightness-105" style={{ borderColor: 'var(--line)' }} onClick={() => setEditing(t)}>
                  <td className="p-4 font-bold"><button className="text-left underline-offset-2 hover:underline">{t.title}</button>{(t.labels?.length > 0 || t.checklist?.length > 0) && <span className="mt-1.5 flex flex-wrap gap-1.5 font-normal"><LabelChips labels={t.labels} /><ChecklistBadge task={t} /></span>}</td>
                  <td className="p-4">{STATUS_LABEL[t.status]}</td>
                  <td className="p-4">{PRIORITY_LABEL[t.priority]}</td>
                  <td className="p-4">{t.assignee?.name ?? '—'}</td>
                  <td className="p-4">{isOverdue(t) ? <Badge tone="accent" icon={CalendarClock}>{fmtDate(t.dueDate)}</Badge> : fmtDate(t.dueDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!tasks.isLoading && !items.length && view !== 'calendar' && (
        <div className="card"><Empty icon={view === 'board' ? SquareKanban : List} title="No tasks yet" action={writable ? <Button onClick={() => setEditing('new')}>Add the first task</Button> : null}>
          {can('task:create') ? 'Break the work into tasks and assign them.' : 'No tasks are assigned to you in this project.'}
        </Empty></div>
      )}

      {editing && <TaskModal task={editing === 'new' ? null : editing} projectId={id} onClose={() => setEditing(null)} />}
    </>
  );
}
