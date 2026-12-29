import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ActivityPanel, ChecklistEditor, LabelInput, itemId } from './TaskExtras.jsx';
import { Button, Input, Modal, Select, Textarea, useToast } from './ui.jsx';
import { del, patch, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PRIORITY_LABEL, STATUS_LABEL, toInputDate } from '../lib/format.js';
import { toastError, useMembers } from '../lib/queries.js';

// Create or edit a task. Members can only change status on their own tasks, so everything else is disabled.
export default function TaskModal({ task, projectId, projects, onClose }) {
  const { can, session } = useAuth();
  const role = session.role;
  const toast = useToast();
  const qc = useQueryClient();
  const members = useMembers();
  const editing = Boolean(task);
  const full = editing ? can('task:update') : can('task:create');
  const [labels, setLabels] = useState(task?.labels ?? []);
  const [checklist, setChecklist] = useState(task?.checklist ?? []);
  const { register, handleSubmit, formState: { errors } } = useForm({
    defaultValues: {
      projectId: task?.projectId ?? projectId ?? projects?.[0]?.id ?? '',
      title: task?.title ?? '',
      description: task?.description ?? '',
      status: task?.status ?? 'TODO',
      priority: task?.priority ?? 'MEDIUM',
      assigneeId: task?.assigneeId ?? '',
      dueDate: toInputDate(task?.dueDate),
    },
  });

  const done = () => { qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['projects'] }); onClose(); };
  const save = useMutation({
    mutationFn: (v) => {
      const body = full
        ? { title: v.title, description: v.description, status: v.status, priority: v.priority, assigneeId: v.assigneeId || null, dueDate: v.dueDate || null, labels, checklist: checklist.map((c) => ({ title: c.title, done: Boolean(c.done) })) }
        : { status: v.status };
      return editing ? patch(`/tasks/${task.id}`, body) : post('/tasks', { ...body, projectId: v.projectId });
    },
    onSuccess: () => { toast(editing ? 'Task updated' : 'Task created'); done(); },
    onError: toastError(toast),
  });
  // Members can tick subtasks on their own tasks without being able to edit the rest of the task.
  const tick = useMutation({
    mutationFn: (item) => post(`/tasks/${task.id}/checklist/${itemId(item)}/toggle`),
    onSuccess: (t) => { setChecklist(t.checklist); qc.invalidateQueries({ queryKey: ['tasks'] }); },
    onError: toastError(toast),
  });
  const remove = useMutation({
    mutationFn: () => del(`/tasks/${task.id}`),
    onSuccess: () => { toast('Task deleted'); done(); },
    onError: toastError(toast),
  });

  return (
    <Modal title={editing ? 'Edit task' : 'New task'} onClose={onClose} wide>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
        {!full && (
          <div className="glass flex items-start gap-3 rounded-2xl px-4 py-3 text-sm" role="note">
            <Lock size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span>This task is assigned to you. With the <strong>{role}</strong> role you can change its <strong>status</strong>. The other fields are read-only.</span>
          </div>
        )}
        {!editing && !projectId && (
          <Select label="Project" register={register('projectId', { required: true })}>
            {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
        <Input label="Title" disabled={!full} error={errors.title?.message} register={register('title', { required: 'Give the task a title' })} />
        <Textarea label="Description" disabled={!full} register={register('description')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Status" register={register('status')}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select label="Priority" disabled={!full} register={register('priority')}>
            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select label="Assignee" disabled={!full} register={register('assigneeId')}>
            <option value="">Unassigned</option>
            {members.data?.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            {!members.data && task?.assignee && <option value={task.assignee.id}>{task.assignee.name}</option>}
          </Select>
          <Input label="Due date" type="date" disabled={!full} register={register('dueDate')} />
        </div>
        <LabelInput value={labels} onChange={setLabels} disabled={!full} />
        <ChecklistEditor items={checklist} onChange={setChecklist} canEdit={full} canTick={full || editing} onTickRemote={(i) => tick.mutate(i)} />
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <div>{editing && can('task:delete') && <Button type="button" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate()}>Delete task</Button>}</div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>{!editing ? 'Create task' : full ? 'Save changes' : 'Update status'}</Button>
          </div>
        </div>
      </form>
      {editing && <ActivityPanel taskId={task.id} />}
    </Modal>
  );
}
