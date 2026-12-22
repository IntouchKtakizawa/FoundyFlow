import { Suspense, lazy, useEffect, useRef } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Session } from './app/Session';
import { useLedger, useService, useSettings, useStoreContext } from './app/StoreContext';
import { AuditProvider, EditorProvider, RangeProvider } from './app/AppContexts';
import { ToastProvider } from './components/Toast';
import { AppShell } from './components/AppShell';
import { FullScreenMessage } from './components/FullScreenMessage';
import { Skeleton } from './components/ui';
import { UpdatePrompt } from './components/UpdatePrompt';
import { TransactionEditor } from './features/transactions/TransactionEditor';
import { Onboarding } from './features/onboarding/Onboarding';
import { seedDemo } from './demo/demoData';

const OverviewPage = lazy(() => import('./features/overview/OverviewPage'));
const TransactionsPage = lazy(() => import('./features/transactions/TransactionsPage'));
const AccountsPage = lazy(() => import('./features/accounts/AccountsPage'));
const AnalyticsPage = lazy(() => import('./features/analytics/AnalyticsPage'));
const AuditPage = lazy(() => import('./features/audit/AuditPage'));
const BudgetsPage = lazy(() => import('./features/budgets/BudgetsPage'));
const RecurringPage = lazy(() => import('./features/recurring/RecurringPage'));
const ReportsPage = lazy(() => import('./features/reports/ReportsPage'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));

function ThemeSync() {
  const { theme } = useSettings();
  useEffect(() => {
    localStorage.setItem('foundyledger.theme', theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      // The browser chrome follows the app theme, not only the OS preference.
      const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', paper));
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  return null;
}

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/** Keyed on the path only, so query changes (tabs, filters) do not remount the page. */
function PageRoutes() {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="page-enter">
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/accounts" element={<AccountsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/budgets" element={<BudgetsPage />} />
        <Route path="/recurring" element={<RecurringPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

/** Seeds defaults (or demo data) once the store is ready, then gates on onboarding. */
function Ledger() {
  const snap = useLedger();
  const service = useService();
  const { mode, store } = useStoreContext();
  const seededFor = useRef<unknown>(null);
  useEffect(() => {
    if (!snap.ready || seededFor.current === store) return;
    seededFor.current = store;
    const run = mode === 'demo' && !snap.settings ? seedDemo(service) : service.ensureSeeded();
    run.catch((e) => console.error('[FoundyFlow] Initial setup failed', e instanceof Error ? e.message : ''));
  }, [snap.ready, snap.settings, service, mode, store]);

  if (!snap.ready || !snap.settings)
    return (
      <FullScreenMessage busy title={mode === 'cloud' ? 'Loading your ledger…' : 'Preparing your ledger…'}>
        {mode === 'cloud' && !navigator.onLine && 'You are offline. This device has no saved copy yet; connect once to download your ledger.'}
      </FullScreenMessage>
    );
  if (!snap.settings.onboardingComplete) return <Onboarding />;
  return (
    <AppShell>
      <Suspense fallback={<PageFallback />}>
        <PageRoutes />
      </Suspense>
      <TransactionEditor />
    </AppShell>
  );
}

export default function App() {
  return (
    <>
      <UpdatePrompt />
      <Session>
        <ToastProvider>
          <ThemeSync />
          <RangeProvider>
            <AuditProvider>
              <EditorProvider>
                <HashRouter>
                  <Ledger />
                </HashRouter>
              </EditorProvider>
            </AuditProvider>
          </RangeProvider>
        </ToastProvider>
      </Session>
    </>
  );
}
