import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type InviteRole,
  type UserRole,
  type UserWorkspaceRef,
  type Workspace,
  type WorkspaceInvite,
  type WorkspaceMember,
} from '../types/finance';
import { clampString } from '../utils/formatters';
import { writeAuditLog } from './workspaceService';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // 1. Extract ?invite=CODE or &invite=CODE anywhere in URL or pasted WhatsApp share text
  const urlParamMatch = trimmed.match(/(?:^|[?&\s])invite=([a-zA-Z0-9_-]{6,32})/i);
  if (urlParamMatch?.[1]) {
    return urlParamMatch[1].toUpperCase().slice(0, 32);
  }

  // 2. Extract "Kode Undangan: FHRX5FD8FC" from multi-line shared text
  const labeledCodeMatch = trimmed.match(/kode\s+undangan\s*[:=]\s*([a-zA-Z0-9_-]{6,32})/i);
  if (labeledCodeMatch?.[1]) {
    return labeledCodeMatch[1].toUpperCase().slice(0, 32);
  }

  // 3. Extract standalone FH-prefixed invite code if multi-word / multi-line text was pasted
  if (/\s/.test(trimmed)) {
    const fhTokenMatch = trimmed.toUpperCase().match(/\bFH[A-Z0-9_-]{6,30}\b/);
    if (fhTokenMatch?.[0]) {
      return fhTokenMatch[0].slice(0, 32);
    }
  }

  return trimmed
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function buildInviteShareUrl(code: string, originOverride?: string): string {
  const cleanCode = normalizeInviteCode(code);
  if (!cleanCode) return '';

  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_APP_URL
      ? String(import.meta.env.VITE_PUBLIC_APP_URL)
          .trim()
          .replace(/\/+$/, '')
      : '';

  if (envUrl && /^https:\/\//i.test(envUrl)) {
    return `${envUrl}/?invite=${encodeURIComponent(cleanCode)}`;
  }

  const rawOrigin = originOverride ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (!rawOrigin || rawOrigin === 'null') return '';

  const lower = rawOrigin.toLowerCase();
  if (
    lower.startsWith('capacitor:') ||
    lower.startsWith('file:') ||
    lower.includes('://localhost') ||
    lower.includes('://127.0.0.1')
  ) {
    return '';
  }

  // AI Studio private dev preview (ais-dev-*) blocks other Google accounts; map to shareable pre-release URL (ais-pre-*)
  const shareableOrigin = rawOrigin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  return `${shareableOrigin.replace(/\/+$/, '')}/?invite=${encodeURIComponent(cleanCode)}`;
}

export function parseFriendlySyncError(
  error: unknown,
  fallbackMessage = 'Terjadi kendala sinkronisasi data.'
): string {
  if (!error) return fallbackMessage;
  const rawMessage = error instanceof Error ? error.message : String(error);

  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      path?: string | null;
      authInfo?: { emailVerified?: boolean | null; userId?: string | null };
    };
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      const inner = parsed.error.toLowerCase();
      if (inner.includes('permission') || inner.includes('insufficient')) {
        if (parsed.authInfo?.emailVerified === false) {
          return 'Sesi akun belum memuat status verifikasi email terbaru. Silakan keluar lalu masuk ulang, atau verifikasi email terlebih dahulu.';
        }
        if (parsed.path?.includes('workspaceInvites')) {
          return 'Tidak dapat memvalidasi kode undangan. Pastikan akun Anda sudah terverifikasi email dan kode undangan benar serta masih aktif.';
        }
        return 'Izin akses ruang kerja tidak mencukupi atau keanggotaan Anda telah diperbarui. Coba tekan Sinkronkan Ulang atau pilih ruang kerja lain.';
      }
      if (inner.includes('offline') || inner.includes('unavailable')) {
        return 'Perangkat sedang offline atau server sulit dijangkau. Periksa koneksi internet Anda lalu coba lagi.';
      }
      return parsed.error || fallbackMessage;
    }
  } catch {
    // Not serialized FirestoreErrorInfo JSON
  }

  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return 'Izin akses Firestore ditolak. Pastikan email Anda sudah terverifikasi dan Anda terhubung dengan kode undangan yang masih aktif.';
  }
  if (lower.includes('client is offline') || lower.includes('unavailable')) {
    return 'Koneksi internet tidak stabil atau perangkat sedang offline. Periksa jaringan lalu coba lagi.';
  }

  return rawMessage || fallbackMessage;
}

export function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return `FH${body}`;
}

const PENDING_INVITE_STORAGE_KEY = 'finance_hub_pending_invite';

