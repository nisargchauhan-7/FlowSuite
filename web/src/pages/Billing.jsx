import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, ErrorNote, Modal, PageHeader, Pagination, Skeleton, useToast } from '../components/ui.jsx';
import { get, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, inr, limitText, SUB_STATUS_LABEL } from '../lib/format.js';
import { toastError } from '../lib/queries.js';

const ENT_LABEL = { ADVANCED_ANALYTICS: 'Advanced analytics', API_ACCESS: 'API keys', AUDIT_EXPORT: 'Audit log export' };
const ORDER = { free: 0, starter: 1, professional: 2 };

// Shows what switching plans mid-cycle costs (or credits) before anything is charged.
function PlanChangeModal({ plan, onConfirm, onCancel, loading }) {
  const q = useQuery({ queryKey: ['billing', 'proration', plan.key], queryFn: () => get(`/billing/proration?planKey=${plan.key}`), staleTime: 0, gcTime: 0 });
  const d = q.data;
  return (
    <Modal title={`Switch to ${plan.name}?`} onClose={onCancel}>
      {q.isLoading && <Skeleton className="h-24" />}
      <ErrorNote error={q.error} />
      {d && (
        <div className="space-y-3 text-sm">
          <dl className="glass space-y-2 rounded-2xl p-4">
            <div className="flex justify-between"><dt className="text-soft">Days left in this period</dt><dd className="font-bold">{d.daysRemaining}</dd></div>
            <div className="flex justify-between"><dt className="text-soft">Credit for unused time on {inr(d.currentPrice)} plan</dt><dd className="font-bold">−{inr(d.credit)}</dd></div>
            <div className="flex justify-between"><dt className="text-soft">Charge for the rest of the period on {inr(d.newPrice)} plan</dt><dd className="font-bold">{inr(d.charge)}</dd></div>
            <div className="flex justify-between border-t pt-2" style={{ borderColor: 'var(--line)' }}><dt className="font-extrabold">{d.net >= 0 ? 'Due today' : 'Credit to your account'}</dt><dd className="font-extrabold">{inr(Math.abs(d.net))}</dd></div>
          </dl>
          <p className="text-xs text-soft">{d.estimate ? 'Stripe calculates the final amount; this is an estimate. ' : ''}Your next full renewal of {inr(d.newPrice)} is on the usual date.</p>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>Not now</Button>
        <Button loading={loading} disabled={!d} onClick={onConfirm}>Confirm switch</Button>
      </div>
    </Modal>
  );
}

export default function Billing() {
  const { session, reload } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [switching, setSwitching] = useState(null); // plan being previewed before an in-place change
  const bill = useQuery({ queryKey: ['billing'], queryFn: () => get('/billing') });
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => get('/billing/plans') });
  const invoices = useQuery({ queryKey: ['invoices', page], queryFn: () => get(`/billing/invoices?page=${page}&limit=8`), placeholderData: (p) => p });

  const refresh = async () => { await reload(); qc.invalidateQueries(); };
  useEffect(() => {
    const c = params.get('checkout');
    if (!c) return;
    if (c === 'success') { toast('Payment received. Your plan is being updated.'); refresh(); }
    if (c === 'cancelled') toast({ tone: 'error', title: 'Checkout cancelled' });
    params.delete('checkout');
    setParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = (fn, msg) => ({
    mutationFn: fn,
    onSuccess: async (r) => {
      if (r?.provider === 'sandbox') { nav(`/sandbox-checkout/${r.sessionId}`); return; }
      if (r?.url) { window.location.href = r.url; return; }
      if (msg) toast(msg);
      await refresh();
    },
    onError: toastError(toast),
  });
  const checkout = useMutation(run((planKey) => post('/billing/checkout', { planKey })));
  const change = useMutation(run((planKey) => post('/billing/change-plan', { planKey }), 'Plan changed'));
  const cancel = useMutation(run(() => post('/billing/cancel'), 'Cancellation scheduled'));
  const resume = useMutation(run(() => post('/billing/resume'), 'Cancellation undone'));
  const portal = useMutation({ mutationFn: () => post('/billing/portal'), onSuccess: (r) => { window.location.href = r.url; }, onError: toastError(toast) });
  const retry = useMutation(run(() => post('/billing/retry-payment'), 'Payment recovered'));

  if (bill.isLoading || plans.isLoading) return <Skeleton className="h-96" />;
  if (bill.error) return <ErrorNote error={bill.error} />;
  const { subscription: sub, effective } = bill.data;
  const current = bill.data.plan.key;
  const paid = current !== 'free' && sub?.status !== 'EXPIRED';

  const choose = (p) => {
    if (p.key === current) return;
    if (p.key === 'free') return confirm('Downgrade to Free at the end of the paid period?') && cancel.mutate();
    if (paid && !sub.cancelAtPeriodEnd) return setSwitching(p);
    return checkout.mutate(p.key);
  };

  return (
    <>
      <PageHeader eyebrow="Owner only" title="Plan &" highlight="billing."
        sub={bill.data.mode === 'stripe' ? 'Payments run through Stripe in test mode.' : 'Payments run through the built-in sandbox using Stripe test cards.'} />

      <section className="card mb-6 flex flex-wrap items-center justify-between gap-4" aria-label="Current subscription">
        <div>
          <p className="eyebrow mb-2">Current plan</p>
          <h2 className="text-2xl font-extrabold">{bill.data.plan.name} <Badge tone={effective.status === 'PAST_DUE' ? 'accent' : 'soft'}>{SUB_STATUS_LABEL[effective.status] ?? effective.status}</Badge></h2>
          <p className="mt-1 text-sm text-soft">
            {sub?.currentPeriodEnd
              ? sub.cancelAtPeriodEnd ? `Access continues until ${fmtDate(sub.currentPeriodEnd)}, then moves to Free.` : `Renews on ${fmtDate(sub.currentPeriodEnd)}.`
              : 'No payment method needed on the Free plan.'}
          </p>
          {effective.status === 'PAST_DUE' && <p className="mt-2 text-sm font-bold" role="alert">Payment failed{sub.lastPaymentError ? `: ${sub.lastPaymentError}` : ''}. Features stay on until {fmtDate(sub.graceEndsAt)}.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {effective.status === 'PAST_DUE' && <Button loading={retry.isPending} onClick={() => retry.mutate()}>Retry payment</Button>}
          {sub?.cancelAtPeriodEnd && <Button loading={resume.isPending} onClick={() => resume.mutate()}>Keep my plan</Button>}
          {bill.data.subscription?.portalAvailable && <Button variant="ghost" loading={portal.isPending} onClick={() => portal.mutate()}><CreditCard size={16} /> Manage payment method</Button>}
          {paid && !sub.cancelAtPeriodEnd && <Button variant="ghost" loading={cancel.isPending} onClick={() => confirm('Cancel at the end of the current period?') && cancel.mutate()}>Cancel plan</Button>}
        </div>
      </section>

      <div className="mb-8 grid gap-5 lg:grid-cols-3">
        {plans.data.items.map((p) => {
          const isCurrent = p.key === current;
          const dir = ORDER[p.key] > ORDER[current] ? 'Upgrade' : 'Switch';
          return (
            <article key={p.key} className={`card flex flex-col ${isCurrent ? 'ring-2 ring-[var(--accent)]' : ''}`} aria-label={`${p.name} plan`}>
              <div className="mb-1 flex items-center justify-between"><h3 className="text-xl font-extrabold">{p.name}</h3>{isCurrent && <Badge tone="accent" icon={Check}>Current</Badge>}</div>
              <p className="text-sm text-soft">{p.tagline}</p>
              <p className="my-5"><span className="display text-4xl">{inr(p.priceMonthly)}</span><span className="text-sm text-soft"> / month</span></p>
              <ul className="mb-6 flex-1 space-y-2 text-sm">
                <li className="flex gap-2"><Check size={16} /> {limitText(p.limits.seats)} seats</li>
                <li className="flex gap-2"><Check size={16} /> {limitText(p.limits.projects)} active projects</li>
                <li className="flex gap-2"><Check size={16} /> {limitText(p.limits.apiRequests)} API requests / month</li>
                {Object.entries(ENT_LABEL).map(([k, label]) => {
                  const has = p.entitlements.includes(k);
                  return <li key={k} className={`flex gap-2 ${has ? '' : 'text-soft'}`}>{has ? <Check size={16} /> : <Lock size={16} />} {label}{has ? '' : ' (not included)'}</li>;
                })}
              </ul>
              <Button variant={isCurrent ? 'ghost' : 'primary'} disabled={isCurrent} loading={(checkout.isPending && checkout.variables === p.key) || (change.isPending && change.variables === p.key)} onClick={() => choose(p)}>
                {isCurrent ? 'Your plan' : p.key === 'free' ? 'Downgrade to Free' : `${dir} to ${p.name}`}
              </Button>
            </article>
          );
        })}
      </div>

      <section className="card overflow-x-auto !p-0" aria-labelledby="inv-h">
        <h2 id="inv-h" className="p-5 text-lg font-extrabold">Invoices</h2>
        {invoices.data?.items.length ? (
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs uppercase tracking-wider text-soft"><th className="p-4">Date</th><th className="p-4">Invoice</th><th className="p-4">Plan</th><th className="p-4">Amount</th><th className="p-4">Status</th></tr></thead>
            <tbody>
              {invoices.data.items.map((i) => (
                <tr key={i.id} className="border-t" style={{ borderColor: 'var(--line)' }}>
                  <td className="p-4">{fmtDate(i.createdAt)}</td><td className="p-4">{i.number}</td><td className="p-4 capitalize">{i.planKey}</td><td className="p-4 font-bold">{i.amount < 0 ? `−${inr(Math.abs(i.amount))}` : inr(i.amount)}{i.note && <span className="block text-xs font-medium text-soft">{i.note}</span>}</td><td className="p-4"><Badge tone={i.status === 'paid' || i.status === 'credit' ? 'soft' : 'accent'}>{i.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="px-5 pb-6 text-sm text-soft">No invoices yet. They appear here after your first payment.</p>}
        {invoices.data && <div className="px-5 pb-4"><Pagination page={invoices.data.page} pages={invoices.data.pages} total={invoices.data.total} onChange={setPage} /></div>}
      </section>
      {switching && <PlanChangeModal plan={switching} loading={change.isPending} onCancel={() => setSwitching(null)} onConfirm={() => change.mutate(switching.key, { onSettled: () => setSwitching(null) })} />}
      <p className="mt-4 text-xs text-soft">{session.organization.name} is billed in INR. Test mode only: no real money moves.</p>
    </>
  );
}
