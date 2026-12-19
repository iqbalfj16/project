import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyNativeGoogleAuthError,
  getSuggestedWebServerUrl,
  isPermissionDeniedError,
  validateApiBaseUrl,
} from '../src/utils/nativeHelpers';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('validateApiBaseUrl enforces HTTPS on native Android and strips trailing slashes', () => {
  assert.deepEqual(validateApiBaseUrl('', true), {
    valid: true,
    normalized: '',
  });

  assert.deepEqual(validateApiBaseUrl('https://api.financehub.id///', true), {
    valid: true,
    normalized: 'https://api.financehub.id',
  });

  const cleartextOnAndroid = validateApiBaseUrl('http://api.financehub.id', true);
  assert.equal(cleartextOnAndroid.valid, false);
  assert.match(cleartextOnAndroid.error ?? '', /HTTPS/i);

  const localhostOnAndroid = validateApiBaseUrl('http://localhost:3000', true);
  assert.equal(localhostOnAndroid.valid, false);

  const localhostOnWeb = validateApiBaseUrl('http://localhost:3000/', false);
  assert.deepEqual(localhostOnWeb, {
    valid: true,
    normalized: 'http://localhost:3000',
  });

  const nonHttpScheme = validateApiBaseUrl('ftp://files.example.com', true);
  assert.equal(nonHttpScheme.valid, false);

  const malformed = validateApiBaseUrl('not a valid url', true);
  assert.equal(malformed.valid, false);

  const bareNumber = validateApiBaseUrl('1111', true);
  assert.equal(bareNumber.valid, false);

  const bareDomain = validateApiBaseUrl('financehub-api.run.app/', true);
  assert.deepEqual(bareDomain, {
    valid: true,
    normalized: 'https://financehub-api.run.app',
  });

  const devOriginNormalized = validateApiBaseUrl(
    'https://ais-dev-3gcdf7l5mdhxabfhdtymzu-477448268222.asia-east1.run.app/',
    true
  );
  assert.deepEqual(devOriginNormalized, {
    valid: true,
    normalized: 'https://ais-pre-3gcdf7l5mdhxabfhdtymzu-477448268222.asia-east1.run.app',
  });

  assert.equal(
    getSuggestedWebServerUrl('https://ais-dev-demo-123.asia-east1.run.app'),
    'https://ais-pre-demo-123.asia-east1.run.app'
  );
});

test('classifyNativeGoogleAuthError detects user cancellation, Credential Manager fallback, and SHA-1 mismatches', () => {
  const cancelled = classifyNativeGoogleAuthError(new Error('12501: Sign in action cancelled'));
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.shouldFallbackLegacy, false);

  const credMgrMissing = classifyNativeGoogleAuthError(
    new Error('NoCredentialException: No credentials available from CredentialManager')
  );
  assert.equal(credMgrMissing.cancelled, false);
  assert.equal(credMgrMissing.shouldFallbackLegacy, true);

  const devError = classifyNativeGoogleAuthError(new Error('10: DEVELOPER_ERROR'));
  assert.equal(devError.cancelled, false);
  assert.equal(devError.shouldFallbackLegacy, false);
  assert.match(devError.message, /SHA-1/i);

  const networkError = classifyNativeGoogleAuthError(new Error('7: NETWORK_ERROR'));
  assert.equal(networkError.cancelled, false);
  assert.match(networkError.message, /internet|jaringan/i);
});

test('isPermissionDeniedError identifies native camera/mic denial patterns cleanly', () => {
  assert.equal(isPermissionDeniedError(new Error('User denied access to camera')), true);
  assert.equal(isPermissionDeniedError(new Error('NotAllowedError')), true);
  assert.equal(isPermissionDeniedError(new Error('Izin mikrofon ditolak')), true);
  assert.equal(isPermissionDeniedError(new Error('Network timeout')), false);
});

test('Android native configuration enables Google Auth dependencies, safe fallback Web Client ID, and runtime permissions', () => {
  const varsGradle = readProjectFile('android/variables.gradle');
  assert.match(varsGradle, /rgcfaIncludeGoogle\s*=\s*true/);

  const appGradle = readProjectFile('android/app/build.gradle');
  assert.match(appGradle, /com\.google\.firebase:firebase-auth/);
  assert.match(appGradle, /androidx\.biometric:biometric/);
  assert.match(appGradle, /default_web_client_id/);

  const mainActivity = readProjectFile(
    'android/app/src/main/java/id/financehub/app/MainActivity.java'
  );
  assert.match(mainActivity, /FinanceHubDevicePlugin\.class/);
  assert.match(mainActivity, /ensureFallbackFirebaseApp/);

  const devicePlugin = readProjectFile(
    'android/app/src/main/java/id/financehub/app/FinanceHubDevicePlugin.java'
  );
  assert.match(devicePlugin, /checkAudioPermission/);
  assert.match(devicePlugin, /requestAudioPermission/);
  assert.match(devicePlugin, /openAppSettings/);
  assert.match(devicePlugin, /syncSystemBars/);
  assert.match(devicePlugin, /checkBiometricSupport/);
  assert.match(devicePlugin, /authenticateBiometric/);

  const manifest = readProjectFile('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.CAMERA/);
  assert.match(manifest, /android\.permission\.RECORD_AUDIO/);
  assert.match(manifest, /android\.permission\.MODIFY_AUDIO_SETTINGS/);
  assert.match(manifest, /android\.permission\.USE_BIOMETRIC/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);

  const capConfig = readProjectFile('capacitor.config.ts');
  assert.match(capConfig, /appId:\s*'id\.financehub\.app'/);
  assert.match(capConfig, /FirebaseAuthentication/);
  assert.match(capConfig, /Keyboard/);
  assert.match(capConfig, /SplashScreen/);
});

test('GitHub Actions Android release workflow enforces lint, rules ESLint, tests, Emulator verification, and secret leak scan', () => {
  const workflow = readProjectFile('.github/workflows/build-android-apk.yml');
  const pkgJson = readProjectFile('package.json');
  assert.match(workflow, /npm run lint/);
  assert.match(workflow, /npx eslint firestore\.rules/);
  assert.match(workflow, /npm run test/);
  assert.match(pkgJson, /phase2Android\.test\.ts/);
  assert.match(workflow, /emulators:exec --only firestore/);
  assert.match(workflow, /build-tools;36\.0\.0/);
  assert.match(workflow, /grep -rnIE .*GEMINI_API_KEY.*dist\/assets/);
  assert.doesNotMatch(workflow, /FinanceHubRelease2026/);
  assert.doesNotMatch(workflow, /SIGNING_MODE=ephemeral/);
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64/);
  assert.match(workflow, /ANDROID_KEYSTORE_PASSWORD/);
  assert.match(workflow, /ANDROID_KEY_ALIAS/);
  assert.match(workflow, /ANDROID_KEY_PASSWORD/);
  assert.match(workflow, /SIGNING_MODE=persistent/);
});
