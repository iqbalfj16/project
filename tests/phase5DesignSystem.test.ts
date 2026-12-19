import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import {
  Button,
  Card,
  ChartCard,
  Chip,
  CurrencyInput,
  FH_CHART_THEME,
  FH_DESIGN_TOKENS,
  MoneyText,
  PageHeader,
  SegmentedControl,
  StatTile,
  StatusLabel,
} from '../src/components/ui/DesignSystem';
import {
  formatCompactIDR,
  formatIDR,
  formatRupiahInput,
  parseRupiahInput,
} from '../src/utils/formatters';

function setupDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://financehub.local/',
  });
  const win = dom.window;
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLButtonElement: win.HTMLButtonElement,
    Element: win.Element,
    Node: win.Node,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
  });
  return dom;
}

function collectComponentFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectComponentFiles(full));
    } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

test('Phase 5.3: Rupiah formatting follows exact Rp 1.250.000 / -Rp 1.250.000 standard with space after Rp', () => {
  assert.equal(formatIDR(1_250_000), 'Rp 1.250.000');
  assert.equal(formatIDR(-1_250_000), '-Rp 1.250.000');
  assert.equal(formatIDR(0), 'Rp 0');
  assert.equal(formatIDR(950), 'Rp 950');
  assert.equal(formatIDR(12_345_678.4), 'Rp 12.345.678');
  assert.ok(formatIDR(1_250_000).startsWith('Rp '));

  assert.equal(formatCompactIDR(1_250_000), 'Rp 1,3 Jt');
  assert.equal(formatCompactIDR(-50_000), '-Rp 50 Rb');
  assert.equal(formatCompactIDR(0), 'Rp 0');

  // Interactive CurrencyInput helpers
  assert.equal(formatRupiahInput('1500000'), 'Rp 1.500.000');
  assert.equal(formatRupiahInput(0), '');
  assert.equal(formatRupiahInput(0, { emptyWhenZero: false }), 'Rp 0');
  assert.equal(formatRupiahInput('-250000', { allowNegative: true }), '-Rp 250.000');
  assert.equal(formatRupiahInput('-', { allowNegative: true }), '-Rp ');
  assert.equal(parseRupiahInput('Rp 1.500.000'), 1_500_000);
  assert.equal(parseRupiahInput('-Rp 250.000', true), -250_000);
  assert.equal(parseRupiahInput('-', true), 0);
});

test('Phase 5.2: Centralized design tokens preserve brand, exact light/dark palette, 16px/12px radii, and Plus Jakarta Sans', () => {
  assert.equal(FH_DESIGN_TOKENS.brand.name, 'FINANCE HUB');
  assert.equal(FH_DESIGN_TOKENS.brand.subtitle, 'Manajemen Keuangan');
  assert.equal(FH_DESIGN_TOKENS.brand.monogram, 'FH');

  assert.equal(FH_DESIGN_TOKENS.surfaces.light.canvas, '#F6F8FB');
  assert.equal(FH_DESIGN_TOKENS.surfaces.light.level2, '#FFFFFF');
  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.canvas, '#0A1020');
  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.level2, '#111A2E');

  assert.equal(FH_DESIGN_TOKENS.colors.primary.light, '#1D4ED8');
  assert.equal(FH_DESIGN_TOKENS.colors.primary.dark, '#60A5FA');
  assert.equal(FH_DESIGN_TOKENS.colors.mint.light, '#047857');
  assert.equal(FH_DESIGN_TOKENS.colors.mint.dark, '#34D399');
  assert.equal(FH_DESIGN_TOKENS.colors.coral.light, '#BE123C');
  assert.equal(FH_DESIGN_TOKENS.colors.coral.dark, '#FB7185');
  assert.equal(FH_DESIGN_TOKENS.colors.amber.light, '#B45309');
  assert.equal(FH_DESIGN_TOKENS.colors.amber.dark, '#FBBF24');

  assert.equal(FH_DESIGN_TOKENS.radius.card, '16px');
  assert.equal(FH_DESIGN_TOKENS.radius.button, '12px');

  assert.equal(FH_DESIGN_TOKENS.spacing.baseUnitPx, 4);
  assert.deepEqual([...FH_DESIGN_TOKENS.spacing.scale], [4, 8, 12, 16, 20, 24, 32, 40, 48]);
  assert.equal(FH_DESIGN_TOKENS.typography.display, 'Plus Jakarta Sans');
  assert.equal(FH_DESIGN_TOKENS.typography.body, 'Plus Jakarta Sans');
  assert.equal(FH_DESIGN_TOKENS.typography.mono, 'Plus Jakarta Sans');

  assert.equal(FH_CHART_THEME.income, '#34D399');
  assert.equal(FH_CHART_THEME.expense, '#FB7185');
  assert.ok(FH_CHART_THEME.palette.includes('#1D4ED8'));
});

