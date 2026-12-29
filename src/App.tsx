import { SupplierCartProvider } from "@/features/suppliers/components/SupplierCartProvider";
import { Suspense, lazy, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { CompanyBrandProvider } from "@/components/CompanyBrandProvider";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { billingFeatureEnabled } from "@/lib/features";
import { UxAnalyticsProvider } from "@/features/ux-analytics/UxAnalyticsProvider";
import { beginUxMutation, finishUxMutation } from "@/features/ux-analytics/collector";

const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    // Ignore mutation variables, response objects and error strings entirely.
    onMutate: (_variables, mutation) => { beginUxMutation(mutation, mutation.meta?.uxFlow); },
    onSuccess: (_data, _variables, _context, mutation) => { finishUxMutation(mutation, true); },
    onError: (_error, _variables, _context, mutation) => { finishUxMutation(mutation, false); },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});
const Index = lazy(() => import("./pages/Index"));
const AuthPage = lazy(() => import("./pages/Auth"));
const ItemsPage = lazy(() => import("./pages/Items"));
const CombosPage = lazy(() => import("./pages/Combos"));
const StockPage = lazy(() => import("./pages/Stock"));
const SuppliersPage = lazy(() => import("./pages/Suppliers"));
const PurchaseOrderEditorPage = lazy(() => import("./pages/PurchaseOrderEditor"));
const PurchaseOrdersPage = lazy(() => import("./pages/PurchaseOrders"));
const PriceListsPage = lazy(() => import("./pages/PriceLists"));
const ImportsPage = lazy(() => import("./pages/Imports"));
const QuotesPage = lazy(() => import("./pages/Quotes"));
const DocumentsPage = lazy(() => import("./pages/Documents"));
const BudgetFollowUpAgendaPage = lazy(() => import("./pages/BudgetFollowUpAgenda"));
const ServiceDocumentsPage = lazy(() => import("./pages/ServiceDocuments"));
const ServiceJobsPage = lazy(() => import("./pages/ServiceJobs"));
const PrintServiceDocumentPage = lazy(() => import("./pages/PrintServiceDocument"));
const PublicServiceDocumentPage = lazy(() => import("./pages/PublicServiceDocument"));
const PublicDocumentPage = lazy(() => import("./pages/PublicDocument"));
const CustomersPage = lazy(() => import("./pages/Customers"));
const OccasionalCustomerPage = lazy(() => import("./pages/OccasionalCustomer"));
const CustomerAccountPage = lazy(() => import("./pages/CustomerAccount"));
const TechniciansPage = lazy(() => import("./pages/Technicians"));
const UsersPage = lazy(() => import("./pages/Users"));
const LegacyCatalogImportPage = lazy(() => import("./pages/LegacyCatalogImport"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const CashPage = lazy(() => import("./pages/Cash"));
const CashTotalsPage = lazy(() => import("./pages/CashTotals"));
const SettlementsPage = lazy(() => import("./pages/Settlements"));
const BillingPage = lazy(() => import("./pages/Billing"));
const PrintBillingPage = lazy(() => import("./pages/PrintBilling"));
const NotFound = lazy(() => import("./pages/NotFound"));

function RouteLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="route-loader w-full max-w-sm rounded-3xl border bg-card p-8 text-center shadow-sm">
        <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Sistema comercial</p>
        <p className="mt-3 text-base font-semibold text-foreground">Cargando módulo...</p>
        <p className="mt-2 text-sm text-muted-foreground">Estamos preparando la pantalla para seguir trabajando.</p>
        <div className="mt-5 overflow-hidden rounded-full bg-muted/80">
          <div className="route-loader-bar h-1.5 rounded-full bg-primary/80" />
        </div>
      </div>
    </div>
  );
}

function DelayedRouteLoader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 180);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return <RouteLoader />;
}

function AuthRedirect() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (session) return <Navigate to="/" replace />;
  return <AuthPage />;
}

function LegacyCatalogImportRedirect() {
  const { search, hash } = useLocation();

  return (
    <Navigate
      to={{ pathname: "/items/catalog/import-legacy", search, hash }}
      replace
    />
  );
}

