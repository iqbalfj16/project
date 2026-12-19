import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from 'firebase/auth';
import { FH_DESIGN_TOKENS } from '../src/components/ui/DesignSystem';
import {
  buildInviteShareUrl,
  createWorkspaceInviteRecord,
  generateInviteCode,
  leaveSharedWorkspaceRecord,
  normalizeInviteCode,
  parseFriendlySyncError,
  revokeWorkspaceInviteRecord,
} from '../src/services/workspaceInviteService';
import { deleteAllAuditLogsRecord, deleteAuditLogRecord } from '../src/services/workspaceService';
import type { Workspace } from '../src/types/finance';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Locally bundled Plus Jakarta Sans font stack is configured globally without Google Fonts CDN dependency', () => {
  const html = readProjectFile('index.html');
  assert.equal(html.includes('fonts.googleapis.com'), false);
  assert.equal(html.includes('fonts.gstatic.com'), false);

  const mainTsx = readProjectFile('src/main.tsx');
  assert.ok(mainTsx.includes('@fontsource/plus-jakarta-sans/latin-400.css'));
  assert.ok(mainTsx.includes('@fontsource/plus-jakarta-sans/latin-700.css'));

  const css = readProjectFile('src/index.css');
  assert.ok(css.includes('Plus Jakarta Sans'));

  assert.equal(FH_DESIGN_TOKENS.typography.display, 'Plus Jakarta Sans');
  assert.equal(FH_DESIGN_TOKENS.typography.body, 'Plus Jakarta Sans');
  assert.equal(FH_DESIGN_TOKENS.typography.mono, 'Plus Jakarta Sans');
});

test('Audit log deletion service guards reject non-admin workspace roles and invalid IDs', async () => {
  for (const role of ['MEMBER', 'FINANCE', 'APPROVER'] as const) {
    await assert.rejects(
      () => deleteAuditLogRecord('ws_1', role, 'log_1'),
      /Pemilik atau Admin ruang kerja/i
    );
    await assert.rejects(
      () => deleteAllAuditLogsRecord('ws_1', role),
      /Pemilik atau Admin ruang kerja/i
    );
  }

  await assert.rejects(() => deleteAuditLogRecord('ws_1', 'OWNER', '   '), /ID catatan audit/i);
});