test('Phase 5.1/5.3: Source hygiene eliminates shadow-2xl clutter and unspaced Rp0 literals across components', () => {
  const componentFiles = collectComponentFiles(path.resolve(process.cwd(), 'src/components'));
  const offendersShadow: string[] = [];
  const offendersUnspacedRp: string[] = [];

  for (const filePath of componentFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    if (content.includes('shadow-2xl')) {
      offendersShadow.push(path.relative(process.cwd(), filePath));
    }
    if (/\bRp\d/.test(content)) {
      offendersUnspacedRp.push(path.relative(process.cwd(), filePath));
    }
  }

  assert.deepEqual(offendersShadow, [], 'No excessive shadow-2xl utility should remain');
  assert.deepEqual(offendersUnspacedRp, [], 'No unspaced "Rp0" literal should remain in UI copy');

  const cssContent = fs
    .readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8')
    .toLowerCase();
  assert.ok(cssContent.includes('.dark'));
  assert.ok(cssContent.includes(':root'));
  assert.ok(cssContent.includes('.fh-surface-modal'));
  assert.ok(cssContent.includes('#f6f8fb'));
  assert.ok(cssContent.includes('#0a1020'));
  assert.ok(cssContent.includes('#111a2e'));
  assert.ok(cssContent.includes('#475569'));
  assert.ok(cssContent.includes('#a7b4c8'));
});

test('Phase 5.2: DesignSystem UI primitives render tabular monetary figures, 48dp targets, and zero-pill status indicators', async () => {
  const dom = setupDom();
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);

  await act(async () => {
    root.render(
      createElement(
        'div',
        null,
        createElement(PageHeader, {
          title: 'Ringkasan Kekayaan',
          subtitle: 'FINANCE HUB · Manajemen Keuangan',
          actions: createElement(Button, { variant: 'gold', size: 'sm' }, 'Laporan'),
        }),
        createElement(Card, {
          variant: 'gold',
          padding: 'md',
          children: createElement(
            'div',
            null,
            createElement(MoneyText, { amount: 1_250_000, showSign: true, tone: 'positive' }),
            createElement(StatusLabel, { label: 'Disetujui', tone: 'mint' }),
            createElement(Chip, { tone: 'neutral', children: 'Statis' }),
            createElement(Chip, { tone: 'electric', onClick: () => {}, children: 'Filter Aktif' })
          ),
        }),
        createElement(StatTile, {
          label: 'Arus Kas',
          value: formatIDR(-1_250_000),
          tone: 'negative',
          deltaText: '-Rp 250 Rb',
          deltaTone: 'negative',
        }),
        createElement(ChartCard, {
          title: 'Grafik Uji',
          action: createElement(SegmentedControl<'a' | 'b'>, {
            value: 'a',
            onChange: () => {},
            options: [
              { value: 'a', label: 'Bulanan' },
              { value: 'b', label: 'Tahunan' },
            ],
          }),
          children: createElement('div', null, 'Isi Grafik'),
        })
      )
    );
  });

  const text = container.textContent ?? '';
  assert.ok(text.includes('+Rp 1.250.000'));
  assert.ok(text.includes('-Rp 1.250.000'));
  assert.ok(text.includes('Disetujui'));

  const staticTag = Array.from(container.querySelectorAll('span')).find(
    (el) => el.textContent === 'Statis'
  );
  assert.ok(staticTag);
  assert.ok(
    !staticTag.className.includes('rounded-full'),
    'Static tags must follow zero-pill rule'
  );

  const interactiveBtn = Array.from(container.querySelectorAll('button')).find((el) =>
    el.textContent?.includes('Filter Aktif')
  );
  assert.ok(interactiveBtn);
  assert.ok(interactiveBtn.className.includes('min-h-[48px]'));
  assert.ok(interactiveBtn.className.includes('rounded-[12px]'));

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test('Step 1 Navigation: AppShell enforces 5 bottom tabs, removes mobile header Catat, keeps >=12px font, and preserves all routes', () => {
  const appShellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/layout/AppShell.tsx'),
    'utf8'
  );
  assert.ok(appShellSrc.includes('<span>Beranda</span>') || appShellSrc.includes('>Beranda<'));
  assert.ok(appShellSrc.includes('Transaksi'));
  assert.ok(appShellSrc.includes('>Catat<'));
  assert.ok(appShellSrc.includes('>Rencana<'));
  assert.ok(appShellSrc.includes('>Lainnya<'));

  // Mobile header quick-add button must be desktop-only (hidden md:inline-flex)
  assert.ok(appShellSrc.includes('className="hidden md:inline-flex min-h-[48px]'));
  assert.equal(appShellSrc.includes('<span className="sm:hidden">Catat</span>'), false);

  // No sub-12px micro text in navigation
  assert.equal(/text-\[(?:9|10|11)px\]/.test(appShellSrc), false);

  // Rencana & Lainnya menu coverage
  assert.ok(appShellSrc.includes("label: 'Smart Budget'"));
  assert.ok(appShellSrc.includes("label: 'Transaksi Berulang'"));
  assert.ok(appShellSrc.includes("label: 'Jejak Audit'"));
  assert.ok(appShellSrc.includes("label: 'Keamanan'"));
  assert.ok(appShellSrc.includes("label: 'Backup & Pulihkan'"));

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes("case 'bills':"));
  assert.ok(appSrc.includes("case 'installments':"));
  assert.ok(appSrc.includes('initialTab="RECURRING"'));
});

