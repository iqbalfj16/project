import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createBudgetRecord,
  createCategoryRecord,
  createFinancialAccount,
  createTransactionRecord,
  createWorkspaceRecord,
  deleteBudgetRecord,
  deleteCategoryRecord,
  deleteFinancialAccountRecord,
  deleteTransactionRecord,
  deleteAllTransactionsRecord,
  fetchTransactionsInDateRange,
  fetchTransactionsPage,
  fetchWorkspaceTransactionsCount,
  inspectAllTransactionsDeletion,
  inspectCategoryDeletion,
  inspectFinancialAccountDeletion,
  processTransactionApproval,
  reconcileAccountBalanceRecord,
  seedIndonesianDefaultCategories,
  updateBudgetRecord,
  updateCategoryRecord,
  updateFinancialAccountRecord,
  updateTransactionRecord,
  updateUserProfileData,
} from '../services/workspaceService';
import {
  createGoalDepositRecord,
  createSavingsGoalRecord,
  deleteGoalDepositRecord,
  deleteSavingsGoalRecord,
  fetchGoalDepositsList,
  updateSavingsGoalRecord,
  type CreateSavingsGoalInput,
} from '../services/savingsGoalService';
import {
  createRecurringTransactionRecord,
  deleteRecurringTransactionRecord,
  executeRecurringTransactionRecord,
  updateRecurringTransactionRecord,
  type CreateRecurringTransactionInput,
} from '../services/recurringService';
import { mergeAndDeduplicateTransactions } from '../utils/financialCalculations';
import type {
  AccountType,
  AuditLog,
  Budget,
  BudgetPeriod,
  Category,
  CategoryType,
  FinancialAccount,
  GoalDeposit,
  GoalIconKey,
  GoalStatus,
  GoalStorageMode,
  RecurringFrequency,
  RecurringStatus,
  RecurringTransaction,
  SavingsGoal,
  Transaction,
  TransactionType,
  UserRole,
  UserWorkspaceRef,
  Workspace,
  WorkspaceMember,
  WorkspaceType,
} from '../types/finance';
import { useAuth } from './AuthContext';

