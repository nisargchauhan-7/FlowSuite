import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';

export default function Notifications() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Notifications are not metered, so a light poll does not burn the plan's API quota.
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => get('/notifications?limit=15'), refetchInterval: 60_000 });
  const readAll = useMutation({ mutationFn: () => post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const readOne = useMutation({ mutationFn: (id) => post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });

  useEffect(() => {
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const unread = data?.unread ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button className="icon-btn relative" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open}>
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-extrabold" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="glass-strong rise absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-2rem))] rounded-[28px] p-3">
          <div className="flex items-center justify-between px-3 pb-2 pt-1">
            <h2 className="font-extrabold">Notifications</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => readAll.mutate()} disabled={!unread}>
              <CheckCheck size={14} /> Mark all read
            </button>
          </div>
          <ul className="max-h-[60vh] overflow-auto">
            {data?.items?.length ? (
              data.items.map((n) => (
                <li key={n.id}>
                  <button
                    className="flex w-full cursor-pointer gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-[var(--glass)]"
                    onClick={() => {
                      if (!n.readAt) readOne.mutate(n.id);
                      setOpen(false);
                      if (n.link) navigate(n.link);
                    }}
                  >
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: n.readAt ? 'transparent' : 'var(--accent)', border: n.readAt ? '1px solid var(--line)' : 'none' }} aria-label={n.readAt ? 'Read' : 'Unread'} />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">{n.title}</span>
                      {n.body && <span className="block text-[13px] text-soft">{n.body}</span>}
                      <span className="text-[11px] text-soft">{timeAgo(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))
            ) : (
              <li className="px-3 py-8 text-center text-sm text-soft">You are all caught up.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
