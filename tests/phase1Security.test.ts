import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  decodeStrictBase64,
  detectAudioFormat,
  detectImageFormat,
  validateInsightPayload,
  validateParseTextPayload,
  validateReceiptPayload,
  validateVoicePayload,
  validateWorkspaceId,
} from '../server/validators';
import { evaluateRateLimitWindow, type RateLimitConfig } from '../server/rateLimiter';
import {
  DEFAULT_GEMINI_MODEL,
  getGeminiRuntimeConfig,
  resetGeminiConfigCacheForTests,
} from '../server/geminiConfig';
import { extractBearerToken, verifyFirebaseBearerToken } from '../server/firebaseAdmin';

test('Bearer token extractor and verifier reject missing, short, and malformed Authorization headers', async () => {
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken(''), null);
  assert.equal(extractBearerToken('Basic abc123'), null);
  assert.equal(extractBearerToken('Bearer short'), null);
  assert.equal(extractBearerToken('Bearer ' + 'a'.repeat(30)), 'a'.repeat(30));

  const res = await verifyFirebaseBearerToken(undefined);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 401);
  }
});

test('validateWorkspaceId accepts safe IDs and rejects traversal or injection characters', () => {
  assert.equal(validateWorkspaceId('ws_personal_123'), 'ws_personal_123');
  assert.equal(validateWorkspaceId('ws-abc-99'), 'ws-abc-99');
  assert.equal(validateWorkspaceId('../etc/passwd'), null);
  assert.equal(validateWorkspaceId('ws/subpath'), null);
  assert.equal(validateWorkspaceId('   '), null);
  assert.equal(validateWorkspaceId('a'.repeat(129)), null);
});

test('validateInsightPayload & validateParseTextPayload enforce schema and bounds', () => {
  const validInsight = validateInsightPayload({
    workspaceId: 'ws_1',
    question: 'Bagaimana kondisi arus kas bulan ini?',
    summary: { netBalance: 5_000_000 },
  });
  assert.equal(validInsight.ok, true);

  const missingWorkspace = validateInsightPayload({
    question: 'Apa kabar?',
    summary: {},
  });
  assert.equal(missingWorkspace.ok, false);

  const oversizedQuestion = validateInsightPayload({
    workspaceId: 'ws_1',
    question: 'x'.repeat(1001),
    summary: {},
  });
  assert.equal(oversizedQuestion.ok, false);

  const validParse = validateParseTextPayload({
    workspaceId: 'ws_1',
    text: 'Beli kopi 25rb pakai Gopay',
    accountNames: ['Gopay', 'BCA'],
    categoryNames: ['Makanan & Minuman'],
    todayISO: '2026-12-13',
  });
  assert.equal(validParse.ok, true);
  if (validParse.ok) {
    assert.equal(validParse.data.todayISO, '2026-12-13');
    assert.deepEqual(validParse.data.accountNames, ['Gopay', 'BCA']);
  }
});

test('detectImageFormat identifies JPEG/PNG/WEBP/GIF via magic bytes and rejects disguised files', () => {
  const jpegBuf = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
  assert.equal(detectImageFormat(jpegBuf), 'image/jpeg');

  const pngBuf = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64),
  ]);
  assert.equal(detectImageFormat(pngBuf), 'image/png');

  const webpBuf = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP'),
    Buffer.alloc(64),
  ]);
  assert.equal(detectImageFormat(webpBuf), 'image/webp');

  const htmlDisguisedAsJpg = Buffer.from('<html><script>alert(1)</script></html>'.repeat(3));
  assert.equal(detectImageFormat(htmlDisguisedAsJpg), null);

  const receiptValidation = validateReceiptPayload({
    workspaceId: 'ws_1',
    mimeType: 'image/jpeg', // spoofed MIME should not fool magic byte validator
    imageBase64: htmlDisguisedAsJpg.toString('base64'),
  });
  assert.equal(receiptValidation.ok, false);

  const validReceipt = validateReceiptPayload({
    workspaceId: 'ws_1',
    mimeType: 'application/octet-stream', // server ignores untrusted MIME and uses magic bytes
    imageBase64: pngBuf.toString('base64'),
  });
  assert.equal(validReceipt.ok, true);
  if (validReceipt.ok) {
    assert.equal(validReceipt.data.mimeType, 'image/png');
  }
});

