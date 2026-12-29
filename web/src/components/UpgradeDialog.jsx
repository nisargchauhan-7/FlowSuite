import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { onPlanError } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Modal } from './ui.jsx';

// One global place that explains "you hit a plan limit, and here is what removes it" (FR-43).
export default function UpgradeDialog() {
  const [err, setErr] = useState(null);
  const { can } = useAuth();
  useEffect(() => onPlanError(setErr), []);
  if (!err) return null;
  const d = err.details || {};
  return (
    <Modal title={err.code === 'API_LIMIT_EXCEEDED' ? 'Monthly request limit reached' : 'Plan limit reached'} onClose={() => setErr(null)}>
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-full" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>
          <Sparkles size={22} />
        </span>
        {d.limit != null && <span className="display text-3xl">{d.used}<span className="text-soft">/{d.limit}</span></span>}
      </div>
      <p className="text-[15px] leading-relaxed">{err.message}</p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button className="btn btn-ghost" onClick={() => setErr(null)}>Not now</button>
        {can('billing:manage') ? (
          <Link to={d.upgradeUrl || '/billing'} className="btn btn-primary" onClick={() => setErr(null)}>See plans</Link>
        ) : (
          <span className="chip chip-soft self-center">Ask your workspace Owner to upgrade</span>
        )}
      </div>
    </Modal>
  );
}
