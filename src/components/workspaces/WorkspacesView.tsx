import { useMemo, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Home, Plus, Shield, User as UserIcon } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { WorkspaceType } from '../../types/finance';
import {
  formatIDR,
  getRoleLabel,
  getWorkspaceTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  Chip,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  SurfaceCard,
} from '../ui/DesignSystem';

type AuditModuleFilter = 'ALL' | 'TRANSACTIONS' | 'ACCOUNTS' | 'BUDGETS';

const AUDIT_FILTER_OPTIONS: { value: AuditModuleFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'TRANSACTIONS', label: 'Transaksi' },
  { value: 'ACCOUNTS', label: 'Akun' },
  { value: 'BUDGETS', label: 'Anggaran' },
];

export function WorkspacesView() {
  const {
    workspaceRefs,
    activeWorkspaceId,
    activeWorkspace,
    members,
    auditLogs,
    switchWorkspace,
    createWorkspace,
  } = useWorkspace();
  const { showToast } = useToast();

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<WorkspaceType>('BUSINESS');
  const [description, setDescription] = useState('');
  const [approvalThreshold, setApprovalThreshold] = useState('0');
  const [auditFilter, setAuditFilter] = useState<AuditModuleFilter>('ALL');
  const [submitting, setSubmitting] = useState(false);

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
        approvalThreshold: Number(approvalThreshold) || 0,
      });
      showToast(`Ruang kerja "${name}" berhasil dibuat dan diaktifkan.`, 'success');
      setName('');
      setDescription('');
      setApprovalThreshold('0');
      setShowCreate(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat ruang kerja.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const getWsIcon = (t: WorkspaceType) => {
    if (t === 'FAMILY') return Home;
    if (t === 'BUSINESS') return Building2;
    return UserIcon;
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        title="Ruang Kerja Pribadi, Keluarga & Bisnis"
        subtitle="Setiap ruang kerja terisolasi penuh dengan akun, anggaran, dan hak akses tersendiri"
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus className="h-4 w-4" />
            {showCreate ? 'Tutup Formulir' : 'Buat Ruang Kerja Baru'}
          </Button>
        }
      />

      {showCreate && (
        <SurfaceCard padding="lg">
          <form onSubmit={handleCreate} className="space-y-4">
            <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
              Buat Ruang Kerja Baru
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Nama Ruang Kerja / Entitas Bisnis
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: PT Maju Nusantara atau Keuangan Keluarga"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Tipe Ruang Kerja
                </label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as WorkspaceType)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="PERSONAL">Pribadi</option>
                  <option value="FAMILY">Keluarga</option>
                  <option value="BUSINESS">Bisnis / Perusahaan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Batas Persetujuan Otomatis (IDR, 0 = tanpa batas)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={approvalThreshold}
                  onChange={(e) => setApprovalThreshold(e.target.value)}
                  className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Deskripsi Singkat (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Catatan operasional atau tujuan ruang kerja"
                  className={FH_INPUT_CLASS}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowCreate(false)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? 'Membuat...' : 'Buat Ruang Kerja'}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Workspace Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {workspaceRefs.map((ws) => {
          const Icon = getWsIcon(ws.type);
          const isActive = ws.workspaceId === activeWorkspaceId;
          return (
            <button
              key={ws.workspaceId}
              type="button"
              onClick={() => void switchWorkspace(ws.workspaceId)}
              className={`text-left rounded-[22px] p-5 transition-all cursor-pointer ${
                isActive
                  ? 'fh-surface-hero text-white ring-1 ring-blue-400/35'
                  : 'fh-surface-card hover:border-[var(--fh-border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-medium ${
                    isActive ? 'text-blue-200' : 'text-[var(--fh-text-muted)]'
                  }`}
                >
                  {getWorkspaceTypeLabel(ws.type)} · {getRoleLabel(ws.role)}
                </span>
                {isActive ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--fh-mint)] shrink-0" />
                ) : (
                  <Icon className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0" />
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
                  isActive ? 'text-slate-300' : 'text-[var(--fh-text-muted)]'
                }`}
              >
                {isActive ? 'Ruang kerja sedang aktif' : 'Klik untuk beralih ke ruang kerja ini'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Active Workspace Details: Members & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        <SurfaceCard>
          <SectionHeader
            title={`Anggota & Peran (${activeWorkspace?.name ?? '-'})`}
            subtitle={`Batas persetujuan otomatis: ${
              activeWorkspace && activeWorkspace.approvalThreshold > 0
                ? formatIDR(activeWorkspace.approvalThreshold)
                : 'Tanpa Batas'
            }`}
            action={<Shield className="h-4 w-4 text-[var(--fh-mint)]" />}
            className="mb-4"
          />

          <div className="divide-y divide-[var(--fh-border)]">
            {members.map((m) => (
              <div key={m.userId} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--fh-text)] truncate">
                    {m.displayName}
                  </p>
                  <p className="text-[var(--fh-text-muted)]">
                    Status: {m.status === 'ACTIVE' ? 'Aktif' : 'Ditangguhkan'}
                  </p>
                </div>
                <Chip
                  size="sm"
                  tone={m.role === 'OWNER' || m.role === 'SUPER_ADMIN' ? 'gold' : 'electric'}
                >
                  {getRoleLabel(m.role)}
                </Chip>
              </div>
            ))}
          </div>
        </SurfaceCard>

        <SurfaceCard>
          <SectionHeader
            title="Jejak Audit Aktivitas"
            action={
              <SegmentedControl
                ariaLabel="Filter modul audit"
                options={AUDIT_FILTER_OPTIONS}
                value={auditFilter}
                onChange={setAuditFilter}
              />
            }
            className="mb-4 flex-col sm:flex-row sm:items-center"
          />

          {filteredLogs.length === 0 ? (
            <p className="text-xs text-[var(--fh-text-muted)] py-6 text-center">
              Belum ada catatan audit pada filter ini.
            </p>
          ) : (
            <div className="divide-y divide-[var(--fh-border)] max-h-72 overflow-y-auto">
              {filteredLogs.map((log) => (
                <div key={log.id} className="py-2.5 text-xs">
                  <p className="font-semibold text-[var(--fh-text)] break-words">
                    {log.summary}
                  </p>
                  <p className="text-[var(--fh-text-muted)] mt-0.5">
                    {log.userName} · {log.module} · {log.action}
                  </p>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
