import { useQuery } from '@tanstack/react-query';
import { Contact, CornerDownLeft, FolderKanban, Moon, Plus, Search, SquareCheckBig, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { get, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useTheme } from '../lib/theme.jsx';

// Cmd/Ctrl+K: jump anywhere, run quick actions, or search records the user is allowed to see.
export default function CommandPalette({ navigate }) {
  const { can } = useAuth();
  const { toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('fs:palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('fs:palette', onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 280);
    return () => clearTimeout(t);
  }, [q]);

  const search = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => get(`/search${qs({ q: debounced })}`),
    enabled: open && debounced.length >= 2,
    staleTime: 60_000,
  });

  const items = useMemo(() => {
    const go = (to) => () => navigate(to);
    const base = [
      { label: 'Go to Home', icon: Search, run: go('/') },
      { label: 'Go to Projects', icon: FolderKanban, run: go('/projects') },
      { label: 'Go to My tasks', icon: SquareCheckBig, run: go('/tasks') },
      can('customer:read') && { label: 'Go to Customers', icon: Contact, run: go('/customers') },
      can('members:read') && { label: 'Go to Team', icon: UserPlus, run: go('/team') },
      can('analytics:read') && { label: 'Go to Analytics', icon: Search, run: go('/analytics') },
      can('billing:read') && { label: 'Go to Billing', icon: Search, run: go('/billing') },
      can('audit:read') && { label: 'Go to Audit log', icon: Search, run: go('/audit') },
      can('project:write') && { label: 'New project', icon: Plus, run: go('/projects?new=1'), hint: 'Action' },
      can('members:invite') && { label: 'Invite a teammate', icon: UserPlus, run: go('/team?invite=1'), hint: 'Action' },
      { label: 'Toggle light / dark theme', icon: Moon, run: toggle, hint: 'Action' },
    ].filter(Boolean);
    const needle = q.trim().toLowerCase();
    const nav = needle ? base.filter((b) => b.label.toLowerCase().includes(needle)) : base;
    const found = search.data
      ? [
          ...search.data.projects.map((p) => ({ label: p.name, icon: FolderKanban, hint: 'Project', run: go(`/projects/${p.id}`) })),
          ...search.data.tasks.map((t) => ({ label: t.title, icon: SquareCheckBig, hint: 'Task', run: go(`/projects/${t.projectId}`) })),
          ...search.data.customers.map((c) => ({ label: c.name, icon: Contact, hint: c.company || 'Customer', run: go('/customers') })),
        ]
      : [];
    return [...found, ...nav];
  }, [q, search.data, can, navigate, toggle]);

  if (!open) return null;
  const choose = (item) => {
    setOpen(false);
    item?.run();
  };
  return (
    <div className="fixed inset-0 z-[85] grid place-items-start justify-items-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <div role="presentation" className="absolute inset-0" style={{ background: 'color-mix(in srgb, var(--graphite) 55%, transparent)' }} onClick={() => setOpen(false)} />
      <div className="glass-strong rise relative w-full max-w-xl overflow-hidden rounded-[28px]">
        <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
          <Search size={18} className="text-soft" />
          <input
            ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter') choose(items[active]);
            }}
            placeholder="Search projects, tasks, customers, or type a command"
            className="w-full bg-transparent text-[15px] outline-none placeholder:text-soft"
            aria-label="Search"
          />
        </div>
        <ul className="max-h-[50vh] overflow-auto p-2">
          {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-soft">{search.isFetching ? 'Searching…' : 'Nothing matches.'}</li>}
          {items.map((it, i) => (
            <li key={`${it.label}-${i}`}>
              <button
                onMouseEnter={() => setActive(i)} onClick={() => choose(it)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold"
                style={i === active ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : undefined}
              >
                <it.icon size={17} />
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint && <span className="text-xs opacity-70">{it.hint}</span>}
                {i === active && <CornerDownLeft size={14} />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