test('Step 2 Beranda: DashboardView enforces exact section order, hideable balance, >=12px text, and 48dp controls', () => {
  const dashSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/DashboardView.tsx'),
    'utf8'
  );
  const allowanceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/DailyAllowanceCard.tsx'),
    'utf8'
  );
  const chartsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/DashboardChartsPanel.tsx'),
    'utf8'
  );

  // Exact section order: total saldo -> jatah harian -> hal yang perlu tindakan -> akun -> transaksi terbaru -> grafik
  const idxSaldo = dashSrc.indexOf('aria-label="Ringkasan total saldo"');
  const idxJatah = dashSrc.indexOf('aria-label="Jatah harian"');
  const idxTindakan = dashSrc.indexOf('aria-label="Hal yang perlu tindakan"');
  const idxAkun = dashSrc.indexOf('aria-label="Daftar dan distribusi akun"');
  const idxTransaksi = dashSrc.indexOf('aria-label="Transaksi terbaru"');
  const idxGrafik = dashSrc.indexOf('aria-label="Grafik analisis keuangan"');

  assert.ok(idxSaldo > 0);
  assert.ok(idxSaldo < idxJatah, 'Total Saldo must precede Jatah Harian');
  assert.ok(idxJatah < idxTindakan, 'Jatah Harian must precede Hal yang Perlu Tindakan');
  assert.ok(idxTindakan < idxAkun, 'Hal yang Perlu Tindakan must precede Akun');
  assert.ok(idxAkun < idxTransaksi, 'Akun must precede Transaksi Terbaru');
  assert.ok(idxTransaksi < idxGrafik, 'Transaksi Terbaru must precede Grafik');

  // Hideable balance with TalkBack labels & Rp spacing
  assert.ok(dashSrc.includes('Sembunyikan total saldo'));
  assert.ok(dashSrc.includes('Tampilkan total saldo'));
  assert.ok(dashSrc.includes('Rp ••••••••'));

  // No sub-12px text in Beranda components
  for (const src of [dashSrc, allowanceSrc, chartsSrc]) {
    assert.equal(/text-\[(?:9|10|11)px\]/.test(src), false);
  }

  // Priority 3: beginner quick-start prompt on zero transactions + starter wallet seeding after batch.commit()
  assert.ok(dashSrc.includes('Langkah Awal: Catat Transaksi Pertama'));
  assert.ok(dashSrc.includes('Catat Sekarang'));
  const wsServiceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/workspaceService.ts'),
    'utf8'
  );
  assert.ok(wsServiceSrc.includes('seedStarterPersonalWalletAndCategories'));
  assert.ok(wsServiceSrc.includes("name: 'Dompet Tunai'"));
  const commitIdx = wsServiceSrc.indexOf('await batch.commit();');
  const seedCallIdx = wsServiceSrc.indexOf(
    'await seedStarterPersonalWalletAndCategories(workspaceId, user);'
  );
  assert.ok(
    commitIdx > 0 && seedCallIdx > commitIdx,
    'Starter seeding must run after batch.commit() so members/{uid} exists for Firestore rules'
  );

  // Priority 5: Mode Sederhana toggle & lightweight DashboardView mode
  const simpleModeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/utils/simpleMode.ts'),
    'utf8'
  );
  assert.ok(simpleModeSrc.includes('fh_simple_mode'));
  assert.ok(simpleModeSrc.includes('useSimpleMode'));
  assert.ok(dashSrc.includes('Mode Sederhana aktif'));
  assert.ok(dashSrc.includes('Tampilkan Grafik'));
  const profileSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileSettingsView.tsx'),
    'utf8'
  );
  assert.ok(profileSrc.includes('Mode Sederhana (Pemula)'));
});

