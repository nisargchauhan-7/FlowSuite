import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, MessageSquare, Plus, Tag, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Avatar, Button, ErrorNote, Skeleton, useToast } from './ui.jsx';
import { del, get, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { checklistProgress, timeAgo } from '../lib/format.js';
import { toastError } from '../lib/queries.js';

export const itemId = (c) => c.id ?? c._id;

// ---------------------------------------------------------------- small read-only pieces for cards and tables
export function LabelChips({ labels = [], max = 3 }) {
  if (!labels.length) return null;
  return (
    <>
      {labels.slice(0, max).map((l) => <span key={l} className="chip chip-outline"><Tag size={10} aria-hidden /> {l}</span>)}
      {labels.length > max && <span className="chip chip-soft">+{labels.length - max}</span>}
    </>
  );
}

export function ChecklistBadge({ task }) {
  const { total, done } = checklistProgress(task);
  if (!total) return null;
  return <span className="chip chip-soft" title={`${done} of ${total} subtasks done`}><ListChecks size={12} aria-hidden /> {done}/{total}</span>;
}

// ---------------------------------------------------------------- labels input (type, press Enter or comma)
export function LabelInput({ value, onChange, disabled }) {
  const id = useId();
  const [text, setText] = useState('');
  const known = useQuery({ queryKey: ['tasks', 'labels'], queryFn: () => get('/tasks/labels'), enabled: !disabled, staleTime: 60_000 });
  const add = (raw) => {
    const l = raw.trim().toLowerCase().slice(0, 24);
    if (l && !value.includes(l) && value.length < 6) onChange([...value, l]);
    setText('');
  };
  const suggestions = (known.data?.items ?? []).map((x) => x.name).filter((l) => !value.includes(l));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-bold">Labels</label>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((l) => (
          <span key={l} className="chip chip-accent">
            {l}
            {!disabled && <button type="button" className="ml-1 cursor-pointer" aria-label={`Remove label ${l}`} onClick={() => onChange(value.filter((x) => x !== l))}><X size={12} /></button>}
          </span>
        ))}
        {!disabled && value.length < 6 && (
          <>
            <input id={id} className="input !w-44 !py-1.5 text-sm" placeholder="Add a label" list={`${id}-list`} value={text} maxLength={24}
              onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }}
              onBlur={() => text && add(text)} />
            <datalist id={`${id}-list`}>{suggestions.slice(0, 12).map((l) => <option key={l} value={l} />)}</datalist>
          </>
        )}
        {disabled && !value.length && <span className="text-sm text-soft">No labels</span>}
      </div>
      {!disabled && <p className="mt-1 text-xs text-soft">Up to 6. Press Enter or comma to add.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- checklist (subtasks)
// `canEdit`: add, rename and remove items (roles that can update tasks). `canTick`: tick items (Members: own tasks).
export function ChecklistEditor({ items, onChange, canEdit, canTick, onTickRemote }) {
  const id = useId();
  const [text, setText] = useState('');
  const done = items.filter((c) => c.done).length;
  const addItem = () => {
    const title = text.trim().slice(0, 120);
    if (!title || items.length >= 30) return;
    onChange([...items, { title, done: false }]);
    setText('');
  };
  const tick = (i) => {
    const it = items[i];
    if (canEdit || !itemId(it)) onChange(items.map((c, j) => (j === i ? { ...c, done: !c.done } : c)));
    else onTickRemote(it);
  };
  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center justify-between text-[13px] font-bold">
        <span>Subtasks</span>{items.length > 0 && <span className="text-soft" aria-live="polite">{done} of {items.length} done</span>}
      </legend>
      {items.length > 0 && (
        <div className="mb-2 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--line)' }} aria-hidden>
          <div className="h-full rounded-full" style={{ width: `${(done / items.length) * 100}%`, background: 'var(--accent)' }} />
        </div>
      )}
      <ul className="space-y-1.5">
        {items.map((c, i) => (
          <li key={itemId(c) ?? `new-${i}`} className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]" checked={c.done} disabled={!canTick} onChange={() => tick(i)} aria-label={`Mark "${c.title}" ${c.done ? 'not done' : 'done'}`} />
            <span className={`min-w-0 flex-1 break-words text-sm ${c.done ? 'text-soft line-through' : ''}`}>{c.title}</span>
            {canEdit && <button type="button" className="icon-btn !h-7 !w-7" aria-label={`Remove subtask "${c.title}"`} onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
          </li>
        ))}
      </ul>
      {canEdit && items.length < 30 && (
        <div className="mt-2 flex gap-2">
          <input id={id} className="input !py-1.5 text-sm" placeholder="Add a subtask" aria-label="New subtask" value={text} maxLength={120} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } }} />
          <Button type="button" variant="ghost" size="sm" onClick={addItem} disabled={!text.trim()}><Plus size={14} /> Add</Button>
        </div>
      )}
      {!items.length && !canEdit && <p className="text-sm text-soft">No subtasks.</p>}
    </fieldset>
  );
}

