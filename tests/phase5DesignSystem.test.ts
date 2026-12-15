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
  FH_CHART_THEME,
  FH_DESIGN_TOKENS,
  MoneyText,
  PageHeader,
  SegmentedControl,
  StatTile,
  StatusLabel,
} from '../src/components/ui/DesignSystem';
import { formatCompactIDR, formatIDR } from '../src/utils/formatters';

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
});

test('Phase 5.2: Centralized Private Banking design tokens preserve brand, 3 navy surfaces, champagne gold, and spacing scale', () => {
  assert.equal(FH_DESIGN_TOKENS.brand.name, 'FINANCE HUB');
  assert.equal(FH_DESIGN_TOKENS.brand.subtitle, 'Manajemen Keuangan');
  assert.equal(FH_DESIGN_TOKENS.brand.monogram, 'FH');

  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.canvas, '#060B17');
  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.level1, '#0B1324');
  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.level2, '#101A31');
  assert.equal(FH_DESIGN_TOKENS.surfaces.dark.level3, '#162342');

  assert.equal(FH_DESIGN_TOKENS.colors.champagne.dark, '#E5C158');
  assert.equal(FH_DESIGN_TOKENS.colors.champagne.light, '#B48A1E');
  assert.equal(FH_DESIGN_TOKENS.colors.mint.dark, '#34D399');
  assert.equal(FH_DESIGN_TOKENS.colors.coral.dark, '#FB7185');
  assert.equal(FH_DESIGN_TOKENS.colors.amber.dark, '#FBBF24');

  assert.equal(FH_DESIGN_TOKENS.spacing.baseUnitPx, 4);
  assert.deepEqual([...FH_DESIGN_TOKENS.spacing.scale], [4, 8, 12, 16, 20, 24, 32, 40, 48]);
  assert.equal(FH_DESIGN_TOKENS.typography.display, 'SF Pro Display');
  assert.equal(FH_DESIGN_TOKENS.typography.body, 'SF Pro Text');
  assert.equal(FH_DESIGN_TOKENS.typography.mono, 'SF Mono');

  assert.equal(FH_CHART_THEME.income, '#34D399');
  assert.equal(FH_CHART_THEME.expense, '#FB7185');
  assert.ok(FH_CHART_THEME.palette.includes('#E5C158'));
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

  const cssContent = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert.ok(cssContent.includes('.dark'));
  assert.ok(cssContent.includes(':root'));
  assert.ok(cssContent.includes('.fh-surface-modal'));
});

test('Phase 5.2: DesignSystem UI primitives render tabular monetary figures and zero-pill status indicators', async () => {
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
  assert.ok(interactiveBtn.className.includes('min-h-[44px]'));

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});
