import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CallProvider } from '../context/CallContext';
import AppLayout from '../layouts/AppLayout';
import { Skeleton, EmptyState } from '../components/ui';
import { NAV } from '../constants';

const Login = lazy(() => import('../pages/Login'));
const ForgotPassword = lazy(() => import('../pages/ForgotPassword'));
const ResetPassword = lazy(() => import('../pages/ResetPassword'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const Dialer = lazy(() => import('../pages/Dialer'));
const Leads = lazy(() => import('../pages/Leads'));
const LeadDetail = lazy(() => import('../pages/LeadDetail'));
const Contacts = lazy(() => import('../pages/Contacts'));
const Campaigns = lazy(() => import('../pages/Campaigns'));
const CampaignDetail = lazy(() => import('../pages/CampaignDetail'));
const Pipeline = lazy(() => import('../pages/Pipeline'));
const CallHistory = lazy(() => import('../pages/CallHistory'));
const Recordings = lazy(() => import('../pages/Recordings'));
const FollowUps = lazy(() => import('../pages/FollowUps'));
const Consultations = lazy(() => import('../pages/Consultations'));
const Schemes = lazy(() => import('../pages/Schemes'));
const Employees = lazy(() => import('../pages/Employees'));
const Monitoring = lazy(() => import('../pages/Monitoring'));
const Reports = lazy(() => import('../pages/Reports'));
const Notifications = lazy(() => import('../pages/Notifications'));
const Settings = lazy(() => import('../pages/Settings'));

const perms = (path) => (NAV.find((n) => n.to === path) || {}).any || [];

function Protected({ children }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="p-8"><Skeleton rows={8} /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname + loc.search }} replace />;
  if (user.must_change_password && loc.pathname !== '/settings') return <Navigate to="/settings?tab=account&force=1" replace />;
  return children;
}
function Allow({ any, children }) {
  const { canAny } = useAuth();
  return canAny(any) ? children : <EmptyState title="Access denied" message="Your role does not have permission to view this page." />;
}
function PublicOnly({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return null;
  return user ? <Navigate to="/" replace /> : children;
}

export default function AppRoutes() {
  const page = (path, el) => <Allow any={perms(path)}>{el}</Allow>;
  return (
    <Suspense fallback={<div className="p-8"><Skeleton rows={8} /></div>}>
      <Routes>
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route element={<Protected><CallProvider><AppLayout /></CallProvider></Protected>}>
          <Route index element={page('/', <Dashboard />)} />
          <Route path="dialer" element={page('/dialer', <Dialer />)} />
          <Route path="leads" element={page('/leads', <Leads />)} />
          <Route path="leads/:id" element={page('/leads', <LeadDetail />)} />
          <Route path="contacts" element={page('/contacts', <Contacts />)} />
          <Route path="campaigns" element={page('/campaigns', <Campaigns />)} />
          <Route path="campaigns/:id" element={page('/campaigns', <CampaignDetail />)} />
          <Route path="pipeline" element={page('/pipeline', <Pipeline />)} />
          <Route path="call-history" element={page('/call-history', <CallHistory />)} />
          <Route path="recordings" element={page('/recordings', <Recordings />)} />
          <Route path="follow-ups" element={page('/follow-ups', <FollowUps />)} />
          <Route path="consultations" element={page('/consultations', <Consultations />)} />
          <Route path="schemes" element={page('/schemes', <Schemes />)} />
          <Route path="employees" element={page('/employees', <Employees />)} />
          <Route path="monitoring" element={page('/monitoring', <Monitoring />)} />
          <Route path="reports" element={page('/reports', <Reports />)} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={page('/settings', <Settings />)} />
          <Route path="*" element={<EmptyState title="Page not found" message="The page you requested does not exist." />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
