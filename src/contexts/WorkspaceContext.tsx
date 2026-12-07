import {
  createContext,
  useContext,
  useEffect,
  useMemo,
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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createBudgetRecord,
  createCategoryRecord,
  createFinancialAccount,
  createTransactionRecord,
  createWorkspaceRecord,
  deleteTransactionRecord,
  processTransactionApproval,
  reconcileAccountBalanceRecord,
  seedIndonesianDefaultCategories,
  updateCategoryRecord,
  updateFinancialAccountRecord,
  updateTransactionRecord,
  updateUserProfileData,
} from '../services/workspaceService';
import type {
  AccountType,
  AuditLog,
  Budget,
  BudgetPeriod,
  Category,
  CategoryType,
  FinancialAccount,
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
  budgets: Budget[];
  auditLogs: AuditLog[];
  loadingWorkspaceData: boolean;
  canManageFinance: boolean;
  canApprove: boolean;
  isWorkspaceAdmin: boolean;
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
  ) => Promise<{ adjusted: boolean; difference: number }>;
  addCategory: (payload: { name: string; type: CategoryType; color?: string }) => Promise<string>;
  editCategory: (
    category: Category,
    updates: { name?: string; type?: CategoryType; color?: string; isActive?: boolean }
  ) => Promise<void>;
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
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { authReady, firebaseUser, userProfile } = useAuth();
  const [workspaceRefs, setWorkspaceRefs] = useState<UserWorkspaceRef[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingWorkspaceData, setLoadingWorkspaceData] = useState(false);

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
      setTransactions([]);
      setBudgets([]);
      setAuditLogs([]);
      setLoadingWorkspaceData(false);
      return;
    }

    setLoadingWorkspaceData(true);
    const wsId = activeWorkspaceId;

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

    const unsubTransactions = onSnapshot(
      query(
        collection(db, 'workspaces', wsId, 'transactions'),
        orderBy('transactionDate', 'desc'),
        limit(120)
      ),
      (snap) => {
        setTransactions(snap.docs.map((d) => d.data() as Transaction));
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
      unsubTransactions();
      unsubBudgets();
      unsubLogs();
    };
  }, [authReady, uid, emailVerified, activeWorkspaceId]);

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

  const switchWorkspace = async (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    if (uid) {
      await updateUserProfileData(uid, { defaultWorkspaceId: workspaceId });
    }
  };

  const createWorkspace = async (payload: {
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
  };

  const addAccount = async (payload: {
    name: string;
    accountType: AccountType;
    institution?: string;
    initialBalance: number;
  }) => {
    if (!firebaseUser || !activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    return createFinancialAccount(activeWorkspaceId, firebaseUser, currentUserName, payload);
  };

  const editAccount = async (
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
  };

  const reconcileAccount = async (
    account: FinancialAccount,
    actualBalance: number,
    note: string
  ) => {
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
  };

  const addCategory = async (payload: {
    name: string;
    type: CategoryType;
    color?: string;
  }) => {
    if (!firebaseUser || !activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    return createCategoryRecord(activeWorkspaceId, firebaseUser, payload);
  };

  const editCategory = async (
    category: Category,
    updates: { name?: string; type?: CategoryType; color?: string; isActive?: boolean }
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
  };

  const seedDefaultCategories = async () => {
    if (!firebaseUser || !activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    await seedIndonesianDefaultCategories(activeWorkspaceId, firebaseUser);
  };

  const addTransaction = async (payload: {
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
  };

  const editTransaction = async (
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
  };

  const removeTransaction = async (existingTx: Transaction) => {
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
  };

  const reviewTransaction = async (
    txRecord: Transaction,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) => {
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
  };

  const addBudget = async (payload: {
    categoryId: string;
    categoryName: string;
    period: BudgetPeriod;
    allocatedAmount: number;
  }) => {
    if (!firebaseUser || !activeWorkspaceId) {
      throw new Error('Pilih ruang kerja terlebih dahulu.');
    }
    return createBudgetRecord(activeWorkspaceId, firebaseUser, currentUserName, payload);
  };

  return (
    <WorkspaceContext.Provider
      value={{
        workspaceRefs,
        activeWorkspaceId,
        activeWorkspace,
        memberRole,
        members,
        accounts,
        categories,
        transactions,
        budgets,
        auditLogs,
        loadingWorkspaceData,
        canManageFinance,
        canApprove,
        isWorkspaceAdmin,
        switchWorkspace,
        createWorkspace,
        addAccount,
        editAccount,
        reconcileAccount,
        addCategory,
        editCategory,
        seedDefaultCategories,
        addTransaction,
        editTransaction,
        removeTransaction,
        reviewTransaction,
        addBudget,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace harus digunakan di dalam WorkspaceProvider');
  return ctx;
}