// ---------------------------------------------------------------- comments and history
export function ActivityPanel({ taskId }) {
  const { can, session } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const key = ['tasks', 'activity', taskId];
  const q = useQuery({ queryKey: key, queryFn: () => get(`/tasks/${taskId}/activity`) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const add = useMutation({ mutationFn: () => post(`/tasks/${taskId}/comments`, { body: text.trim() }), onSuccess: () => { setText(''); refresh(); }, onError: toastError(toast) });
  const remove = useMutation({ mutationFn: (id) => del(`/tasks/${taskId}/comments/${id}`), onSuccess: () => { toast('Comment deleted'); refresh(); }, onError: toastError(toast) });
  const commentId = useId();
  const mayComment = can('task:comment');

  return (
    <section className="mt-6 border-t pt-5" style={{ borderColor: 'var(--line)' }} aria-labelledby={`${commentId}-h`}>
      <h3 id={`${commentId}-h`} className="mb-3 flex items-center gap-2 text-sm font-extrabold"><MessageSquare size={16} aria-hidden /> Comments and history</h3>
      <ErrorNote error={q.error} />
      {q.isLoading ? <Skeleton className="h-16" /> : (
        <ol className="mb-4 max-h-64 space-y-3 overflow-y-auto pr-1">
          {q.data?.items.map((a) => a.kind === 'event' ? (
            <li key={a.id} className="flex items-baseline gap-2 text-xs text-soft"><span aria-hidden>•</span><span><strong className="font-bold">{a.author.name}</strong> {a.body} · {timeAgo(a.createdAt)}</span></li>
          ) : (
            <li key={a.id} className="flex gap-3">
              <Avatar name={a.author.name} size={28} />
              <div className="glass min-w-0 flex-1 rounded-2xl px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs"><span className="font-extrabold">{a.author.name} <span className="font-medium text-soft">· {timeAgo(a.createdAt)}</span></span>
                  {(a.author.id === session.user.id || can('task:update')) && mayComment && (
                    <button type="button" className="cursor-pointer text-soft hover:underline" onClick={() => confirm('Delete this comment?') && remove.mutate(a.id)}>Delete</button>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">{a.body}</p>
              </div>
            </li>
          ))}
          {!q.data?.items.length && <li className="text-sm text-soft">Nothing here yet. Comments and changes to this task will show up here.</li>}
        </ol>
      )}
      {mayComment && (
        <div className="space-y-2">
          <label htmlFor={`${commentId}-c`} className="sr-only">Write a comment</label>
          <textarea id={`${commentId}-c`} className="input min-h-[72px]" placeholder="Write a comment…" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) add.mutate(); }} />
          <div className="flex items-center justify-between"><span className="text-xs text-soft">Ctrl or ⌘ + Enter to post</span><Button type="button" size="sm" loading={add.isPending} disabled={!text.trim()} onClick={() => add.mutate()}>Post comment</Button></div>
        </div>
      )}
    </section>
  );
}
