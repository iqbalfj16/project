import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRecurringExecutionPlan,
  computeNextRunDate,
  countRecurringDue,
  isRecurringDue,
} from '../src/utils/recurringUtils';
import {
  disableAppLock,
  enableAppLockPin,
  generateSaltHex,
  hashPin,
  shouldTriggerAutoLock,
  verifyAndTrackAppLockAttempt,
  verifyPin,
} from '../src/utils/appLock';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  type BackupDataPayload,
} from '../src/utils/encryptedBackup';
import { generateWorkspaceNotifications } from '../src/utils/notificationEngine';
import type { RecurringTransaction } from '../src/types/finance';

// Mock minimal localStorage for Node unit test environment
function installLocalStorageMock() {
  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
  });
  return mockStorage;
}

test('Phase 3.1: computeNextRunDate handles month-end clamping and leap years without drift', () => {
  assert.equal(computeNextRunDate('2026-01-31', 'DAILY'), '2026-02-01');
  assert.equal(computeNextRunDate('2026-01-31', 'WEEKLY'), '2026-02-07');
  // Non-leap Feb clamps 31 -> 28, then anchorDay=31 restores 31 in March
  assert.equal(computeNextRunDate('2026-01-31', 'MONTHLY', 31), '2026-02-28');
  assert.equal(computeNextRunDate('2026-02-28', 'MONTHLY', 31), '2026-03-31');
  // Leap year Feb 2024 clamps 31 -> 29
  assert.equal(computeNextRunDate('2024-01-31', 'MONTHLY', 31), '2024-02-29');
  // Yearly leap Feb 29 -> 2025 Feb 28
  assert.equal(computeNextRunDate('2024-02-29', 'YEARLY', 29), '2025-02-28');
});

test('Phase 3.2: buildRecurringExecutionPlan prevents duplicate cycle execution and paused runs', () => {
  const base: RecurringTransaction = {
    id: 'rec_wifi_123456',
    workspaceId: 'ws_1',
    title: 'Internet Fiber',
    type: 'EXPENSE',
    amount: 350_000,
    accountId: 'acc_bca',
    categoryId: 'cat_util',
    categoryName: 'Tagihan Listrik/Air',
    paymentMethod: 'Transfer Bank',
    frequency: 'MONTHLY',
    startDate: '2026-11-30',
    nextRunDate: '2026-11-30',
    status: 'ACTIVE',
    createdBy: 'uid_1',
    createdByName: 'Owner Test',
  };

  assert.equal(isRecurringDue(base, '2026-12-01'), true);
  assert.equal(countRecurringDue([base], '2026-11-29'), 0);

  const plan = buildRecurringExecutionPlan(base, '2026-12-01');
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.equal(plan.plan.executedDate, '2026-11-30');
    assert.equal(plan.plan.nextRunDate, '2026-12-30');
    assert.equal(plan.plan.transactionPayload.amount, 350_000);
    assert.equal(plan.plan.transactionPayload.referenceNumber, 'REC-i_123456-2026-11-30');
  }

  // Same executedDate must be rejected idempotently
  const dup = buildRecurringExecutionPlan(
    { ...base, lastExecutedDate: '2026-11-30' },
    '2026-12-01'
  );
  assert.equal(dup.ok, false);

  // Paused schedule rejected
  const paused = buildRecurringExecutionPlan({ ...base, status: 'PAUSED' }, '2026-12-01');
  assert.equal(paused.ok, false);
});