export function capturePendingInviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('invite');
    if (raw) {
      const normalized = normalizeInviteCode(raw);
      if (normalized.length >= 8) {
        window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, normalized);
        params.delete('invite');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        return normalized;
      }
    }
    return window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function peekPendingInviteCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function clearPendingInviteCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

function isOfflineOrUnavailable(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return code === 'unavailable' || msg.includes('offline') || msg.includes('unavailable');
}

async function ensureFreshVerifiedToken(user: User): Promise<void> {
  if (typeof user.getIdTokenResult === 'function') {
    const tokenResult = await user.getIdTokenResult();
    if (!tokenResult.claims.email_verified && typeof user.getIdToken === 'function') {
      await user.getIdToken(true);
    }
  }
}

export async function createWorkspaceInviteRecord(params: {
  workspace: Workspace;
  user: User;
  userName: string;
  memberRole: UserRole;
  inviteRole: InviteRole;
  maxUses: number;
}): Promise<WorkspaceInvite> {
  const { workspace, user, userName, memberRole, inviteRole, maxUses } = params;
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole)) {
    throw new Error('Hanya Pemilik atau Admin ruang kerja yang dapat membuat kode undangan.');
  }
  if (!['ADMIN', 'FINANCE', 'APPROVER', 'MEMBER'].includes(inviteRole)) {
    throw new Error('Peran undangan tidak valid.');
  }

  const safeMaxUses = Math.min(50, Math.max(1, Math.round(Number(maxUses) || 1)));
  const code = generateInviteCode();
  const cleanUserName = clampString(
    userName || user.displayName || 'Admin',
    SCHEMA_LIMITS.displayNameMaxLength
  );
  const cleanWorkspaceName = clampString(workspace.name, SCHEMA_LIMITS.workspaceNameMaxLength);
  const path = `workspaceInvites/${code}`;

  const payload = {
    code,
    workspaceId: workspace.id,
    workspaceName: cleanWorkspaceName,
    workspaceType: workspace.type,
    role: inviteRole,
    status: 'ACTIVE' as const,
    maxUses: safeMaxUses,
    usedCount: 0,
    createdBy: user.uid,
    createdByName: cleanUserName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'workspaceInvites', code), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  try {
    await writeAuditLog(
      workspace.id,
      user.uid,
      cleanUserName,
      'INVITE_CREATED',
      'WORKSPACE',
      code,
      `Membuat kode undangan ${code} (peran ${inviteRole}, kuota ${safeMaxUses} orang).`
    );
  } catch {
    // Non-fatal if audit log fails after invite creation
  }

  return {
    ...payload,
    createdAt: undefined,
    updatedAt: undefined,
  };
}

