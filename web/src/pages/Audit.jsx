import { useQuery } from '@tanstack/react-query';
import { Download, Lock, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, ErrorNote, PageHeader, Pagination, Skeleton, useToast } from '../components/ui.jsx';
import { download, get, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ACTION_LABEL, fmtDateTime } from '../lib/format.js';
import { toastError } from '../lib/queries.js';

export default function Audit() {
  const { entitled } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ action: '', q: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const filters = { action: f.action, q: f.q, from: f.from || undefined, to: f.to ? `${f.to}T23:59:59` : undefined };
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1); };

  const actions = useQuery({ queryKey: ['audit', 'actions'], queryFn: () => get('/audit/actions') });
  const { data, isLoading, error } = useQuery({
    queryKey: ['audit', f, page],
    queryFn: () => get(`/audit${qs({ ...filters, page, limit: 20 })}`),
    placeholderData: (p) => p,
  });
  const canExport = entitled('AUDIT_EXPORT');
  const exportCsv = async () => {
    setBusy(true);
    try { await download(`/audit/export${qs(filters)}`, 'audit-log.csv'); } catch (e) { toastError(toast)(e); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Owner & Admin" title="Audit" highlight="log." sub="An append-only record of who did what. Entries cannot be edited or deleted."
        actions={canExport
          ? <Button variant="ghost" loading={busy} onClick={exportCsv}><Download size={16} /> Export CSV</Button>
          : <Link to="/billing" className="btn btn-ghost" title="Included from the Starter plan"><Lock size={16} /> Export CSV · Starter+</Link>} />
      <div className="card mb-6 grid gap-3 md:grid-cols-4">
        <label className="text-[13px] font-bold">Action
          <select className="input mt-1.5" value={f.action} onChange={set('action')}>
            <option value="">All actions</option>
            {actions.data?.items?.map((a) => <option key={a} value={a}>{ACTION_LABEL[a] || a}</option>)}
          </select>
        </label>
        <label className="text-[13px] font-bold">Target
          <input className="input mt-1.5" placeholder="Name or email" value={f.q} onChange={set('q')} />
        </label>
        <label className="text-[13px] font-bold">From
          <input type="date" className="input mt-1.5" value={f.from} onChange={set('from')} />
        </label>
        <label className="text-[13px] font-bold">To
          <input type="date" className="input mt-1.5" value={f.to} onChange={set('to')} />
        </label>
      </div>
      <ErrorNote error={error} />
      {isLoading ? <Skeleton className="h-72" /> : data?.items.length ? (
        <>
          <div className="card overflow-x-auto !p-0">
            <table className="w-full text-left text-sm">
              <thead><tr className="text-xs uppercase tracking-wider text-soft"><th className="p-4">When</th><th className="p-4">Who</th><th className="p-4">Action</th><th className="p-4">Target</th></tr></thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
                    <td className="whitespace-nowrap p-4">{fmtDateTime(a.createdAt)}</td>
                    <td className="p-4"><span className="font-bold">{a.actor?.name || 'System'}</span>{a.actor?.type === 'apikey' && <span className="ml-2 chip chip-soft">API key</span>}</td>
                    <td className="p-4">{ACTION_LABEL[a.action] || a.action}</td>
                    <td className="p-4">{a.targetLabel || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
        </>
      ) : <div className="card"><Empty icon={ScrollText} title="No matching entries">Adjust the filters, or come back after something happens in the workspace.</Empty></div>}
    </>
  );
}
