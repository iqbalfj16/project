import type { Timestamp } from 'firebase/firestore';

export type WorkspaceType = 'PERSONAL' | 'FAMILY' | 'BUSINESS';

export type UserRole = 'SUPER_ADMIN' | 'OWNER' | 'ADMIN' | 'FINANCE' | 'APPROVER' | 'MEMBER';

export type AccountType = 'BANK' | 'CASH' | 'EWALLET' | 'INVESTMENT' | 'OTHER';

export type TransactionType =
  | 'INCOME'
  | 'EXPENSE'
  | 'TRANSFER'
  | 'REFUND'
  | 'DEBT_PAYMENT'
  | 'RECEIVABLE_PAYMENT'
  | 'ADJUSTMENT';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type CategoryType = 'INCOME' | 'EXPENSE';

export type BudgetPeriod = 'MONTHLY' | 'ANNUAL';

export type ThemeMode = 'light' | 'dark';

export type DateFilterPreset =
  'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH' | 'LAST_MONTH' | 'YEAR' | 'CUSTOM';

export type AppPage =
  | 'dashboard'
  | 'transactions'
  | 'add-transaction'
  | 'accounts'
  | 'categories'
  | 'budgets'
  | 'workspaces'
  | 'approvals'
  | 'debts'
  | 'receivables'
  | 'installments'
  | 'assets'
  | 'goals'
  | 'bills'
  | 'reports'
  | 'documents'
  | 'notifications'
  | 'finance-ai'
  | 'users'
  | 'audit-trail'
  | 'profile';

/**
 * Synced directly with firebase-blueprint.json boundary rules.
 */
export const SCHEMA_LIMITS = {
  idRegex: /^[a-zA-Z0-9_-]+$/,
  idMaxLength: 128,
  displayNameMaxLength: 100,
  photoUrlMaxLength: 500,
  emailMaxLength: 160,
  phoneMaxLength: 30,
  workspaceNameMaxLength: 80,
  workspaceDescriptionMaxLength: 240,
  accountNameMaxLength: 80,
  institutionMaxLength: 80,
  categoryNameMaxLength: 60,
  categoryIconMaxLength: 16,
  transactionDescriptionMaxLength: 240,
  paymentMethodMaxLength: 40,
  referenceNumberMaxLength: 64,
  rejectionReasonMaxLength: 240,
  auditSummaryMaxLength: 240,
  targetNameMaxLength: 80,
  goalNameMaxLength: 80,
  goalNoteMaxLength: 240,
  recurringTitleMaxLength: 80,
  recurringNoteMaxLength: 240,
  maxExcludedCategories: 50,
  maxSmartBudgetCategories: 50,
  maxSmartBudgetJarEntries: 100,
} as const;

export type DailyAllowanceStatus = 'SAFE' | 'WARNING' | 'OVER';

export interface DailyAllowanceSettings {
  uid: string;
  monthlyIncome: number;
  fixedExpenses: number;
  savingsTarget: number;
  dailyLimitOverride?: number;
  carryOverEnabled: boolean;
  warnThresholdPct: number;
  isEnabled: boolean;
  excludedCategoryIds: string[];
  workspaceId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SmartBudgetJar = 'NEEDS' | 'WANTS' | 'NON_SPENDING';
export type SmartBudgetTargetType = 'EMERGENCY_FUND' | 'VACATION' | 'HOME' | 'CUSTOM' | 'NONE';
export type SmartBudgetRecipeId = 'balanced' | 'saver' | 'urban' | 'debt_free' | 'custom';

export interface SmartBudgetCategoryAllocation {
  categoryId: string;
  categoryName: string;
  jar: 'NEEDS' | 'WANTS';
  allocatedAmount: number;
  enabled: boolean;
}

export interface SmartBudgetSettings {
  uid: string;
  monthlyNetSalary: number;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  recipeId: SmartBudgetRecipeId;
  categoryJars: Record<string, SmartBudgetJar>;
  targetType: SmartBudgetTargetType;
  targetName: string;
  targetMonths: number;
  targetGoalAmount: number;
  categoryLimits: SmartBudgetCategoryAllocation[];
  applyCategoryLimits: boolean;
  workspaceId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  defaultWorkspaceId?: string;
  theme: ThemeMode;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserWorkspaceRef {
  workspaceId: string;
  userId: string;
  name: string;
  type: WorkspaceType;
  role: UserRole;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Workspace {
  id: string;
  name: string;
  type: WorkspaceType;
  description?: string;
  currency: 'IDR';
  ownerId: string;
  approvalThreshold: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type InviteRole = 'ADMIN' | 'FINANCE' | 'APPROVER' | 'MEMBER';

export interface WorkspaceMember {
  userId: string;
  workspaceId: string;
  displayName: string;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED';
  inviteCode?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceInvite {
  code: string;
  workspaceId: string;
  workspaceName: string;
  workspaceType: WorkspaceType;
  role: InviteRole;
  status: 'ACTIVE' | 'REVOKED';
  maxUses: number;
  usedCount: number;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FinancialAccount {
  id: string;
  workspaceId: string;
  name: string;
  accountType: AccountType;
  institution?: string;
  initialBalance: number;
  currentBalance: number;
  currency: 'IDR';
  ownerId: string;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Category {
  id: string;
  workspaceId: string;
  name: string;
  type: CategoryType;
  icon?: string;
  color?: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Transaction {
  id: string;
  workspaceId: string;
  type: TransactionType;
  adjustmentDirection?: 'INCREASE' | 'DECREASE';
  beforeBalance?: number;
  afterBalance?: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  categoryName?: string;
  description: string;
  amount: number;
  transactionDate: string; // YYYY-MM-DD
  paymentMethod?: string;
  referenceNumber?: string;
  approvalStatus: ApprovalStatus;
  approvedBy?: string;
  rejectionReason?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Budget {
  id: string;
  workspaceId: string;
  categoryId: string;
  categoryName: string;
  period: BudgetPeriod;
  allocatedAmount: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuditLog {
  id: string;
  workspaceId: string;
  userId: string;
  userName: string;
  action: string;
  module: string;
  recordId: string;
  summary: string;
  createdAt?: Timestamp;
}

export type GoalStorageMode = 'WALLET' | 'EXTERNAL';
export type GoalStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type GoalIconKey =
  'SHIELD' | 'PLANE' | 'HOME' | 'CAR' | 'HEART' | 'GRADUATION' | 'WALLET' | 'STAR';

export interface SavingsGoal {
  id: string;
  workspaceId: string;
  name: string;
  iconKey: GoalIconKey;
  color: string;
  targetAmount: number;
  currentAmount: number;
  monthlyPlanAmount: number;
  storageMode: GoalStorageMode;
  linkedAccountId?: string;
  linkedAccountName?: string;
  targetDate?: string;
  note?: string;
  depositCount: number;
  status: GoalStatus;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GoalDeposit {
  id: string;
  workspaceId: string;
  goalId: string;
  amount: number;
  depositDate: string; // YYYY-MM-DD
  sourceAccountId?: string;
  sourceAccountName?: string;
  transactionId?: string;
  note?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp;
}

export type RecurringFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurringStatus = 'ACTIVE' | 'PAUSED';

export interface RecurringTransaction {
  id: string;
  workspaceId: string;
  title: string;
  type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  amount: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  categoryName?: string;
  paymentMethod?: string;
  frequency: RecurringFrequency;
  startDate: string; // YYYY-MM-DD
  nextRunDate: string; // YYYY-MM-DD
  lastExecutedDate?: string; // YYYY-MM-DD
  status: RecurringStatus;
  autoPost?: boolean;
  note?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
