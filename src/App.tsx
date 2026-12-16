import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { WorkspaceProvider, useWorkspace } from './contexts/WorkspaceContext';
import {
  hideNativeSplashScreen,
  registerAppResumeListener,
  registerNativeKeyboardListeners,
  setNativePrivacyScreen,
} from './lib/capacitor';
import { subscribeDailyAllowanceSettings } from './services/budgetSettingsService';
import {
  capturePendingInviteFromUrl,
  peekPendingInviteCode,
} from './services/workspaceInviteService';
import type { AppPage, DailyAllowanceSettings, TransactionType } from './types/finance';
import { loadAppLockConfig, shouldTriggerAutoLock, type AppLockConfig } from './utils/appLock';
import { generateWorkspaceNotifications, loadNotificationState } from './utils/notificationEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { AppShell, type SubFocusKey } from './components/layout/AppShell';
import { hasCompletedOnboarding } from './utils/onboardingState';
import { RouteLoadingSkeleton } from './components/ui/LoadingStates';

const AuthScreen = lazy(() =>
  import('./components/auth/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const AppLockGate = lazy(() =>
  import('./components/auth/AppLockGate').then((m) => ({ default: m.AppLockGate }))
);
const OnboardingModal = lazy(() =>
  import('./components/onboarding/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const QuickTransactionModal = lazy(() =>
  import('./components/transactions/QuickTransactionModal').then((m) => ({
    default: m.QuickTransactionModal,
  }))
);

const DashboardView = lazy(() =>
  import('./components/dashboard/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const TransactionsView = lazy(() =>
  import('./components/transactions/TransactionsView').then((m) => ({
    default: m.TransactionsView,
  }))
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
const ReportsView = lazy(() =>
  import('./components/reports/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const NotificationsView = lazy(() =>
  import('./components/notifications/NotificationsView').then((m) => ({
    default: m.NotificationsView,
  }))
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

// Capture ?invite=CODE immediately before React effects strip/mutate URL or render children
capturePendingInviteFromUrl();

function AuthenticatedWorkspaceApp() {
  const { firebaseUser, userProfile, logout } = useAuth();
  const {
    activeWorkspaceId,
    pendingTransactions,
    transactions,
    budgets,
    goals,
    recurringTransactions,
    canApprove,
  } = useWorkspace();

  const uid = firebaseUser?.uid ?? '';
  const wsId = activeWorkspaceId ?? '';

  const [activePage, setActivePage] = useState<AppPage>(() =>
    capturePendingInviteFromUrl() || peekPendingInviteCode() ? 'workspaces' : 'dashboard'
  );
  const [subFocus, setSubFocus] = useState<SubFocusKey>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<TransactionType>('EXPENSE');
  const [quickAddAccountId, setQuickAddAccountId] = useState<string | undefined>(undefined);

  const [dailySettings, setDailySettings] = useState<DailyAllowanceSettings | null>(null);
  const [notifVersion, setNotifVersion] = useState(0);

  const [appLockConfig, setAppLockConfig] = useState<AppLockConfig>(() => loadAppLockConfig(uid));
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() => loadAppLockConfig(uid).enabled);
  const [privacyCurtainVisible, setPrivacyCurtainVisible] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(
    () => Boolean(uid) && !hasCompletedOnboarding(uid)
  );
  const backgroundedAtRef = useRef<number | null>(null);

  const refreshAppLockConfig = useCallback(() => {
    if (!uid) return;
    setAppLockConfig(loadAppLockConfig(uid));
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const cfg = loadAppLockConfig(uid);
    setAppLockConfig(cfg);
    setIsAppLocked(cfg.enabled);
    setOnboardingOpen(!hasCompletedOnboarding(uid));
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    void setNativePrivacyScreen(appLockConfig.privacyScreenEnabled);
  }, [uid, appLockConfig.privacyScreenEnabled]);

  useEffect(() => {
    if (!uid) return;
    const handleVisibilityChange = () => {
      const cfg = loadAppLockConfig(uid);
      if (document.visibilityState === 'hidden') {
        backgroundedAtRef.current = Date.now();
        if (cfg.privacyScreenEnabled) {
          setPrivacyCurtainVisible(true);
        }
      } else if (document.visibilityState === 'visible') {
        setPrivacyCurtainVisible(false);
        if (shouldTriggerAutoLock(cfg, backgroundedAtRef.current, Date.now())) {
          setIsAppLocked(true);
        }
        backgroundedAtRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const unregisterResume = registerAppResumeListener(() => {
      setPrivacyCurtainVisible(false);
      const cfg = loadAppLockConfig(uid);
      if (shouldTriggerAutoLock(cfg, backgroundedAtRef.current, Date.now())) {
        setIsAppLocked(true);
      }
      backgroundedAtRef.current = null;
    });
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unregisterResume();
    };
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    return subscribeDailyAllowanceSettings(uid, setDailySettings);
  }, [uid]);

  const unreadNotificationsCount = useMemo(() => {
    void notifVersion;
    if (!uid || !wsId) return 0;
    const allNotifs = generateWorkspaceNotifications({
      pendingTransactions,
      transactions,
      budgets,
      goals,
      recurringTransactions,
      dailyAllowanceSettings: dailySettings,
      canApprove,
    });
    const state = loadNotificationState(uid, wsId);
    return allNotifs.filter(
      (n) => !state.dismissedIds.includes(n.id) && !state.readIds.includes(n.id)
    ).length;
  }, [
    uid,
    wsId,
    notifVersion,
    pendingTransactions,
    transactions,
    budgets,
    goals,
    recurringTransactions,
    dailySettings,
    canApprove,
  ]);

  const openQuickAddModal = useCallback(
    (initialType: TransactionType = 'EXPENSE', initialAccountId?: string) => {
      setQuickAddType(initialType);
      setQuickAddAccountId(initialAccountId);
      setQuickAddOpen(true);
    },
    []
  );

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
            key="transactions"
            initialTab="LEDGER"
            onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
            onOpenTransfer={() => openQuickAddModal('TRANSFER')}
            onNavigateAccounts={() => setActivePage('accounts')}
          />
        );
      case 'bills':
      case 'installments':
        return (
          <TransactionsView
            key={activePage}
            initialTab="RECURRING"
            onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
            onOpenTransfer={() => openQuickAddModal('TRANSFER')}
            onNavigateAccounts={() => setActivePage('accounts')}
          />
        );
      case 'accounts':
        return (
          <AccountsView onQuickAddForAccount={(accId) => openQuickAddModal('EXPENSE', accId)} />
        );
      case 'budgets':
      case 'categories':
        return <BudgetsAndCategoriesView onNavigate={setActivePage} />;
      case 'goals':
        return (
          <SavingsGoalsView
            onNavigateAccounts={() => setActivePage('accounts')}
            onNavigate={setActivePage}
          />
        );
      case 'approvals':
        return <ApprovalsView />;
      case 'reports':
        return <ReportsView />;
      case 'notifications':
        return (
          <NotificationsView
            onNavigate={setActivePage}
            onNotificationStateChanged={() => setNotifVersion((v) => v + 1)}
          />
        );
      case 'finance-ai':
        return <FinanceAIView />;
      case 'workspaces':
      case 'users':
        return <WorkspacesView key="workspaces" initialSection="ALL" />;
      case 'audit-trail':
        return <WorkspacesView key="audit-trail" initialSection="AUDIT" />;
      case 'profile': {
        const initialProfileSection =
          subFocus === 'keamanan'
            ? 'KEAMANAN'
            : subFocus === 'backup'
              ? 'BACKUP'
              : subFocus === 'profil'
                ? 'PROFIL'
                : 'ALL';
        return (
          <ProfileSettingsView
            key={initialProfileSection}
            initialSection={initialProfileSection}
            onAppLockConfigChanged={refreshAppLockConfig}
            onOpenOnboarding={() => setOnboardingOpen(true)}
          />
        );
      }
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
    <>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        onSubFocusChange={setSubFocus}
        onOpenQuickAdd={() => openQuickAddModal('EXPENSE')}
        unreadNotificationsCount={unreadNotificationsCount}
        hasOverlayOpen={quickAddOpen || onboardingOpen}
        onDismissOverlay={() => {
          if (onboardingOpen) setOnboardingOpen(false);
          else setQuickAddOpen(false);
        }}
      >
        <ErrorBoundary
          variant="page"
          pageName={activePage}
          key={activePage}
          onNavigateHome={() => setActivePage('dashboard')}
        >
          <Suspense fallback={<RouteLoadingSkeleton />}>{renderPage()}</Suspense>
        </ErrorBoundary>
      </AppShell>

      {quickAddOpen && (
        <Suspense fallback={null}>
          <QuickTransactionModal
            open={quickAddOpen}
            onClose={() => setQuickAddOpen(false)}
            onNeedAccount={() => setActivePage('accounts')}
            initialType={quickAddType}
            initialAccountId={quickAddAccountId}
          />
        </Suspense>
      )}

      {onboardingOpen && !isAppLocked && (
        <Suspense fallback={null}>
          <OnboardingModal
            open={onboardingOpen && !isAppLocked}
            uid={uid}
            onClose={() => setOnboardingOpen(false)}
            onNavigate={setActivePage}
          />
        </Suspense>
      )}

      {isAppLocked && appLockConfig.enabled && (
        <Suspense fallback={null}>
          <AppLockGate
            uid={uid}
            userDisplayName={userProfile?.displayName || firebaseUser?.displayName || 'Pengguna'}
            onUnlocked={() => setIsAppLocked(false)}
            onSignOut={logout}
          />
        </Suspense>
      )}

      {privacyCurtainVisible && appLockConfig.privacyScreenEnabled && !isAppLocked && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[95] bg-[#0A1020] flex flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <div className="h-14 w-14 rounded-[16px] bg-[#111A2E] border border-[#60A5FA]/35 text-[#60A5FA] font-display font-bold flex items-center justify-center text-base">
            FH
          </div>
          <p className="font-display text-sm font-bold text-[#F1F5F9]">FINANCE HUB</p>
          <p className="text-xs text-[#A7B4C8]">Layar Privasi Aktif Saat Di Latar Belakang</p>
        </div>
      )}
    </>
  );
}

function MainRouter() {
  const { authReady, firebaseUser, profileLoading } = useAuth();

  useEffect(() => {
    capturePendingInviteFromUrl();
    return registerNativeKeyboardListeners();
  }, []);

  useEffect(() => {
    if (authReady && !profileLoading) {
      void hideNativeSplashScreen();
    }
  }, [authReady, profileLoading]);

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--fh-bg)] p-6">
        <div className="h-12 w-12 rounded-[12px] bg-[#111A2E] border border-[#60A5FA]/35 text-[#60A5FA] font-display font-bold flex items-center justify-center text-sm mb-3 animate-pulse">
          FH
        </div>
        <p className="text-sm font-medium text-[var(--fh-text-muted)]">
          Menyiapkan ruang kerja FINANCE HUB...
        </p>
      </div>
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified) {
    return (
      <Suspense fallback={<RouteLoadingSkeleton />}>
        <AuthScreen />
      </Suspense>
    );
  }

  return (
    <WorkspaceProvider>
      <AuthenticatedWorkspaceApp />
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
