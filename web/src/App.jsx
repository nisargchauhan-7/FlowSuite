import { Lock } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Shell from './components/Shell.jsx';
import { Empty, Spinner } from './components/ui.jsx';
import { useAuth } from './lib/auth.jsx';
import { AcceptInvite, ForgotPassword, Login, NoWorkspace, Register, ResetPassword, VerifyEmail } from './pages/AuthPages.jsx';
import Audit from './pages/Audit.jsx';
import Billing from './pages/Billing.jsx';
import Customers from './pages/Customers.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import Projects from './pages/Projects.jsx';
import SandboxCheckout from './pages/SandboxCheckout.jsx';
import Settings from './pages/Settings.jsx';
import Tasks from './pages/Tasks.jsx';
import Team from './pages/Team.jsx';

const Analytics = lazy(() => import('./pages/Analytics.jsx')); // pulls in the charting library

function RequireAuth() {
  const { status, session } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (status === 'anon') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (!session.organization) return <NoWorkspace />;
  return <Shell />;
}

function PublicOnly({ children }) {
  const { status } = useAuth();
  if (status === 'loading') return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  return status === 'authed' ? <Navigate to="/" replace /> : children;
}

// Courtesy only: the API enforces every one of these permissions itself.
function Guard({ perm, children }) {
  const { can } = useAuth();
  if (can(perm)) return children;
  return (
    <div className="card">
      <Empty icon={Lock} title="You do not have access to this page" action={<Link to="/" className="btn btn-primary">Back home</Link>}>
        Your role does not include this area. Ask a workspace Owner if you need it.
      </Empty>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
      <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:id" element={<ProjectDetail />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/customers" element={<Guard perm="customer:read"><Customers /></Guard>} />
        <Route path="/team" element={<Guard perm="members:read"><Team /></Guard>} />
        <Route path="/analytics" element={<Guard perm="analytics:read"><Suspense fallback={<Spinner />}><Analytics /></Suspense></Guard>} />
        <Route path="/billing" element={<Guard perm="billing:read"><Billing /></Guard>} />
        <Route path="/sandbox-checkout/:id" element={<Guard perm="billing:manage"><SandboxCheckout /></Guard>} />
        <Route path="/audit" element={<Guard perm="audit:read"><Audit /></Guard>} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<div className="card"><Empty title="Page not found" action={<Link to="/" className="btn btn-primary">Back home</Link>}>That page does not exist.</Empty></div>} />
      </Route>
    </Routes>
  );
}