export async function listWorkspaceInvitesCreatedByUser(
  workspaceId: string,
  uid: string
): Promise<WorkspaceInvite[]> {
  const path = 'workspaceInvites';
  try {
    const q = query(
      collection(db, 'workspaceInvites'),
      where('createdBy', '==', uid),
      where('workspaceId', '==', workspaceId),
      limit(30)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as WorkspaceInvite);
    return rows.sort((a, b) => {
      const ta = a.createdAt?.seconds ?? 0;
      const tb = b.createdAt?.seconds ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function revokeWorkspaceInviteRecord(
  inviteCode: string,
  memberRole: UserRole
): Promise<void> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole)) {
    throw new Error('Hanya Pemilik atau Admin ruang kerja yang dapat mencabut kode undangan.');
  }
  const cleanCode = normalizeInviteCode(inviteCode);
  if (cleanCode.length < 8) {
    throw new Error('Kode undangan tidak valid.');
  }
  try {
    await updateDoc(doc(db, 'workspaceInvites', cleanCode), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaceInvites/${cleanCode}`);
  }
}

export async function deleteWorkspaceInviteRecord(
  inviteCode: string,
  memberRole: UserRole
): Promise<void> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole)) {
    throw new Error('Hanya Pemilik atau Admin ruang kerja yang dapat menghapus kode undangan.');
  }
  const cleanCode = normalizeInviteCode(inviteCode);
  if (cleanCode.length < 8) {
    throw new Error('Kode undangan tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'workspaceInvites', cleanCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaceInvites/${cleanCode}`);
  }
}

export async function previewWorkspaceInvite(rawCode: string): Promise<WorkspaceInvite> {
  const code = normalizeInviteCode(rawCode);
  if (code.length < 8) {
    throw new Error('Kode undangan minimal 8 karakter (contoh: FHRX5FD8FC).');
  }

  const inviteRef = doc(db, 'workspaceInvites', code);
  let snap;
  try {
    snap = await getDocFromServer(inviteRef);
  } catch (serverErr) {
    if (isOfflineOrUnavailable(serverErr)) {
      try {
        snap = await getDoc(inviteRef);
      } catch (cacheErr) {
        handleFirestoreError(cacheErr, OperationType.GET, `workspaceInvites/${code}`);
      }
    } else {
      handleFirestoreError(serverErr, OperationType.GET, `workspaceInvites/${code}`);
    }
  }

  if (!snap.exists()) {
    throw new Error('Kode undangan tidak ditemukan. Periksa kembali kode yang Anda masukkan.');
  }

  const invite = snap.data() as WorkspaceInvite;
  if (invite.status !== 'ACTIVE') {
    throw new Error('Kode undangan ini sudah dicabut atau tidak lagi aktif.');
  }
  if (invite.usedCount >= invite.maxUses) {
    throw new Error('Kuota penggunaan kode undangan ini sudah penuh.');
  }
  return invite;
}

export async function redeemWorkspaceInviteAndJoin(params: {
  rawCode: string;
  user: User;
  userName: string;
  existingWorkspaceRefs: UserWorkspaceRef[];
}): Promise<{
  workspaceId: string;
  workspaceName: string;
  role: InviteRole;
  alreadyMember?: boolean;
}> {
  const { rawCode, user, userName } = params;
  await ensureFreshVerifiedToken(user);

  const invite = await previewWorkspaceInvite(rawCode);
  const memberRef = doc(db, 'workspaces', invite.workspaceId, 'members', user.uid);
  const wsRef = doc(db, 'users', user.uid, 'workspaceRefs', invite.workspaceId);
  const inviteRef = doc(db, 'workspaceInvites', invite.code);

  const cleanUserName = clampString(
    userName || user.displayName || user.email?.split('@')[0] || 'Anggota',
    SCHEMA_LIMITS.displayNameMaxLength
  );
  const cleanWorkspaceName = clampString(
    invite.workspaceName,
    SCHEMA_LIMITS.workspaceNameMaxLength
  );

  // Check authoritative server membership doc first (handles missing/stale workspaceRefs cleanly)
  try {
    const existingMemberSnap = await getDocFromServer(memberRef).catch(() => getDoc(memberRef));
    if (existingMemberSnap.exists()) {
      const existingMember = existingMemberSnap.data() as WorkspaceMember;
      if (existingMember.status === 'SUSPENDED') {
        throw new Error(
          `Akses Anda pada "${invite.workspaceName}" sedang ditangguhkan oleh Pemilik.`
        );
      }

      // Self-heal missing or outdated workspaceRef if user is already an ACTIVE member
      const existingWsRefSnap = await getDocFromServer(wsRef).catch(() => getDoc(wsRef));
      if (!existingWsRefSnap.exists()) {
        await setDoc(wsRef, {
          workspaceId: invite.workspaceId,
          userId: user.uid,
          name: cleanWorkspaceName,
          type: invite.workspaceType,
          role: existingMember.role,
          status: 'ACTIVE',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await updateDoc(doc(db, 'users', user.uid), {
          defaultWorkspaceId: invite.workspaceId,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }

      return {
        workspaceId: invite.workspaceId,
        workspaceName: invite.workspaceName,
        role: existingMember.role as InviteRole,
        alreadyMember: true,
      };
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('ditangguhkan')) {
      throw err;
    }
    // Permission error when member doesn't exist yet is normal depending on rules; continue to transaction
  }

  try {
    await runTransaction(db, async (tx) => {
      const [liveInviteSnap, liveMemberSnap, liveWsRefSnap] = await Promise.all([
        tx.get(inviteRef),
        tx.get(memberRef),
        tx.get(wsRef),
      ]);

      if (!liveInviteSnap.exists()) {
        throw new Error('Kode undangan tidak ditemukan.');
      }
      const liveInvite = liveInviteSnap.data() as WorkspaceInvite;
      if (liveInvite.status !== 'ACTIVE') {
        throw new Error('Kode undangan ini sudah dicabut atau tidak lagi aktif.');
      }
      const currentUsed = Number(liveInvite.usedCount) || 0;
      if (currentUsed >= liveInvite.maxUses) {
        throw new Error('Kuota penggunaan kode undangan ini sudah penuh.');
      }
      if (liveMemberSnap.exists()) {
        throw new Error(`Anda sudah terdaftar sebagai anggota di "${liveInvite.workspaceName}".`);
      }

      tx.set(memberRef, {
        userId: user.uid,
        workspaceId: liveInvite.workspaceId,
        displayName: cleanUserName,
        role: liveInvite.role,
        status: 'ACTIVE',
        inviteCode: liveInvite.code,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (liveWsRefSnap.exists()) {
        tx.update(wsRef, {
          name: cleanWorkspaceName,
          type: liveInvite.workspaceType,
          role: liveInvite.role,
          status: 'ACTIVE',
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(wsRef, {
          workspaceId: liveInvite.workspaceId,
          userId: user.uid,
          name: cleanWorkspaceName,
          type: liveInvite.workspaceType,
          role: liveInvite.role,
          status: 'ACTIVE',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(inviteRef, {
        usedCount: currentUsed + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Kode undangan') ||
        error.message.includes('Kuota penggunaan') ||
        error.message.includes('sudah terdaftar'))
    ) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `workspaces/${invite.workspaceId}/members/${user.uid}`
    );
  }

  try {
    await updateDoc(doc(db, 'users', user.uid), {
      defaultWorkspaceId: invite.workspaceId,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if profile default update fails; workspaceRefs already includes the joined workspace
  }

  try {
    await writeAuditLog(
      invite.workspaceId,
      user.uid,
      cleanUserName,
      'MEMBER_JOINED',
      'WORKSPACE',
      user.uid,
      `${cleanUserName} bergabung menggunakan kode undangan ${invite.code} (peran ${invite.role}).`
    );
  } catch {
    // Non-fatal so audit failure doesn't mask a successful join
  }

  return {
    workspaceId: invite.workspaceId,
    workspaceName: invite.workspaceName,
    role: invite.role,
  };
}

export async function updateWorkspaceMemberRecord(params: {
  workspaceId: string;
  actorUser: User;
  actorName: string;
  actorRole: UserRole;
  targetMember: WorkspaceMember;
  updates: { role?: InviteRole; status?: 'ACTIVE' | 'SUSPENDED' };
}): Promise<void> {
  const { workspaceId, actorUser, actorName, actorRole, targetMember, updates } = params;
  if (!['SUPER_ADMIN', 'OWNER'].includes(actorRole)) {
    throw new Error('Hanya Pemilik ruang kerja yang dapat mengubah peran atau status anggota.');
  }
  if (targetMember.role === 'OWNER' || targetMember.role === 'SUPER_ADMIN') {
    throw new Error('Peran Pemilik utama tidak dapat diubah.');
  }
  if (targetMember.userId === actorUser.uid) {
    throw new Error('Anda tidak dapat mengubah peran Anda sendiri.');
  }

  const nextRole = updates.role ?? targetMember.role;
  const nextStatus = updates.status ?? targetMember.status;

  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'members', targetMember.userId), {
      displayName: clampString(targetMember.displayName, SCHEMA_LIMITS.displayNameMaxLength),
      role: nextRole,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${workspaceId}/members/${targetMember.userId}`
    );
  }

  await writeAuditLog(
    workspaceId,
    actorUser.uid,
    actorName,
    'MEMBER_UPDATED',
    'WORKSPACE',
    targetMember.userId,
    `Memperbarui akses "${targetMember.displayName}" menjadi ${nextRole} (${nextStatus === 'ACTIVE' ? 'Aktif' : 'Ditangguhkan'}).`
  );
}

export async function removeWorkspaceMemberRecord(params: {
  workspaceId: string;
  actorUser: User;
  actorName: string;
  actorRole: UserRole;
  targetMember: WorkspaceMember;
}): Promise<void> {
  const { workspaceId, actorUser, actorName, actorRole, targetMember } = params;
  if (!['SUPER_ADMIN', 'OWNER'].includes(actorRole)) {
    throw new Error('Hanya Pemilik ruang kerja yang dapat mengeluarkan anggota.');
  }
  if (targetMember.userId === actorUser.uid || targetMember.role === 'OWNER') {
    throw new Error('Pemilik utama tidak dapat dikeluarkan dari ruang kerja.');
  }

  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', targetMember.userId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `workspaces/${workspaceId}/members/${targetMember.userId}`
    );
  }

  await writeAuditLog(
    workspaceId,
    actorUser.uid,
    actorName,
    'MEMBER_REMOVED',
    'WORKSPACE',
    targetMember.userId,
    `Mengeluarkan "${targetMember.displayName}" dari ruang kerja.`
  );
}

export async function leaveSharedWorkspaceRecord(params: {
  workspaceId: string;
  user: User;
  userName: string;
  currentRole: UserRole;
}): Promise<void> {
  const { workspaceId, user, userName, currentRole } = params;
  if (currentRole === 'OWNER') {
    throw new Error('Pemilik utama tidak dapat keluar dari ruang kerja miliknya sendiri.');
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'workspaces', workspaceId, 'members', user.uid));
  batch.delete(doc(db, 'users', user.uid, 'workspaceRefs', workspaceId));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `workspaces/${workspaceId}/members/${user.uid}`
    );
  }

  void userName;
}
