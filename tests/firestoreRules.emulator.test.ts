/**
 * Phase 1.7 — Firestore Security Rules Automated Verification Suite
 *
 * Requires JDK 11+ and Firebase Firestore Emulator:
 *   npx firebase emulators:exec --only firestore "npx tsx --test tests/firestoreRules.emulator.test.ts"
 */
import test, { after, before, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'striking-run-54cnq';
const WORKSPACE_A = 'ws_alpha';
const WORKSPACE_B = 'ws_beta';

const UID_OWNER_A = 'user_owner_a';
const UID_FINANCE_A = 'user_finance_a';
const UID_APPROVER_A = 'user_approver_a';
const UID_MEMBER_A = 'user_member_a';
const UID_OWNER_B = 'user_owner_b';
const UID_UNVERIFIED = 'user_unverified';

let testEnv: RulesTestEnvironment;

function authedDb(uid: string, emailVerified = true, email?: string) {
  return testEnv
    .authenticatedContext(uid, {
      email: email ?? `${uid}@example.com`,
      email_verified: emailVerified,
    })
    .firestore();
}

before(async () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

    // Workspace A & B
    await setDoc(doc(db, 'workspaces', WORKSPACE_A), {
      id: WORKSPACE_A,
      name: 'Workspace Alpha',
      type: 'BUSINESS',
      currency: 'IDR',
      ownerId: UID_OWNER_A,
      approvalThreshold: 1_000_000,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'workspaces', WORKSPACE_B), {
      id: WORKSPACE_B,
      name: 'Workspace Beta',
      type: 'PERSONAL',
      currency: 'IDR',
      ownerId: UID_OWNER_B,
      approvalThreshold: 500_000,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    // Memberships
    const membersA: Array<{ uid: string; role: string }> = [
      { uid: UID_OWNER_A, role: 'OWNER' },
      { uid: UID_FINANCE_A, role: 'FINANCE' },
      { uid: UID_APPROVER_A, role: 'APPROVER' },
      { uid: UID_MEMBER_A, role: 'MEMBER' },
    ];
    for (const m of membersA) {
      await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'members', m.uid), {
        userId: m.uid,
        workspaceId: WORKSPACE_A,
        displayName: m.uid,
        role: m.role,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      });
    }
    await setDoc(doc(db, 'workspaces', WORKSPACE_B, 'members', UID_OWNER_B), {
      userId: UID_OWNER_B,
      workspaceId: WORKSPACE_B,
      displayName: 'Owner B',
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    // Seed accounts & transactions
    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'accounts', 'acc_a_1'), {
      id: 'acc_a_1',
      workspaceId: WORKSPACE_A,
      name: 'BCA Operasional',
      accountType: 'BANK',
      initialBalance: 10_000_000,
      currentBalance: 10_000_000,
      currency: 'IDR',
      ownerId: UID_OWNER_A,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'workspaces', WORKSPACE_B, 'accounts', 'acc_b_1'), {
      id: 'acc_b_1',
      workspaceId: WORKSPACE_B,
      name: 'Mandiri Beta',
      accountType: 'BANK',
      initialBalance: 5_000_000,
      currentBalance: 5_000_000,
      currency: 'IDR',
      ownerId: UID_OWNER_B,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'transactions', 'tx_pending_member'), {
      id: 'tx_pending_member',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Pembelian alat kantor',
      amount: 1_500_000,
      transactionDate: '2026-12-01',
      approvalStatus: 'PENDING',
      createdBy: UID_MEMBER_A,
      createdByName: 'Member A',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'transactions', 'tx_pending_approver'), {
      id: 'tx_pending_approver',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Klaim perjalanan approver',
      amount: 750_000,
      transactionDate: '2026-12-01',
      approvalStatus: 'PENDING',
      createdBy: UID_APPROVER_A,
      createdByName: 'Approver A',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'transactions', 'tx_approved_finance'), {
      id: 'tx_approved_finance',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Langganan cloud',
      amount: 450_000,
      transactionDate: '2026-12-01',
      approvalStatus: 'APPROVED',
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_1'), {
      id: 'log_1',
      workspaceId: WORKSPACE_A,
      userId: UID_OWNER_A,
      userName: 'Owner A',
      action: 'CREATE',
      module: 'TRANSACTIONS',
      recordId: 'tx_approved_finance',
      summary: 'Created transaction',
      createdAt: now,
    });

    await setDoc(doc(db, 'users', UID_OWNER_A, 'budgetSettings', 'daily'), {
      uid: UID_OWNER_A,
      monthlyIncome: 10_000_000,
      fixedExpenses: 3_000_000,
      savingsTarget: 2_000_000,
      carryOverEnabled: true,
      warnThresholdPct: 80,
      isEnabled: true,
      excludedCategoryIds: [],
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'rateLimits', `ai_${UID_OWNER_A}`), {
      generalCount: 1,
      generalWindowStartMs: Date.now(),
    });
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('1. Cross-workspace read/write is denied while same-workspace read succeeds', async () => {
  const ownerB = authedDb(UID_OWNER_B);
  await assertFails(getDoc(doc(ownerB, 'workspaces', WORKSPACE_A)));
  await assertFails(getDoc(doc(ownerB, 'workspaces', WORKSPACE_A, 'accounts', 'acc_a_1')));
  await assertFails(
    setDoc(doc(ownerB, 'workspaces', WORKSPACE_A, 'transactions', 'tx_cross_ws'), {
      id: 'tx_cross_ws',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Cross workspace write',
      amount: 10_000,
      transactionDate: '2026-12-01',
      approvalStatus: 'PENDING',
      createdBy: UID_OWNER_B,
      createdByName: 'Owner B',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  const memberA = authedDb(UID_MEMBER_A);
  await assertSucceeds(getDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'accounts', 'acc_a_1')));
});

test('2. Unauthenticated or unverified user cannot access or mutate workspace accounts', async () => {
  const anonDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anonDb, 'workspaces', WORKSPACE_A, 'accounts', 'acc_a_1')));

  const unverified = authedDb(UID_UNVERIFIED, false);
  await assertFails(
    setDoc(doc(unverified, 'workspaces', WORKSPACE_A, 'accounts', 'acc_unverified'), {
      id: 'acc_unverified',
      workspaceId: WORKSPACE_A,
      name: 'Unverified Account',
      accountType: 'CASH',
      initialBalance: 0,
      currentBalance: 0,
      currency: 'IDR',
      ownerId: UID_UNVERIFIED,
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('3. Member cannot escalate their own role in workspace members collection', async () => {
  const memberA = authedDb(UID_MEMBER_A);
  await assertFails(
    updateDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'members', UID_MEMBER_A), {
      role: 'OWNER',
      updatedAt: serverTimestamp(),
    })
  );

  const ownerA = authedDb(UID_OWNER_A);
  await assertSucceeds(
    updateDoc(doc(ownerA, 'workspaces', WORKSPACE_A, 'members', UID_MEMBER_A), {
      role: 'FINANCE',
      updatedAt: serverTimestamp(),
    })
  );
});

test('4. Approval permission & self-approval guard are enforced', async () => {
  const memberA = authedDb(UID_MEMBER_A);
  await assertFails(
    updateDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_pending_member'), {
      approvalStatus: 'APPROVED',
      approvedBy: UID_MEMBER_A,
      updatedAt: serverTimestamp(),
    })
  );

  // APPROVER cannot self-approve their own request
  const approverA = authedDb(UID_APPROVER_A);
  await assertFails(
    updateDoc(doc(approverA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_pending_approver'), {
      approvalStatus: 'APPROVED',
      approvedBy: UID_APPROVER_A,
      updatedAt: serverTimestamp(),
    })
  );

  // APPROVER can approve Member A's pending transaction
  await assertSucceeds(
    updateDoc(doc(approverA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_pending_member'), {
      approvalStatus: 'APPROVED',
      approvedBy: UID_APPROVER_A,
      updatedAt: serverTimestamp(),
    })
  );
});

test('5. budgetSettings (daily/smart) enforce ownership and strict validation', async () => {
  const ownerB = authedDb(UID_OWNER_B);
  await assertFails(getDoc(doc(ownerB, 'users', UID_OWNER_A, 'budgetSettings', 'daily')));
  await assertFails(
    setDoc(doc(ownerB, 'users', UID_OWNER_A, 'budgetSettings', 'smart'), {
      uid: UID_OWNER_A,
      monthlyNetSalary: 5_000_000,
      needsPct: 50,
      wantsPct: 30,
      savingsPct: 20,
      recipeId: 'balanced',
      categoryJars: {},
      targetType: 'NONE',
      targetName: '',
      targetMonths: 0,
      targetGoalAmount: 0,
      categoryLimits: [],
      applyCategoryLimits: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Invalid Smart Budget percentage sum != 100 must fail
  const ownerA = authedDb(UID_OWNER_A);
  await assertFails(
    setDoc(doc(ownerA, 'users', UID_OWNER_A, 'budgetSettings', 'smart'), {
      uid: UID_OWNER_A,
      monthlyNetSalary: 5_000_000,
      needsPct: 60,
      wantsPct: 30,
      savingsPct: 20,
      recipeId: 'custom',
      categoryJars: {},
      targetType: 'NONE',
      targetName: '',
      targetMonths: 0,
      targetGoalAmount: 0,
      categoryLimits: [],
      applyCategoryLimits: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Valid Smart Budget creation by owner succeeds
  await assertSucceeds(
    setDoc(doc(ownerA, 'users', UID_OWNER_A, 'budgetSettings', 'smart'), {
      uid: UID_OWNER_A,
      monthlyNetSalary: 5_000_000,
      needsPct: 50,
      wantsPct: 30,
      savingsPct: 20,
      recipeId: 'balanced',
      categoryJars: {},
      targetType: 'NONE',
      targetName: '',
      targetMonths: 0,
      targetGoalAmount: 0,
      categoryLimits: [],
      applyCategoryLimits: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('6. auditLogs updates are denied for everyone and deletes require workspace admin role', async () => {
  const ownerA = authedDb(UID_OWNER_A);
  const memberA = authedDb(UID_MEMBER_A);
  const financeA = authedDb(UID_FINANCE_A);

  await assertFails(
    updateDoc(doc(ownerA, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_1'), {
      summary: 'Tampered log',
    })
  );
  await assertFails(deleteDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_1')));
  await assertFails(deleteDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_1')));
  await assertSucceeds(deleteDoc(doc(ownerA, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_1')));

  await assertSucceeds(
    setDoc(doc(ownerA, 'workspaces', WORKSPACE_A, 'auditLogs', 'log_2'), {
      id: 'log_2',
      workspaceId: WORKSPACE_A,
      userId: UID_OWNER_A,
      userName: 'Owner A',
      action: 'CREATE',
      module: 'BUDGETS',
      recordId: 'b_1',
      summary: 'Valid append log',
      createdAt: serverTimestamp(),
    })
  );
});

test('7. User identity spoofing in createdBy / uid fields is denied', async () => {
  const memberA = authedDb(UID_MEMBER_A);
  await assertFails(
    setDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_spoofed'), {
      id: 'tx_spoofed',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Spoofed creator',
      amount: 50_000,
      transactionDate: '2026-12-01',
      approvalStatus: 'PENDING',
      createdBy: UID_OWNER_A,
      createdByName: 'Owner A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('8. Unauthorized deletion of approved transactions is denied for regular members', async () => {
  const memberA = authedDb(UID_MEMBER_A);
  await assertFails(
    deleteDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_approved_finance'))
  );

  const financeA = authedDb(UID_FINANCE_A);
  await assertSucceeds(
    deleteDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_approved_finance'))
  );
});

test('9. Document ID / workspaceId mismatch inside document payload is rejected', async () => {
  const financeA = authedDb(UID_FINANCE_A);
  await assertFails(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'categories', 'cat_1'), {
      id: 'cat_different',
      workspaceId: WORKSPACE_A,
      name: 'Operasional',
      type: 'EXPENSE',
      isActive: true,
      createdBy: UID_FINANCE_A,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('10. Server-only rateLimits collection is completely inaccessible to client SDKs', async () => {
  const ownerA = authedDb(UID_OWNER_A);
  await assertFails(getDoc(doc(ownerA, 'rateLimits', `ai_${UID_OWNER_A}`)));
  await assertFails(
    setDoc(doc(ownerA, 'rateLimits', `ai_${UID_OWNER_A}`), {
      generalCount: 0,
    })
  );
});

test('11. recurringTransactions enforce active finance membership and valid linked accounts', async () => {
  const memberA = authedDb(UID_MEMBER_A);
  const financeA = authedDb(UID_FINANCE_A);
  const ownerB = authedDb(UID_OWNER_B);

  // Regular member cannot create recurring schedules
  await assertFails(
    setDoc(doc(memberA, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_1'), {
      id: 'rec_1',
      workspaceId: WORKSPACE_A,
      title: 'Langganan Internet',
      type: 'EXPENSE',
      amount: 350_000,
      accountId: 'acc_a_1',
      frequency: 'MONTHLY',
      startDate: '2026-12-01',
      nextRunDate: '2026-12-01',
      status: 'ACTIVE',
      createdBy: UID_MEMBER_A,
      createdByName: 'Member A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Finance member can create valid recurring schedule
  await assertSucceeds(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_1'), {
      id: 'rec_1',
      workspaceId: WORKSPACE_A,
      title: 'Langganan Internet',
      type: 'EXPENSE',
      amount: 350_000,
      accountId: 'acc_a_1',
      frequency: 'MONTHLY',
      startDate: '2026-12-01',
      nextRunDate: '2026-12-01',
      status: 'ACTIVE',
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Cross-workspace user cannot read Workspace A recurring schedule
  await assertFails(
    getDoc(doc(ownerB, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_1'))
  );
});

test('12. Verified owner can delete own user profile & private doc while other users cannot', async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', UID_MEMBER_A), {
      uid: UID_MEMBER_A,
      displayName: 'Member A',
      theme: 'dark',
    });
    await setDoc(doc(db, 'users', UID_MEMBER_A, 'private', 'info'), {
      uid: UID_MEMBER_A,
      email: 'member@example.com',
    });
  });

  const ownerB = authedDb(UID_OWNER_B);
  await assertFails(deleteDoc(doc(ownerB, 'users', UID_MEMBER_A)));
  await assertFails(deleteDoc(doc(ownerB, 'users', UID_MEMBER_A, 'private', 'info')));

  const memberA = authedDb(UID_MEMBER_A);
  await assertSucceeds(deleteDoc(doc(memberA, 'users', UID_MEMBER_A, 'private', 'info')));
  await assertSucceeds(deleteDoc(doc(memberA, 'users', UID_MEMBER_A)));
});

test('13. Workspace invite creation, atomic join, role-escalation rejection, and self-leave', async () => {
  const ownerA = authedDb(UID_OWNER_A);
  const memberA = authedDb(UID_MEMBER_A);
  const ownerB = authedDb(UID_OWNER_B);

  // Regular member cannot create invites for Workspace A
  await assertFails(
    setDoc(doc(memberA, 'workspaceInvites', 'FH8K3P9W2M'), {
      code: 'FH8K3P9W2M',
      workspaceId: WORKSPACE_A,
      workspaceName: 'Keluarga Alpha',
      workspaceType: 'FAMILY',
      role: 'FINANCE',
      status: 'ACTIVE',
      maxUses: 3,
      usedCount: 0,
      createdBy: UID_MEMBER_A,
      createdByName: 'Member A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Owner A creates an invite for Workspace A
  await assertSucceeds(
    setDoc(doc(ownerA, 'workspaceInvites', 'FH8K3P9W2M'), {
      code: 'FH8K3P9W2M',
      workspaceId: WORKSPACE_A,
      workspaceName: 'Keluarga Alpha',
      workspaceType: 'FAMILY',
      role: 'FINANCE',
      status: 'ACTIVE',
      maxUses: 3,
      usedCount: 0,
      createdBy: UID_OWNER_A,
      createdByName: 'Owner A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Owner B cannot join with a higher role ('OWNER') than specified by invite ('FINANCE')
  const escalatedBatch = writeBatch(ownerB);
  escalatedBatch.set(doc(ownerB, 'workspaces', WORKSPACE_A, 'members', UID_OWNER_B), {
    userId: UID_OWNER_B,
    workspaceId: WORKSPACE_A,
    displayName: 'Owner B',
    role: 'OWNER',
    status: 'ACTIVE',
    inviteCode: 'FH8K3P9W2M',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  escalatedBatch.update(doc(ownerB, 'workspaceInvites', 'FH8K3P9W2M'), {
    usedCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertFails(escalatedBatch.commit());

  // Owner B joins atomically with matching FINANCE role and workspaceRef
  const validBatch = writeBatch(ownerB);
  validBatch.set(doc(ownerB, 'workspaces', WORKSPACE_A, 'members', UID_OWNER_B), {
    userId: UID_OWNER_B,
    workspaceId: WORKSPACE_A,
    displayName: 'Owner B',
    role: 'FINANCE',
    status: 'ACTIVE',
    inviteCode: 'FH8K3P9W2M',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  validBatch.set(doc(ownerB, 'users', UID_OWNER_B, 'workspaceRefs', WORKSPACE_A), {
    workspaceId: WORKSPACE_A,
    userId: UID_OWNER_B,
    name: 'Keluarga Alpha',
    type: 'FAMILY',
    role: 'FINANCE',
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  validBatch.update(doc(ownerB, 'workspaceInvites', 'FH8K3P9W2M'), {
    usedCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(validBatch.commit());

  // Joined member can read Workspace A data and leave cleanly
  await assertSucceeds(getDoc(doc(ownerB, 'workspaces', WORKSPACE_A)));
  await assertSucceeds(deleteDoc(doc(ownerB, 'workspaces', WORKSPACE_A, 'members', UID_OWNER_B)));
});

test('14. Hardcoded email no longer grants cross-workspace admin access without /admins/{uid}', async () => {
  const randomEmailUser = authedDb('user_email_spoof', true, 'iqbalfj63@gmail.com');
  await assertFails(getDoc(doc(randomEmailUser, 'workspaces', WORKSPACE_A)));
  await assertFails(getDoc(doc(randomEmailUser, 'workspaces', WORKSPACE_A, 'accounts', 'acc_a_1')));
});

test('15. ADMIN cannot create OWNER or SUPER_ADMIN members but can create non-owner members', async () => {
  const UID_ADMIN_A = 'user_admin_a';
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, 'workspaces', WORKSPACE_A, 'members', UID_ADMIN_A), {
      userId: UID_ADMIN_A,
      workspaceId: WORKSPACE_A,
      displayName: 'Admin A',
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
  });

  const adminA = authedDb(UID_ADMIN_A);
  await assertFails(
    setDoc(doc(adminA, 'workspaces', WORKSPACE_A, 'members', 'user_new_owner'), {
      userId: 'user_new_owner',
      workspaceId: WORKSPACE_A,
      displayName: 'Escalated Owner',
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    setDoc(doc(adminA, 'workspaces', WORKSPACE_A, 'members', 'user_new_sa'), {
      userId: 'user_new_sa',
      workspaceId: WORKSPACE_A,
      displayName: 'Escalated Super Admin',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(adminA, 'workspaces', WORKSPACE_A, 'members', 'user_new_member'), {
      userId: 'user_new_member',
      workspaceId: WORKSPACE_A,
      displayName: 'New Member',
      role: 'FINANCE',
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('16. approvalThreshold is enforced on transaction create and APPROVED amount/type updates', async () => {
  const financeA = authedDb(UID_FINANCE_A);

  // Workspace A approvalThreshold is 1_000_000
  await assertFails(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_over_limit_approved'), {
      id: 'tx_over_limit_approved',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Bypass threshold expense',
      amount: 1_500_000,
      transactionDate: '2026-12-02',
      approvalStatus: 'APPROVED',
      approvedBy: UID_FINANCE_A,
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertSucceeds(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_over_limit_pending'), {
      id: 'tx_over_limit_pending',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Proper pending expense',
      amount: 1_500_000,
      transactionDate: '2026-12-02',
      approvalStatus: 'PENDING',
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertSucceeds(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_at_limit_approved'), {
      id: 'tx_at_limit_approved',
      workspaceId: WORKSPACE_A,
      type: 'EXPENSE',
      accountId: 'acc_a_1',
      description: 'Exact threshold expense',
      amount: 1_000_000,
      transactionDate: '2026-12-02',
      approvalStatus: 'APPROVED',
      approvedBy: UID_FINANCE_A,
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Updating metadata on APPROVED tx succeeds; raising amount above threshold fails
  await assertSucceeds(
    updateDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_approved_finance'), {
      description: 'Langganan cloud (koreksi catatan)',
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    updateDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'transactions', 'tx_approved_finance'), {
      amount: 2_000_000,
      updatedAt: serverTimestamp(),
    })
  );
});

test('17. recurringTransactions update validates TRANSFER toAccountId', async () => {
  const financeA = authedDb(UID_FINANCE_A);
  await assertSucceeds(
    setDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_upd'), {
      id: 'rec_upd',
      workspaceId: WORKSPACE_A,
      title: 'Tagihan Rutin',
      type: 'EXPENSE',
      amount: 200_000,
      accountId: 'acc_a_1',
      frequency: 'MONTHLY',
      startDate: '2026-12-01',
      nextRunDate: '2026-12-01',
      status: 'ACTIVE',
      createdBy: UID_FINANCE_A,
      createdByName: 'Finance A',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertFails(
    updateDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_upd'), {
      type: 'TRANSFER',
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    updateDoc(doc(financeA, 'workspaces', WORKSPACE_A, 'recurringTransactions', 'rec_upd'), {
      type: 'TRANSFER',
      toAccountId: 'acc_a_1',
      updatedAt: serverTimestamp(),
    })
  );
});
