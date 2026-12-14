# FINANCE HUB — Phase 0 Complete Source Code Audit Report

**Audit Date:** 2026-12-13  
**Project Identity:** FINANCE HUB (`id.financehub.app`)  
**Verified Baseline Checks (Re-executed Before Modifications):**
- `npx tsc --noEmit`: **PASSED** (0 errors)
- `npx tsx --test tests/*.test.ts`: **PASSED** (33/33 tests passing)
- `npx eslint firestore.rules`: **PASSED** (0 security rule lint warnings/errors)
- Git repository status: **NOT INITIALIZED** (`.git` directory not present in current container)

---

## 1. Existing Architecture Map

- **Frontend (`src/`):** React 19 + TypeScript + Vite 8 + Tailwind CSS 4 SPA (`vite-plugin-pwa` disabled automatically when `CAPACITOR_BUILD=true`).
  - **Entry & Routing:** `src/main.tsx` -> `src/App.tsx` (`MainRouter` using state-based `AppPage` switcher + lazy-loaded route chunks + `QuickTransactionModal` overlay).
  - **State Contexts:**
    - `ThemeContext` (`light` / `dark`, Capacitor StatusBar sync)
    - `AuthContext` (Firebase Auth Email/Password + Google Sign-In + email verification gate + `users/{uid}` and `users/{uid}/private/info` subscriptions)
    - `WorkspaceContext` (multi-workspace switching, live `RECENT_REALTIME_LIMIT` + cursor-paginated `fetchTransactionsPage` + `fetchPeriodTransactions`, accounts, categories, budgets, goals, members, audit logs)
  - **UI Layer:** Custom DesignSystem (`src/components/ui/DesignSystem.tsx`), `AppShell`, `GlobalSearchModal`, `ToastProvider`, `ErrorBoundary`.
- **Backend (`server.ts`):** Express server serving Vite middleware in dev / `dist/` static SPA in production, plus `/api/health` and four Gemini AI POST endpoints (`/api/ai/insight`, `/api/ai/parse-transaction`, `/api/ai/voice-transaction`, `/api/ai/scan-receipt`).
- **Firebase (`firebase-applet-config.json`, `firestore.rules`, `firebase-blueprint.json`):** Project `striking-run-54cnq`, named Firestore database `ai-studio-bebfe3cf-851b-4079-9958-f36331a3e40d`, Firebase Auth, Firebase Storage client SDK initialized (no `storage.rules` present yet).
- **Android (`android/`, `capacitor.config.ts`):** Capacitor 8 Android wrapper with `applicationId = "id.financehub.app"`, `compileSdk = 36`, `targetSdk = 36`, `minSdk = 24`, plugins (`@capacitor/app`, `browser`, `filesystem`, `share`, `status-bar`).
- **CI/CD (`.github/workflows/build-android-apk.yml`):** Builds release APK, signs with GitHub Secrets keystore (or ephemeral fallback keystore if secrets absent), publishes direct APK to GitHub Releases.

---

## 2. Existing Feature Inventory

