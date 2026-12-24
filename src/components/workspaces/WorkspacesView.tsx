import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  Home,
  Link2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Shield,
  Trash2,
  User as UserIcon,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { shareInviteText } from '../../lib/capacitor';
import {
  buildInviteShareUrl,
  clearPendingInviteCode,
  normalizeInviteCode,
  parseFriendlySyncError,
  peekPendingInviteCode,
} from '../../services/workspaceInviteService';
import type {
  AuditLog,
  InviteRole,
  WorkspaceInvite,
  WorkspaceMember,
  WorkspaceType,
} from '../../types/finance';
import {
  formatIDR,
  formatTimestampID,
  getRoleLabel,
  getWorkspaceTypeLabel,
  parseRupiahInput,
  roundIDR,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  Chip,
  ConfirmDialog,
  CurrencyInput,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

type AuditModuleFilter = 'ALL' | 'TRANSACTIONS' | 'ACCOUNTS' | 'BUDGETS';
export type WorkspaceSectionFilter = 'ALL' | 'WORKSPACE' | 'AUDIT';

const WORKSPACE_SECTION_OPTIONS: { value: WorkspaceSectionFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'WORKSPACE', label: 'Ruang Kerja & Anggota' },
  { value: 'AUDIT', label: 'Jejak Audit' },
];

const AUDIT_FILTER_OPTIONS: { value: AuditModuleFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'TRANSACTIONS', label: 'Transaksi' },
  { value: 'ACCOUNTS', label: 'Akun' },
  { value: 'BUDGETS', label: 'Anggaran' },
];

const INVITE_ROLE_OPTIONS: { value: InviteRole; label: string; hint: string }[] = [
  {
    value: 'FINANCE',
    label: 'Keuangan (Disarankan untuk Pasangan)',
    hint: 'Dapat mencatat, mengelola akun, anggaran, dan target tabungan bersama.',
  },
  {
    value: 'MEMBER',
    label: 'Anggota Keluarga',
    hint: 'Dapat memantau ruang kerja dan mencatat transaksi sesuai batas konfirmasi.',
  },
  {
    value: 'APPROVER',
    label: 'Penyetuju',
    hint: 'Dapat menyetujui atau menolak pengajuan transaksi anggota.',
  },
  {
    value: 'ADMIN',
    label: 'Admin Ruang Kerja',
    hint: 'Akses penuh keuangan termasuk membuat kode undangan baru dan mengelola log audit.',
  },
];

interface WorkspacesViewProps {
  initialSection?: WorkspaceSectionFilter;
}