test('Step 3 Catat Transaksi: QuickTransactionModal enforces large nominal, inline category chips, account/date, text/voice/receipt tabs, mandatory AI confirmation, and always-visible Simpan button', () => {
  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/QuickTransactionModal.tsx'),
    'utf8'
  );
  const calcSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/QuickTxCalculatorPanel.tsx'),
    'utf8'
  );
  const smartSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/QuickTxSmartPanel.tsx'),
    'utf8'
  );

  // Input options: Angka, Teks, Suara, Struk
  assert.ok(modalSrc.includes('Angka'));
  assert.ok(modalSrc.includes('Teks'));
  assert.ok(modalSrc.includes('Suara'));
  assert.ok(modalSrc.includes('Struk'));
  assert.ok(smartSrc.includes('<span>Teks</span>'));
  assert.ok(smartSrc.includes('<span>Suara</span>'));
  assert.ok(smartSrc.includes('<span>Struk</span>'));

  // Large nominal, category chips, account & date, and always-visible Simpan footer
  assert.ok(modalSrc.includes('aria-label="Chip kategori transaksi"'));
  assert.ok(modalSrc.includes('Akun & Tanggal'));
  assert.ok(modalSrc.includes('Simpan Perubahan'));
  assert.ok(modalSrc.includes("'Simpan'"));
  assert.ok(modalSrc.includes('min-h-[48px]'));
  assert.ok(modalSrc.includes('rounded-[12px]'));
  assert.ok(modalSrc.includes('rounded-[16px]'));

  // Mandatory AI confirmation gate before saving
  assert.ok(modalSrc.includes('aiReviewPending'));
  assert.ok(modalSrc.includes('aiConfirmed'));
  assert.ok(modalSrc.includes('Wajib Konfirmasi'));
  assert.ok(modalSrc.includes('Konfirmasi Hasil'));

  // Minimum 12px font size across all Catat Transaksi components
  for (const src of [modalSrc, calcSrc, smartSrc]) {
    assert.equal(/text-\[(?:9|10|11)px\]/.test(src), false);
  }
});

test('Step 4 Transaksi: TransactionsView, VirtualizedTransactionList, TransactionDetailModal, and ClearAllTransactionsModal enforce >=12px text, 48dp touch targets, TalkBack labels, and explicit direction/status cues', () => {
  const txViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/TransactionsView.tsx'),
    'utf8'
  );
  const listSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/VirtualizedTransactionList.tsx'),
    'utf8'
  );
  const detailSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/TransactionDetailModal.tsx'),
    'utf8'
  );
  const clearSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/ClearAllTransactionsModal.tsx'),
    'utf8'
  );

  // Quick type filter chips + collapsible advanced filter + preserved tabs
  assert.ok(txViewSrc.includes('aria-label="Filter cepat jenis transaksi"'));
  assert.ok(txViewSrc.includes('Filter Lanjutan'));
  assert.ok(txViewSrc.includes('Buku Mutasi'));
  assert.ok(txViewSrc.includes('Transaksi Berulang'));
  assert.ok(txViewSrc.includes('className="hidden md:inline-flex"'));

  // Virtualized list uses 48dp icon/action targets, TalkBack labels, StatusLabel, and explicit Masuk/Keluar/Transfer cues
  assert.ok(listSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(listSrc.includes('aria-label={`Edit transaksi ${tx.description}`}'));
  assert.ok(listSrc.includes('aria-label={`Hapus transaksi ${tx.description}`}'));
  assert.ok(listSrc.includes('StatusLabel'));
  assert.ok(listSrc.includes("'Transfer' : isPos ? 'Masuk' : 'Keluar'"));

  // Detail modal uses 16px card and explicit direction label
  assert.ok(detailSrc.includes('rounded-[16px]'));
  assert.ok(detailSrc.includes("'Dana Masuk' : 'Dana Keluar'"));

  // Minimum 12px font size across all Step 4 Transaksi components
  for (const src of [txViewSrc, listSrc, detailSrc, clearSrc]) {
    assert.equal(/text-\[(?:9|10|11)px\]/.test(src), false);
  }
});