| Module / Feature | Classification | Notes |
| --- | --- | --- |
| Multi-workspace (`PERSONAL`, `FAMILY`, `BUSINESS`) & RBAC (`OWNER`, `ADMIN`, `FINANCE`, `APPROVER`, `MEMBER`) | **IMPLEMENTED** | Isolated under `/workspaces/{workspaceId}/...` |
| Transaction Management + Pagination (>120 tx cursor + date-range server queries + bulk clear) | **IMPLEMENTED** | Real-time recent + cursor `startAfter` + infinite scroll |
| Account Management, Reconciliation (`ADJUSTMENT`), Safe Delete/Archive | **IMPLEMENTED** | Atomic `writeBatch` + `beforeBalance`/`afterBalance` snapshots |
| Approval Workflow & Immutable Audit Trail (`auditLogs`) | **IMPLEMENTED** | Self-approval guard & append-only Firestore rule |
| Categories + Custom Emoji/Color Icons | **IMPLEMENTED** | Create, edit, archive, permanent delete |
| Budget Management (Monthly/Annual) + 6-month category chart | **IMPLEMENTED** | Filters approved expenses minus refunds |
| Smart Budget (50/30/20 recipes, jars, goal projection) | **IMPLEMENTED** | Stored under `users/{uid}/budgetSettings/smart` |
| Daily Allowance ("Jatah Harian" setup, carryover, 14-day stats) | **IMPLEMENTED** | Stored under `users/{uid}/budgetSettings/daily` |
| Savings Goals (`WALLET` & `EXTERNAL` + deposit history) | **IMPLEMENTED** | Dedicated subcollection `goals/{goalId}/deposits` |
| Finance AI Chat + NL Parse + Voice Note + Receipt Scan | **PARTIALLY IMPLEMENTED** | Works functionally, **lacks server-side Auth/Rate-Limit/Magic-byte validation** (fixed in Phase 1) |
| Health Endpoint Testing in `ProfileSettingsView.tsx` | **BROKEN** | Client checked `data.status === 'ok'` while `/api/health` returned `{ ok: true }` (fixed in Phase 1) |
| Native Google Auth in Android WebView | **PARTIALLY IMPLEMENTED** | Uses `signInWithPopup`/`signInWithRedirect` + `window.__financeHubSignInWithGoogleIdToken` stub; no native plugin yet (Phase 2) |
| Android Runtime Camera/Mic Permissions & Notification Center | **NOT IMPLEMENTED** | Scheduled for Phase 2 & Phase 3 |
| Debt (`debts`), Receivables (`receivables`), Installments (`installments`), Assets (`assets`), Bills (`bills`), Reports (`reports`), Documents (`documents`), Notifications (`notifications`) | **NOT IMPLEMENTED** | Enum values declared in `AppPage` (`src/types/finance.ts`), fallback to Dashboard in `App.tsx` |
| `add-transaction`, `audit-trail`, `users` routes | **PARTIALLY IMPLEMENTED** | Alias-routed to `TransactionsView` / `WorkspacesView` |
| PWA + Offline Cache + Capacitor Export (CSV) | **IMPLEMENTED** | Persistent Firestore local cache + `@capacitor/filesystem` + `@capacitor/share` |

---

## 3. Firebase Data Dependency Map

- `/admins/{userId}` — Super-admin registry
- `/users/{userId}` — Public user profile (`uid`, `displayName`, `photoURL`, `defaultWorkspaceId`, `theme`)
- `/users/{userId}/private/info` — Isolated PII (`email`, `phone`)
- `/users/{userId}/workspaceRefs/{workspaceId}` — Membership index for workspace switcher
- `/users/{userId}/budgetSettings/{daily|smart}` — Personal Daily Allowance & Smart Budget settings
- `/workspaces/{workspaceId}` — Workspace root (`name`, `type`, `currency: 'IDR'`, `ownerId`, `approvalThreshold`, `status`)
  - `/members/{memberId}` — Workspace role & status (`ACTIVE` | `SUSPENDED`)
  - `/accounts/{accountId}` — Financial accounts (`currentBalance`, `initialBalance`, `status`)
  - `/categories/{categoryId}` — Workspace income/expense categories + icon/color
  - `/transactions/{transactionId}` — Ledger entries (`INCOME`, `EXPENSE`, `TRANSFER`, `REFUND`, `DEBT_PAYMENT`, `RECEIVABLE_PAYMENT`, `ADJUSTMENT`)
  - `/budgets/{budgetId}` — Monthly/Annual category limits
  - `/goals/{goalId}` + `/deposits/{depositId}` — Savings goals and deposit records
  - `/auditLogs/{logId}` — Append-only audit log (`update`/`delete` denied)
- **Proposed Phase 1 Additions (Additive Only):**
  - `/rateLimits/{rateKey}` — Backend-only distributed AI rate-limit counters (client access denied in `firestore.rules`)
  - `storage.rules` — Explicit default-deny + private workspace/user Storage rules

---

## 4. Security Risk Register (Pre-Phase 1 Baseline)

