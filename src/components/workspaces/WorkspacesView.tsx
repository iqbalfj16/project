import { useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Home, Plus, Shield, User as UserIcon } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { WorkspaceType } from '../../types/finance';
import {
  formatIDR,
  getRoleLabel,
  getWorkspaceTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';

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
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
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
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Ruang Kerja Pribadi, Keluarga &amp; Bisnis
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Setiap ruang kerja terisolasi penuh dengan akun, anggaran, dan hak akses tersendiri
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          {showCreate ? 'Tutup Formulir' : 'Buat Ruang Kerja Baru'}
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Buat Ruang Kerja Baru
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Ruang Kerja / Entitas Bisnis
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: PT Maju Nusantara atau Keuangan Keluarga"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tipe Ruang Kerja
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as WorkspaceType)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="PERSONAL">Pribadi</option>
                <option value="FAMILY">Keluarga</option>
                <option value="BUSINESS">Bisnis / Perusahaan</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Batas Persetujuan Otomatis (IDR, 0 = tanpa batas)
              </label>
              <input
                type="number"
                min={0}
                value={approvalThreshold}
                onChange={(e) => setApprovalThreshold(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Deskripsi Singkat (Opsional)
              </label>
              <input
                type="text"
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Catatan operasional atau tujuan ruang kerja"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Membuat...' : 'Buat Ruang Kerja'}
            </button>
          </div>
        </form>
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
              className={`text-left rounded-2xl border p-5 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#14213D] text-white border-[#14213D] dark:bg-[#16A36A] dark:border-[#16A36A]'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-medium ${
                    isActive ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {getWorkspaceTypeLabel(ws.type)} · {getRoleLabel(ws.role)}
                </span>
                {isActive ? (
                  <CheckCircle2 className="h-4 w-4 text-white" />
                ) : (
                  <Icon className="h-4 w-4 text-slate-400" />
                )}
              </div>
              <h3 className="mt-2 text-base font-bold truncate">{ws.name}</h3>
              <p
                className={`mt-1 text-xs ${
                  isActive ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isActive ? 'Ruang kerja sedang aktif' : 'Klik untuk beralih ke ruang kerja ini'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Active Workspace Details: Members & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Anggota &amp; Peran ({activeWorkspace?.name})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Batas persetujuan otomatis:{' '}
                {activeWorkspace && activeWorkspace.approvalThreshold > 0
                  ? formatIDR(activeWorkspace.approvalThreshold)
                  : 'Tanpa Batas'}
              </p>
            </div>
            <Shield className="h-4 w-4 text-[#16A36A]" />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {members.map((m) => (
              <div key={m.userId} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {m.displayName}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Status: {m.status === 'ACTIVE' ? 'Aktif' : 'Ditangguhkan'}
                  </p>
                </div>
                <span className="font-semibold text-[#14213D] dark:text-[#16A36A]">
                  {getRoleLabel(m.role)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
            Jejak Audit Aktivitas
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Belum ada catatan audit pada ruang kerja ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 text-xs">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {log.summary}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {log.userName} · {log.module} · {log.action}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
