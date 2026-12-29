import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, ErrorNote, Field, PageHeader, Skeleton, useToast } from '../components/ui.jsx';
import { get, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { inr } from '../lib/format.js';

const CARDS = [
  ['4242 4242 4242 4242', 'Succeeds'],
  ['4000 0000 0000 0341', 'Succeeds, then the first renewal fails (shows Past Due)'],
  ['4000 0000 0000 0002', 'Declined'],
  ['4000 0000 0000 9995', 'Declined: insufficient funds'],
];

export default function SandboxCheckout() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { reload } = useAuth();
  const [card, setCard] = useState('4242 4242 4242 4242');
  const session = useQuery({ queryKey: ['sandbox', id], queryFn: () => get(`/billing/sandbox/${id}`) });
  const pay = useMutation({
    mutationFn: () => post(`/billing/sandbox/${id}/complete`, { cardNumber: card.replace(/\s/g, '') }),
    onSuccess: async () => { await reload(); toast('Payment successful'); nav('/billing?checkout=done', { replace: true }); },
  });

  if (session.isLoading) return <Skeleton className="h-80" />;
  if (session.error) return <><ErrorNote error={session.error} /><Link to="/billing" className="btn btn-ghost mt-4">Back to billing</Link></>;
  const s = session.data;

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader eyebrow="Sandbox checkout" title="Pay for" highlight={s.plan.name + '.'} sub="No real money moves. Use one of the Stripe test cards below." />
      <div className="card space-y-5">
        <div className="flex items-center justify-between rounded-2xl p-4" style={{ background: 'var(--accent-soft)' }}>
          <span className="font-bold">{s.plan.name} plan, monthly</span>
          <span className="display text-2xl">{inr(s.amount)}</span>
        </div>
        {s.status !== 'open' ? (
          <div className="flex items-center gap-3 text-sm font-bold"><CheckCircle2 /> This checkout is already {s.status}.</div>
        ) : (
          <>
            <Field label="Card number" hint="Expiry and CVC are not checked in the sandbox.">
              {(fid) => <input id={fid} className="input font-mono tracking-wider" inputMode="numeric" autoComplete="off" value={card} onChange={(e) => setCard(e.target.value)} />}
            </Field>
            <fieldset>
              <legend className="mb-2 text-[13px] font-bold">Test cards</legend>
              <ul className="space-y-2">
                {CARDS.map(([n, note]) => (
                  <li key={n}><button type="button" className="glass flex w-full cursor-pointer items-center gap-3 rounded-2xl px-4 py-2.5 text-left text-sm" onClick={() => setCard(n)}>
                    <CreditCard size={16} /><span className="font-mono font-bold">{n}</span><span className="text-soft">{note}</span></button></li>
                ))}
              </ul>
            </fieldset>
            <ErrorNote error={pay.error} />
            <Button className="w-full" loading={pay.isPending} onClick={() => pay.mutate()}><ShieldCheck size={16} /> Pay {inr(s.amount)}</Button>
            <Link to="/billing" className="block text-center text-sm font-bold underline">Cancel and go back</Link>
          </>
        )}
      </div>
    </div>
  );
}