| ID | Risk | Severity | Remediation Target |
| --- | --- | --- | --- |
| SEC-01 | All `/api/ai/*` endpoints lack Firebase ID token verification (unauthenticated Gemini quota abuse) | **CRITICAL** | Phase 1.1 & 1.2 |
| SEC-02 | No distributed per-UID rate limiting on AI endpoints | **HIGH** | Phase 1.3 |
| SEC-03 | Audio/image endpoints trust client `mimeType` without magic-byte inspection | **HIGH** | Phase 1.4 |
| SEC-04 | Gemini model identifier hardcoded directly in handlers without `GEMINI_MODEL` env config or hard timeouts | **MEDIUM** | Phase 1.5 |
| SEC-05 | Missing `storage.rules` while `getStorage(app)` is initialized | **HIGH** | Phase 1.7 |
| SEC-06 | `AndroidManifest.xml` has `android:allowBackup="true"` and no explicit `networkSecurityConfig` disallowing cleartext HTTP | **MEDIUM** | Phase 1.8 |
| SEC-07 | No Firebase Emulator Rules test suite wired into project tests | **HIGH** | Phase 1.7 |
| SEC-08 | No structured security logging for auth failures, rate limits, and validation rejections | **MEDIUM** | Phase 1.10 |
| SEC-09 | No Git repository / App Check enforcement documentation | **MEDIUM** | Phase 1.9 |

---

## 5. Android Compatibility Report

- **Target/Compile SDK:** 36 (`minSdk` 24). Compatible with modern Android 7–16 devices.
- **Scheme & Safe Areas:** `androidScheme: 'https'`, StatusBar overlay disabled (`overlaysWebView: false`), edge-to-edge safe-area padding in `AppShell.tsx`.
- **Hardware Back Button:** Registered via `@capacitor/app` in `AppShell.tsx` (`registerAndroidBackButton`).
- **Known Gaps (Addressed in Phase 1 & Phase 2):**
  - Phase 1: `allowBackup="false"`, `data_extraction_rules.xml`, `network_security_config.xml` (HTTPS-only).
  - Phase 2: Native Google Sign-In plugin (replacing `signInWithPopup` WebView fallback), runtime `CAMERA`/`RECORD_AUDIO` permission UX, dynamic Navigation Bar color, splash/adaptive icon verification, CI lint/test gates.

---

## 6. Performance Baseline

- Bundle chunks already split via `React.lazy` per page; `DashboardView` (~559 KB) and `index` (~1,361 KB) exceed 500 KB Vite warning threshold (acceptable for Phase 1, optimization candidate later).
- Firestore queries bounded via `limit(...)` + cursor pagination (`PAGE_SIZE = 50`) + `periodCacheRef` memoization.
- Vite `build` completes in ~2s; unit tests complete in ~2.5s.

---

## 7. Regression Risk Register

1. **AI Auth Enforcement vs Offline / Unauthenticated Dev Calls:** Client `apiClient` must seamlessly inject fresh Firebase ID tokens and fall back cleanly when offline (`Answer Locally` / local parser) without breaking UX.
2. **`/api/health` Contract:** Both `ok: true` and `status: 'ok'` must be returned so `ProfileSettingsView.tsx` and external monitors work consistently.
3. **Android Cleartext Traffic:** Disabling cleartext HTTP must not break `https://localhost` Capacitor asset loading or HTTPS Firebase/Cloud Run endpoints.

---

## 8. Prioritized Implementation Roadmap

1. **Phase 1 (Current — Critical):** Firebase Admin Auth middleware, Workspace membership verification, Centralized frontend `apiClient`, Distributed per-UID rate limiting, Magic-byte file validation, `GEMINI_MODEL` env/timeout/retry, `/api/health`, Structured security logger, `storage.rules` + Firestore Emulator Rules tests, AndroidManifest hardening, Security & App Check docs.
2. **Phase 2 (Next — After Phase 1 Owner Review):** Native Google Auth plugin, Native Camera/Mic runtime permissions, Android AI connectivity UX, Native lifecycle/keyboard/splash polish, CI/CD test+lint+APK pipeline.
3. **Phase 3 (Feature Completion):** Local Notification Center, Recurring Transactions + server schedule, App Lock (PIN/Biometric/`FLAG_SECURE`), Financial Reports (PDF/CSV), Daily Allowance Premium view & confirmation guard, Encrypted JSON Backup/Restore + Google Play Account Deletion, 3-screen Onboarding.