test('Phase 3.3: App Lock PBKDF2-SHA256 PIN hashing, lockout after 5 bad attempts, and auto-lock timeout', async () => {
  installLocalStorageMock();
  const uid = 'uid_pin_test';
  const salt = generateSaltHex(16);
  const hash = await hashPin('246810', salt);
  assert.equal(hash.length, 64);
  assert.equal(await verifyPin('246810', hash, salt), true);
  assert.equal(await verifyPin('000000', hash, salt), false);

  const cfg = await enableAppLockPin(uid, '246810', {
    autoLockSeconds: 60,
    privacyScreenEnabled: true,
    biometricEnabled: true,
  });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.biometricEnabled, true);

  // 4 bad tries -> decrementing attempts
  for (let i = 1; i <= 4; i += 1) {
    const res = await verifyAndTrackAppLockAttempt(uid, '999999', 1_000_000);
    assert.equal(res.ok, false);
    assert.equal(res.remainingAttempts, 5 - i);
    assert.equal(res.lockedOutRemainingSec, 0);
  }

  // 5th bad try triggers 30s lockout
  const fifth = await verifyAndTrackAppLockAttempt(uid, '999999', 1_000_000);
  assert.equal(fifth.ok, false);
  assert.equal(fifth.lockedOutRemainingSec, 30);

  // Correct PIN while locked out is still rejected
  const blockedCorrect = await verifyAndTrackAppLockAttempt(uid, '246810', 1_010_000);
  assert.equal(blockedCorrect.ok, false);
  assert.ok(blockedCorrect.lockedOutRemainingSec > 0);

  // Correct PIN after lockout expires unlocks cleanly
  const unlocked = await verifyAndTrackAppLockAttempt(uid, '246810', 1_035_000);
  assert.equal(unlocked.ok, true);

  // Auto-lock timing tests
  assert.equal(shouldTriggerAutoLock(cfg, 10_000, 30_000), false); // 20s < 60s
  assert.equal(shouldTriggerAutoLock(cfg, 10_000, 75_000), true); // 65s >= 60s
  assert.equal(shouldTriggerAutoLock({ ...cfg, autoLockSeconds: 0 }, 10_000, 10_100), true);

  const disabled = disableAppLock(uid);
  assert.equal(disabled.enabled, false);
});

test('Phase 3.4: AES-256-GCM Encrypted Backup encrypts, verifies SHA-256 integrity, and rejects tampering/wrong passphrases', async () => {
  const samplePayload: BackupDataPayload = {
    schemaVersion: 1,
    exportedAt: '2026-12-13T12:00:00.000Z',
    sourceWorkspace: {
      name: 'Keuangan Utama',
      type: 'PERSONAL',
      approvalThreshold: 0,
    },
    accounts: [
      {
        sourceId: 'acc_1',
        name: 'BCA Utama',
        accountType: 'BANK',
        initialBalance: 5_000_000,
        currentBalance: 4_850_000,
        status: 'ACTIVE',
      },
    ],
    categories: [
      {
        sourceId: 'cat_1',
        name: 'Makan',
        type: 'EXPENSE',
        isActive: true,
      },
    ],
    budgets: [],
    goals: [],
    recurringTransactions: [],
    transactions: [
      {
        type: 'EXPENSE',
        accountSourceId: 'acc_1',
        categorySourceId: 'cat_1',
        categoryName: 'Makan',
        description: 'Makan Siang',
        amount: 150_000,
        transactionDate: '2026-12-13',
        approvalStatus: 'APPROVED',
      },
    ],
  };

  const envelope = await encryptBackupPayload(samplePayload, 'PassphraseRahasia#2026');
  assert.equal(envelope.format, 'financehub-encrypted-backup');
  assert.equal(envelope.cipher, 'AES-256-GCM');

  const rawJson = JSON.stringify(envelope);
  const decrypted = await decryptBackupPayload(rawJson, 'PassphraseRahasia#2026');
  assert.equal(decrypted.sourceWorkspace.name, 'Keuangan Utama');
  assert.equal(decrypted.transactions.length, 1);
  assert.equal(decrypted.transactions[0].amount, 150_000);

  // Wrong passphrase fails
  await assert.rejects(
    () => decryptBackupPayload(rawJson, 'SalahPassphrase'),
    /Kata sandi backup salah|rusak/i
  );

  // Tampered integrity digest fails
  const tamperedDigest = JSON.stringify({
    ...envelope,
    digestSha256: '0'.repeat(64),
  });
  await assert.rejects(
    () => decryptBackupPayload(tamperedDigest, 'PassphraseRahasia#2026'),
    /Integritas checksum/i
  );
});

