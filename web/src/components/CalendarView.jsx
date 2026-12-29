import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PRIORITY_LABEL, STATUS_LABEL } from '../lib/format.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
// Due dates are stored as calendar days at UTC midnight, so group by the UTC date (same as the date input).
const keyOf = (d) => new Date(d).toISOString().slice(0, 10);
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

// Month grid of tasks by due date. Pass `onRange(from, to)` to load only the visible month.
export default function CalendarView({ tasks, onOpen, onRange }) {
  const today = new Date();
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const from = ymd(cursor.y, cursor.m, 1);
  const to = ymd(cursor.y, cursor.m, daysInMonth);

  useEffect(() => { onRange?.(from, to); }, [from, to, onRange]);

  const byDay = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const k = keyOf(t.dueDate);
      if (k < from || k > to) continue;
      map.set(k, [...(map.get(k) ?? []), t]);
    }
    return map;
  }, [tasks, from, to]);

  const move = (delta) => setCursor((c) => { const d = new Date(Date.UTC(c.y, c.m + delta, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const todayKey = ymd(today.getFullYear(), today.getMonth(), today.getDate());
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const total = [...byDay.values()].reduce((n, a) => n + a.length, 0);
  const label = (t) => `${t.title}, ${STATUS_LABEL[t.status]}, ${PRIORITY_LABEL[t.priority]} priority`;

  return (
    <section className="card !p-4 sm:!p-5" aria-label="Task calendar">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-lg font-extrabold" aria-live="polite">{monthLabel} <span className="text-sm font-semibold text-soft">· {total} due</span></h3>
        <div className="flex gap-1.5">
          <button className="icon-btn" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft size={18} /></button>
          <button className="btn btn-ghost btn-sm" onClick={() => setCursor({ y: today.getFullYear(), m: today.getMonth() })}>Today</button>
          <button className="icon-btn" onClick={() => move(1)} aria-label="Next month"><ChevronRight size={18} /></button>
        </div>
      </div>

      {/* wide screens: month grid */}
      <div className="hidden sm:block">
        <div className="mb-1 grid grid-cols-7 gap-1.5 text-center text-[11px] font-extrabold uppercase tracking-wider text-soft" aria-hidden>{DAYS.map((d) => <div key={d}>{d}</div>)}</div>
        <ol className="grid grid-cols-7 gap-1.5">
          {cells.map((d, i) => {
            if (!d) return <li key={`b${i}`} aria-hidden />;
            const k = ymd(cursor.y, cursor.m, d);
            const list = byDay.get(k) ?? [];
            return (
              <li key={k} className="min-h-[92px] rounded-2xl p-1.5" style={{ background: 'var(--glass)', border: k === todayKey ? '2px solid var(--accent)' : '1px solid var(--line)' }} aria-label={`${d} ${monthLabel}${list.length ? `, ${list.length} due` : ''}`}>
                <div className="mb-1 text-xs font-extrabold">{d}</div>
                <ul className="space-y-1">
                  {list.slice(0, 3).map((t) => (
                    <li key={t.id}>
                      <button className={`w-full cursor-pointer truncate rounded-lg px-1.5 py-0.5 text-left text-[11px] font-bold ${t.status === 'DONE' ? 'line-through opacity-60' : ''}`}
                        style={{ background: t.priority === 'HIGH' ? 'var(--accent)' : 'var(--glass-strong)', color: t.priority === 'HIGH' ? 'var(--accent-ink)' : 'var(--ink)' }}
                        onClick={() => onOpen(t)} aria-label={label(t)} title={t.title}>{t.title}</button>
                    </li>
                  ))}
                  {list.length > 3 && <li className="px-1 text-[11px] font-bold text-soft">+{list.length - 3} more</li>}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>

      {/* narrow screens: agenda list, a grid of seven tiny columns is unreadable on a phone */}
      <ul className="space-y-2 sm:hidden">
        {[...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, list]) => (
          <li key={k} className="glass rounded-2xl p-3">
            <div className="mb-1.5 text-xs font-extrabold">{new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(k))}{k === todayKey && ' · Today'}</div>
            <ul className="space-y-1">{list.map((t) => <li key={t.id}><button className="w-full cursor-pointer text-left text-sm font-bold" onClick={() => onOpen(t)} aria-label={label(t)}>{t.title}</button></li>)}</ul>
          </li>
        ))}
      </ul>
      {total === 0 && <p className="py-6 text-center text-sm text-soft">No tasks are due this month.</p>}
    </section>
  );
}