interface WorkspaceContextValue {
  workspaceRefs: UserWorkspaceRef[];
  activeWorkspaceId: string | null;
  activeWorkspace: Workspace | null;
  memberRole: UserRole;
  members: WorkspaceMember[];
  accounts: FinancialAccount[];
  categories: Category[];
  transactions: Transaction[];
  pendingTransactions: Transaction[];
  hasMoreTransactions: boolean;
  loadingMoreTransactions: boolean;
  transactionsError: string | null;
  totalTransactionsCount: number | null;
  txMutationVersion: number;
  budgets: Budget[];
  goals: SavingsGoal[];
  recurringTransactions: RecurringTransaction[];
  auditLogs: AuditLog[];
  loadingWorkspaceData: boolean;
  canManageFinance: boolean;
  canApprove: boolean;
  isWorkspaceAdmin: boolean;
  loadMoreTransactions: () => Promise<void>;
  fetchPeriodTransactions: (startISO: string, endISO: string) => Promise<Transaction[]>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  createWorkspace: (payload: {
    name: string;
    type: WorkspaceType;
    description?: string;
    approvalThreshold?: number;
  }) => Promise<string>;
  addAccount: (payload: {
    name: string;
    accountType: AccountType;
    institution?: string;
    initialBalance: number;
  }) => Promise<string>;
  editAccount: (
    account: FinancialAccount,
    updates: {
      name?: string;
      accountType?: AccountType;
      institution?: string;
      status?: 'ACTIVE' | 'ARCHIVED';
    }
  ) => Promise<void>;
  reconcileAccount: (
    account: FinancialAccount,
    actualBalance: number,
    note: string
  ) => Promise<{
    adjusted: boolean;
    difference: number;
    beforeBalance: number;
    afterBalance: number;
  }>;
  inspectAccountDeletion: (account: FinancialAccount) => Promise<{
    linkedCount: number;
    approvedCount: number;
    transferPartnerCount: number;
  }>;
  removeAccount: (
    account: FinancialAccount,
    options?: { deleteLinkedTransactions?: boolean }
  ) => Promise<{ deletedTransactionsCount: number }>;
  addCategory: (payload: {
    name: string;
    type: CategoryType;
    icon?: string;
    color?: string;
  }) => Promise<string>;
  editCategory: (
    category: Category,
    updates: {
      name?: string;
      type?: CategoryType;
      icon?: string;
      color?: string;
      isActive?: boolean;
    }
  ) => Promise<void>;
  inspectCategoryRemoval: (category: Category) => Promise<{
    linkedTransactionCount: number;
    linkedBudgetCount: number;
  }>;
  removeCategory: (category: Category) => Promise<{ deletedBudgetsCount: number }>;
  seedDefaultCategories: () => Promise<void>;
  addTransaction: (payload: {
    type: TransactionType;
    adjustmentDirection?: 'INCREASE' | 'DECREASE';
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    categoryName?: string;
    description: string;
    amount: number;
    transactionDate: string;
    paymentMethod?: string;
    referenceNumber?: string;
  }) => Promise<{ transactionId: string; approvalStatus: string }>;
  editTransaction: (
    existingTx: Transaction,
    updates: {
      type: TransactionType;
      adjustmentDirection?: 'INCREASE' | 'DECREASE';
      accountId: string;
      toAccountId?: string;
      categoryId?: string;
      categoryName?: string;
      description: string;
      amount: number;
      transactionDate: string;
      paymentMethod?: string;
      referenceNumber?: string;
    }
  ) => Promise<void>;
  removeTransaction: (existingTx: Transaction) => Promise<void>;
  inspectClearAllTransactions: () => Promise<{
    totalCount: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
  }>;
  clearAllTransactions: (options?: {
    revertAccountBalances?: boolean;
  }) => Promise<{ deletedCount: number; revertedAccountsCount: number }>;
  reviewTransaction: (
    txRecord: Transaction,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) => Promise<void>;
  addBudget: (payload: {
    categoryId: string;
    categoryName: string;
    period: BudgetPeriod;
    allocatedAmount: number;
  }) => Promise<string>;
  editBudget: (
    budget: Budget,
    updates: {
      period?: BudgetPeriod;
      allocatedAmount?: number;
      status?: 'ACTIVE' | 'ARCHIVED';
    }
  ) => Promise<void>;
  removeBudget: (budget: Budget) => Promise<void>;
  addGoal: (payload: CreateSavingsGoalInput) => Promise<string>;
  editGoal: (
    goal: SavingsGoal,
    updates: Partial<{
      name: string;
      iconKey: GoalIconKey;
      color: string;
      targetAmount: number;
      monthlyPlanAmount: number;
      storageMode: GoalStorageMode;
      linkedAccountId: string;
      linkedAccountName: string;
      targetDate: string;
      note: string;
      status: GoalStatus;
    }>
  ) => Promise<void>;
  removeGoal: (goal: SavingsGoal) => Promise<void>;
  fetchGoalDeposits: (goalId: string) => Promise<GoalDeposit[]>;
  addGoalDeposit: (
    goal: SavingsGoal,
    payload: {
      amount: number;
      depositDate?: string;
      sourceAccountId?: string;
      sourceAccountName?: string;
      note?: string;
    }
  ) => Promise<string>;
  removeGoalDeposit: (goal: SavingsGoal, deposit: GoalDeposit) => Promise<void>;
  addRecurringTransaction: (payload: CreateRecurringTransactionInput) => Promise<string>;
  editRecurringTransaction: (
    recurring: RecurringTransaction,
    updates: Partial<{
      title: string;
      amount: number;
      frequency: RecurringFrequency;
      nextRunDate: string;
      status: RecurringStatus;
      autoPost: boolean;
      note: string;
    }>
  ) => Promise<void>;
  removeRecurringTransaction: (recurring: RecurringTransaction) => Promise<void>;
  executeRecurringTransaction: (
    recurring: RecurringTransaction,
    executionDateISO?: string
  ) => Promise<{ transactionId: string; nextRunDate: string; executedDate: string }>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const RECENT_REALTIME_LIMIT = 60;
const HISTORY_PAGE_SIZE = 50;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { authReady, firebaseUser, userProfile } = useAuth();
  const [workspaceRefs, setWorkspaceRefs] = useState<UserWorkspaceRef[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [realtimeRecentTxs, setRealtimeRecentTxs] = useState<Transaction[]>([]);
  const [pendingTransactions, setPendingTransactions] = useState<Transaction[]>([]);
  const [olderTransactions, setOlderTransactions] = useState<Transaction[]>([]);
  const [hasMoreTransactions, setHasMoreTransactions] = useState(false);
  const [loadingMoreTransactions, setLoadingMoreTransactions] = useState(false);
  const [transactionsError, setTransactionsError] = useState<string | null>(null);
  const [totalTransactionsCount, setTotalTransactionsCount] = useState<number | null>(null);
  const [txMutationVersion, setTxMutationVersion] = useState(0);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [recurringTransactions, setRecurringTransactions] = useState<RecurringTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingWorkspaceData, setLoadingWorkspaceData] = useState(false);

