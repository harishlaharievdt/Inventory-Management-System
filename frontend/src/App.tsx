import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './app/queryClient';
import { AuthProvider } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { DashboardPage } from './features/dashboard/pages/DashboardPage';
import { InventoryPage } from './features/inventory/pages/InventoryPage';
import { ProductsPage } from './features/products/pages/ProductsPage';
import { RealtimeProvider } from './features/realtime/components/RealtimeProvider';
import { TransactionsPage } from './features/transactions/pages/TransactionsPage';
import { AppLayout } from './shared/components/AppLayout';
import { ProtectedRoute } from './shared/components/ProtectedRoute';

function ProtectedShell({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <RealtimeProvider>
        <AppLayout>{children}</AppLayout>
      </RealtimeProvider>
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedShell>
                  <DashboardPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/products"
              element={
                <ProtectedShell>
                  <ProductsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/inventory"
              element={
                <ProtectedShell>
                  <InventoryPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/transactions"
              element={
                <ProtectedShell>
                  <TransactionsPage />
                </ProtectedShell>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