test('Step 5 Rencana: Budgets, Smart Budget, Goals, and Recurring enforce Rencana navigation, >=12px text, 48dp touch targets, StatusLabel cues, and 16px/12px radii', () => {
  const budgetsViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/BudgetsAndCategoriesView.tsx'),
    'utf8'
  );
  const smartBudgetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/SmartBudgetModal.tsx'),
    'utf8'
  );
  const jarEditorSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/BudgetJarEditorModal.tsx'),
    'utf8'
  );
  const budgetModalsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/BudgetAndCategoryModals.tsx'),
    'utf8'
  );
  const goalsViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/goals/SavingsGoalsView.tsx'),
    'utf8'
  );
  const recurringSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/RecurringTransactionsPanel.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  // Rencana section switcher present on both Budgets & Goals, wired in App.tsx
  for (const src of [budgetsViewSrc, goalsViewSrc]) {
    assert.ok(src.includes('aria-label="Navigasi bagian Rencana"'));
    assert.ok(src.includes('Anggaran &amp; Smart Budget'));
    assert.ok(src.includes('Target Tabungan'));
    assert.ok(src.includes('Transaksi Berulang'));
  }
  assert.ok(appSrc.includes('onNavigate={setActivePage}'));

  // Accessible status labels & direction indicators (never color-only)
  assert.ok(budgetsViewSrc.includes('<StatusLabel'));
  assert.ok(goalsViewSrc.includes('<StatusLabel'));
  assert.ok(recurringSrc.includes('<StatusLabel'));
  assert.ok(recurringSrc.includes("'Masuk'"));
  assert.ok(recurringSrc.includes("'Keluar'"));
  assert.ok(recurringSrc.includes("'Transfer'"));

  // 48dp touch targets & TalkBack labels
  assert.ok(budgetsViewSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(goalsViewSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(recurringSrc.includes('min-h-[48px]'));
  assert.ok(smartBudgetSrc.includes('min-h-[48px]'));
  assert.ok(jarEditorSrc.includes('min-h-[48px]'));
  assert.ok(budgetModalsSrc.includes('min-h-[48px] min-w-[48px]'));

  // Card 16px & button 12px radii
  assert.ok(budgetsViewSrc.includes('rounded-[16px]'));
  assert.ok(budgetsViewSrc.includes('rounded-[12px]'));
  assert.ok(goalsViewSrc.includes('rounded-[16px]'));
  assert.ok(goalsViewSrc.includes('rounded-[12px]'));
  assert.ok(smartBudgetSrc.includes('rounded-[16px]'));
  assert.ok(smartBudgetSrc.includes('rounded-[12px]'));

  // Minimum 12px font size across all Step 5 Rencana components
  for (const src of [
    budgetsViewSrc,
    smartBudgetSrc,
    jarEditorSrc,
    budgetModalsSrc,
    goalsViewSrc,
    recurringSrc,
  ]) {
    assert.equal(/text-\[(?:9|10|11)px\]/.test(src), false);
  }
});

