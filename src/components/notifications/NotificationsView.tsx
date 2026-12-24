import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCheck, ChevronRight, Info, ShieldAlert, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { subscribeDailyAllowanceSettings } from '../../services/budgetSettingsService';
import type { AppPage, DailyAllowanceSettings } from '../../types/finance';
import {
  generateWorkspaceNotifications,
  loadNotificationState,
  saveNotificationState,
  type NotificationReadState,
} from '../../utils/notificationEngine';
import { Button, EmptyState, PageHeader, StatusLabel, SurfaceCard } from '../ui/DesignSystem';

function NotifEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="44" cy="36" r="24" fill="var(--fh-teal-soft)" />
      <path
        d="M44 19a10 10 0 0 0-10 10v6l-3 5h26l-3-5v-6a10 10 0 0 0-10-10Z"
        fill="var(--fh-teal)"
        fillOpacity="0.8"
      />
      <circle cx="44" cy="45" r="3" fill="var(--fh-teal)" />
      <circle cx="57" cy="22" r="5" fill="var(--fh-mint)" />
    </svg>
  );
}

interface NotificationsViewProps {
  onNavigate: (page: AppPage) => void;
  onNotificationStateChanged?: () => void;
}

export function NotificationsView({
  onNavigate,
  onNotificationStateChanged,
}: NotificationsViewProps) {
  const { firebaseUser } = useAuth();
  const {
    activeWorkspaceId,
    activeWorkspace,
    pendingTransactions,
    transactions,
    budgets,
    goals,
    recurringTransactions,
    canApprove,
  } = useWorkspace();

  const uid = firebaseUser?.uid ?? '';
  const wsId = activeWorkspaceId ?? '';

  const [dailySettings, setDailySettings] = useState<DailyAllowanceSettings | null>(null);
  const scopeKey = `${uid}::${wsId}`;
  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey);
  const [readState, setReadState] = useState<NotificationReadState>(() =>
    loadNotificationState(uid, wsId)
  );

  if (scopeKey !== prevScopeKey) {
    setPrevScopeKey(scopeKey);
    setReadState(loadNotificationState(uid, wsId));
  }

  useEffect(() => {
    if (!uid) return;
    return subscribeDailyAllowanceSettings(uid, setDailySettings);
  }, [uid]);

  const notifications = useMemo(
    () =>
      generateWorkspaceNotifications({
        pendingTransactions,
        transactions,
        budgets,
        goals,
        recurringTransactions,
        dailyAllowanceSettings: dailySettings,
        canApprove,
      }),
    [
      pendingTransactions,
      transactions,
      budgets,
      goals,
      recurringTransactions,
      dailySettings,
      canApprove,
    ]
  );

  const visibleNotifications = useMemo(
    () => notifications.filter((n) => !readState.dismissedIds.includes(n.id)),
    [notifications, readState.dismissedIds]
  );

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => !readState.readIds.includes(n.id)).length,
    [visibleNotifications, readState.readIds]
  );

  const updateState = (next: NotificationReadState) => {
    setReadState(next);
    saveNotificationState(uid, wsId, next);
    onNotificationStateChanged?.();
  };

  const markAsRead = (id: string) => {
    if (readState.readIds.includes(id)) return;
    updateState({
      ...readState,
      readIds: [...readState.readIds, id],
    });
  };

  const dismissOne = (id: string) => {
    updateState({
      readIds: readState.readIds.includes(id) ? readState.readIds : [...readState.readIds, id],
      dismissedIds: readState.dismissedIds.includes(id)
        ? readState.dismissedIds
        : [...readState.dismissedIds, id],
    });
  };

  const markAllRead = () => {
    const allIds = Array.from(
      new Set([...readState.readIds, ...visibleNotifications.map((n) => n.id)])
    );
    updateState({
      ...readState,
      readIds: allIds,
    });
  };

  const resetDismissed = () => {
    updateState({
      readIds: readState.readIds,
      dismissedIds: [],
    });
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-4xl">
      <PageHeader
        title="Pusat Notifikasi"
        subtitle={`Peringatan langsung ruang kerja ${activeWorkspace?.name ?? ''} dari anggaran, jatah harian, dan jadwal berulang`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {unreadCount > 0 && (
              <Button type="button" variant="secondary" size="md" onClick={markAllRead}>
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                Tandai Semua Dibaca
              </Button>
            )}
            {readState.dismissedIds.length > 0 && (
              <Button type="button" variant="ghost" size="md" onClick={resetDismissed}>
                Tampilkan Tersembunyi
              </Button>
            )}
          </div>
        }
      />

      {visibleNotifications.length === 0 ? (
        <SurfaceCard padding="lg">
          <EmptyState
            illustration={<NotifEmptySvg />}
            title="Semua Kondisi Keuangan Terpantau Aman"
            description="Tidak ada tagihan jatuh tempo, anggaran kritis, atau transaksi tertunda saat ini."
          />
        </SurfaceCard>
      ) : (
        <div className="space-y-3">
          {visibleNotifications.map((notif) => {
            const isRead = readState.readIds.includes(notif.id);
            const SeverityIcon =
              notif.severity === 'critical'
                ? ShieldAlert
                : notif.severity === 'warning'
                  ? AlertTriangle
                  : Info;
            const iconBoxClass =
              notif.severity === 'critical'
                ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]'
                : notif.severity === 'warning'
                  ? 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)]'
                  : 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]';

            return (
              <SurfaceCard
                key={notif.id}
                padding="md"
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  isRead ? 'bg-[var(--fh-surface-1)]/80' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${iconBoxClass}`}
                  >
                    <SeverityIcon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-[var(--fh-text)]">
                        {notif.title}
                      </h3>
                      {!isRead ? (
                        <StatusLabel tone="teal" label="Baru" />
                      ) : (
                        <StatusLabel tone="neutral" label="Dibaca" />
                      )}
                    </div>
                    <p className="text-xs text-[var(--fh-text-secondary)] mt-1 leading-relaxed">
                      {notif.message}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                  <Button
                    type="button"
                    variant={isRead ? 'secondary' : 'teal'}
                    size="md"
                    className="flex-1 sm:flex-initial"
                    onClick={() => {
                      markAsRead(notif.id);
                      onNavigate(notif.targetPage);
                    }}
                  >
                    {notif.actionLabel}
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <button
                    type="button"
                    onClick={() => dismissOne(notif.id)}
                    aria-label={`Sembunyikan notifikasi: ${notif.title}`}
                    className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
