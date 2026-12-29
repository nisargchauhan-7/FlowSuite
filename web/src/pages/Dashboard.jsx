import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CalendarClock, FolderKanban, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar, Badge, Bar, Empty, PageHeader, Ring, Skeleton } from '../components/ui.jsx';
import { get } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ACTION_LABEL, fmtDate, compactNum, firstName, greeting, isOverdue, STATUS_LABEL, timeAgo } from '../lib/format.js';
import { useUsage } from '../lib/queries.js';

function UsageRing({ label, m }) {
  const unlimited = m.limit == null;
  const full = !unlimited && m.used >= m.limit;
  const pct = unlimited ? null : Math.min(100, Math.round((m.used / m.limit) * 100));
  return (
    <div className="card flex items-center gap-5 !p-5">
      <Ring used={m.used} limit={m.limit} size={104}>
        <div className="text-[22px] font-extrabold leading-none tabular-nums">{compactNum(m.used)}</div>
        <div className="mt-1 text-[11px] font-semibold tabular-nums text-soft">{unlimited ? 'Unlimited' : `of ${compactNum(m.limit)}`}</div>
      </Ring>
      <div className="min-w-0">
        <div className="text-[15px] font-extrabold leading-tight">{label}</div>
        <div className="mt-1 text-sm tabular-nums text-soft">
          {unlimited ? 'No limit on your plan' : full ? 'Limit reached' : `${(m.limit - m.used).toLocaleString('en-IN')} remaining`}
        </div>
        {!unlimited && <div className="mt-2">{full ? <Badge tone="accent">At limit</Badge> : <Badge>{pct}% used</Badge>}</div>}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { session, can } = useAuth();
  const usage = useUsage();
  const mine = useQuery({ queryKey: ['tasks', 'mine'], queryFn: () => get('/tasks?mine=true&limit=50') });
  const projects = useQuery({ queryKey: ['projects', 'dash'], queryFn: () => get('/projects?limit=4') });
  const activity = useQuery({ queryKey: ['audit', 'recent'], queryFn: () => get('/audit?limit=6'), enabled: can('audit:read') });

  const open = (mine.data?.items ?? []).filter((t) => t.status !== 'DONE');
  const u = usage.data;

  return (
    <>
      <PageHeader eyebrow={`${session.role} · ${session.organization.name}`} title={`${greeting()},`} highlight={`${firstName(session.user.name)}.`}
        sub={open.length ? `You have ${open.length} open task${open.length === 1 ? '' : 's'}${open.filter(isOverdue).length ? `, ${open.filter(isOverdue).length} overdue` : ''}.` : 'Nothing is waiting on you right now.'}
        actions={can('project:write') && <Link to="/projects?new=1" className="btn btn-primary">New project</Link>} />

      {can('usage:read') && (
        <section aria-label="Plan usage" className="mb-6">
          {usage.isLoading ? <div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div> : u && (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <UsageRing label="Seats" m={u.seats} />
                <UsageRing label="Active projects" m={u.projects} />
                <UsageRing label="API requests this month" m={u.apiRequests} />
              </div>
              {u.warnings.length > 0 && (
                <div className="mt-4 space-y-2">
                  {u.warnings.map((w) => (
                    <div key={w.message} className="glass flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-3 text-sm" role="status">
                      <span className="font-bold">{w.message}</span>
                      {can('billing:manage') && <Link to="/billing" className="btn btn-primary btn-sm">Upgrade <ArrowUpRight size={14} /></Link>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <section className="card" aria-labelledby="mine-h">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="mine-h" className="text-lg font-extrabold">Assigned to me</h2>
            <Link to="/tasks" className="text-[13px] font-bold underline">View all</Link>
          </div>
          {mine.isLoading ? <Skeleton className="h-40" /> : open.length === 0 ? (
            <Empty icon={Sparkles} title="All clear">Tasks assigned to you will show up here.</Empty>
          ) : (
            <ul className="space-y-2">
              {open.slice(0, 6).map((t) => (
                <li key={t.id}>
                  <Link to={`/projects/${t.projectId}`} className="glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition hover:brightness-105">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{t.title}</span>
                      <span className="block truncate text-xs text-soft">{t.project?.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {isOverdue(t) && <Badge tone="accent" icon={CalendarClock}>Overdue</Badge>}
                      <Badge>{STATUS_LABEL[t.status]}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="card" aria-labelledby="proj-h">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="proj-h" className="text-lg font-extrabold">Projects</h2>
              <Link to="/projects" className="text-[13px] font-bold underline">All projects</Link>
            </div>
            {projects.isLoading ? <Skeleton className="h-32" /> : projects.data?.items.length ? (
              <ul className="space-y-4">
                {projects.data.items.map((p) => {
                  const pct = p.taskStats.total ? Math.round((p.taskStats.done / p.taskStats.total) * 100) : 0;
                  return (
                    <li key={p.id}>
                      <Link to={`/projects/${p.id}`} className="block">
                        <div className="mb-1.5 flex justify-between text-sm font-bold"><span className="truncate">{p.name}</span><span className="text-soft">{pct}%</span></div>
                        <Bar value={pct} label={`${p.name} progress`} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : <Empty icon={FolderKanban} title="No projects yet">{can('project:write') ? 'Create your first project to get going.' : 'You have not been added to a project yet.'}</Empty>}
          </section>

          {can('audit:read') && (
            <section className="card" aria-labelledby="act-h">
              <div className="mb-4 flex items-center justify-between">
                <h2 id="act-h" className="text-lg font-extrabold">Recent activity</h2>
                <Link to="/audit" className="text-[13px] font-bold underline">Audit log</Link>
              </div>
              {activity.isLoading ? <Skeleton className="h-32" /> : (
                <ul className="space-y-3">
                  {activity.data?.items.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 text-sm">
                      <Avatar name={a.actor?.name || 'System'} size={28} />
                      <span className="min-w-0 flex-1">
                        <span className="font-bold">{a.actor?.name}</span> <span className="text-soft">{ACTION_LABEL[a.action] || a.action}</span>{' '}
                        <span className="font-semibold">{a.targetLabel}</span>
                        <span className="block text-[11px] text-soft">{timeAgo(a.createdAt)} · {fmtDate(a.createdAt)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