test('Step 6 Lainnya: Accounts, Reports, Finance AI, Approvals, Notifications, Workspaces/Audit, and Profile/Security/Backup enforce >=12px text, 48dp touch targets, StatusLabel cues, and 16px/12px radii', () => {
  const accountsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/accounts/AccountsView.tsx'),
    'utf8'
  );
  const reportsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/reports/ReportsView.tsx'),
    'utf8'
  );
  const aiSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ai/FinanceAIView.tsx'),
    'utf8'
  );
  const approvalsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/approvals/ApprovalsView.tsx'),
    'utf8'
  );
  const notificationsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/notifications/NotificationsView.tsx'),
    'utf8'
  );
  const workspacesSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/workspaces/WorkspacesView.tsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileSettingsView.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  // Section wiring for Jejak Audit, Profil, Keamanan, Backup
  assert.ok(workspacesSrc.includes("label: 'Jejak Audit'"));
  assert.ok(profileSrc.includes("label: 'Keamanan & PIN'"));
  assert.ok(profileSrc.includes("label: 'Backup & Server'"));
  assert.ok(appSrc.includes('initialSection="AUDIT"'));
  assert.ok(appSrc.includes('initialSection={initialProfileSection}'));

  // StatusLabel cues across all Step 6 modules (never color-only)
  for (const src of [
    accountsSrc,
    reportsSrc,
    aiSrc,
    approvalsSrc,
    notificationsSrc,
    workspacesSrc,
    profileSrc,
  ]) {
    assert.ok(src.includes('StatusLabel'), 'Expected StatusLabel cue');
    assert.equal(/text-\[(?:9|10|11)px\]/.test(src), false, 'Expected >=12px typography');
  }

  // 48dp touch targets & TalkBack aria-labels on icon buttons
  assert.ok(accountsSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(notificationsSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(workspacesSrc.includes('min-h-[48px] min-w-[48px]'));
  assert.ok(approvalsSrc.includes('aria-label={`Setujui transaksi ${tx.description}`}'));
  assert.ok(profileSrc.includes('min-h-[48px]'));

  // Radii 16px cards & 12px buttons
  assert.ok(aiSrc.includes('rounded-[16px]'));
  assert.ok(aiSrc.includes('rounded-[12px]'));
  assert.ok(workspacesSrc.includes('rounded-[16px]'));
  assert.ok(workspacesSrc.includes('rounded-[12px]'));
  assert.ok(profileSrc.includes('rounded-[16px]'));
  assert.ok(profileSrc.includes('rounded-[12px]'));
});

test('CurrencyInput and edit tools audit: standardized Rp formatting, zero raw currency number inputs, and editable nominals everywhere', async () => {
  const dom = setupDom();
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);

  await act(async () => {
    root.render(
      createElement(CurrencyInput, {
        id: 'test-nominal',
        value: '1250000',
        onValueChange: () => {},
      })
    );
  });

  const input = container.querySelector('input#test-nominal') as HTMLInputElement | null;
  assert.ok(input);
  assert.equal(input.value, 'Rp 1.250.000');
  assert.equal(input.getAttribute('inputmode'), 'numeric');

  await act(async () => {
    root.unmount();
  });
  dom.window.close();

  // Only BudgetJarEditorModal ratio percentage inputs (0-100%) may use type="number"
  const componentFiles = collectComponentFiles(path.resolve(process.cwd(), 'src/components'));
  const numberInputFiles: string[] = [];
  for (const filePath of componentFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    if (/type=["']number["']/.test(content)) {
      numberInputFiles.push(path.relative(process.cwd(), filePath));
    }
  }
  assert.deepEqual(numberInputFiles, ['src/components/budgets/BudgetJarEditorModal.tsx']);

  // DailyAllowanceSetupModal maintains >=12px text
  const dailyModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/DailyAllowanceSetupModal.tsx'),
    'utf8'
  );
  assert.equal(/text-\[(?:9|10|11)px\]/.test(dailyModalSrc), false);

  // Smart Budget Step 2 + Jar Editor include Kategori Keuangan sync & CRUD
  const smartBudgetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/SmartBudgetModal.tsx'),
    'utf8'
  );
  const jarEditorSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/budgets/BudgetJarEditorModal.tsx'),
    'utf8'
  );
  assert.ok(smartBudgetSrc.includes('addCategory'));
  assert.ok(smartBudgetSrc.includes('editCategory'));
  assert.ok(smartBudgetSrc.includes('removeCategory'));
  assert.ok(smartBudgetSrc.includes('CurrencyInput'));

  assert.ok(jarEditorSrc.includes('onAddCategoryToJar'));
  assert.ok(jarEditorSrc.includes('onRenameCategoryInJar'));
  assert.ok(jarEditorSrc.includes('onDeleteCategoryPermanent'));
  assert.ok(jarEditorSrc.includes('CurrencyInput'));

  // Every edit modal with monetary values allows nominal editing
  const accountsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/accounts/AccountsView.tsx'),
    'utf8'
  );
  const goalsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/goals/SavingsGoalsView.tsx'),
    'utf8'
  );
  const recurringSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/transactions/RecurringTransactionsPanel.tsx'),
    'utf8'
  );
  const workspacesSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/workspaces/WorkspacesView.tsx'),
    'utf8'
  );

  assert.ok(accountsSrc.includes('id="acc-edit-balance"'));
  assert.ok(goalsSrc.includes('currentAmount: initialAmt'));
  assert.ok(recurringSrc.includes('id="edit-rec-amount"'));
  assert.ok(workspacesSrc.includes('id="fh-edit-ws-threshold"'));
});
