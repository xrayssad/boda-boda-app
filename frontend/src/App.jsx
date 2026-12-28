import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, homeFor, useApp } from './lib/app';
import { Spinner } from './components/ui';
import Landing from './pages/Landing';
import Auth from './pages/Auth';

const Ride = lazy(() => import('./pages/Ride'));
const Activity = lazy(() => import('./pages/Activity'));
const Wallet = lazy(() => import('./pages/Wallet'));
const Account = lazy(() => import('./pages/Account'));
const Drive = lazy(() => import('./pages/Drive'));
const Earnings = lazy(() => import('./pages/Earnings'));
const Ops = lazy(() => import('./pages/Ops'));
const Track = lazy(() => import('./pages/Track'));

/** Signed-in pages. The API enforces the same rules; this only sends people to the right place. */
function Only({ roles, children }) {
  const { user, ready, t } = useApp();
  const location = useLocation();
  if (!ready) return <Spinner label={t('Loading…', 'Inapakia…')} />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return children;
}

const people = ['customer', 'driver'];

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense fallback={<Spinner label="" />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Auth key="login" mode="login" />} />
            <Route path="/signup" element={<Auth key="signup" mode="signup" />} />
            <Route path="/track/:token" element={<Track />} />
            <Route path="/ride" element={<Only roles={['customer']}><Ride /></Only>} />
            <Route path="/driver" element={<Only roles={['driver']}><Drive /></Only>} />
            <Route path="/earnings" element={<Only roles={['driver']}><Earnings /></Only>} />
            <Route path="/activity" element={<Only roles={people}><Activity /></Only>} />
            <Route path="/wallet" element={<Only roles={people}><Wallet /></Only>} />
            <Route path="/account" element={<Only roles={people}><Account /></Only>} />
            <Route path="/ops" element={<Only roles={['admin']}><Ops /></Only>} />
            <Route path="/customer" element={<Navigate to="/ride" replace />} />
            <Route path="/rider" element={<Navigate to="/driver" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AppProvider>
  );
}
