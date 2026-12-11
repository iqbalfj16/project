import { lazy, Suspense, useCallback, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { WorkspaceProvider } from './contexts/WorkspaceContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { AuthScreen } from './components/auth/AuthScreen';
import { AppShell } from './components/layout/AppShell';
import { QuickTransactionModal } from './components/transactions/QuickTransactionModal';
import type { AppPage, TransactionType } from './types/finance';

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
const SavingsGoalsView = lazy(() =>
  import('./components/goals/SavingsGoalsView').then((m) => ({
    default: m.SavingsGoalsView,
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
      <div className="h-8 w-48 rounded-[14px] bg-[var(--fh-surface-3)]" />
      <div className="h-56 rounded-[22px] fh-surface-card" />
    </div>
  );
}

function MainRouter() {
  const { authReady, firebaseUser, profileLoading } = useAuth();
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<TransactionType>('EXPENSE');
  const [quickAddAccountId, setQuickAddAccountId] = useState<string | undefined>(undefined);

  const openQuickAddModal = useCallback(
    (initialType: TransactionType = 'EXPENSE', initialAccountId?: string) => {
      setQuickAddType(initialType);
      setQuickAddAccountId(initialAccountId);
      setQuickAddOpen(true);
    },
    []
  );

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--fh-bg)] p-6">
        <div className="h-12 w-12 rounded-[14px] bg-gradient-to-br from-blue-500 to-blue-700 text-white font-display font-bold flex items-center justify-center text-sm mb-3 animate-pulse shadow-lg">
          FH
        </div>
        <p className="text-sm font-medium text-[var(--fh-text-muted)]">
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
            onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
            onOpenTransfer={() => openQuickAddModal('TRANSFER')}
          />
        );
      case 'transactions':
      case 'add-transaction':
        return (
          <TransactionsView
            onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
            onOpenTransfer={() => openQuickAddModal('TRANSFER')}
            onNavigateAccounts={() => setActivePage('accounts')}
          />
        );
      case 'accounts':
        return (
          <AccountsView
            onQuickAddForAccount={(accId) => openQuickAddModal('EXPENSE', accId)}
          />
        );
      case 'budgets':
      case 'categories':
        return <BudgetsAndCategoriesView onNavigate={setActivePage} />;
      case 'goals':
        return <SavingsGoalsView onNavigateAccounts={() => setActivePage('accounts')} />;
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
            onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
            onOpenTransfer={() => openQuickAddModal('TRANSFER')}
          />
        );
    }
  };

  return (
    <WorkspaceProvider>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
        hasOverlayOpen={quickAddOpen}
        onDismissOverlay={() => setQuickAddOpen(false)}
      >
        <Suspense fallback={<RouteLoadingFallback />}>{renderPage()}</Suspense>
      </AppShell>
      <QuickTransactionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        onNeedAccount={() => setActivePage('accounts')}
        initialType={quickAddType}
        initialAccountId={quickAddAccountId}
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