test('Workspace invite helpers normalize invite URLs/codes and enforce RBAC guards', async () => {
  assert.equal(normalizeInviteCode('  fh8k-3p9w  '), 'FH8K-3P9W');
  assert.equal(
    normalizeInviteCode('https://financehub.app/?invite=fh9x2m7k4p&foo=1'),
    'FH9X2M7K4P'
  );
  assert.equal(normalizeInviteCode('?invite=fh2abc99'), 'FH2ABC99');

  // Full multi-line WhatsApp share message WITHOUT share URL
  assert.equal(
    normalizeInviteCode(
      [
        'Undangan Sinkronisasi FINANCE HUB',
        'Ruang Kerja: Keuangan Pribadi (Pribadi)',
        'Peran: Keuangan',
        'Kode Undangan: fhrx5fd8fc',
        '',
        'Cara bergabung:',
        '1. Buka aplikasi FINANCE HUB.',
      ].join('\n')
    ),
    'FHRX5FD8FC'
  );

  // Full multi-line WhatsApp share message WITH ais-pre URL
  assert.equal(
    normalizeInviteCode(
      'Undangan Sinkronisasi FINANCE HUB\nKode Undangan: FHRX5FD8FC\nAtau buka tautan: https://ais-pre-example.run.app/?invite=FHRX5FD8FC'
    ),
    'FHRX5FD8FC'
  );

  // Share URL mapping: ais-dev -> ais-pre, localhost/capacitor suppressed
  assert.equal(
    buildInviteShareUrl(
      'FHRX5FD8FC',
      'https://ais-dev-3gcdf7l5mdhxabfhdtymzu-477448268222.asia-east1.run.app'
    ),
    'https://ais-pre-3gcdf7l5mdhxabfhdtymzu-477448268222.asia-east1.run.app/?invite=FHRX5FD8FC'
  );
  assert.equal(buildInviteShareUrl('FHRX5FD8FC', 'http://localhost:3000'), '');
  assert.equal(buildInviteShareUrl('FHRX5FD8FC', 'capacitor://localhost'), '');

  // Friendly Firestore sync error parsing
  const unverifiedJsonErr = new Error(
    JSON.stringify({
      error: '7 PERMISSION_DENIED: Missing or insufficient permissions.',
      path: 'workspaceInvites/FHRX5FD8FC',
      authInfo: { emailVerified: false, userId: 'u1' },
    })
  );
  assert.match(parseFriendlySyncError(unverifiedJsonErr), /verifikasi email/i);

  const permJsonErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      path: 'workspaceInvites/FHRX5FD8FC',
      authInfo: { emailVerified: true, userId: 'u1' },
    })
  );
  assert.match(parseFriendlySyncError(permJsonErr), /kode undangan/i);

  const code = generateInviteCode();
  assert.match(code, /^FH[A-Z0-9]{8}$/);

  const mockWs: Workspace = {
    id: 'ws_fam_1',
    name: 'Keluarga Harmoni',
    type: 'FAMILY',
    currency: 'IDR',
    ownerId: 'uid_owner',
    approvalThreshold: 500_000,
    status: 'ACTIVE',
  };
  const mockUser = { uid: 'uid_member', displayName: 'Anggota' } as User;

  for (const role of ['MEMBER', 'FINANCE', 'APPROVER'] as const) {
    await assert.rejects(
      () =>
        createWorkspaceInviteRecord({
          workspace: mockWs,
          user: mockUser,
          userName: 'Anggota',
          memberRole: role,
          inviteRole: 'MEMBER',
          maxUses: 3,
        }),
      /Pemilik atau Admin ruang kerja/i
    );
    await assert.rejects(
      () => revokeWorkspaceInviteRecord('FH8K3P9W2M', role),
      /Pemilik atau Admin ruang kerja/i
    );
  }

  await assert.rejects(
    () =>
      leaveSharedWorkspaceRecord({
        workspaceId: 'ws_fam_1',
        user: mockUser,
        userName: 'Pemilik',
        currentRole: 'OWNER',
      }),
    /Pemilik utama tidak dapat keluar/i
  );
});

test('Firestore rules, blueprint, and WorkspacesView align on admin-only auditLogs deletion and family invite sync', () => {
  const rules = readProjectFile('firestore.rules');
  const auditSectionMatch = rules.match(/match \/auditLogs\/\{logId\}\s*\{[\s\S]*?\n\s{6}\}/);
  assert.ok(auditSectionMatch, 'auditLogs rules block must exist');
  const auditSection = auditSectionMatch[0];

  assert.ok(auditSection.includes('allow update: if false;'));
  assert.ok(auditSection.includes('allow delete: if isVerified()'));
  assert.ok(auditSection.includes('isValidId(workspaceId)'));
  assert.ok(auditSection.includes('isValidId(logId)'));
  assert.ok(auditSection.includes('isWorkspaceAdmin(workspaceId)'));

  assert.ok(rules.includes('match /workspaceInvites/{inviteCode}'));
  assert.ok(rules.includes('isValidWorkspaceInvite(data)'));
  assert.ok(rules.includes('function inviteDoc(inviteCode)'));
  assert.ok(rules.includes('function inviteDocAfter(inviteCode)'));
  assert.ok(
    rules.includes(
      "getAfter(/databases/$(database)/documents/workspaces/$(existing().workspaceId)/members/$(request.auth.uid)).data.status == 'ACTIVE'"
    )
  );

  const blueprint = readProjectFile('firebase-blueprint.json');
  assert.ok(blueprint.includes('deletable only by verified workspace admins'));
  assert.ok(blueprint.includes('"WorkspaceInvite"'));
  assert.ok(blueprint.includes('"/workspaceInvites/{inviteCode}"'));

  const view = readProjectFile('src/components/workspaces/WorkspacesView.tsx');
  assert.ok(view.includes('removeAuditLog'));
  assert.ok(view.includes('inspectClearAllAuditLogs'));
  assert.ok(view.includes('clearAllAuditLogs'));
  assert.ok(view.includes('Hapus Semua'));
  assert.ok(view.includes('Hapus Seluruh Riwayat Audit'));
  assert.ok(view.includes('formatTimestampID'));
  assert.ok(view.includes('joinWorkspaceByInvite'));
  assert.ok(view.includes('createInvite'));
});

