import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/Toasts';
import { ErrorState } from './components/ui';
import { ApiError } from './lib/api';
import { ME_KEY, useMe } from './lib/auth';
import { I18nProvider, useI18n } from './lib/i18n';
import { FloorPage } from './pages/FloorPage';
import { HandoverPage } from './pages/HandoverPage';
import { InsightsPage } from './pages/InsightsPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OrderPage } from './pages/OrderPage';
import { OrdersPage } from './pages/OrdersPage';
import { PartsPage } from './pages/PartsPage';

function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // Session expired mid-use: drop the user so the gate sends them to sign in.
      onError: (error, query) => {
        if (error instanceof ApiError && error.status === 401 && query.queryKey[0] !== ME_KEY[0]) {
          client.setQueryData(ME_KEY, null);
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        retry: (count, error) =>
          !(error instanceof ApiError && error.status > 0 && error.status < 500) && count < 2,
      },
    },
  });
  return client;
}

/** Everything behind this needs a session. */
function AuthGate() {
  const me = useMe();
  const location = useLocation();
  const { t } = useI18n();
  if (me.isPending) {
    return (
      <div className="boot" role="status">
        {t('common.loading')}
      </div>
    );
  }
  if (me.isError) {
    return (
      <div className="boot">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<AuthGate />}>
                <Route element={<AppShell />}>
                  <Route index element={<FloorPage />} />
                  <Route path="orders" element={<OrdersPage />} />
                  <Route path="orders/:id" element={<OrderPage />} />
                  <Route path="parts" element={<PartsPage />} />
                  <Route path="insights" element={<InsightsPage />} />
                  <Route path="handover" element={<HandoverPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