export function WorkspacesView({ initialSection = 'ALL' }: WorkspacesViewProps) {
  const { firebaseUser } = useAuth();
  const {
    workspaceRefs,
    activeWorkspaceId,
    activeWorkspace,
    memberRole,
    members,
    auditLogs,
    refreshAuditLogs,
    workspaceSyncError,
    lastSyncedAt,
    resyncWorkspace,
    isWorkspaceAdmin,
    switchWorkspace,
    createWorkspace,
    editWorkspace,
    createInvite,
    fetchMyWorkspaceInvites,
    revokeInvite,
    removeInvite,
    previewInviteCode,
    joinWorkspaceByInvite,
    updateMemberAccess,
    removeMember,
    leaveActiveWorkspace,
    removeAuditLog,
    inspectClearAllAuditLogs,
    clearAllAuditLogs,
  } = useWorkspace();
  const { showToast } = useToast();

  const initialPendingInvite = useMemo(() => peekPendingInviteCode(), []);

  const [sectionFilter, setSectionFilter] = useState<WorkspaceSectionFilter>(initialSection);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<WorkspaceType>('FAMILY');
  const [description, setDescription] = useState('');
  const [approvalThreshold, setApprovalThreshold] = useState('0');
  const [auditFilter, setAuditFilter] = useState<AuditModuleFilter>('ALL');
  const [submitting, setSubmitting] = useState(false);

  const [prevInitialSection, setPrevInitialSection] = useState(initialSection);
  if (initialSection !== prevInitialSection) {
    setPrevInitialSection(initialSection);
    setSectionFilter(initialSection);
  }

  useEffect(() => {
    if (activeWorkspaceId && (sectionFilter === 'ALL' || sectionFilter === 'AUDIT')) {
      void refreshAuditLogs();
    }
  }, [activeWorkspaceId, sectionFilter, refreshAuditLogs]);

  // Join workspace via invite state
  const [showJoinPanel, setShowJoinPanel] = useState(Boolean(initialPendingInvite));
  const [joinCodeInput, setJoinCodeInput] = useState(initialPendingInvite);
  const [previewingInvite, setPreviewingInvite] = useState(false);
  const [invitePreview, setInvitePreview] = useState<WorkspaceInvite | null>(null);
  const [joiningWorkspace, setJoiningWorkspace] = useState(false);

  // Admin invite generator state
  const [inviteRole, setInviteRole] = useState<InviteRole>('FINANCE');
  const [inviteMaxUses, setInviteMaxUses] = useState('5');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [myInvites, setMyInvites] = useState<WorkspaceInvite[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [inviteBusyCode, setInviteBusyCode] = useState<string | null>(null);

  // Member management state
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [targetRemoveMember, setTargetRemoveMember] = useState<WorkspaceMember | null>(null);
  const [removingMember, setRemovingMember] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [leavingWorkspace, setLeavingWorkspace] = useState(false);

  // Audit deletion state
  const [targetDeleteLog, setTargetDeleteLog] = useState<AuditLog | null>(null);
  const [deletingSingleLog, setDeletingSingleLog] = useState(false);
  const [inspectingAllLogs, setInspectingAllLogs] = useState(false);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [totalAuditCount, setTotalAuditCount] = useState<number>(0);
  const [clearingAllLogs, setClearingAllLogs] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  // Edit active workspace modal state
  const [editWsOpen, setEditWsOpen] = useState(false);
  const [editWsName, setEditWsName] = useState('');
  const [editWsDesc, setEditWsDesc] = useState('');
  const [editWsThreshold, setEditWsThreshold] = useState('0');
  const [savingWs, setSavingWs] = useState(false);

  const isOwnerOrSuperAdmin = memberRole === 'OWNER' || memberRole === 'SUPER_ADMIN';

  const loadInvites = useCallback(async () => {
    if (!isWorkspaceAdmin || !activeWorkspaceId) {
      setMyInvites([]);
      return;
    }
    setLoadingInvites(true);
    try {
      const list = await fetchMyWorkspaceInvites();
      setMyInvites(list);
    } catch {
      // Non-fatal if invite list cannot load offline
    } finally {
      setLoadingInvites(false);
    }
  }, [isWorkspaceAdmin, activeWorkspaceId, fetchMyWorkspaceInvites]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const filteredLogs = useMemo(() => {
    if (auditFilter === 'ALL') return auditLogs;
    return auditLogs.filter((log) => log.module === auditFilter);
  }, [auditLogs, auditFilter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await createWorkspace({
        name,
        type,
        description: description.trim() || undefined,
        approvalThreshold: parseRupiahInput(approvalThreshold),
      });
      showToast(`Ruang kerja "${name}" berhasil dibuat dan diaktifkan.`, 'success');
      setName('');
      setDescription('');
      setApprovalThreshold('0');
      setShowCreate(false);
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal membuat ruang kerja.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditWorkspaceModal = () => {
    if (!activeWorkspace) return;
    setEditWsName(activeWorkspace.name);
    setEditWsDesc(activeWorkspace.description ?? '');
    setEditWsThreshold(String(roundIDR(activeWorkspace.approvalThreshold || 0)));
    setEditWsOpen(true);
  };

  const handleEditWorkspaceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || savingWs) return;
    const cleanName = editWsName.trim();
    if (!cleanName) {
      showToast('Nama ruang kerja wajib diisi.', 'error');
      return;
    }
    setSavingWs(true);
    try {
      await editWorkspace(activeWorkspace, {
        name: cleanName,
        description: editWsDesc.trim(),
        approvalThreshold: parseRupiahInput(editWsThreshold),
      });
      showToast(`Pengaturan ruang kerja "${cleanName}" berhasil diperbarui.`, 'success');
      setEditWsOpen(false);
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal memperbarui ruang kerja.'), 'error');
    } finally {
      setSavingWs(false);
    }
  };

  const handleJoinCodeChange = (raw: string) => {
    setInvitePreview(null);
    if (raw.includes('invite=') || /kode\s+undangan/i.test(raw) || /\s/.test(raw.trim())) {
      const extracted = normalizeInviteCode(raw);
      setJoinCodeInput(extracted || raw);
      return;
    }
    setJoinCodeInput(raw);
  };

  const handlePreviewInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (previewingInvite) return;
    const normalized = normalizeInviteCode(joinCodeInput);
    setJoinCodeInput(normalized);
    if (!normalized) {
      showToast('Masukkan kode undangan terlebih dahulu.', 'error');
      return;
    }

    setPreviewingInvite(true);
    setInvitePreview(null);
    try {
      const found = await previewInviteCode(normalized);
      setInvitePreview(found);
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Kode undangan tidak valid.'), 'error');
    } finally {
      setPreviewingInvite(false);
    }
  };

  const handleJoinByInvite = async () => {
    if (joiningWorkspace) return;
    const normalized = normalizeInviteCode(invitePreview?.code || joinCodeInput);
    setJoinCodeInput(normalized);
    if (!normalized) {
      showToast('Masukkan kode undangan terlebih dahulu.', 'error');
      return;
    }

    setJoiningWorkspace(true);
    try {
      const result = await joinWorkspaceByInvite(normalized);
      clearPendingInviteCode();
      setJoinCodeInput('');
      setInvitePreview(null);
      setShowJoinPanel(false);
      showToast(
        result.alreadyMember
          ? `Ruang kerja "${result.workspaceName}" (${getRoleLabel(result.role)}) berhasil disinkronkan ulang.`
          : `Berhasil bergabung & tersinkronisasi ke "${result.workspaceName}" sebagai ${getRoleLabel(result.role)}.`,
        'success'
      );
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal bergabung menggunakan kode undangan.'), 'error');
    } finally {
      setJoiningWorkspace(false);
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (creatingInvite || !isWorkspaceAdmin) return;
    setCreatingInvite(true);
    try {
      const created = await createInvite({
        role: inviteRole,
        maxUses: Number(inviteMaxUses) || 5,
      });
      setMyInvites((prev) => [created, ...prev]);
      showToast(`Kode undangan ${created.code} siap dibagikan ke anggota keluarga.`, 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal membuat kode undangan.'), 'error');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleManualResync = async () => {
    if (resyncing) return;
    setResyncing(true);
    try {
      await resyncWorkspace();
      await loadInvites();
      showToast('Sinkronisasi real-time ruang kerja diperbarui.', 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal memperbarui sinkronisasi.'), 'error');
    } finally {
      setResyncing(false);
    }
  };

  const handleCopyInviteCode = async (code: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        showToast(`Kode undangan ${code} disalin.`, 'success');
      } else {
        showToast(`Salin kode ini secara manual: ${code}`, 'info');
      }
    } catch {
      showToast(`Salin kode ini secara manual: ${code}`, 'info');
    }
  };

  const handleShareInvite = async (invite: WorkspaceInvite) => {
    const shareUrl = buildInviteShareUrl(invite.code);
    const text = [
      `Undangan Sinkronisasi FINANCE HUB`,
      `Kode Undangan: ${invite.code}`,
      `Ruang Kerja: ${invite.workspaceName} (${getWorkspaceTypeLabel(invite.workspaceType)})`,
      `Peran: ${getRoleLabel(invite.role)}`,
      ``,
      `Cara bergabung:`,
      `1. Buka aplikasi FINANCE HUB (Android APK atau web yang sudah di-Publish) dan masuk dengan akun Google atau Email terverifikasi Anda sendiri.`,
      `2. Buka menu Ruang Kerja > Gabung Undangan lalu masukkan kode: ${invite.code}`,
      shareUrl
        ? `3. Atau buka tautan langsung (jika aplikasi web sudah di-Publish): ${shareUrl}`
        : null,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    try {
      const result = await shareInviteText({
        title: `Undangan ${invite.workspaceName} — FINANCE HUB`,
        text,
        url: shareUrl || undefined,
      });
      showToast(
        result === 'shared'
          ? 'Undangan siap dikirim ke anggota keluarga.'
          : 'Pesan & kode undangan disalin ke clipboard.',
        'success'
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      showToast(parseFriendlySyncError(err, 'Gagal membagikan undangan.'), 'error');
    }
  };

  const handleRevokeInvite = async (code: string) => {
    if (inviteBusyCode) return;
    setInviteBusyCode(code);
    try {
      await revokeInvite(code);
      setMyInvites((prev) =>
        prev.map((inv) => (inv.code === code ? { ...inv, status: 'REVOKED' } : inv))
      );
      showToast(`Kode undangan ${code} berhasil dicabut.`, 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal mencabut kode undangan.'), 'error');
    } finally {
      setInviteBusyCode(null);
    }
  };

  const handleDeleteInvite = async (code: string) => {
    if (inviteBusyCode) return;
    setInviteBusyCode(code);
    try {
      await removeInvite(code);
      setMyInvites((prev) => prev.filter((inv) => inv.code !== code));
      showToast(`Kode undangan ${code} dihapus.`, 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal menghapus kode undangan.'), 'error');
    } finally {
      setInviteBusyCode(null);
    }
  };

  const handleMemberRoleOrStatusChange = async (
    target: WorkspaceMember,
    updates: { role?: InviteRole; status?: 'ACTIVE' | 'SUSPENDED' }
  ) => {
    if (updatingMemberId) return;
    setUpdatingMemberId(target.userId);
    try {
      await updateMemberAccess(target, updates);
      showToast(`Akses "${target.displayName}" diperbarui.`, 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal memperbarui akses anggota.'), 'error');
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!targetRemoveMember || removingMember) return;
    setRemovingMember(true);
    try {
      await removeMember(targetRemoveMember);
      showToast(`"${targetRemoveMember.displayName}" dikeluarkan dari ruang kerja.`, 'success');
      setTargetRemoveMember(null);
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal mengeluarkan anggota.'), 'error');
    } finally {
      setRemovingMember(false);
    }
  };

  const handleConfirmLeaveWorkspace = async () => {
    if (leavingWorkspace) return;
    setLeavingWorkspace(true);
    try {
      const wsName = activeWorkspace?.name ?? 'ruang kerja';
      await leaveActiveWorkspace();
      setConfirmLeaveOpen(false);
      showToast(`Anda keluar dari "${wsName}".`, 'success');
    } catch (err) {
      showToast(parseFriendlySyncError(err, 'Gagal keluar dari ruang kerja.'), 'error');
    } finally {
      setLeavingWorkspace(false);
    }
  };

  const handleConfirmDeleteSingleLog = async () => {
    if (!targetDeleteLog || deletingSingleLog) return;
    setDeletingSingleLog(true);
    try {
      await removeAuditLog(targetDeleteLog.id);
      showToast('Catatan audit berhasil dihapus.', 'success');
      setTargetDeleteLog(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus catatan audit.', 'error');
    } finally {
      setDeletingSingleLog(false);
    }
  };

  const handleOpenClearAllLogs = async () => {
    if (inspectingAllLogs || !isWorkspaceAdmin) return;
    setInspectingAllLogs(true);
    try {
      const { totalCount } = await inspectClearAllAuditLogs();
      if (totalCount === 0) {
        showToast('Belum ada riwayat jejak audit untuk dihapus.', 'info');
        return;
      }
      setTotalAuditCount(totalCount);
      setConfirmClearAllOpen(true);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memeriksa jumlah jejak audit.',
        'error'
      );
    } finally {
      setInspectingAllLogs(false);
    }
  };

  const handleConfirmClearAllLogs = async () => {
    if (clearingAllLogs) return;
    setClearingAllLogs(true);
    try {
      const { deletedCount } = await clearAllAuditLogs();
      showToast(`Berhasil menghapus ${deletedCount} riwayat jejak audit aktivitas.`, 'success');
      setConfirmClearAllOpen(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus keseluruhan jejak audit.',
        'error'
      );
    } finally {
      setClearingAllLogs(false);
    }
  };

  const getWsIcon = (t: WorkspaceType) => {
    if (t === 'FAMILY') return Home;
    if (t === 'BUSINESS') return Building2;
    return UserIcon;
  };

  const selectedRoleHint =
    INVITE_ROLE_OPTIONS.find((item) => item.value === inviteRole)?.hint ?? '';

  const showWorkspaceBlocks = sectionFilter === 'ALL' || sectionFilter === 'WORKSPACE';
  const showAuditBlock = sectionFilter === 'ALL' || sectionFilter === 'AUDIT';

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        title="Ruang Kerja Pribadi, Keluarga & Bisnis"
        subtitle="Setiap pengguna memiliki ruang kerja pribadi terisolasi, dan dapat bergabung ke ruang kerja Keluarga/Bisnis untuk sinkronisasi real-time"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => {
                setSectionFilter('ALL');
                setShowJoinPanel((v) => !v);
              }}
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              {showJoinPanel ? 'Tutup Undangan' : 'Gabung Undangan'}
            </Button>
            <Button
              type="button"
              size="md"
              onClick={() => {
                setSectionFilter('ALL');
                setShowCreate((v) => !v);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {showCreate ? 'Tutup Formulir' : 'Buat Ruang Kerja Baru'}
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Pilih tampilan bagian ruang kerja atau audit"
          options={WORKSPACE_SECTION_OPTIONS}
          value={sectionFilter}
          onChange={setSectionFilter}
        />
      </div>

      {/* Real-Time Sync Status & Error Recovery Strip */}
      <SurfaceCard
        padding="sm"
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          {workspaceSyncError ? (
            <AlertCircle
              className="h-4 w-4 text-[var(--fh-coral)] shrink-0 mt-0.5 sm:mt-0"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 text-[var(--fh-mint)] shrink-0 mt-0.5 sm:mt-0"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 text-xs flex flex-wrap items-center gap-2">
            {workspaceSyncError ? (
              <>
                <StatusLabel label="Gangguan" tone="coral" />
                <p className="font-medium text-[var(--fh-coral)] break-words">
                  {workspaceSyncError}
                </p>
              </>
            ) : (
              <>
                <StatusLabel label="Sinkronisasi Aktif" tone="mint" />
                <p className="font-medium text-[var(--fh-text)]">
                  <span className="text-[var(--fh-text-secondary)] font-normal">
                    {members.length} anggota terhubung di{' '}
                    {activeWorkspace?.name ?? 'ruang kerja aktif'}
                    {lastSyncedAt
                      ? ` · Terakhir diperbarui ${lastSyncedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
                      : ''}
                  </span>
                </p>
              </>
            )}
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="md"
          disabled={resyncing}
          onClick={() => void handleManualResync()}
          className="shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${resyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          {resyncing ? 'Menyinkronkan...' : 'Sinkronkan Ulang'}
        </Button>
      </SurfaceCard>

      {showJoinPanel && (
        <SurfaceCard padding="lg" variant="elevated">
          <SectionHeader
            title="Gabung Ruang Kerja Keluarga / Tim"
            subtitle="Tempel kode undangan, tautan, atau seluruh pesan undangan WhatsApp agar data keuangan langsung tersinkronisasi"
            action={<Users className="h-4 w-4 text-[var(--fh-teal)]" />}
            className="mb-4"
          />

          <form onSubmit={handlePreviewInvite} className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="fh-invite-code-input"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                Kode Undangan / Tautan / Pesan Undangan
              </label>
              <input
                id="fh-invite-code-input"
                type="text"
                value={joinCodeInput}
                onChange={(e) => handleJoinCodeChange(e.target.value)}
                placeholder="Contoh: FHRX5FD8FC atau tempel pesan/tautan undangan"
                className={`${FH_INPUT_CLASS} font-mono uppercase tracking-wider`}
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Button
                type="submit"
                variant="secondary"
                size="md"
                disabled={previewingInvite || joiningWorkspace}
              >
                {previewingInvite ? 'Memeriksa...' : 'Cek Kode'}
              </Button>
              <Button
                type="button"
                variant="emerald"
                size="md"
                disabled={
                  joiningWorkspace || previewingInvite || !normalizeInviteCode(joinCodeInput)
                }
                onClick={() => void handleJoinByInvite()}
              >
                <UserPlus className="h-4 w-4" />
                {joiningWorkspace ? 'Menyinkronkan...' : 'Langsung Gabung'}
              </Button>
            </div>
          </form>

          {invitePreview && (
            <div className="mt-4 rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip size="sm" tone="teal">
                    {getWorkspaceTypeLabel(invitePreview.workspaceType)}
                  </Chip>
                  <Chip size="sm" tone="gold">
                    Peran: {getRoleLabel(invitePreview.role)}
                  </Chip>
                </div>
                <p className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                  {invitePreview.workspaceName}
                </p>
                <p className="text-xs text-[var(--fh-text-muted)]">
                  Diundang oleh {invitePreview.createdByName} · Sisa kuota:{' '}
                  {Math.max(0, invitePreview.maxUses - invitePreview.usedCount)} orang
                </p>
              </div>
              <Button
                type="button"
                variant="emerald"
                size="md"
                disabled={joiningWorkspace}
                onClick={() => void handleJoinByInvite()}
              >
                <UserPlus className="h-4 w-4" />
                {joiningWorkspace ? 'Menyinkronkan...' : 'Gabung & Sinkronkan'}
              </Button>
            </div>
          )}
        </SurfaceCard>
      )}

      {showCreate && (
        <SurfaceCard padding="lg">
          <form onSubmit={handleCreate} className="space-y-4">
            <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
              Buat Ruang Kerja Baru
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="fh-ws-name"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Nama Ruang Kerja / Entitas Bisnis
                </label>
                <input
                  id="fh-ws-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Keuangan Keluarga atau PT Maju Nusantara"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="fh-ws-type"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Tipe Ruang Kerja
                </label>
                <select
                  id="fh-ws-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as WorkspaceType)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="PERSONAL">Pribadi</option>
                  <option value="FAMILY">Keluarga (Sinkronisasi Keluarga)</option>
                  <option value="BUSINESS">Bisnis / Perusahaan</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="fh-ws-threshold"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Batas Konfirmasi Otomatis (Rp 0 = tanpa batas)
                </label>
                <CurrencyInput
                  id="fh-ws-threshold"
                  emptyWhenZero={false}
                  value={approvalThreshold}
                  onValueChange={setApprovalThreshold}
                />
              </div>
              <div>
                <label
                  htmlFor="fh-ws-desc"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Deskripsi Singkat (Opsional)
                </label>
                <input
                  id="fh-ws-desc"
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Catatan operasional atau tujuan ruang kerja"
                  className={FH_INPUT_CLASS}
                />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setShowCreate(false)}
              >
                Batal
              </Button>
              <Button type="submit" variant="teal" size="md" disabled={submitting}>
                {submitting ? 'Membuat...' : 'Buat Ruang Kerja'}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Workspace Cards */}
      {showWorkspaceBlocks && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {workspaceRefs.map((ws) => {
            const Icon = getWsIcon(ws.type);
            const isActive = ws.workspaceId === activeWorkspaceId;
            return (
              <button
                key={ws.workspaceId}
                type="button"
                onClick={() => void switchWorkspace(ws.workspaceId)}
                className={`fh-press text-left rounded-[16px] p-5 transition-all cursor-pointer min-h-[112px] ${
                  isActive
                    ? 'fh-surface-hero text-white border border-[#2DD4BF]/50'
                    : 'fh-surface-card hover:border-[var(--fh-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-medium ${
                      isActive ? 'text-[#99F6E4]' : 'text-[var(--fh-text-muted)]'
                    }`}
                  >
                    {getWorkspaceTypeLabel(ws.type)} ·{' '}
                    {getRoleLabel(isActive ? memberRole : ws.role)}
                  </span>
                  {isActive ? (
                    <CheckCircle2 className="h-4 w-4 text-[#34D399] shrink-0" aria-hidden="true" />
                  ) : (
                    <Icon
                      className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <h3
                  className={`mt-2 font-display text-base font-bold truncate ${
                    isActive ? 'text-white' : 'text-[var(--fh-text)]'
                  }`}
                >
                  {ws.name}
                </h3>
                <p
                  className={`mt-1 text-xs ${
                    isActive ? 'text-slate-200' : 'text-[var(--fh-text-muted)]'
                  }`}
                >
                  {isActive ? 'Ruang kerja sedang aktif' : 'Klik untuk beralih ke ruang kerja ini'}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Family & Team Sync Invitations (Admin / Owner) */}
      {showWorkspaceBlocks && isWorkspaceAdmin && activeWorkspace && (
        <SurfaceCard padding="lg">
          <SectionHeader
            title={`Undang & Sinkronisasi Anggota (${activeWorkspace.name})`}
            subtitle="Buat kode undangan agar pasangan, keluarga, atau tim dapat bergabung ke ruang kerja ini dengan akun Google/Email masing-masing"
            action={<UserPlus className="h-4 w-4 text-[var(--fh-gold)]" />}
            className="mb-4"
          />

          <form
            onSubmit={handleCreateInvite}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-6">
              <label
                htmlFor="fh-invite-role"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                Peran Anggota yang Diundang
              </label>
              <select
                id="fh-invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as InviteRole)}
                className={FH_SELECT_CLASS}
              >
                {INVITE_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label
                htmlFor="fh-invite-max-uses"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                Batas Pemakaian
              </label>
              <select
                id="fh-invite-max-uses"
                value={inviteMaxUses}
                onChange={(e) => setInviteMaxUses(e.target.value)}
                className={FH_SELECT_CLASS}
              >
                <option value="1">1 orang</option>
                <option value="3">3 orang</option>
                <option value="5">5 orang</option>
                <option value="10">10 orang</option>
                <option value="25">25 orang</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                variant="teal"
                size="md"
                className="w-full"
                disabled={creatingInvite}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {creatingInvite ? 'Membuat...' : 'Buat Kode Undangan'}
              </Button>
            </div>
          </form>

          {selectedRoleHint && (
            <p className="mt-2.5 text-xs text-[var(--fh-text-muted)]">{selectedRoleHint}</p>
          )}

          {myInvites.length > 0 && (
            <div className="mt-3 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 text-xs text-[var(--fh-text-secondary)] leading-relaxed space-y-1">
              <p className="font-semibold text-[var(--fh-text)]">
                Panduan sinkronisasi anggota keluarga:
              </p>
              <p>
                1. Anggota keluarga login di akun Google/Email masing-masing (pastikan sudah klik
                verifikasi email jika mendaftar lewat email).
              </p>
              <p>
                2. Buka menu <span className="font-semibold">Ruang Kerja &gt; Gabung Undangan</span>{' '}
                lalu masukkan kode undangan atau tempel pesan dari tombol{' '}
                <span className="font-semibold">Bagikan</span>.
              </p>
              <p className="text-[var(--fh-text-muted)]">
                Tips tautan web: Jika tautan undangan (<code>ais-pre-...</code>) menampilkan 404 di
                browser HP, klik tombol <span className="font-semibold">Publish</span> di kanan atas
                AI Studio terlebih dahulu, atau cukup bagikan kode undangan ke aplikasi Android APK
                anggota keluarga.
              </p>
              {activeWorkspace.type === 'PERSONAL' && members.length <= 1 && (
                <p className="text-[var(--fh-gold)]">
                  Catatan: Ruang kerja ini bertipe Pribadi. Jika ingin memisahkan catatan pribadi
                  dan kas rumah tangga, Anda juga bisa menekan &ldquo;Buat Ruang Kerja Baru&rdquo;
                  lalu pilih tipe Keluarga.
                </p>
              )}
            </div>
          )}

          {loadingInvites ? (
            <p className="mt-4 text-xs text-[var(--fh-text-muted)]">Memuat daftar undangan...</p>
          ) : myInvites.length > 0 ? (
            <div className="mt-5 divide-y divide-[var(--fh-border)] border-t border-[var(--fh-border)]">
              {myInvites.map((inv) => {
                const isRevoked = inv.status === 'REVOKED' || inv.usedCount >= inv.maxUses;
                const busy = inviteBusyCode === inv.code;
                return (
                  <div
                    key={inv.code}
                    className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm tracking-wider text-[var(--fh-text)]">
                          {inv.code}
                        </span>
                        <Chip size="sm" tone={isRevoked ? 'neutral' : 'electric'}>
                          {getRoleLabel(inv.role)}
                        </Chip>
                        <StatusLabel
                          label={
                            inv.status === 'REVOKED'
                              ? 'Dicabut'
                              : inv.usedCount >= inv.maxUses
                                ? 'Penuh'
                                : 'Aktif'
                          }
                          tone={isRevoked ? 'neutral' : 'mint'}
                        />
                      </div>
                      <p className="text-[var(--fh-text-muted)] tabular-nums-strict">
                        Terpakai {inv.usedCount} dari {inv.maxUses} kuota
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={busy}
                        onClick={() => void handleCopyInviteCode(inv.code)}
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Salin
                      </Button>
                      {!isRevoked && (
                        <>
                          <Button
                            type="button"
                            variant="teal"
                            size="md"
                            disabled={busy}
                            onClick={() => void handleShareInvite(inv)}
                          >
                            <Share2 className="h-4 w-4" aria-hidden="true" />
                            Bagikan
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="md"
                            disabled={busy}
                            onClick={() => void handleRevokeInvite(inv.code)}
                            title="Cabut kode undangan ini"
                          >
                            <Ban className="h-4 w-4" aria-hidden="true" />
                            Cabut
                          </Button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteInvite(inv.code)}
                        aria-label={`Hapus kode undangan ${inv.code}`}
                        title="Hapus permanen kode undangan"
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </SurfaceCard>
      )}

      {/* Active Workspace Details: Members & Audit Trail */}
      <div
        className={`grid grid-cols-1 ${sectionFilter === 'ALL' ? 'lg:grid-cols-2' : ''} gap-5 sm:gap-6`}
      >
        {showWorkspaceBlocks && (
          <SurfaceCard>
            <SectionHeader
              title={`Anggota & Peran (${activeWorkspace?.name ?? '-'})`}
              subtitle={`Batas konfirmasi otomatis: ${
                activeWorkspace && activeWorkspace.approvalThreshold > 0
                  ? formatIDR(activeWorkspace.approvalThreshold)
                  : 'Tanpa Batas'
              }`}
              action={
                <div className="flex items-center gap-2">
                  {isOwnerOrSuperAdmin &&
                    activeWorkspace &&
                    activeWorkspace.status !== 'ARCHIVED' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={openEditWorkspaceModal}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Ubah
                      </Button>
                    )}
                  <Shield className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                </div>
              }
              className="mb-4"
            />

            <div className="divide-y divide-[var(--fh-border)]">
              {members.map((m) => {
                const isSelf = m.userId === firebaseUser?.uid;
                const canManageTarget =
                  isOwnerOrSuperAdmin && !isSelf && m.role !== 'OWNER' && m.role !== 'SUPER_ADMIN';
                const busyMember = updatingMemberId === m.userId;

                return (
                  <div
                    key={m.userId}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-[var(--fh-text)] truncate">
                        {m.displayName} {isSelf ? '(Anda)' : ''}
                      </p>
                      <StatusLabel
                        label={m.status === 'ACTIVE' ? 'Aktif' : 'Ditangguhkan'}
                        tone={m.status === 'ACTIVE' ? 'mint' : 'amber'}
                      />
                    </div>

                    {canManageTarget ? (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Ubah peran untuk ${m.displayName}`}
                          disabled={busyMember}
                          value={m.role}
                          onChange={(e) =>
                            void handleMemberRoleOrStatusChange(m, {
                              role: e.target.value as InviteRole,
                            })
                          }
                          className="min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs font-medium text-[var(--fh-text)]"
                        >
                          <option value="ADMIN">Admin</option>
                          <option value="FINANCE">Keuangan</option>
                          <option value="APPROVER">Penyetuju</option>
                          <option value="MEMBER">Anggota</option>
                        </select>
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          disabled={busyMember}
                          onClick={() =>
                            void handleMemberRoleOrStatusChange(m, {
                              status: m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            })
                          }
                        >
                          {m.status === 'ACTIVE' ? 'Tangguhkan' : 'Aktifkan'}
                        </Button>
                        <button
                          type="button"
                          disabled={busyMember}
                          onClick={() => setTargetRemoveMember(m)}
                          aria-label={`Keluarkan ${m.displayName}`}
                          title={`Keluarkan ${m.displayName}`}
                          className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer"
                        >
                          <UserMinus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <Chip
                        size="sm"
                        tone={m.role === 'OWNER' || m.role === 'SUPER_ADMIN' ? 'gold' : 'electric'}
                      >
                        {getRoleLabel(m.role)}
                      </Chip>
                    )}
                  </div>
                );
              })}
            </div>

            {memberRole !== 'OWNER' && activeWorkspace && (
              <div className="mt-4 pt-3 border-t border-[var(--fh-border)] flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={() => setConfirmLeaveOpen(true)}
                  className="text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] hover:text-[var(--fh-coral)]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Keluar dari Ruang Kerja Ini
                </Button>
              </div>
            )}
          </SurfaceCard>
        )}

        {showAuditBlock && (
          <SurfaceCard>
            <SectionHeader
              title="Jejak Audit Aktivitas"
              subtitle={
                auditLogs.length > 0
                  ? `${filteredLogs.length} dari ${auditLogs.length} catatan terbaru ditampilkan`
                  : 'Rekam jejak perubahan akun, anggaran, dan transaksi'
              }
              action={
                isWorkspaceAdmin && auditLogs.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    disabled={inspectingAllLogs || clearingAllLogs}
                    onClick={() => void handleOpenClearAllLogs()}
                    className="text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] hover:text-[var(--fh-coral)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {inspectingAllLogs ? 'Memeriksa...' : 'Hapus Semua'}
                  </Button>
                ) : undefined
              }
              className="mb-3"
            />

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                ariaLabel="Filter modul audit"
                options={AUDIT_FILTER_OPTIONS}
                value={auditFilter}
                onChange={setAuditFilter}
              />
            </div>

            {filteredLogs.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-muted)] py-6 text-center">
                Belum ada catatan audit pada filter ini.
              </p>
            ) : (
              <div className="divide-y divide-[var(--fh-border)] max-h-96 overflow-y-auto pr-1">
                {filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="py-3 flex items-start justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--fh-text)] break-words">
                        {log.summary}
                      </p>
                      <p className="text-[var(--fh-text-muted)] mt-0.5 tabular-nums-strict">
                        {log.userName} · {log.module} · {log.action} ·{' '}
                        {formatTimestampID(log.createdAt)}
                      </p>
                    </div>
                    {isWorkspaceAdmin && (
                      <button
                        type="button"
                        onClick={() => setTargetDeleteLog(log)}
                        aria-label={`Hapus catatan audit: ${log.summary}`}
                        title="Hapus catatan audit ini"
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!isWorkspaceAdmin && auditLogs.length > 0 && (
              <p className="mt-3 text-xs text-[var(--fh-text-muted)]">
                Penghapusan jejak audit hanya tersedia untuk Pemilik atau Admin ruang kerja.
              </p>
            )}
          </SurfaceCard>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(targetRemoveMember)}
        title="Keluarkan Anggota"
        description={
          targetRemoveMember
            ? `Keluarkan "${targetRemoveMember.displayName}" dari ruang kerja "${activeWorkspace?.name ?? 'aktif'}"? Anggota tersebut tidak akan lagi melihat atau mengubah data ruang kerja ini.`
            : ''
        }
        confirmLabel="Keluarkan"
        cancelLabel="Batal"
        variant="danger"
        loading={removingMember}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => setTargetRemoveMember(null)}
      />

      <ConfirmDialog
        open={confirmLeaveOpen}
        title="Keluar dari Ruang Kerja"
        description={`Anda yakin ingin keluar dari "${activeWorkspace?.name ?? 'ruang kerja ini'}"? Anda memerlukan kode undangan baru untuk bergabung kembali.`}
        confirmLabel="Ya, Keluar"
        cancelLabel="Batal"
        variant="danger"
        loading={leavingWorkspace}
        onConfirm={handleConfirmLeaveWorkspace}
        onCancel={() => setConfirmLeaveOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(targetDeleteLog)}
        title="Hapus Catatan Audit"
        description={
          targetDeleteLog
            ? `Hapus permanen catatan audit "${targetDeleteLog.summary}" (${formatTimestampID(targetDeleteLog.createdAt)})? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel="Hapus Catatan"
        cancelLabel="Batal"
        variant="danger"
        loading={deletingSingleLog}
        onConfirm={handleConfirmDeleteSingleLog}
        onCancel={() => setTargetDeleteLog(null)}
      />

      <ConfirmDialog
        open={confirmClearAllOpen}
        title="Hapus Seluruh Riwayat Audit"
        description={`Anda akan menghapus permanen seluruh ${totalAuditCount} catatan pada Jejak Audit Aktivitas di ruang kerja "${activeWorkspace?.name ?? 'aktif'}". Data transaksi, akun, dan anggaran tidak ikut terhapus, namun riwayat log tidak dapat dipulihkan.`}
        confirmLabel="Ya, Hapus Semua"
        cancelLabel="Batal"
        variant="danger"
        loading={clearingAllLogs}
        onConfirm={handleConfirmClearAllLogs}
        onCancel={() => setConfirmClearAllOpen(false)}
      />

      <ModalShell
        open={editWsOpen}
        onClose={() => !savingWs && setEditWsOpen(false)}
        title="Ubah Pengaturan Ruang Kerja"
        subtitle="Sesuaikan nama ruang kerja, catatan singkat, dan batas nominal konfirmasi"
        maxWidth="md"
      >
        <form onSubmit={handleEditWorkspaceSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="fh-edit-ws-name"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
            >
              Nama Ruang Kerja
            </label>
            <input
              id="fh-edit-ws-name"
              type="text"
              required
              maxLength={80}
              value={editWsName}
              onChange={(e) => setEditWsName(e.target.value)}
              className={FH_INPUT_CLASS}
            />
          </div>
          <div>
            <label
              htmlFor="fh-edit-ws-threshold"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
            >
              Batas Konfirmasi Otomatis (Rp 0 = tanpa batas)
            </label>
            <CurrencyInput
              id="fh-edit-ws-threshold"
              emptyWhenZero={false}
              value={editWsThreshold}
              onValueChange={setEditWsThreshold}
            />
          </div>
          <div>
            <label
              htmlFor="fh-edit-ws-desc"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
            >
              Deskripsi Singkat (Opsional)
            </label>
            <input
              id="fh-edit-ws-desc"
              type="text"
              maxLength={240}
              value={editWsDesc}
              onChange={(e) => setEditWsDesc(e.target.value)}
              placeholder="Catatan operasional atau tujuan ruang kerja"
              className={FH_INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={savingWs}
              onClick={() => setEditWsOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={savingWs}>
              {savingWs ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
