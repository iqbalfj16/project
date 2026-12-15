# Security Specification — FINANCE HUB (Phase 1)

## 1. Data Invariants

1. **Workspace Isolation**: Every financial record (`accounts`, `categories`, `transactions`, `budgets`, `auditLogs`, `members`) lives inside `/workspaces/{workspaceId}/...` and is strictly gated by active membership in `/workspaces/{workspaceId}/members/{request.auth.uid}`.
2. **Identity Integrity**: Every document created by a user enforces `createdBy == request.auth.uid` (or `ownerId == request.auth.uid` / `uid == request.auth.uid`). Users cannot impersonate another user ID.
3. **Self-Assigned Role Prevention**: Users cannot escalate their own role in `/workspaces/{workspaceId}/members/{memberId}` or create entries in `/admins/{userId}`. Only an existing `OWNER`/`SUPER_ADMIN` (or the atomic workspace creator during initial workspace creation) can assign roles.
4. **PII Isolation**: User email and phone reside strictly in `/users/{userId}/private/info` readable only by `userId` or a verified Super Admin.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation; `createdAt` is immutable on update and `updatedAt` must equal `request.time`.
6. **Tamper-Proof Audit Trail**: Documents in `/workspaces/{workspaceId}/auditLogs/{logId}` cannot be updated by any user; deletion is strictly limited to verified workspace admins (`OWNER`, `ADMIN`, `SUPER_ADMIN`).
7. **Terminal State Locking**: Archived workspaces, archived accounts, archived budgets, and approved/rejected transactions are locked against unauthorized modification.
8. **Self-Approval Guard**: In workspace expense approvals, a transaction creator cannot approve or reject their own `PENDING` transaction unless they are the sole workspace `OWNER` / `SUPER_ADMIN` or workspace policy permits.
9. **Budget Settings Ownership & Numeric Bounds**: Personal Jatah Harian (`/users/{userId}/budgetSettings/daily`) and Smart Budget (`/users/{userId}/budgetSettings/smart`) documents are gated by `settingId in ['daily', 'smart']`, verified email, `isOwner(userId)`, bounded arrays (`<= 50`), bounded maps (`<= 100`), valid percentages (`needsPct + wantsPct + savingsPct == 100`), and immutable `uid` / `createdAt`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Shadow Field Injection on User Profile**: Creating `/users/{uid}` with extra field `isAdmin: true`. -> Must return `PERMISSION_DENIED`.
2. **Unverified Email Write**: Writing a transaction when `request.auth.token.email_verified == false`. -> Must return `PERMISSION_DENIED`.
3. **Cross-Workspace Read**: User A attempting `get` or `list` on `/workspaces/ws-B/transactions`. -> Must return `PERMISSION_DENIED`.
4. **ID Poisoning**: Creating a document with ID `"../../etc/passwd"` or a 200-char string. -> Must return `PERMISSION_DENIED`.
5. **Identity Spoofing on Transaction**: Member creating a transaction with `createdBy: "victim-uid"`. -> Must return `PERMISSION_DENIED`.
6. **Self-Role Escalation**: A `MEMBER` updating their own `/workspaces/{wsId}/members/{uid}` doc to `role: "OWNER"`. -> Must return `PERMISSION_DENIED`.
7. **PII Scraping**: User A reading `/users/user-B/private/info`. -> Must return `PERMISSION_DENIED`.
8. **Timestamp Forgery**: Creating a transaction with backdated `createdAt` instead of `request.time`. -> Must return `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Attempting `update` as any user or `delete` as a non-admin member (`MEMBER`, `FINANCE`, `APPROVER`) on `/workspaces/{wsId}/auditLogs/{logId}`. -> Must return `PERMISSION_DENIED`.
10. **Amount Value Poisoning**: Creating a transaction with negative `amount: -50000` or string `"50000"`. -> Must return `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Modifying amount/description of an already `APPROVED` transaction as a `MEMBER`. -> Must return `PERMISSION_DENIED`.
12. **Blanket Workspace List**: Querying `/workspaces` without `ownerId == request.auth.uid`. -> Must return `PERMISSION_DENIED`.
13. **Budget Settings Ratio / Cross-User Forgery**: Writing `/users/user-B/budgetSettings/daily`, using an arbitrary doc ID `/users/{uid}/budgetSettings/hack`, or saving Smart Budget ratios where `needsPct + wantsPct + savingsPct != 100`. -> Must return `PERMISSION_DENIED`.
