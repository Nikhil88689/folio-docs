import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { Spinner } from './components/ui';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import { ToastProvider } from './toast';
import './styles.css';

// The editor (TipTap/ProseMirror) is the heaviest dependency; load it only when a doc opens.
const DocumentPage = lazy(() => import('./pages/DocumentPage'));

const FullScreenSpinner = () => (
  <div className="center-screen">
    <Spinner size={28} />
  </div>
);

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenSpinner />;
  // Not signed in: every route shows login, so a shared deep link resumes after sign-in.
  if (!user) return <LoginPage />;
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/d/:id" element={<DocumentPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