test('Phase 6 CI workflow and Capacitor release configuration stay synchronized', () => {
  const workflow = readProjectFile('.github/workflows/build-android-apk.yml');
  assert.ok(workflow.includes('npm run format:check'));
  assert.ok(workflow.includes('npm run typecheck'));
  assert.ok(workflow.includes('npm run lint'));
  assert.ok(workflow.includes('npx eslint firestore.rules'));
  assert.ok(workflow.includes('npm run test'));
  assert.ok(workflow.includes('tests/firestoreRules.emulator.test.ts'));
  assert.ok(workflow.includes('npx cap sync android'));
  assert.ok(workflow.includes('GEMINI_API_KEY'));

  const capConfig = readProjectFile('capacitor.config.ts');
  assert.ok(capConfig.includes("appId: 'id.financehub.app'"));
  assert.ok(capConfig.includes("appName: 'FINANCE HUB'"));

  const readme = readProjectFile('README.md');
  assert.ok(readme.includes('npm run typecheck'));
  assert.ok(readme.includes('npm run test:rules'));
  assert.ok(readme.includes('id.financehub.app'));
});

test('Production server entry uses explicit .ts extensions for Node native execution and handles SPA invite routes', () => {
  const pkg = JSON.parse(readProjectFile('package.json')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.start, 'node server.ts');

  const serverFiles = [
    'server.ts',
    'server/geminiConfig.ts',
    'server/rateLimiter.ts',
    'server/firebaseAdmin.ts',
    'server/securityLogger.ts',
    'server/validators.ts',
    'src/utils/recurringUtils.ts',
    'src/utils/formatters.ts',
  ];

  const relativeImportRegex = /from\s+['"](\.[^'"]+)['"]/g;
  for (const file of serverFiles) {
    const content = readProjectFile(file);
    let match: RegExpExecArray | null;
    while ((match = relativeImportRegex.exec(content)) !== null) {
      assert.ok(
        match[1].endsWith('.ts'),
        `${file} relative import "${match[1]}" must include .ts extension for Node 22 node server.ts`
      );
    }
  }

  const serverSrc = readProjectFile('server.ts');
  assert.ok(serverSrc.includes("replace(/^https:\\/\\/ais-dev-/i, 'https://ais-pre-')"));
  assert.ok(serverSrc.includes("if (req.path.startsWith('/api/'))"));
  assert.ok(serverSrc.includes('res.sendFile(indexFile)'));

  const emulatorTests = readProjectFile('tests/firestoreRules.emulator.test.ts');
  assert.ok(emulatorTests.includes("createdByName: 'Finance A'"));
  assert.ok(emulatorTests.includes("createdByName: 'Member A'"));
});

test('Priority 4: Quota-efficient transport, lazy auditLogs fetch, and debounced transaction count refresh', () => {
  const firebaseSrc = readProjectFile('src/lib/firebase.ts');
  assert.ok(firebaseSrc.includes('experimentalAutoDetectLongPolling: true'));
  assert.ok(firebaseSrc.includes('experimentalForceLongPolling: true'));
  assert.ok(firebaseSrc.includes('Capacitor.isNativePlatform()'));

  const ctxSrc = readProjectFile('src/contexts/WorkspaceContext.tsx');
  assert.equal(ctxSrc.includes('const unsubLogs = onSnapshot('), false);
  assert.ok(ctxSrc.includes('refreshAuditLogs'));
  assert.ok(ctxSrc.includes('clearTimeout(bumpTimer)'));

  const wsViewSrc = readProjectFile('src/components/workspaces/WorkspacesView.tsx');
  assert.ok(wsViewSrc.includes('refreshAuditLogs()'));
});
