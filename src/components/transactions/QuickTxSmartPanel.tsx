import type { ChangeEvent, RefObject } from 'react';
import {
  AlertTriangle,
  Camera,
  FileAudio,
  ImagePlus,
  Loader2,
  Mic,
  PenLine,
  ReceiptText,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { formatRecordingTime } from '../../utils/transactionEntry';
import { Button, FH_INPUT_CLASS } from '../ui/DesignSystem';

export type SmartToolTab = 'TEXT' | 'VOICE' | 'RECEIPT';

interface QuickTxSmartPanelProps {
  smartTab: SmartToolTab;
  onChangeSmartTab: (tab: SmartToolTab) => void;
  smartError: string | null;
  onClearSmartError: () => void;
  smartErrorCanOpenSettings: boolean;
  isNative: boolean;
  onOpenNativeSettings: () => void;
  showInlineAiSetup: boolean;
  onCloseInlineAiSetup: () => void;
  inlineAiServerUrl: string;
  onChangeInlineAiServerUrl: (val: string) => void;
  inlineAiServerError: string | null;
  onSaveInlineAiServerUrl: () => void;
  nlInput: string;
  onChangeNlInput: (val: string) => void;
  parsingAI: boolean;
  onParseNaturalLanguage: () => void;
  voiceFileInputRef: RefObject<HTMLInputElement | null>;
  onVoiceFileSelected: (e: ChangeEvent<HTMLInputElement>) => void;
  processingVoice: boolean;
  isRecordingVoice: boolean;
  recordingSeconds: number;
  onStopVoiceRecording: () => void;
  isLiveDictating: boolean;
  onStopLiveDictation: () => void;
  onStartVoiceRecording: () => void;
  hasSpeechRecognition: boolean;
  onStartBrowserSpeechDictation: () => void;
  voiceTranscript: string;
  receiptCameraRef: RefObject<HTMLInputElement | null>;
  receiptGalleryRef: RefObject<HTMLInputElement | null>;
  onReceiptFileSelected: (e: ChangeEvent<HTMLInputElement>) => void;
  scanningReceipt: boolean;
  onNativeReceiptPick: (source: 'camera' | 'gallery') => void;
  receiptPreview: string | null;
  receiptStatus: 'idle' | 'success' | 'warning' | 'error';
}

export function QuickTxSmartPanel({
  smartTab,
  onChangeSmartTab,
  smartError,
  onClearSmartError,
  smartErrorCanOpenSettings,
  isNative,
  onOpenNativeSettings,
  showInlineAiSetup,
  onCloseInlineAiSetup,
  inlineAiServerUrl,
  onChangeInlineAiServerUrl,
  inlineAiServerError,
  onSaveInlineAiServerUrl,
  nlInput,
  onChangeNlInput,
  parsingAI,
  onParseNaturalLanguage,
  voiceFileInputRef,
  onVoiceFileSelected,
  processingVoice,
  isRecordingVoice,
  recordingSeconds,
  onStopVoiceRecording,
  isLiveDictating,
  onStopLiveDictation,
  onStartVoiceRecording,
  hasSpeechRecognition,
  onStartBrowserSpeechDictation,
  voiceTranscript,
  receiptCameraRef,
  receiptGalleryRef,
  onReceiptFileSelected,
  scanningReceipt,
  onNativeReceiptPick,
  receiptPreview,
  receiptStatus,
}: QuickTxSmartPanelProps) {
  return (
    <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
      {/* 3-Tool Selector */}
      <div className="grid grid-cols-3 gap-1.5 rounded-[12px] bg-[var(--fh-surface)] p-1 border border-[var(--fh-border)]">
        <button
          type="button"
          onClick={() => onChangeSmartTab('TEXT')}
          className={`min-h-[36px] rounded-[9px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            smartTab === 'TEXT'
              ? 'bg-[var(--fh-accent)] text-white'
              : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
          }`}
        >
          <PenLine className="h-3.5 w-3.5" />
          <span>Tulis Manual</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeSmartTab('VOICE')}
          className={`min-h-[36px] rounded-[9px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            smartTab === 'VOICE'
              ? 'bg-[var(--fh-accent)] text-white'
              : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
          }`}
        >
          <Mic className="h-3.5 w-3.5" />
          <span>Voice Note</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeSmartTab('RECEIPT')}
          className={`min-h-[36px] rounded-[9px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            smartTab === 'RECEIPT'
              ? 'bg-[var(--fh-accent)] text-white'
              : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
          }`}
        >
          <ReceiptText className="h-3.5 w-3.5" />
          <span>Baca Struk</span>
        </button>
      </div>

      {smartError && (
        <div className="space-y-2 rounded-[12px] border border-rose-500/35 bg-[var(--fh-coral-soft)] px-3 py-2 text-xs text-[var(--fh-coral)]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{smartError}</span>
            </div>
            <button
              type="button"
              onClick={onClearSmartError}
              aria-label="Tutup pesan galat"
              className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {smartErrorCanOpenSettings && isNative && (
            <div className="pl-6">
              <button
                type="button"
                onClick={onOpenNativeSettings}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-rose-500/40 bg-[var(--fh-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-muted)] cursor-pointer"
              >
                Buka Pengaturan Izin
              </button>
            </div>
          )}
        </div>
      )}

      {showInlineAiSetup && (
        <div className="rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] p-3 space-y-2 text-left">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--fh-text)]">
              Atur URL Server AI (HTTPS)
            </p>
            <button
              type="button"
              onClick={onCloseInlineAiSetup}
              aria-label="Tutup pengaturan URL Server AI"
              className="text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              value={inlineAiServerUrl}
              onChange={(e) => onChangeInlineAiServerUrl(e.target.value)}
              placeholder="https://server-anda.run.app"
              className={`${FH_INPUT_CLASS} flex-1 min-w-0 font-mono text-xs`}
            />
            <Button type="button" size="sm" onClick={onSaveInlineAiServerUrl}>
              Simpan
            </Button>
          </div>
          {inlineAiServerError && (
            <p className="text-[11px] text-[var(--fh-coral)]">{inlineAiServerError}</p>
          )}
        </div>
      )}

      {/* Tool 1: Tulis Manual (Kalimat Alami) */}
      {smartTab === 'TEXT' && (
        <div className="space-y-2.5">
          <textarea
            rows={3}
            maxLength={800}
            value={nlInput}
            onChange={(e) => onChangeNlInput(e.target.value)}
            placeholder='Ketik bebas seperti: "Makan siang 45rb dan es teh 10rb pakai QRIS dari BCA"'
            className="w-full rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] p-3 text-xs sm:text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
          />
          <div className="flex flex-wrap gap-1.5">
            {['Kopi susu 28rb QRIS', 'Belanja harian 150rb kemarin', 'Gaji 5jt masuk BCA'].map(
              (sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onChangeNlInput(sample)}
                  className="px-2.5 py-1 rounded-full border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[10px] font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
                >
                  {sample}
                </button>
              )
            )}
          </div>
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={parsingAI || !nlInput.trim()}
            onClick={onParseNaturalLanguage}
          >
            {parsingAI ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {parsingAI ? 'Menganalisis Kalimat...' : 'Kenali & Isi Form'}
          </Button>
        </div>
      )}

      {/* Tool 2: Voice Note */}
      {smartTab === 'VOICE' && (
        <div className="space-y-3 text-center py-1">
          <input
            ref={voiceFileInputRef}
            type="file"
            accept="audio/*"
            onChange={onVoiceFileSelected}
            className="hidden"
          />

          <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
            Rekam langsung atau unggah rekaman suara, misalnya:
            <span className="block font-medium text-[var(--fh-text-secondary)] mt-0.5">
              “Beli bensin Pertamax seratus ribu dari BCA kemarin”
            </span>
          </p>

          {processingVoice ? (
            <div className="py-4 flex flex-col items-center gap-2 text-xs text-[var(--fh-accent)]">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span>Mentranskripsi suara &amp; mengisi transaksi...</span>
            </div>
          ) : isRecordingVoice ? (
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--fh-coral-soft)] px-4 py-1.5 text-xs font-mono font-bold text-[var(--fh-coral)]">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--fh-coral)] animate-pulse" />
                <span>Merekam · {formatRecordingTime(recordingSeconds)}</span>
              </div>
              <div>
                <Button type="button" variant="danger" size="sm" onClick={onStopVoiceRecording}>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Selesai &amp; Proses Suara
                </Button>
              </div>
            </div>
          ) : isLiveDictating ? (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--fh-accent-soft)] px-4 py-1.5 text-xs font-semibold text-[var(--fh-accent)]">
                <Mic className="h-3.5 w-3.5 animate-pulse" />
                <span>Mendengarkan dikte suara...</span>
              </div>
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={onStopLiveDictation}>
                  Berhenti Dikte
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button type="button" size="sm" onClick={onStartVoiceRecording}>
                  <Mic className="h-4 w-4" />
                  Mulai Rekam
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => voiceFileInputRef.current?.click()}
                >
                  <FileAudio className="h-4 w-4" />
                  Unggah Audio
                </Button>
                {hasSpeechRecognition && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onStartBrowserSpeechDictation}
                  >
                    Dikte Cepat
                  </Button>
                )}
              </div>
              <p className="text-[10px] text-[var(--fh-text-muted)]">
                Mendukung format MP3, WAV, M4A, OGG, dan WebM.
              </p>
            </div>
          )}

          {voiceTranscript && (
            <div className="rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-2.5 text-left text-xs">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)] block mb-0.5">
                Hasil Suara
              </span>
              <p className="text-[var(--fh-text)]">{voiceTranscript}</p>
            </div>
          )}
        </div>
      )}

      {/* Tool 3: Baca Struk */}
      {smartTab === 'RECEIPT' && (
        <div className="space-y-3">
          <input
            ref={receiptCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onReceiptFileSelected}
            className="hidden"
          />
          <input
            ref={receiptGalleryRef}
            type="file"
            accept="image/*"
            onChange={onReceiptFileSelected}
            className="hidden"
          />

          {scanningReceipt ? (
            <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-5 text-center space-y-2">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--fh-accent)] mx-auto" />
              <p className="text-xs font-semibold text-[var(--fh-text)]">
                Membaca total, toko, dan tanggal struk...
              </p>
              <p className="text-[11px] text-[var(--fh-text-muted)]">
                Hasil akan otomatis mengisi nominal &amp; kategori transaksi.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (isNative) {
                    onNativeReceiptPick('camera');
                  } else {
                    receiptCameraRef.current?.click();
                  }
                }}
                className="min-h-[84px] rounded-[14px] border border-blue-500/30 bg-[var(--fh-accent-soft)]/50 p-3 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)] transition-colors cursor-pointer"
              >
                <Camera className="h-5 w-5" />
                <span>Foto Struk</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isNative) {
                    onNativeReceiptPick('gallery');
                  } else {
                    receiptGalleryRef.current?.click();
                  }
                }}
                className="min-h-[84px] rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] transition-colors cursor-pointer"
              >
                <ImagePlus className="h-5 w-5 text-[var(--fh-text-muted)]" />
                <span>Pilih Gambar</span>
              </button>
            </div>
          )}

          {receiptPreview && (
            <div className="flex items-center gap-3 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-2">
              <img
                src={receiptPreview}
                alt="Pratinjau struk"
                className="h-14 w-14 rounded-[10px] object-cover border border-[var(--fh-border)] shrink-0"
              />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold text-[var(--fh-text)]">
                  {receiptStatus === 'warning'
                    ? 'Struk perlu diperiksa manual'
                    : receiptStatus === 'error'
                      ? 'Pembacaan struk gagal'
                      : 'Struk diunggah'}
                </p>
                <p className="text-[11px] text-[var(--fh-text-muted)]">
                  {scanningReceipt
                    ? 'Sedang diproses...'
                    : receiptStatus === 'warning'
                      ? 'Isi nominal transaksi secara manual atau unggah ulang foto.'
                      : receiptStatus === 'error'
                        ? 'Silakan coba gambar lain yang lebih jelas.'
                        : 'Hasil pembacaan sudah diterapkan ke form.'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