test('Phase 3.5: Notification engine prioritizes critical, warning, and info alerts deterministically', () => {
  const notifs = generateWorkspaceNotifications({
    todayISO: '2026-12-13',
    canApprove: true,
    pendingTransactions: [
      {
        id: 'tx_p1',
        workspaceId: 'ws_1',
        type: 'EXPENSE',
        accountId: 'acc_1',
        description: 'Pengadaan Alat',
        amount: 2_000_000,
        transactionDate: '2026-12-13',
        approvalStatus: 'PENDING',
        createdBy: 'u2',
        createdByName: 'Staff',
      },
    ],
    transactions: [
      {
        id: 'tx_e1',
        workspaceId: 'ws_1',
        type: 'EXPENSE',
        accountId: 'acc_1',
        categoryId: 'cat_1',
        categoryName: 'Makan',
        description: 'Makan Malam',
        amount: 250_000,
        transactionDate: '2026-12-13',
        approvalStatus: 'APPROVED',
        createdBy: 'u1',
        createdByName: 'Owner',
      },
    ],
    budgets: [
      {
        id: 'b_1',
        workspaceId: 'ws_1',
        categoryId: 'cat_1',
        categoryName: 'Makan',
        period: 'MONTHLY',
        allocatedAmount: 200_000,
        status: 'ACTIVE',
        createdBy: 'u1',
      },
    ],
    goals: [
      {
        id: 'g_1',
        workspaceId: 'ws_1',
        name: 'Dana Liburan',
        iconKey: 'PLANE',
        color: '#3B82F6',
        targetAmount: 10_000_000,
        currentAmount: 6_000_000,
        monthlyPlanAmount: 1_000_000,
        depositCount: 3,
        storageMode: 'EXTERNAL',
        targetDate: '2026-12-20',
        status: 'ACTIVE',
        createdBy: 'u1',
      },
    ],
    recurringTransactions: [
      {
        id: 'r_1',
        workspaceId: 'ws_1',
        title: 'Sewa Server',
        type: 'EXPENSE',
        amount: 500_000,
        accountId: 'acc_1',
        frequency: 'MONTHLY',
        startDate: '2026-11-13',
        nextRunDate: '2026-12-13',
        status: 'ACTIVE',
        createdBy: 'u1',
        createdByName: 'Owner',
      },
    ],
    dailyAllowanceSettings: {
      uid: 'u1',
      monthlyIncome: 6_000_000,
      fixedExpenses: 2_000_000,
      savingsTarget: 1_000_000,
      dailyLimitOverride: 100_000,
      carryOverEnabled: false,
      warnThresholdPct: 80,
      isEnabled: true,
      excludedCategoryIds: [],
    },
  });

  assert.ok(notifs.length >= 5);
  // Critical alerts come before warning and info
  assert.equal(notifs[0].severity, 'critical');
  assert.equal(notifs[notifs.length - 1].severity, 'info');
  assert.ok(notifs.some((n) => n.category === 'DAILY_ALLOWANCE' && n.severity === 'critical'));
  assert.ok(notifs.some((n) => n.category === 'BUDGET' && n.severity === 'critical'));
  assert.ok(notifs.some((n) => n.category === 'APPROVAL'));
  assert.ok(notifs.some((n) => n.category === 'RECURRING'));
  assert.ok(notifs.some((n) => n.category === 'GOAL'));
});

test('Phase 3.6: Security rules, Android privacy screen, and Phase 3 views are wired cleanly', () => {
  const root = process.cwd();
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/recurringTransactions\/\{recurringId\}/);
  assert.match(rules, /function isValidRecurringTransaction\(data\)/);
  assert.match(
    rules,
    /allow delete:\s*if isSignedIn\(\) && isValidId\(userId\) && isOwner\(userId\)/
  );

  const pluginJava = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/id/financehub/app/FinanceHubDevicePlugin.java'),
    'utf8'
  );
  assert.match(pluginJava, /public void setPrivacyScreen\(PluginCall call\)/);
  assert.match(pluginJava, /clearFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\)/);
  assert.equal(pluginJava.includes('addFlags(WindowManager.LayoutParams.FLAG_SECURE)'), false);
  assert.match(pluginJava, /BiometricPrompt/);

  const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.match(serverTs, /\/api\/recurring\/evaluate/);
  assert.match(serverTs, /requireAiAuth/);

  const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appTsx, /AppLockGate/);
  assert.match(appTsx, /privacyCurtainVisible/);
  assert.match(appTsx, /OnboardingModal/);
  assert.match(appTsx, /ReportsView/);
  assert.match(appTsx, /NotificationsView/);

  const appLockGateTsx = fs.readFileSync(
    path.join(root, 'src/components/auth/AppLockGate.tsx'),
    'utf8'
  );
  assert.match(appLockGateTsx, /Fingerprint/);
  assert.match(appLockGateTsx, /authenticateWithBiometric/);

  const profileTsx = fs.readFileSync(
    path.join(root, 'src/components/profile/ProfileSettingsView.tsx'),
    'utf8'
  );
  assert.match(profileTsx, /deleteUserAccountAndPersonalData/);
  assert.match(profileTsx, /buildEncryptedWorkspaceBackup/);
  assert.match(profileTsx, /setNativePrivacyScreen/);
  assert.match(profileTsx, /profile-avatar-file/);
  assert.match(profileTsx, /handleToggleBiometric/);
});