  const recentLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const periodCacheRef = useRef<Map<string, { version: number; data: Transaction[] }>>(new Map());
  const txVersionRef = useRef(0);

  const uid = firebaseUser?.uid ?? null;
  const emailVerified = Boolean(firebaseUser?.emailVerified);

  useEffect(() => {
    if (!authReady || !uid || !emailVerified) {
      setWorkspaceRefs([]);
      setActiveWorkspaceId(null);
      return;
    }

    const refsPath = `users/${uid}/workspaceRefs`;
    const q = query(collection(db, 'users', uid, 'workspaceRefs'), limit(30));

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserWorkspaceRef);
        setWorkspaceRefs(list);
        setActiveWorkspaceId((current) => {
          if (current && list.some((w) => w.workspaceId === current)) {
            return current;
          }
          if (
            userProfile?.defaultWorkspaceId &&
            list.some((w) => w.workspaceId === userProfile.defaultWorkspaceId)
          ) {
            return userProfile.defaultWorkspaceId;
          }
          return list[0]?.workspaceId ?? null;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, refsPath);
      }
    );

    return unsubscribe;
  }, [authReady, uid, emailVerified, userProfile?.defaultWorkspaceId]);

  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !activeWorkspaceId) {
      setActiveWorkspace(null);
      setMembers([]);
      setAccounts([]);
      setCategories([]);
      setRealtimeRecentTxs([]);
      setPendingTransactions([]);
      setOlderTransactions([]);
      setHasMoreTransactions(false);
      setLoadingMoreTransactions(false);
      setTransactionsError(null);
      setTotalTransactionsCount(null);
      recentLastDocRef.current = null;
      olderLastDocRef.current = null;
      periodCacheRef.current.clear();
      setBudgets([]);
      setGoals([]);
      setRecurringTransactions([]);
      setAuditLogs([]);
      setLoadingWorkspaceData(false);
      return;
    }

    setLoadingWorkspaceData(true);
    setRealtimeRecentTxs([]);
    setPendingTransactions([]);
    setOlderTransactions([]);
    setHasMoreTransactions(false);
    setTransactionsError(null);
    setTotalTransactionsCount(null);
    recentLastDocRef.current = null;
    olderLastDocRef.current = null;
    periodCacheRef.current.clear();

    const wsId = activeWorkspaceId;

    const bumpTxVersion = () => {
      txVersionRef.current += 1;
      setTxMutationVersion(txVersionRef.current);
      periodCacheRef.current.clear();
      void fetchWorkspaceTransactionsCount(wsId)
        .then((cnt) => setTotalTransactionsCount(cnt))
        .catch(() => {
          // Non-fatal count refresh failure (e.g., offline)
        });
    };

    const unsubWs = onSnapshot(
      doc(db, 'workspaces', wsId),
      (snap) => {
        setActiveWorkspace(snap.exists() ? (snap.data() as Workspace) : null);
        setLoadingWorkspaceData(false);
      },
      (error) => {
        setLoadingWorkspaceData(false);
        handleFirestoreError(error, OperationType.GET, `workspaces/${wsId}`);
      }
    );

    const unsubMembers = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'members'), limit(50)),
      (snap) => {
        setMembers(snap.docs.map((d) => d.data() as WorkspaceMember));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/members`);
      }
    );

    const unsubAccounts = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'accounts'), limit(50)),
      (snap) => {
        setAccounts(snap.docs.map((d) => d.data() as FinancialAccount));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/accounts`);
      }
    );

    const unsubCategories = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'categories'), limit(60)),
      (snap) => {
        setCategories(snap.docs.map((d) => d.data() as Category));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/categories`);
      }
    );

    // Real-time stream for the latest RECENT_REALTIME_LIMIT transactions + cursor anchor
    const unsubRecentTransactions = onSnapshot(
      query(
        collection(db, 'workspaces', wsId, 'transactions'),
        orderBy('transactionDate', 'desc'),
        limit(RECENT_REALTIME_LIMIT)
      ),
      (snap) => {
        const items = snap.docs.map((d) => d.data() as Transaction);
        setRealtimeRecentTxs(items);
        setTransactionsError(null);
        recentLastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;

        // If user hasn't paginated older pages yet, hasMore reflects whether limit was reached
        if (olderLastDocRef.current === null) {
          setHasMoreTransactions(snap.docs.length >= RECENT_REALTIME_LIMIT);
        } else {
          // Prune deleted transactions from cached older pages using recent changes if any doc disappeared
          const recentIds = new Set(items.map((t) => t.id));
          setOlderTransactions((prev) => {
            if (prev.length === 0) return prev;
            const oldestRecentDate = items[items.length - 1]?.transactionDate;
            if (!oldestRecentDate) return prev;
            return prev.filter(
              (oldTx) =>
                oldTx.transactionDate < oldestRecentDate || recentIds.has(oldTx.id)
            );
          });
        }
        bumpTxVersion();
      },
      (error) => {
        setTransactionsError(
          error instanceof Error ? error.message : 'Gagal menyinkronkan transaksi.'
        );
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/transactions`);
      }
    );

    // Dedicated real-time stream for ALL pending approvals (never truncated by recent limit)
    const unsubPendingTransactions = onSnapshot(
      query(
        collection(db, 'workspaces', wsId, 'transactions'),
        where('approvalStatus', '==', 'PENDING'),
        limit(100)
      ),
      (snap) => {
        setPendingTransactions(snap.docs.map((d) => d.data() as Transaction));
        bumpTxVersion();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/transactions`);
      }
    );

    const unsubBudgets = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'budgets'), limit(50)),
      (snap) => {
        setBudgets(snap.docs.map((d) => d.data() as Budget));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/budgets`);
      }
    );

    const unsubGoals = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'goals'), limit(50)),
      (snap) => {
        setGoals(snap.docs.map((d) => d.data() as SavingsGoal));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/goals`);
      }
    );

    const unsubRecurring = onSnapshot(
      query(collection(db, 'workspaces', wsId, 'recurringTransactions'), limit(50)),
      (snap) => {
        setRecurringTransactions(snap.docs.map((d) => d.data() as RecurringTransaction));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/recurringTransactions`);
      }
    );

    const unsubLogs = onSnapshot(
      query(
        collection(db, 'workspaces', wsId, 'auditLogs'),
        orderBy('createdAt', 'desc'),
        limit(50)
      ),
      (snap) => {
        setAuditLogs(snap.docs.map((d) => d.data() as AuditLog));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `workspaces/${wsId}/auditLogs`);
      }
    );

    return () => {
      unsubWs();
      unsubMembers();
      unsubAccounts();
      unsubCategories();
      unsubRecentTransactions();
      unsubPendingTransactions();
      unsubBudgets();
      unsubGoals();
      unsubRecurring();
      unsubLogs();
    };
  }, [authReady, uid, emailVerified, activeWorkspaceId]);

  const transactions = useMemo(
    () => mergeAndDeduplicateTransactions(realtimeRecentTxs, pendingTransactions, olderTransactions),
    [realtimeRecentTxs, pendingTransactions, olderTransactions]
  );

  const loadMoreTransactions = useCallback(async () => {
    if (!activeWorkspaceId || loadingMoreTransactions || !hasMoreTransactions) return;
    const cursor = olderLastDocRef.current ?? recentLastDocRef.current;
    if (!cursor) {
      setHasMoreTransactions(false);
      return;
    }

    setLoadingMoreTransactions(true);
    setTransactionsError(null);
    try {
      const page = await fetchTransactionsPage(activeWorkspaceId, {
        pageSize: HISTORY_PAGE_SIZE,
        cursorDoc: cursor,
      });
      if (page.items.length > 0) {
        setOlderTransactions((prev) => mergeAndDeduplicateTransactions(prev, page.items));
      }
      if (page.lastDoc) {
        olderLastDocRef.current = page.lastDoc;
      }
      setHasMoreTransactions(page.hasMore);
    } catch (err) {
      setTransactionsError(
        err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi lama.'
      );
      throw err;
    } finally {
      setLoadingMoreTransactions(false);
    }
  }, [activeWorkspaceId, loadingMoreTransactions, hasMoreTransactions]);

  const fetchPeriodTransactions = useCallback(
    async (startISO: string, endISO: string): Promise<Transaction[]> => {
      if (!activeWorkspaceId) return [];
      const cacheKey = `${activeWorkspaceId}::${startISO}::${endISO}`;
      const currentVer = txVersionRef.current;
      const cached = periodCacheRef.current.get(cacheKey);
      if (cached && cached.version === currentVer) {
        return cached.data;
      }

      const rangeDocs = await fetchTransactionsInDateRange(activeWorkspaceId, startISO, endISO);
      // Overlay real-time transactions within the same range to guarantee live sync consistency
      const liveInRange = mergeAndDeduplicateTransactions(realtimeRecentTxs, pendingTransactions).filter(
        (tx) => tx.transactionDate >= startISO && tx.transactionDate <= endISO
      );
      const merged = mergeAndDeduplicateTransactions(liveInRange, rangeDocs);
      periodCacheRef.current.set(cacheKey, { version: currentVer, data: merged });
      return merged;
    },
    [activeWorkspaceId, realtimeRecentTxs, pendingTransactions]
  );

  const memberRole: UserRole = useMemo(() => {
    const found = members.find((m) => m.userId === uid);
    if (found) return found.role;
    const refFound = workspaceRefs.find((w) => w.workspaceId === activeWorkspaceId);
    return refFound?.role ?? 'MEMBER';
  }, [members, workspaceRefs, uid, activeWorkspaceId]);

  const canManageFinance = ['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole);
  const canApprove = ['SUPER_ADMIN', 'OWNER', 'APPROVER'].includes(memberRole);
  const isWorkspaceAdmin = ['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole);
  const currentUserName = userProfile?.displayName || firebaseUser?.displayName || 'Pengguna';

  const switchWorkspace = useCallback(
    async (workspaceId: string) => {
      setActiveWorkspaceId(workspaceId);
      if (uid) {
        await updateUserProfileData(uid, { defaultWorkspaceId: workspaceId });
      }
    },
    [uid]
  );

  const createWorkspace = useCallback(
    async (payload: {
      name: string;
      type: WorkspaceType;
      description?: string;
      approvalThreshold?: number;
    }) => {
      if (!firebaseUser) throw new Error('Sesi pengguna tidak aktif.');
      const id = await createWorkspaceRecord(firebaseUser, currentUserName, payload);
      setActiveWorkspaceId(id);
      await updateUserProfileData(firebaseUser.uid, { defaultWorkspaceId: id });
      return id;
    },
    [firebaseUser, currentUserName]
  );

  const addAccount = useCallback(
    async (payload: {
      name: string;
      accountType: AccountType;
      institution?: string;
      initialBalance: number;
    }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createFinancialAccount(activeWorkspaceId, firebaseUser, currentUserName, payload);
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const editAccount = useCallback(
    async (
      account: FinancialAccount,
      updates: {
        name?: string;
        accountType?: AccountType;
        institution?: string;
        status?: 'ACTIVE' | 'ARCHIVED';
      }
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateFinancialAccountRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        account,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const reconcileAccount = useCallback(
    async (account: FinancialAccount, actualBalance: number, note: string) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return reconcileAccountBalanceRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        account,
        actualBalance,
        note
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const inspectAccountDeletion = useCallback(
    async (account: FinancialAccount) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return inspectFinancialAccountDeletion(activeWorkspaceId, account.id);
    },
    [firebaseUser, activeWorkspaceId]
  );

  const removeAccount = useCallback(
    async (account: FinancialAccount, options?: { deleteLinkedTransactions?: boolean }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return deleteFinancialAccountRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        account,
        options
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const addCategory = useCallback(
    async (payload: { name: string; type: CategoryType; icon?: string; color?: string }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createCategoryRecord(activeWorkspaceId, firebaseUser, payload);
    },
    [firebaseUser, activeWorkspaceId]
  );

  const editCategory = useCallback(
    async (
      category: Category,
      updates: {
        name?: string;
        type?: CategoryType;
        icon?: string;
        color?: string;
        isActive?: boolean;
      }
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateCategoryRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        category,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const inspectCategoryRemoval = useCallback(
    async (category: Category) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return inspectCategoryDeletion(activeWorkspaceId, category.id);
    },
    [firebaseUser, activeWorkspaceId]
  );

  const removeCategory = useCallback(
    async (category: Category) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return deleteCategoryRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        category
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const seedDefaultCategories = useCallback(async () => {
    if (!firebaseUser || !activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    await seedIndonesianDefaultCategories(activeWorkspaceId, firebaseUser);
  }, [firebaseUser, activeWorkspaceId]);

  const addTransaction = useCallback(
    async (payload: {
      type: TransactionType;
      adjustmentDirection?: 'INCREASE' | 'DECREASE';
      accountId: string;
      toAccountId?: string;
      categoryId?: string;
      categoryName?: string;
      description: string;
      amount: number;
      transactionDate: string;
      paymentMethod?: string;
      referenceNumber?: string;
    }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        activeWorkspace?.approvalThreshold ?? 0,
        payload
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole, activeWorkspace?.approvalThreshold]
  );

  const editTransaction = useCallback(
    async (
      existingTx: Transaction,
      updates: {
        type: TransactionType;
        adjustmentDirection?: 'INCREASE' | 'DECREASE';
        accountId: string;
        toAccountId?: string;
        categoryId?: string;
        categoryName?: string;
        description: string;
        amount: number;
        transactionDate: string;
        paymentMethod?: string;
        referenceNumber?: string;
      }
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        existingTx,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const removeTransaction = useCallback(
    async (existingTx: Transaction) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await deleteTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        existingTx
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const inspectClearAllTransactions = useCallback(async () => {
    if (!activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    return inspectAllTransactionsDeletion(activeWorkspaceId);
  }, [activeWorkspaceId]);

  const clearAllTransactions = useCallback(
    async (options?: { revertAccountBalances?: boolean }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      const result = await deleteAllTransactionsRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        options
      );
      setRealtimeRecentTxs([]);
      setOlderTransactions([]);
      setPendingTransactions([]);
      recentLastDocRef.current = null;
      olderLastDocRef.current = null;
      setHasMoreTransactions(false);
      setTotalTransactionsCount(0);
      setTransactionsError(null);
      periodCacheRef.current.clear();
      txVersionRef.current += 1;
      setTxMutationVersion(txVersionRef.current);
      return result;
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const reviewTransaction = useCallback(
    async (txRecord: Transaction, decision: 'APPROVED' | 'REJECTED', reason?: string) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await processTransactionApproval(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        txRecord,
        decision,
        reason
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const addBudget = useCallback(
    async (payload: {
      categoryId: string;
      categoryName: string;
      period: BudgetPeriod;
      allocatedAmount: number;
    }) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createBudgetRecord(activeWorkspaceId, firebaseUser, currentUserName, payload);
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const editBudget = useCallback(
    async (
      budget: Budget,
      updates: {
        period?: BudgetPeriod;
        allocatedAmount?: number;
        status?: 'ACTIVE' | 'ARCHIVED';
      }
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateBudgetRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        budget,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName]
  );

  const removeBudget = useCallback(
    async (budget: Budget) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await deleteBudgetRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        budget
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const addGoal = useCallback(
    async (payload: CreateSavingsGoalInput) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createSavingsGoalRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        payload
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const editGoal = useCallback(
    async (
      goal: SavingsGoal,
      updates: Partial<{
        name: string;
        iconKey: GoalIconKey;
        color: string;
        targetAmount: number;
        monthlyPlanAmount: number;
        storageMode: GoalStorageMode;
        linkedAccountId: string;
        linkedAccountName: string;
        targetDate: string;
        note: string;
        status: GoalStatus;
      }>
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateSavingsGoalRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        goal,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const removeGoal = useCallback(
    async (goal: SavingsGoal) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await deleteSavingsGoalRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        goal
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const fetchGoalDeposits = useCallback(
    async (goalId: string) => {
      if (!activeWorkspaceId) return [];
      return fetchGoalDepositsList(activeWorkspaceId, goalId);
    },
    [activeWorkspaceId]
  );

  const addGoalDeposit = useCallback(
    async (
      goal: SavingsGoal,
      payload: {
        amount: number;
        depositDate?: string;
        sourceAccountId?: string;
        sourceAccountName?: string;
        note?: string;
      }
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createGoalDepositRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        goal,
        payload
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const removeGoalDeposit = useCallback(
    async (goal: SavingsGoal, deposit: GoalDeposit) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await deleteGoalDepositRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        goal,
        deposit
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const addRecurringTransaction = useCallback(
    async (payload: CreateRecurringTransactionInput) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return createRecurringTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        payload
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const editRecurringTransaction = useCallback(
    async (
      recurring: RecurringTransaction,
      updates: Partial<{
        title: string;
        amount: number;
        frequency: RecurringFrequency;
        nextRunDate: string;
        status: RecurringStatus;
        autoPost: boolean;
        note: string;
      }>
    ) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await updateRecurringTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        memberRole,
        recurring,
        updates
      );
    },
    [firebaseUser, activeWorkspaceId, memberRole]
  );

  const removeRecurringTransaction = useCallback(
    async (recurring: RecurringTransaction) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      await deleteRecurringTransactionRecord(
        activeWorkspaceId,
        firebaseUser,
        currentUserName,
        memberRole,
        recurring
      );
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole]
  );

  const executeRecurringTransaction = useCallback(
    async (recurring: RecurringTransaction, executionDateISO?: string) => {
      if (!firebaseUser || !activeWorkspaceId) {
        throw new Error('Pilih ruang kerja terlebih dahulu.');
      }
      return executeRecurringTransactionRecord({
        workspaceId: activeWorkspaceId,
        user: firebaseUser,
        userName: currentUserName,
        role: memberRole,
        approvalThreshold: activeWorkspace?.approvalThreshold ?? 0,
        recurring,
        executionDateISO,
      });
    },
    [firebaseUser, activeWorkspaceId, currentUserName, memberRole, activeWorkspace?.approvalThreshold]
  );

  const contextValue = useMemo<WorkspaceContextValue>(
    () => ({
      workspaceRefs,
      activeWorkspaceId,
      activeWorkspace,
      memberRole,
      members,
      accounts,
      categories,
      transactions,
      pendingTransactions,
      hasMoreTransactions,
      loadingMoreTransactions,
      transactionsError,
      totalTransactionsCount,
      txMutationVersion,
      budgets,
      goals,
      recurringTransactions,
      auditLogs,
      loadingWorkspaceData,
      canManageFinance,
      canApprove,
      isWorkspaceAdmin,
      loadMoreTransactions,
      fetchPeriodTransactions,
      switchWorkspace,
      createWorkspace,
      addAccount,
      editAccount,
      reconcileAccount,
      inspectAccountDeletion,
      removeAccount,
      addCategory,
      editCategory,
      inspectCategoryRemoval,
      removeCategory,
      seedDefaultCategories,
      addTransaction,
      editTransaction,
      removeTransaction,
      inspectClearAllTransactions,
      clearAllTransactions,
      reviewTransaction,
      addBudget,
      editBudget,
      removeBudget,
      addGoal,
      editGoal,
      removeGoal,
      fetchGoalDeposits,
      addGoalDeposit,
      removeGoalDeposit,
      addRecurringTransaction,
      editRecurringTransaction,
      removeRecurringTransaction,
      executeRecurringTransaction,
    }),
    [
      workspaceRefs,
      activeWorkspaceId,
      activeWorkspace,
      memberRole,
      members,
      accounts,
      categories,
      transactions,
      pendingTransactions,
      hasMoreTransactions,
      loadingMoreTransactions,
      transactionsError,
      totalTransactionsCount,
      txMutationVersion,
      budgets,
      goals,
      recurringTransactions,
      auditLogs,
      loadingWorkspaceData,
      canManageFinance,
      canApprove,
      isWorkspaceAdmin,
      loadMoreTransactions,
      fetchPeriodTransactions,
      switchWorkspace,
      createWorkspace,
      addAccount,
      editAccount,
      reconcileAccount,
      inspectAccountDeletion,
      removeAccount,
      addCategory,
      editCategory,
      inspectCategoryRemoval,
      removeCategory,
      seedDefaultCategories,
      addTransaction,
      editTransaction,
      removeTransaction,
      inspectClearAllTransactions,
      clearAllTransactions,
      reviewTransaction,
      addBudget,
      editBudget,
      removeBudget,
      addGoal,
      editGoal,
      removeGoal,
      fetchGoalDeposits,
      addGoalDeposit,
      removeGoalDeposit,
      addRecurringTransaction,
      editRecurringTransaction,
      removeRecurringTransaction,
      executeRecurringTransaction,
    ]
  );

  return (
    <WorkspaceContext.Provider value={contextValue}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace harus digunakan di dalam WorkspaceProvider');
  return ctx;
}
