import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { initials } from '../lib/format.js';

// ------------------------------------------------------------------ toasts
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x, { id, tone: 'ok', ...(typeof t === 'string' ? { title: t } : t) }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 5200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-5 right-5 z-[90] flex w-[min(380px,calc(100vw-2.5rem))] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="glass-strong rise flex items-start gap-3 rounded-2xl px-4 py-3 text-sm">
            {t.tone === 'error' ? <AlertTriangle size={18} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0" />}
            <div>
              <div className="font-bold">{t.title}</div>
              {t.body && <div className="text-soft">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ------------------------------------------------------------------ primitives
export const Button = ({ variant = 'primary', size, loading, children, className = '', ...p }) => (
  <button className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${className}`} disabled={loading || p.disabled} {...p}>
    {loading && <Loader2 size={16} className="animate-spin" />}
    {children}
  </button>
);

export function Field({ label, error, hint, id: idProp, children }) {
  const auto = useId();
  const id = idProp ?? auto;
  // Screen readers announce the hint or error together with the field.
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-bold">
        {label}
      </label>
      {typeof children === 'function' ? children(id, describedBy) : children}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-soft">{hint}</p>}
      {error && (
        <p id={`${id}-err`} className="flex items-center gap-1.5 text-xs font-bold" role="alert">
          <AlertTriangle size={13} aria-hidden /> {error}
        </p>
      )}
    </div>
  );
}

export const Input = ({ label, error, hint, register, id: idProp, ...p }) => (
  <Field label={label} error={error} hint={hint} id={idProp}>
    {(id, d) => <input id={id} className="input" aria-invalid={Boolean(error)} aria-describedby={d} {...register} {...p} />}
  </Field>
);

export const Select = ({ label, error, register, children, id: idProp, ...p }) => (
  <Field label={label} error={error} id={idProp}>
    {(id, d) => (
      <select id={id} className="input" aria-invalid={Boolean(error)} aria-describedby={d} {...register} {...p}>
        {children}
      </select>
    )}
  </Field>
);

export const Textarea = ({ label, error, register, id: idProp, ...p }) => (
  <Field label={label} error={error} id={idProp}>
    {(id, d) => <textarea id={id} rows={3} className="input resize-y" aria-invalid={Boolean(error)} aria-describedby={d} {...register} {...p} />}
  </Field>
);

export const Spinner = ({ label = 'Loading' }) => (
  <div className="grid place-items-center py-16 text-soft" role="status">
    <Loader2 className="animate-spin" />
    <span className="sr-only">{label}</span>
  </div>
);

export const Skeleton = ({ className = 'h-24' }) => <div className={`skeleton ${className}`} aria-hidden />;

export const Avatar = ({ name, size = 32 }) => (
  <span
    title={name}
    className="inline-grid shrink-0 place-items-center rounded-full font-extrabold"
    style={{ width: size, height: size, fontSize: size * 0.38, background: 'var(--accent)', color: 'var(--accent-ink)' }}
  >
    {initials(name)}
  </span>
);

export const AvatarStack = ({ people = [], max = 4 }) => (
  <div className="flex -space-x-2">
    {people.slice(0, max).map((p) => (
      <span key={p.id} className="rounded-full ring-2 ring-[var(--bg)]">
        <Avatar name={p.name} size={28} />
      </span>
    ))}
    {people.length > max && <span className="chip ml-2">+{people.length - max}</span>}
  </div>
);

export function Empty({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>
        <Icon size={24} />
      </span>
      <h3 className="text-lg font-extrabold">{title}</h3>
      {children && <p className="max-w-sm text-sm text-soft">{children}</p>}
      {action}
    </div>
  );
}

export function Pagination({ page, pages, total, onChange }) {
  if (!pages || pages <= 1) return total ? <p className="px-1 pt-3 text-xs text-soft">{total} total</p> : null;
  return (
    <div className="flex items-center justify-between gap-3 pt-4">
      <p className="text-xs text-soft">
        Page {page} of {pages} · {total} total
      </p>
      <div className="flex gap-2">
        <button className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn" aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input:not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)')?.focus();
    const onKey = (e) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, []);
  // Portal to <body>: a blurred (backdrop-filter) card would otherwise become the "screen" for a fixed dialog and clip it.
  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div role="presentation" className="absolute inset-0" style={{ background: 'color-mix(in srgb, var(--graphite) 55%, transparent)' }} onClick={onClose} />
      <div ref={ref} className={`glass-strong rise relative max-h-[90vh] w-full overflow-auto rounded-[30px] p-6 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-xl font-extrabold tracking-tight">{title}</h2>
          <button className="icon-btn -mr-2 -mt-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ meters
// Circular gauge. The numbers are always printed, never colour-only.
export function Ring({ used, limit, size = 96, children }) {
  const pct = limit == null ? 0 : Math.min(1, used / limit);
  const r = (size - 14) / 2;
  const c = 2 * Math.PI * r;
  const full = limit != null && used >= limit;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="9" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="9" strokeLinecap="round"
          stroke={full ? 'var(--ink)' : 'var(--accent)'}
          strokeDasharray={c} strokeDashoffset={c * (1 - (limit == null ? 0.08 : pct))}
          style={{ transition: 'stroke-dashoffset .7s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div className="absolute text-center leading-tight">{children}</div>
    </div>
  );
}

export const Bar = ({ value, label }) => (
  <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
    <div className="h-full rounded-full" style={{ width: `${value}%`, background: 'var(--accent)', transition: 'width .5s' }} />
  </div>
);

export const Badge = ({ children, tone = 'soft', icon: Icon }) => (
  <span className={`chip ${tone === 'accent' ? 'chip-accent' : tone === 'outline' ? 'chip-outline' : 'chip-soft'}`}>
    {Icon && <Icon size={12} />}
    {children}
  </span>
);

export const PageHeader = ({ eyebrow, title, highlight, actions, sub }) => (
  <header className="rise mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
      <h1 className="display text-[clamp(1.9rem,4.4vw,3.1rem)]">
        {title} {highlight && <span className="hl">{highlight}</span>}
      </h1>
      {sub && <p className="mt-2 max-w-xl text-[15px] text-soft">{sub}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export const Tabs = ({ tabs, value, onChange, label }) => (
  <div className="glass inline-flex flex-wrap gap-1 rounded-full p-1" role="tablist" aria-label={label}>
    {tabs.map((t) => (
      <button
        key={t.value} role="tab" aria-selected={value === t.value}
        onClick={() => onChange(t.value)}
        className="cursor-pointer rounded-full px-4 py-1.5 text-[13px] font-bold transition"
        style={value === t.value ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : { color: 'var(--ink)' }}
      >
        {t.label}
      </button>
    ))}
  </div>
);

export const ErrorNote = ({ error }) =>
  error ? (
    <div className="glass flex items-start gap-3 rounded-2xl px-4 py-3 text-sm" role="alert">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <span>{error.message}</span>
    </div>
  ) : null;