const App = () => (
  <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <CompanyBrandProvider>
            <Toaster />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <UxAnalyticsProvider>
              <SupplierCartProvider>
              <Suspense fallback={<DelayedRouteLoader />}>
                <Routes>
                  <Route path="/auth" element={<AuthRedirect />} />
                  <Route path="/public/service-document/:token" element={<PublicServiceDocumentPage />} />
                  <Route path="/public/document/:token" element={<PublicDocumentPage />} />
                  <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                  <Route path="/items" element={<ProtectedRoute><ItemsPage /></ProtectedRoute>} />
                  <Route path="/combos" element={<ProtectedRoute><CombosPage /></ProtectedRoute>} />
                  <Route path="/stock" element={<ProtectedRoute><StockPage /></ProtectedRoute>} />
                  <Route path="/market-radar" element={<Navigate to="/stock" replace />} />
                  <Route path="/suppliers" element={<ProtectedRoute><SuppliersPage /></ProtectedRoute>} />
                  <Route path="/purchase-orders/new" element={<ProtectedRoute><PurchaseOrderEditorPage /></ProtectedRoute>} />
                  <Route path="/purchase-orders/:orderId/edit" element={<ProtectedRoute><PurchaseOrderEditorPage /></ProtectedRoute>} />
                  <Route path="/purchase-orders" element={<ProtectedRoute><PurchaseOrdersPage /></ProtectedRoute>} />
                  <Route path="/price-lists" element={<ProtectedRoute><PriceListsPage /></ProtectedRoute>} />
                  <Route path="/imports" element={<ProtectedRoute><ImportsPage /></ProtectedRoute>} />
                  <Route path="/quotes" element={<ProtectedRoute><QuotesPage /></ProtectedRoute>} />
                  <Route path="/documents" element={<ProtectedRoute><DocumentsPage /></ProtectedRoute>} />
                  <Route path="/documents/follow-up" element={<ProtectedRoute><BudgetFollowUpAgendaPage /></ProtectedRoute>} />
                  <Route path="/services/documents" element={<ProtectedRoute><ServiceDocumentsPage /></ProtectedRoute>} />
                  <Route path="/service-jobs" element={<ProtectedRoute><ServiceJobsPage /></ProtectedRoute>} />
                  <Route path="/print/service-document/:id" element={<ProtectedRoute><PrintServiceDocumentPage /></ProtectedRoute>} />
                  <Route path="/cash" element={<ProtectedRoute><CashPage /></ProtectedRoute>} />
                  <Route path="/cash-totals" element={<ProtectedRoute><CashTotalsPage /></ProtectedRoute>} />
                  <Route path="/settlements" element={<ProtectedRoute><SettlementsPage /></ProtectedRoute>} />
                  <Route path="/billing" element={billingFeatureEnabled ? <ProtectedRoute><BillingPage /></ProtectedRoute> : <Navigate to="/" replace />} />
                  <Route path="/print/billing/:id" element={billingFeatureEnabled ? <ProtectedRoute><PrintBillingPage /></ProtectedRoute> : <Navigate to="/" replace />} />
                  <Route path="/customers" element={<ProtectedRoute><CustomersPage /></ProtectedRoute>} />
                  <Route path="/customers/occasional" element={<ProtectedRoute><OccasionalCustomerPage /></ProtectedRoute>} />
                  <Route path="/customer-account" element={<ProtectedRoute><CustomerAccountPage /></ProtectedRoute>} />
                  <Route path="/technicians" element={<ProtectedRoute><TechniciansPage /></ProtectedRoute>} />
                  <Route path="/users" element={<ProtectedRoute requiresSuperadmin><UsersPage /></ProtectedRoute>} />
                  <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
                  <Route path="/items/catalog/import-legacy" element={<ProtectedRoute><LegacyCatalogImportPage /></ProtectedRoute>} />
                  <Route path="/legacy-catalog-import" element={<ProtectedRoute><LegacyCatalogImportRedirect /></ProtectedRoute>} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
              </SupplierCartProvider>
              </UxAnalyticsProvider>
            </BrowserRouter>
          </CompanyBrandProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
