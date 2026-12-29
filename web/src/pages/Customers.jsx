import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Building2, Download, Mail, Phone, Plus, RotateCcw, Search, Upload, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge, Button, Empty, ErrorNote, Input, Modal, PageHeader, Pagination, Skeleton, Tabs, Textarea, useToast } from '../components/ui.jsx';
import { get, patch, post, qs } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { CSV_TEMPLATE, parseCsv, rowsToCustomers } from '../lib/csv.js';
import { toastError, useProjectOptions } from '../lib/queries.js';

function CustomerModal({ customer, projects, onClose }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm({
    defaultValues: { name: customer?.name ?? '', email: customer?.email ?? '', phone: customer?.phone ?? '', company: customer?.company ?? '', notes: customer?.notes ?? '', projectIds: customer?.projects?.map((p) => p.id) ?? [] },
  });
  const linked = watch('projectIds');
  const save = useMutation({
    mutationFn: (v) => (customer ? patch(`/customers/${customer.id}`, v) : post('/customers', v)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); toast(customer ? 'Customer updated' : 'Customer added'); onClose(); },
    onError: toastError(toast),
  });
  return (
    <Modal title={customer ? 'Edit customer' : 'New customer'} onClose={onClose} wide>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" error={errors.name?.message} register={register('name', { required: 'Enter a name' })} />
          <Input label="Company" register={register('company')} />
          <Input label="Email" type="email" register={register('email')} />
          <Input label="Phone" register={register('phone')} />
        </div>
        <Textarea label="Notes" register={register('notes')} />
        {projects?.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-[13px] font-bold">Linked projects</legend>
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => {
                const on = linked.includes(p.id);
                return <button type="button" key={p.id} aria-pressed={on} className={`chip cursor-pointer ${on ? 'chip-accent' : 'chip-outline'}`}
                  onClick={() => setValue('projectIds', on ? linked.filter((x) => x !== p.id) : [...linked, p.id])}>{p.name}</button>;
              })}
            </div>
          </fieldset>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{customer ? 'Save changes' : 'Add customer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

const MAX_ROWS = 250;

function ImportModal({ onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef(null);
  const [parsed, setParsed] = useState(null); // { fileName, customers, mapped, missingName }
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState(null);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    setProblem(''); setParsed(null);
    if (!file) return;
    if (file.size > 1_000_000) return setProblem('That file is larger than 1 MB. Split it into smaller files.');
    const rows = parseCsv(await file.text());
    const out = rowsToCustomers(rows);
    if (rows.length < 2) return setProblem('The file needs a header row and at least one customer row.');
    if (out.missingName) return setProblem('Could not find a "name" column. Use the template for the expected headers.');
    if (out.customers.length > MAX_ROWS) return setProblem(`This file has ${out.customers.length} rows. Import up to ${MAX_ROWS} at a time.`);
    setParsed({ fileName: file.name, ...out });
  };
  const run = useMutation({
    mutationFn: () => post('/customers/import', { rows: parsed.customers }),
    onSuccess: (r) => { setResult(r); qc.invalidateQueries({ queryKey: ['customers'] }); if (r.created) toast(`${r.created} customer${r.created === 1 ? '' : 's'} imported`); },
    onError: toastError(toast),
  });
  const template = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'flowsuite-customers-template.csv' }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal title="Import customers from CSV" onClose={onClose} wide>
      {result ? (
        <div className="space-y-4">
          <p role="status" className="text-sm"><strong>{result.created}</strong> imported, <strong>{result.skipped}</strong> skipped.</p>
          {result.errors.length > 0 && (
            <div className="glass max-h-52 overflow-y-auto rounded-2xl p-4 text-sm">
              <p className="mb-2 font-extrabold">Skipped rows</p>
              <ul className="space-y-1">{result.errors.map((e) => <li key={`${e.row}-${e.message}`}>Row {e.row}: {e.message}</li>)}</ul>
              {result.skipped > result.errors.length && <p className="mt-2 text-xs text-soft">Showing the first {result.errors.length}.</p>}
            </div>
          )}
          <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-soft">Upload a .csv file with a header row. Columns we understand: <strong>name</strong> (required), email, phone, company, notes. Customers whose email already exists are skipped.</p>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" id="csv-file" onChange={pick} />
            <label htmlFor="csv-file" className="btn btn-primary cursor-pointer"><Upload size={16} aria-hidden /> Choose CSV file</label>
            <Button type="button" variant="ghost" onClick={template}><Download size={16} /> Download template</Button>
            {parsed && <span className="text-sm font-semibold">{parsed.fileName}</span>}
          </div>
          {problem && <p className="text-sm font-bold" role="alert">{problem}</p>}
          {parsed && (
            <>
              <p className="text-sm" role="status"><strong>{parsed.customers.length}</strong> row{parsed.customers.length === 1 ? '' : 's'} found. Columns used: {Object.keys(parsed.mapped).join(', ')}.</p>
              <div className="glass overflow-x-auto rounded-2xl">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">Preview of the first five rows</caption>
                  <thead><tr className="uppercase tracking-wider text-soft">{Object.keys(parsed.mapped).map((f) => <th scope="col" key={f} className="p-3">{f}</th>)}</tr></thead>
                  <tbody>{parsed.customers.slice(0, 5).map((c, i) => <tr key={i} className="border-t" style={{ borderColor: 'var(--line)' }}>{Object.keys(parsed.mapped).map((f) => <td key={f} className="max-w-[180px] truncate p-3">{c[f] || '—'}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="button" loading={run.isPending} disabled={!parsed} onClick={() => run.mutate()}>Import {parsed ? parsed.customers.length : ''} customers</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Customers() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const projects = useProjectOptions();
  const write = can('customer:write');

  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', status, dq, page],
    queryFn: () => get(`/customers${qs({ status, q: dq, page, limit: 12 })}`),
    placeholderData: (p) => p,
  });
  const toggle = useMutation({
    mutationFn: ({ id, action }) => post(`/customers/${id}/${action}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); toast('Customer updated'); },
    onError: toastError(toast),
  });

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Your" highlight="customers." sub="The people and companies behind your projects."
        actions={write && <><Button variant="ghost" onClick={() => setImporting(true)}><Upload size={16} /> Import CSV</Button><Button onClick={() => setEditing('new')}><Plus size={16} /> New customer</Button></>} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Tabs label="Customer status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: 'ACTIVE', label: 'Active' }, { value: 'ARCHIVED', label: 'Archived' }]} />
        <div className="relative ml-auto w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-soft" />
          <input className="input !pl-10" placeholder="Search name or company" aria-label="Search customers" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorNote error={error} />
      {isLoading ? <Skeleton className="h-60" /> : data?.items.length ? (
        <>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c) => (
              <article key={c.id} className="card">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-extrabold">{c.name}</h2>
                    {c.company && <p className="flex items-center gap-1.5 text-sm text-soft"><Building2 size={14} /> {c.company}</p>}
                  </div>
                  {c.status === 'ARCHIVED' && <Badge>Archived</Badge>}
                </div>
                <div className="space-y-1 text-sm">
                  {c.email && <p className="flex items-center gap-2"><Mail size={14} /> <a className="truncate underline-offset-2 hover:underline" href={`mailto:${c.email}`}>{c.email}</a></p>}
                  {c.phone && <p className="flex items-center gap-2"><Phone size={14} /> {c.phone}</p>}
                </div>
                {c.projects?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{c.projects.map((p) => <Badge key={p.id} tone="outline">{p.name}</Badge>)}</div>}
                {write && (
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>Edit</Button>
                    <Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate({ id: c.id, action: c.status === 'ARCHIVED' ? 'restore' : 'archive' })}>
                      {c.status === 'ARCHIVED' ? <><RotateCcw size={14} /> Restore</> : <><Archive size={14} /> Archive</>}
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
          <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
        </>
      ) : <div className="card"><Empty icon={Users} title={dq ? 'No matching customers' : 'No customers yet'} action={write && !dq && status === 'ACTIVE' ? <Button onClick={() => setEditing('new')}>Add a customer</Button> : null}>Keep client details next to the projects you deliver for them.</Empty></div>}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
      {editing && <CustomerModal customer={editing === 'new' ? null : editing} projects={projects.data?.items} onClose={() => setEditing(null)} />}
    </>
  );
}
