import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BarChart3, CheckCircle2, Info, Lock, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Bar as Progress, Empty, ErrorNote, PageHeader, Skeleton } from '../components/ui.jsx';
import { get } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, PRIORITY_LABEL, STATUS_LABEL } from '../lib/format.js';

const LEVEL = { ON_TRACK: 'On track', AT_RISK: 'At risk', OFF_TRACK: 'Off track' };
const SEV_ICON = { critical: AlertTriangle, warning: AlertTriangle, info: Info };
const axis = { stroke: 'var(--ink-soft)', fontSize: 12, tickLine: false, axisLine: false };
const tip = { contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, color: 'var(--ink)' }, cursor: { fill: 'var(--line)' } };

function Locked() {
  return (
    <>
      <PageHeader eyebrow="Professional plan" title="Advanced" highlight="analytics." />
      <div className="card">
        <Empty icon={Lock} title="Advanced analytics is a Professional feature"
          action={<Link to="/billing" className="btn btn-primary">See plans</Link>}>
          Get throughput trends, workload balance, project health scores and Workspace Pulse, a plain-language readout of what needs attention this week.
        </Empty>
      </div>
    </>
  );
}

function Analytics() {
  const { data, isLoading, error } = useQuery({ queryKey: ['analytics'], queryFn: () => get('/analytics') });
  if (isLoading) return <Skeleton className="h-96" />;
  if (error) return <ErrorNote error={error} />;
  const t = data.totals;
  const kpis = [['Projects', t.projects], ['Open tasks', t.open], ['Done', t.done], ['Overdue', t.overdue], ['Completion', `${t.completionRate}%`]];
  const throughput = data.throughput.map((d) => ({ ...d, label: fmtDate(d.date, { day: 'numeric', month: 'short' }) }));
  const status = data.statusBreakdown.map((r) => ({ name: STATUS_LABEL[r.status] ?? r.status, value: r.count }));
  const priority = data.priorityBreakdown.map((r) => ({ name: PRIORITY_LABEL[r.priority] ?? r.priority, value: r.count }));

  return (
    <>
      <PageHeader eyebrow="Professional plan" title="Advanced" highlight="analytics." sub={`Generated ${new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.`} />

      <section aria-label="Totals" className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-5">
        {kpis.map(([l, v]) => <div key={l} className="card !p-5"><p className="eyebrow mb-2">{l}</p><p className="display text-3xl">{v}</p></div>)}
      </section>

      <section className="card mb-6" aria-labelledby="pulse-h">
        <h2 id="pulse-h" className="mb-4 flex items-center gap-2 text-lg font-extrabold"><Sparkles size={18} /> Workspace Pulse</h2>
        {data.insights.length ? (
          <ul className="space-y-3">
            {data.insights.map((i, n) => {
              const Icon = SEV_ICON[i.severity] ?? Info;
              return (
                <li key={n} className="glass flex items-start gap-3 rounded-2xl px-4 py-3">
                  <Icon size={18} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{i.title}</span><span className="text-sm text-soft">{i.detail}</span></span>
                  <Badge tone={i.severity === 'critical' ? 'accent' : 'soft'}>{i.severity}</Badge>
                  {i.projectId && <Link className="text-[13px] font-bold underline" to={`/projects/${i.projectId}`}>Open</Link>}
                </li>
              );
            })}
          </ul>
        ) : <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={16} /> Nothing needs attention right now.</p>}
      </section>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <section className="card" aria-labelledby="thr-h">
          <h2 id="thr-h" className="mb-1 text-lg font-extrabold">Throughput</h2>
          <p className="mb-4 text-xs text-soft">Tasks created versus completed per day</p>
          <div className="h-64" role="img" aria-label="Area chart of tasks created and completed per day">
            <ResponsiveContainer>
              <AreaChart data={throughput} margin={{ left: -20, right: 8 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={24} />
                <YAxis allowDecimals={false} {...axis} />
                <Tooltip {...tip} />
                <Area type="monotone" dataKey="created" name="Created" stroke="var(--ink-soft)" strokeDasharray="5 4" fill="none" strokeWidth={2} />
                <Area type="monotone" dataKey="completed" name="Completed" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.25} strokeWidth={3} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-soft">Solid line: completed. Dashed line: created.</p>
        </section>

        <section className="card" aria-labelledby="wl-h">
          <h2 id="wl-h" className="mb-1 text-lg font-extrabold">Workload</h2>
          <p className="mb-4 text-xs text-soft">Open tasks per person</p>
          <div className="h-64" role="img" aria-label="Bar chart of open tasks per team member">
            <ResponsiveContainer>
              <BarChart data={data.workload} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid stroke="var(--line)" horizontal={false} />
                <XAxis type="number" allowDecimals={false} {...axis} />
                <YAxis type="category" dataKey="name" width={90} {...axis} />
                <Tooltip {...tip} />
                <Bar dataKey="open" name="Open" fill="var(--accent)" radius={[0, 8, 8, 0]} />
                <Bar dataKey="overdue" name="Overdue" fill="var(--ink)" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {[['Status mix', 'All tasks', status, t.tasks], ['Priority mix', 'Open tasks only', priority, t.open]].map(([title, note, rows, total]) => (
          <section key={title} className="card" aria-label={title}>
            <h2 className="mb-1 text-lg font-extrabold">{title}</h2>
            <p className="mb-4 text-xs text-soft">{note}</p>
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.name}>
                  <div className="mb-1 flex justify-between text-sm font-bold"><span>{r.name}</span><span>{r.value}</span></div>
                  <Progress value={total ? Math.round((r.value / total) * 100) : 0} label={r.name} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="card overflow-x-auto !p-0" aria-labelledby="ph-h">
        <h2 id="ph-h" className="flex items-center gap-2 p-5 text-lg font-extrabold"><BarChart3 size={18} /> Project health</h2>
        <table className="w-full text-left text-sm">
          <thead><tr className="text-xs uppercase tracking-wider text-soft"><th className="p-4">Project</th><th className="p-4">Progress</th><th className="p-4">Overdue</th><th className="p-4">Unassigned</th><th className="p-4">Health</th></tr></thead>
          <tbody>
            {data.projectHealth.map((p) => (
              <tr key={p.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
                <td className="p-4 font-bold"><Link className="hover:underline" to={`/projects/${p.id}`}>{p.name}</Link></td>
                <td className="w-48 p-4"><Progress value={p.progress} label={`${p.name} progress`} /></td>
                <td className="p-4">{p.overdue}</td>
                <td className="p-4">{p.unassigned}</td>
                <td className="p-4"><Badge tone={p.level === 'ON_TRACK' ? 'soft' : 'accent'}>{LEVEL[p.level]} · {p.score}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

export default function AnalyticsPage() {
  const { entitled } = useAuth();
  return entitled('ADVANCED_ANALYTICS') ? <Analytics /> : <Locked />;
}