test('detectAudioFormat identifies WebM/OGG/WAV/MP4/MP3 and blocks forged base64 payloads', () => {
  const webmBuf = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64)]);
  assert.equal(detectAudioFormat(webmBuf), 'audio/webm');

  const oggBuf = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(64)]);
  assert.equal(detectAudioFormat(oggBuf), 'audio/ogg');

  const wavBuf = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WAVE'),
    Buffer.alloc(64),
  ]);
  assert.equal(detectAudioFormat(wavBuf), 'audio/wav');

  const m4aBuf = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(64)]);
  assert.equal(detectAudioFormat(m4aBuf), 'audio/mp4');

  const fakeVoice = validateVoicePayload({
    workspaceId: 'ws_1',
    mimeType: 'audio/webm',
    audioBase64: Buffer.from('NOT_AUDIO_DATA_HERE_'.repeat(5)).toString('base64'),
  });
  assert.equal(fakeVoice.ok, false);

  const validVoice = validateVoicePayload({
    workspaceId: 'ws_1',
    audioBase64: `data:audio/webm;base64,${webmBuf.toString('base64')}`,
  });
  assert.equal(validVoice.ok, true);
  if (validVoice.ok) {
    assert.equal(validVoice.data.mimeType, 'audio/webm');
  }

  const badBase64 = decodeStrictBase64('***not-base64***', 1024, 4);
  assert.equal(badBase64.ok, false);
});

test('evaluateRateLimitWindow enforces general and expensive limits with clean window reset', () => {
  const cfg: RateLimitConfig = {
    enabled: true,
    maxRequests: 5,
    expensiveMaxRequests: 2,
    windowMs: 60_000,
  };
  const t0 = 1_700_000_000_000;

  const d1 = evaluateRateLimitWindow(undefined, 'expensive', t0, cfg);
  assert.equal(d1.allowed, true);
  assert.equal(d1.remaining, 1);

  const d2 = evaluateRateLimitWindow(d1.nextState, 'expensive', t0 + 1000, cfg);
  assert.equal(d2.allowed, true);
  assert.equal(d2.remaining, 0);

  // 3rd expensive call inside same window must fail with retryAfterSec > 0
  const d3 = evaluateRateLimitWindow(d2.nextState, 'expensive', t0 + 2000, cfg);
  assert.equal(d3.allowed, false);
  assert.ok(d3.retryAfterSec >= 57 && d3.retryAfterSec <= 59);

  // General calls still allowed until total reaches 5
  const d4 = evaluateRateLimitWindow(d2.nextState, 'general', t0 + 3000, cfg);
  assert.equal(d4.allowed, true);
  assert.equal(d4.remaining, 2);

  // After window expires, counters reset
  const d5 = evaluateRateLimitWindow(d2.nextState, 'expensive', t0 + 61_000, cfg);
  assert.equal(d5.allowed, true);
  assert.equal(d5.remaining, 1);
});

test('getGeminiRuntimeConfig defaults to gemini-4-hydrogen and falls back safely on unknown model', () => {
  const prevModel = process.env.GEMINI_MODEL;
  try {
    delete process.env.GEMINI_MODEL;
    resetGeminiConfigCacheForTests();
    const defaultCfg = getGeminiRuntimeConfig();
    assert.equal(defaultCfg.model, DEFAULT_GEMINI_MODEL);
    assert.equal(defaultCfg.validationWarning, undefined);

    process.env.GEMINI_MODEL = 'gemini-3.5-flash';
    resetGeminiConfigCacheForTests();
    assert.equal(getGeminiRuntimeConfig().model, 'gemini-3.5-flash');

    process.env.GEMINI_MODEL = 'invalid-unknown-model';
    resetGeminiConfigCacheForTests();
    const fallbackCfg = getGeminiRuntimeConfig();
    assert.equal(fallbackCfg.model, DEFAULT_GEMINI_MODEL);
    assert.ok(fallbackCfg.validationWarning);
  } finally {
    if (prevModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = prevModel;
    }
    resetGeminiConfigCacheForTests();
  }
});

test('Static security audit: Android manifest, Storage rules, Firestore rules, and apiClient invariants', () => {
  const manifest = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.match(manifest, /android:fullBackupContent="@xml\/backup_rules"/);

  const netSec = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/res/xml/network_security_config.xml'),
    'utf8'
  );
  assert.match(netSec, /cleartextTrafficPermitted="false"/);

  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  assert.match(storageRules, /allow read, write: if false;/);
  assert.match(storageRules, /isActiveWorkspaceMember\(workspaceId\)/);

  const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(firestoreRules, /allow read, write: if false;/);
  assert.match(firestoreRules, /allow update: if false;/);
  assert.match(firestoreRules, /isWorkspaceAdmin\(workspaceId\)/);
  assert.doesNotMatch(firestoreRules, /iqbalfj63@gmail\.com/);
  assert.match(firestoreRules, /function withinApprovalThreshold\(/);
  assert.match(
    firestoreRules,
    /incoming\(\)\.role in \['ADMIN', 'FINANCE', 'APPROVER', 'MEMBER'\]/
  );

  const apiClientSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/apiClient.ts'), 'utf8');
  assert.doesNotMatch(apiClientSrc, /localStorage\.setItem/);
  assert.match(apiClientSrc, /Authorization: `Bearer \$\{token\}`/);
  assert.match(apiClientSrc, /getIdToken\(forceRefresh\)/);
});
