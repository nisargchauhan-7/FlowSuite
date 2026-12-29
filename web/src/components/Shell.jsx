import {
  BarChart3, Bell, Contact, CreditCard, FolderKanban, LayoutDashboard, LogOut, Moon, ScrollText, Search, Settings,
  SquareCheckBig, Sun, UsersRound, Layers,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useRealtime } from '../lib/realtime.js';
import { SUB_STATUS_LABEL } from '../lib/format.js';
import { useTheme } from '../lib/theme.jsx';
import CommandPalette from './CommandPalette.jsx';
import Notifications from './Notifications.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import UpgradeDialog from './UpgradeDialog.jsx';
import { Avatar, useToast } from './ui.jsx';

const NAV = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/tasks', label: 'My tasks', icon: SquareCheckBig },
  { to: '/customers', label: 'Customers', icon: Contact, perm: 'customer:read' },
  { to: '/team', label: 'Team', icon: UsersRound, perm: 'members:read' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, perm: 'analytics:read' },
  { to: '/billing', label: 'Billing', icon: CreditCard, perm: 'billing:read' },
  { to: '/audit', label: 'Audit log', icon: ScrollText, perm: 'audit:read' },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function Dock() {
  const { can } = useAuth();
  return (
    <nav
      aria-label="Main"
      className="glass-strong fixed bottom-3 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 gap-1 overflow-x-auto rounded-full p-1.5 md:bottom-auto md:left-5 md:top-1/2 md:max-w-none md:-translate-y-1/2 md:translate-x-0 md:flex-col md:overflow-visible md:p-2"
    >
      <Link to="/" aria-label="FlowSuite home" className="mb-1 hidden h-11 w-11 place-items-center rounded-full md:grid" style={{ background: 'var(--ink)', color: 'var(--bg)' }}>
        <Layers size={20} />
      </Link>
      {NAV.filter((n) => !n.perm || can(n.perm)).map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to} to={to} end={end} aria-label={label}
          className="dock-link relative grid h-11 w-11 shrink-0 place-items-center rounded-full transition"
          style={({ isActive }) => (isActive ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : { color: 'var(--ink)' })}
        >
          <Icon size={20} aria-hidden />
          <span className="dock-tip" aria-hidden>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function MenuLink({ to, icon: Icon, children, onClick }) {
  return (
    <Link to={to} onClick={onClick} className="menu-item">
      <Icon size={16} aria-hidden /> {children}
    </Link>
  );
}

function UserMenu() {
  const { session, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, []);
  const done = () => setOpen(false);
  return (
    <div className="relative" ref={ref}>
      <button className="cursor-pointer rounded-full" onClick={() => setOpen((o) => !o)} aria-label="Account menu" aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={session.user.name} size={40} />
      </button>
      {open && (
        <div role="menu" className="user-menu rise absolute right-0 top-[52px] z-50 w-[290px] overflow-hidden rounded-3xl">
          <div className="flex items-center gap-3 px-5 pb-4 pt-5">
            <Avatar name={session.user.name} size={48} />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-extrabold leading-tight">{session.user.name}</div>
              <div className="truncate text-xs text-soft">{session.user.email}</div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 px-5 pb-4 text-xs">
            <span className="chip chip-soft">{session.role}</span>
            <span className="truncate font-semibold text-soft">{session.organization.name}</span>
          </div>
          <div className="menu-sep" />
          <div className="p-2">
            <MenuLink to="/settings" icon={Settings} onClick={done}>Settings</MenuLink>
            {can('billing:read') && <MenuLink to="/billing" icon={CreditCard} onClick={done}>Plan and billing</MenuLink>}
          </div>
          <div className="menu-sep" />
          <div className="p-2">
            <button onClick={logout} className="menu-item w-full cursor-pointer">
              <LogOut size={16} aria-hidden /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TopBar({ live }) {
  const { session, can } = useAuth();
  const { theme, toggle } = useTheme();
  const status = session.subscription.status;
  const flagged = status === 'PAST_DUE' || status === 'EXPIRED';
  return (
    <div className="glass-strong relative z-40 mb-8 flex items-center gap-2 rounded-full py-2 pl-5 pr-2 sm:gap-3">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-extrabold leading-tight">{session.organization.name}</div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-soft">
          FlowSuite workspace
          <span className="inline-flex items-center gap-1" title={live ? 'Live: changes from teammates appear automatically' : 'Reconnecting to live updates'}>
            <span aria-hidden className={`live-dot ${live ? 'live-dot-on' : ''}`} />
            <span className="sr-only">{live ? 'Live updates on' : 'Live updates reconnecting'}</span>
          </span>
        </div>
      </div>
      <button
        onClick={() => window.dispatchEvent(new Event('fs:palette'))}
        className="glass hidden min-w-[260px] cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm text-soft transition hover:brightness-105 sm:flex"
        aria-label="Search and jump to anything (Ctrl or Command K)"
      >
        <Search size={16} /> <span className="flex-1 text-left">Search or jump to…</span>
        <kbd className="rounded-md px-1.5 text-[11px] font-bold" style={{ border: '1px solid var(--line)' }}>⌘K</kbd>
      </button>
      <button onClick={() => window.dispatchEvent(new Event('fs:palette'))} className="icon-btn sm:hidden" aria-label="Search">
        <Search size={18} />
      </button>
      {can('billing:read') ? (
        <Link to="/billing" className={`chip hidden sm:inline-flex ${flagged ? 'chip-accent' : 'chip-soft'}`}>
          {session.plan.name} · {SUB_STATUS_LABEL[status]}
        </Link>
      ) : (
        <span className="chip chip-soft hidden sm:inline-flex">{session.plan.name}</span>
      )}
      <Notifications />
      <button className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <UserMenu />
    </div>
  );
}

function VerifyBanner() {
  const { session } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (session.user.emailVerified !== false) return null;
  const resend = async () => {
    setBusy(true);
    try {
      await post('/auth/resend-verification');
      toast({ title: 'Confirmation email sent', body: `Check ${session.user.email}.` });
    } catch (e) {
      toast({ tone: 'error', title: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="glass rise mb-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-3.5 text-sm" role="status">
      <span className="font-bold">Confirm your email address so you can recover your account. We sent a link to {session.user.email}.</span>
      <button className="btn btn-ghost btn-sm" onClick={resend} disabled={busy}>{busy ? 'Sending…' : 'Resend email'}</button>
    </div>
  );
}

function BillingBanner() {
  const { session, can } = useAuth();
  const s = session.subscription;
  if (s.status !== 'PAST_DUE' && s.status !== 'EXPIRED') return null;
  return (
    <div className="glass rise mb-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-3.5 text-sm" style={{ borderColor: 'var(--accent)' }} role="alert">
      <span className="font-bold">
        {s.status === 'PAST_DUE'
          ? `Payment failed. Your ${session.plan.name} features stay on until ${new Date(s.graceEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`
          : 'Your subscription ended, so this workspace is on Free-plan limits.'}
      </span>
      {can('billing:manage') && <Link to="/billing" className="btn btn-primary btn-sm">Fix billing</Link>}
    </div>
  );
}

export default function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { session } = useAuth();
  const live = useRealtime(session.user.id);
  useEffect(() => window.scrollTo(0, 0), [pathname]);
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:px-4 focus:py-2 btn-primary">Skip to content</a>
      <Dock />
      <div className="mx-auto max-w-[1180px] px-4 pb-28 pt-4 md:pb-12 md:pl-[104px] md:pr-8">
        <TopBar live={live} />
        <VerifyBanner />
        <BillingBanner />
        <main id="main" tabIndex={-1} className="outline-none"><ErrorBoundary key={pathname}><Outlet /></ErrorBoundary></main>
      </div>
      <CommandPalette navigate={navigate} />
      <UpgradeDialog />
    </div>
  );
}
