import { lazy, Suspense, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { WorkspaceProvider } from './contexts/WorkspaceContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { AuthScreen } from './components/auth/AuthScreen';
import { AppShell } from './components/layout/AppShell';
import { QuickTransactionModal } from './components/transactions/QuickTransactionModal';
import type { AppPage } from './types/finance';

const DashboardView = lazy(() =>
  import('./components/dashboard/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const TransactionsView = lazy(() =>
  import('./components/transactions/TransactionsView').then((m) => ({ default: m.TransactionsView }))
);
const AccountsView = lazy(() =>
  import('./components/accounts/AccountsView').then((m) => ({ default: m.AccountsView }))
);
const BudgetsAndCategoriesView = lazy(() =>
  import('./components/budgets/BudgetsAndCategoriesView').then((m) => ({
    default: m.BudgetsAndCategoriesView,
  }))
);
const ApprovalsView = lazy(() =>
  import('./components/approvals/ApprovalsView').then((m) => ({ default: m.ApprovalsView }))
);
const WorkspacesView = lazy(() =>
  import('./components/workspaces/WorkspacesView').then((m) => ({ default: m.WorkspacesView }))
);
const ProfileSettingsView = lazy(() =>
  import('./components/profile/ProfileSettingsView').then((m) => ({
    default: m.ProfileSettingsView,
  }))
);
const FinanceAIView = lazy(() =>
  import('./components/ai/FinanceAIView').then((m) => ({ default: m.FinanceAIView }))
);

function RouteLoadingFallback() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-8 w-48 rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="h-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
    </div>
  );
}

function MainRouter() {
  const { authReady, firebaseUser, profileLoading } = useAuth();
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F5F7FA] dark:bg-[#0B1120] p-6">
        <div className="h-11 w-11 rounded-xl bg-[#14213D] dark:bg-[#16A36A] text-white font-bold flex items-center justify-center text-sm mb-3 animate-pulse">
          FH
        </div>
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Menyiapkan ruang kerja FINANCE HUB...
        </p>
      </div>
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified) {
    return <AuthScreen />;
  }

  const renderPage = () => {
    switch (activePage) {
      case 'dashboard':
        return (
          <DashboardView
            onNavigate={setActivePage}
            onOpenQuickAdd={() => setQuickAddOpen(true)}
          />
        );
      case 'transactions':
      case 'add-transaction':
        return (
          <TransactionsView
            onOpenQuickAdd={() => setQuickAddOpen(true)}
            onNavigateAccounts={() => setActivePage('accounts')}
          />
        );
      case 'accounts':
        return <AccountsView />;
      case 'budgets':
      case 'categories':
        return <BudgetsAndCategoriesView />;
      case 'approvals':
        return <ApprovalsView />;
      case 'finance-ai':
        return <FinanceAIView />;
      case 'workspaces':
      case 'audit-trail':
      case 'users':
        return <WorkspacesView />;
      case 'profile':
        return <ProfileSettingsView />;
      default:
        return (
          <DashboardView
            onNavigate={setActivePage}
            onOpenQuickAdd={() => setQuickAddOpen(true)}
          />
        );
    }
  };

  return (
    <WorkspaceProvider>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        onOpenQuickAdd={() => setQuickAddOpen(true)}
        hasOverlayOpen={quickAddOpen}
        onDismissOverlay={() => setQuickAddOpen(false)}
      >
        <Suspense fallback={<RouteLoadingFallback />}>{renderPage()}</Suspense>
      </AppShell>
      <QuickTransactionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        onNeedAccount={() => setActivePage('accounts')}
      />
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <MainRouter />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
