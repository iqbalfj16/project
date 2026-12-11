import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  Calendar,
  Camera,
  Car,
  Check,
  ChevronDown,
  Delete,
  FileAudio,
  Gift,
  GraduationCap,
  Heart,
  Home,
  ImagePlus,
  Loader2,
  Mic,
  MoreHorizontal,
  Music,
  PenLine,
  Plus,
  ReceiptText,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Square,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { getApiUrl, hasConfiguredApiBackend } from '../../lib/capacitor';
import type { Category, Transaction, TransactionType } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getTodayISO,
  getTransactionTypeLabel,
  shiftISODate,
} from '../../utils/formatters';
import {
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICON_PRESETS,
  resolveCategoryEmoji,
} from '../../utils/categoryVisuals';
import {
  appendKeypadToken,
  blobToBase64,
  compressImageForReceipt,
  evaluateKeypadExpression,
  formatKeypadExpressionDisplay,
  formatRecordingTime,
  hasArithmeticOperator,
  parseTransactionTextLocal,
  sortCategoriesForPicker,
  type KeypadToken,
} from '../../utils/transactionEntry';
import { useToast } from '../ToastProvider';
import { Button, FH_INPUT_CLASS, FH_SELECT_CLASS } from '../ui/DesignSystem';

interface QuickTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onNeedAccount: () => void;
  editingTransaction?: Transaction | null;
  initialType?: TransactionType;
  initialAccountId?: string;
}

type ActivePanel =
  | 'KEYPAD'
  | 'CATEGORY'
  | 'ACCOUNT'
  | 'TO_ACCOUNT'
  | 'DATE'
  | 'MORE'
  | 'SMART';

type SmartToolTab = 'TEXT' | 'VOICE' | 'RECEIPT';

interface AIParsedPayload {
  type?: TransactionType;
  amount?: number;
  description?: string;
  accountName?: string;
  toAccountName?: string;
  categoryName?: string;
  paymentMethod?: string;
  transactionDate?: string;
}

const ADVANCED_TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'EXPENSE', label: 'Pengeluaran' },
  { value: 'INCOME', label: 'Pemasukan' },
  { value: 'TRANSFER', label: 'Transfer' },
  { value: 'REFUND', label: 'Refund' },
  { value: 'DEBT_PAYMENT', label: 'Bayar Utang' },
  { value: 'RECEIVABLE_PAYMENT', label: 'Terima Piutang' },
];

const CATEGORY_SWATCHES = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#8B5CF6',
  '#06B6D4',
  '#EC4899',
  '#64748B',
];

function getCategoryGlyph(name: string) {
  const n = name.toLowerCase();
  if (n.includes('makan') || n.includes('minum') || n.includes('kopi') || n.includes('kuliner')) {
    return Utensils;
  }
  if (n.includes('harian') || n.includes('grocer') || n.includes('pasar')) return ShoppingCart;
  if (n.includes('belanja') || n.includes('shop')) return ShoppingBag;
  if (n.includes('transport') || n.includes('bensin') || n.includes('ojek')) return Car;
  if (n.includes('listrik') || n.includes('air') || n.includes('tagihan') || n.includes('utilitas')) {
    return Zap;
  }
  if (n.includes('hiburan') || n.includes('game') || n.includes('musik')) return Music;
  if (n.includes('sehat') || n.includes('medis') || n.includes('obat')) return Heart;
  if (n.includes('gaji') || n.includes('honor') || n.includes('bisnis') || n.includes('operasional')) {
    return Briefcase;
  }
  if (n.includes('invest') || n.includes('saham') || n.includes('emas')) return TrendingUp;
  if (n.includes('sewa') || n.includes('kos') || n.includes('rumah')) return Home;
  if (n.includes('hadiah') || n.includes('bonus') || n.includes('sedekah')) return Gift;
  if (n.includes('didik') || n.includes('kursus') || n.includes('buku')) return GraduationCap;
  if (n.includes('keluarga') || n.includes('anak')) return Users;
  if (n.includes('saldo')) return Wallet;
  return Tag;
}

function getCurrentTimeLabel(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Makassar',
    }).format(new Date());
  } catch {
    return 'Hari ini';
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function QuickTransactionModal({
  open,
  onClose,
  onNeedAccount,
  editingTransaction = null,
  initialType,
  initialAccountId,
}: QuickTransactionModalProps) {
  const { accounts, categories, transactions, addTransaction, editTransaction, addCategory } =
    useWorkspace();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts]
  );
  const firstActiveAccountId = activeAccounts[0]?.id ?? '';

  // Core transaction draft state
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amountExpr, setAmountExpr] = useState('');
  const [transactionDate, setTransactionDate] = useState(getTodayISO());
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Transfer Bank');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Interactive drawer panels
  const [activePanel, setActivePanel] = useState<ActivePanel>('KEYPAD');
  const [categorySort, setCategorySort] = useState<'FREQUENT' | 'ALPHA'>('FREQUENT');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryIcon, setNewCategoryIcon] = useState('🍽️');
  const [newCategoryColor, setNewCategoryColor] = useState('#3B82F6');
  const [savingCategory, setSavingCategory] = useState(false);

  // Smart Input ("Tulis") tools: Text, Voice Note, Receipt Scan
  const [smartTab, setSmartTab] = useState<SmartToolTab>('TEXT');
  const [nlInput, setNlInput] = useState('');
  const [parsingAI, setParsingAI] = useState(false);

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [processingVoice, setProcessingVoice] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [isLiveDictating, setIsLiveDictating] = useState(false);

  // Receipt scan state
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [receiptStatus, setReceiptStatus] = useState<'idle' | 'success' | 'warning' | 'error'>('idle');
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [smartBanner, setSmartBanner] = useState<string | null>(null);
  const [smartNotice, setSmartNotice] = useState<string | null>(null);
  const [smartError, setSmartError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceFileInputRef = useRef<HTMLInputElement>(null);
  const receiptCameraRef = useRef<HTMLInputElement>(null);
  const receiptGalleryRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);

  const hasSpeechRecognition = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  }, []);

  const stopMediaResources = useCallback(() => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore stop cleanup issues
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore speech cleanup issues
    }
    speechRecRef.current = null;
    setIsRecordingVoice(false);
    setIsLiveDictating(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopMediaResources();
      return;
    }
    setActivePanel('KEYPAD');
    setCreatingCategory(false);
    setSmartBanner(null);
    setSmartNotice(null);
    setSmartError(null);
    setVoiceTranscript('');
    setReceiptPreview(null);
    setReceiptStatus('idle');
    setRecordingSeconds(0);

    if (editingTransaction) {
      setType(editingTransaction.type);
      setAccountId(editingTransaction.accountId);
      setToAccountId(editingTransaction.toAccountId ?? '');
      setCategoryId(editingTransaction.categoryId ?? '');
      setAmountExpr(String(editingTransaction.amount));
      setTransactionDate(editingTransaction.transactionDate);
      setDescription(editingTransaction.description);
      setPaymentMethod(editingTransaction.paymentMethod || 'Transfer Bank');
      setReferenceNumber(editingTransaction.referenceNumber || '');
      setNlInput('');
    } else {
      const targetType = initialType ?? 'EXPENSE';
      const defaultSource = initialAccountId ?? firstActiveAccountId;
      const defaultDest =
        targetType === 'TRANSFER'
          ? activeAccounts.find((a) => a.id !== defaultSource)?.id ?? ''
          : '';
      setType(targetType);
      setAccountId(defaultSource);
      setToAccountId(defaultDest);
      setCategoryId('');
      setAmountExpr('');
      setTransactionDate(getTodayISO());
      setDescription('');
      setPaymentMethod(targetType === 'TRANSFER' ? 'Transfer Internal' : 'Transfer Bank');
      setReferenceNumber('');
      setNlInput('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingTransaction, initialType, initialAccountId, firstActiveAccountId]);

  useEffect(() => {
    if (!isRecordingVoice) return;
    const timer = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecordingVoice]);

  const selectedAccountId = accountId || firstActiveAccountId;
  const selectedAccount = activeAccounts.find((a) => a.id === selectedAccountId);
  const selectedToAccount = activeAccounts.find((a) => a.id === toAccountId);
  const selectedCategory = categories.find((c) => c.id === categoryId);

  const filteredCategories = useMemo(() => {
    const base = categories.filter((c) => {
      if (!c.isActive && c.id !== categoryId) return false;
      if (type === 'INCOME' || type === 'RECEIVABLE_PAYMENT') return c.type === 'INCOME';
      if (type === 'EXPENSE' || type === 'DEBT_PAYMENT' || type === 'REFUND') {
        return c.type === 'EXPENSE';
      }
      return true;
    });
    return sortCategoriesForPicker(base, transactions, categorySort);
  }, [categories, transactions, categorySort, type, categoryId]);

  const evaluatedAmount = useMemo(() => evaluateKeypadExpression(amountExpr), [amountExpr]);
  const hasMathOp = useMemo(() => hasArithmeticOperator(amountExpr), [amountExpr]);

  const handleKeypadTap = useCallback((token: KeypadToken) => {
    setAmountExpr((prev) => appendKeypadToken(prev, token));
  }, []);

  const handleEvaluateExpression = useCallback(() => {
    const val = evaluateKeypadExpression(amountExpr);
    setAmountExpr(val > 0 ? String(val) : '');
  }, [amountExpr]);

  // Global keyboard shortcuts inside modal (Esc + numeric keypad on desktop when not typing in inputs)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }

      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }

      if (activePanel !== 'KEYPAD') return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleKeypadTap(e.key as KeypadToken);
      } else if (e.key === '+') {
        e.preventDefault();
        handleKeypadTap('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handleKeypadTap('-');
      } else if (e.key === '*') {
        e.preventDefault();
        handleKeypadTap('×');
      } else if (e.key === '/') {
        e.preventDefault();
        handleKeypadTap('÷');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleKeypadTap('BACKSPACE');
      } else if (e.key === '=' && hasMathOp) {
        e.preventDefault();
        handleEvaluateExpression();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, activePanel, hasMathOp, handleKeypadTap, handleEvaluateExpression, onClose]);

  const applyParsedPayload = useCallback(
    (parsed: AIParsedPayload, sourceLabel: string) => {
      let nextType: TransactionType = type;
      if (
        parsed.type &&
        ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_PAYMENT', 'RECEIVABLE_PAYMENT'].includes(
          parsed.type
        )
      ) {
        nextType = parsed.type;
        setType(parsed.type);
      }

      if (parsed.amount && Number.isFinite(parsed.amount) && parsed.amount > 0) {
        setAmountExpr(String(Math.round(parsed.amount)));
        setSmartNotice(null);
        setSmartBanner(
          `${sourceLabel} mengisi nominal & detail otomatis. Periksa sekilas lalu tekan Catat.`
        );
      } else {
        setSmartBanner(null);
        setSmartNotice(
          `${sourceLabel} membaca detail catatan, namun nominal total belum terbaca. Isi nominal secara manual.`
        );
      }
      setSmartError(null);
      setActivePanel('KEYPAD');
    },
    [activeAccounts, categories, type]
  );

  const handleParseNaturalLanguage = async () => {
    const raw = nlInput.trim();
    if (!raw) return;
    setSmartError(null);
    setSmartNotice(null);

    if (isOnline && hasConfiguredApiBackend()) {
      setParsingAI(true);
      try {
        const res = await fetch(getApiUrl('/api/ai/parse-transaction'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: raw,
            accountNames: activeAccounts.map((a) => a.name),
            categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
            todayISO: getTodayISO(),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { parsed?: AIParsedPayload };
          if (data.parsed) {
            applyParsedPayload(data.parsed, 'Tulis Pintar AI');
            showToast('Kalimat transaksi berhasil dikenali otomatis.', 'info');
            setParsingAI(false);
            return;
          }
        }
      } catch {
        // Smooth fallback to local Indonesian parser
      } finally {
        setParsingAI(false);
      }
    }

    const local = parseTransactionTextLocal(raw, activeAccounts, categories, getTodayISO());
    setType(local.type);
    if (local.amount > 0) setAmountExpr(String(local.amount));
    if (local.description) setDescription(local.description);
    if (local.accountId) setAccountId(local.accountId);
    if (local.toAccountId) setToAccountId(local.toAccountId);
    if (local.categoryId) setCategoryId(local.categoryId);
    if (local.paymentMethod) setPaymentMethod(local.paymentMethod);
    setTransactionDate(local.transactionDate);
    if (local.amount > 0) {
      setSmartBanner(
        isOnline
          ? 'Parser lokal mengisi form transaksi. Silakan tinjau sebelum menekan Catat.'
          : 'Mode offline: kalimat dikenali secara lokal tanpa koneksi internet.'
      );
    } else {
      setSmartNotice('Catatan dikenali, namun nominal belum terdeteksi. Silakan ketik nominal pada kalkulator.');
    }
    setActivePanel('KEYPAD');
  };

  const processVoiceBlob = async (audioBlob: Blob, rawMimeType: string) => {
    if (!isOnline) {
      const msg = 'Voice Note memerlukan koneksi internet. Gunakan tab Tulis Manual saat offline.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!hasConfiguredApiBackend()) {
      const msg =
        'Server AI belum diatur untuk aplikasi Android. Buka Profil & Keamanan atau Finance AI untuk memasukkan URL Server AI.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }
    if (audioBlob.size < 400) {
      const msg = 'Rekaman suara terlalu singkat atau hening. Coba ucapkan lebih jelas.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }
    if (audioBlob.size > 15 * 1024 * 1024) {
      const msg = 'Ukuran file audio terlalu besar (maksimal 15 MB).';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    const cleanMime = (rawMimeType || audioBlob.type || 'audio/webm')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const normalizedMime =
      cleanMime === 'video/webm' ? 'audio/webm' : cleanMime || 'audio/webm';

    setProcessingVoice(true);
    setSmartError(null);
    setSmartNotice(null);
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const res = await fetch(getApiUrl('/api/ai/voice-transaction'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: normalizedMime,
          accountNames: activeAccounts.map((a) => a.name),
          categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
          todayISO: getTodayISO(),
        }),
      });
      const rawText = await res.text();
      let data: {
        transcript?: string;
        parsed?: AIParsedPayload;
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          res.ok
            ? 'Respons server suara tidak valid.'
            : `Server AI mengembalikan galat HTTP ${res.status}.`
        );
      }
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mentranskripsikan rekaman suara.');
      }
      if (data.transcript) {
        setVoiceTranscript(data.transcript);
        setNlInput(data.transcript);
      }
      if (data.parsed) {
        applyParsedPayload(data.parsed, 'Voice Note');
        if (data.parsed.amount && data.parsed.amount > 0) {
          showToast('Voice note berhasil diubah menjadi draf transaksi.', 'success');
        } else {
          showToast('Transkrip suara selesai. Lengkapi nominal jika belum terisi.', 'info');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses rekaman suara.';
      setSmartError(msg);
      showToast(msg, 'error');
    } finally {
      setProcessingVoice(false);
    }
  };

  const handleVoiceFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processVoiceBlob(file, file.type || 'audio/mp3');
  };

  // Voice Note (Gemini Audio Transcription + Local Web Speech / File Upload fallback)
  const startVoiceRecording = async () => {
    setSmartBanner(null);
    setSmartNotice(null);
    setSmartError(null);
    setVoiceTranscript('');

    if (!isOnline) {
      const msg = 'Voice Note memerlukan koneksi internet. Gunakan tab Tulis Manual saat offline.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!hasConfiguredApiBackend()) {
      const msg =
        'URL Server AI belum diatur untuk APK Android. Atur terlebih dahulu di Profil & Keamanan → Koneksi Server AI.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      if (hasSpeechRecognition) {
        startBrowserSpeechDictation();
      } else {
        setSmartError(
          'Browser/WebView ini belum mendukung rekam mikrofon langsung. Gunakan tombol Unggah File Audio atau tab Tulis Manual.'
        );
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidates.find((c) => MediaRecorder.isTypeSupported(c))
          : undefined;

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      const effectiveMime = recorder.mimeType || chosenMime || 'audio/webm';

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        if (mediaStreamRef.current) {
          for (const t of mediaStreamRef.current.getTracks()) t.stop();
          mediaStreamRef.current = null;
        }
        setIsRecordingVoice(false);

        if (chunks.length === 0) {
          setSmartError('Tidak ada data suara yang terekam.');
          return;
        }
        const audioBlob = new Blob(chunks, { type: effectiveMime });
        void processVoiceBlob(audioBlob, effectiveMime);
      };

      setRecordingSeconds(0);
      setIsRecordingVoice(true);
      recorder.start(250);
    } catch (err) {
      if (mediaStreamRef.current) {
        for (const t of mediaStreamRef.current.getTracks()) t.stop();
        mediaStreamRef.current = null;
      }
      setIsRecordingVoice(false);
      const errName = err instanceof Error ? err.name : '';
      const msg =
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? 'Izin mikrofon ditolak oleh browser/perangkat. Izinkan mikrofon, atau gunakan tombol Unggah File Audio di bawah.'
          : errName === 'NotFoundError'
          ? 'Mikrofon tidak ditemukan di perangkat ini. Anda tetap bisa memakai tombol Unggah File Audio.'
          : 'Mikrofon tidak dapat diakses pada tampilan ini. Gunakan Unggah File Audio atau Tulis Manual.';
      setSmartError(msg);
      showToast(msg, 'error');
    }
  };

  const stopVoiceRecording = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      setIsRecordingVoice(false);
    }
  };

  const startBrowserSpeechDictation = () => {
    setSmartError(null);
    setSmartNotice(null);
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      const msg =
        'Dikte suara langsung tidak didukung browser ini. Gunakan Rekam Voice Note, Unggah File Audio, atau Tulis Manual.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = 'id-ID';
      rec.continuous = false;
      rec.interimResults = true;
      speechRecRef.current = rec;
      let latestTranscript = '';

      rec.onresult = (ev) => {
        if (!ev.results) return;
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const text = ev.results[i]?.[0]?.transcript;
          if (text) parts.push(text);
        }
        latestTranscript = parts.join(' ').trim();
        setVoiceTranscript(latestTranscript);
        setNlInput(latestTranscript);
      };

      rec.onerror = (ev) => {
        setIsLiveDictating(false);
        const msg =
          ev.error === 'not-allowed'
            ? 'Izin mikrofon diblokir. Aktifkan izin mikrofon atau unggah file audio.'
            : 'Tidak dapat menangkap suara dikte. Pastikan mikrofon aktif dan coba lagi.';
        setSmartError(msg);
        showToast(msg, 'error');
      };

      rec.onend = () => {
        setIsLiveDictating(false);
        if (latestTranscript) {
          const local = parseTransactionTextLocal(
            latestTranscript,
            activeAccounts,
            categories,
            getTodayISO()
          );
          setType(local.type);
          if (local.amount > 0) setAmountExpr(String(local.amount));
          if (local.description) setDescription(local.description);
          if (local.accountId) setAccountId(local.accountId);
          if (local.toAccountId) setToAccountId(local.toAccountId);
          if (local.categoryId) setCategoryId(local.categoryId);
          if (local.paymentMethod) setPaymentMethod(local.paymentMethod);
          setTransactionDate(local.transactionDate);
          if (local.amount > 0) {
            setSmartBanner(`Dikte suara ("${latestTranscript}") mengisi form secara otomatis.`);
          } else {
            setSmartNotice(`Dikte menangkap "${latestTranscript}", silakan lengkapi nominalnya.`);
          }
          setActivePanel('KEYPAD');
        }
      };

      setIsLiveDictating(true);
      rec.start();
    } catch {
      setIsLiveDictating(false);
      const msg = 'Gagal memulai dikte suara browser.';
      setSmartError(msg);
      showToast(msg, 'error');
    }
  };

  // Receipt OCR Scanner
  const handleReceiptFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSmartError(null);
    setSmartNotice(null);

    if (!isOnline) {
      const msg = 'Fitur Baca Struk memerlukan koneksi internet untuk membaca gambar nota.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!hasConfiguredApiBackend()) {
      const msg =
        'URL Server AI belum diatur untuk APK Android. Atur terlebih dahulu di Profil & Keamanan → Koneksi Server AI.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    setScanningReceipt(true);
    setSmartBanner(null);
    setReceiptStatus('idle');
    try {
      const compressed = await compressImageForReceipt(file);
      setReceiptPreview(compressed.previewDataUrl);

      const res = await fetch(getApiUrl('/api/ai/scan-receipt'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
          accountNames: activeAccounts.map((a) => a.name),
          categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
          todayISO: getTodayISO(),
        }),
      });
      const rawText = await res.text();
      let data: {
        parsed?: AIParsedPayload;
        unreadableReceipt?: boolean;
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          res.ok
            ? 'Respons pembacaan struk tidak valid.'
            : `Server AI mengembalikan galat HTTP ${res.status}.`
        );
      }
      if (!res.ok || !data.parsed) {
        throw new Error(data.error || 'Gagal membaca data dari gambar struk.');
      }

      const detectedAmount = Number(data.parsed.amount ?? 0);
      if (data.unreadableReceipt || !Number.isFinite(detectedAmount) || detectedAmount <= 0) {
        setReceiptStatus('warning');
        if (data.parsed.description && data.parsed.description.trim()) {
          setDescription(data.parsed.description.trim().slice(0, 240));
        }
        const warnMsg =
          'Foto struk diterima, tetapi nominal total tidak terbaca jelas. Coba foto ulang di tempat terang atau isi nominal manual.';
        setSmartNotice(warnMsg);
        showToast(warnMsg, 'info');
        return;
      }

      setReceiptStatus('success');
      applyParsedPayload(data.parsed, 'Baca Struk');
      showToast('Struk berhasil dibaca dan nominal otomatis terisi.', 'success');
    } catch (err) {
      setReceiptStatus('error');
      const msg = err instanceof Error ? err.message : 'Gagal membaca foto struk belanja.';
      setSmartError(msg);
      showToast(msg, 'error');
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleCreateInlineCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean || savingCategory) return;
    setSavingCategory(true);
    try {
      const targetCatType =
        type === 'INCOME' || type === 'RECEIVABLE_PAYMENT' ? 'INCOME' : 'EXPENSE';
      const newCatId = await addCategory({
        name: clean,
        type: targetCatType,
        icon: newCategoryIcon.trim() || undefined,
        color: newCategoryColor,
      });
      setCategoryId(newCatId);
      setNewCategoryName('');
      setNewCategoryIcon(targetCatType === 'INCOME' ? '💼' : '🍽️');
      setCreatingCategory(false);
      setActivePanel('KEYPAD');
      showToast(`Kategori "${clean}" ditambahkan dan langsung dipilih.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat kategori.', 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleModeSwitch = (next: TransactionType) => {
    setType(next);
    if (next === 'TRANSFER') {
      setCategoryId('');
      setPaymentMethod('Transfer Internal');
      if (!toAccountId || toAccountId === selectedAccountId) {
        const alt = activeAccounts.find((a) => a.id !== selectedAccountId);
        setToAccountId(alt?.id ?? '');
      }
      if (activePanel === 'CATEGORY') setActivePanel('TO_ACCOUNT');
    } else {
      if (activePanel === 'TO_ACCOUNT') setActivePanel('KEYPAD');
    }
  };

  const submitTransaction = async (keepOpenForNext: boolean) => {
    if (submitting) return;
    if (!selectedAccountId) {
      showToast('Tambahkan akun keuangan terlebih dahulu.', 'error');
      return;
    }

    const numericAmount = evaluateKeypadExpression(amountExpr);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('Nominal transaksi harus lebih dari Rp0.', 'error');
      return;
    }

    if (type === 'TRANSFER' && (!toAccountId || toAccountId === selectedAccountId)) {
      showToast('Pilih akun tujuan pindah dana yang berbeda dari akun asal.', 'error');
      setActivePanel('TO_ACCOUNT');
      return;
    }

    const catObj = categories.find((c) => c.id === categoryId);
    const resolvedDescription =
      description.trim() ||
      (type === 'TRANSFER'
        ? `Transfer ke ${selectedToAccount?.name ?? 'Akun Tujuan'}`
        : catObj?.name || getTransactionTypeLabel(type));

    setSubmitting(true);
    try {
      if (editingTransaction) {
        await editTransaction(editingTransaction, {
          type,
          adjustmentDirection: editingTransaction.adjustmentDirection,
          accountId: selectedAccountId,
          toAccountId: type === 'TRANSFER' ? toAccountId : undefined,
          categoryId: type !== 'TRANSFER' ? categoryId || undefined : undefined,
          categoryName: type !== 'TRANSFER' ? catObj?.name : undefined,
          description: resolvedDescription,
          amount: numericAmount,
          transactionDate,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
        });
        showToast(
          isOnline
            ? 'Perubahan transaksi dan saldo akun berhasil disimpan.'
            : 'Perubahan disimpan offline dan akan disinkronkan saat online.',
          'success'
        );
        onClose();
      } else {
        const res = await addTransaction({
          type,
          accountId: selectedAccountId,
          toAccountId: type === 'TRANSFER' ? toAccountId : undefined,
          categoryId: type !== 'TRANSFER' ? categoryId || undefined : undefined,
          categoryName: type !== 'TRANSFER' ? catObj?.name : undefined,
          description: resolvedDescription,
          amount: numericAmount,
          transactionDate,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
        });

        showToast(
          !isOnline
            ? `Transaksi ${formatIDR(numericAmount)} disimpan ke antrean offline dan saldo lokal diperbarui.`
            : res.approvalStatus === 'APPROVED'
            ? `Tercatat ${formatIDR(numericAmount)} (${resolvedDescription}).`
            : `Pengajuan ${formatIDR(numericAmount)} dikirim untuk persetujuan.`,
          'success'
        );

        if (keepOpenForNext) {
          setAmountExpr('');
          setDescription('');
          setReferenceNumber('');
          setNlInput('');
          setVoiceTranscript('');
          setReceiptPreview(null);
          setSmartBanner(null);
          setActivePanel('KEYPAD');
        } else {
          onClose();
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitTransaction(false);
  };

  if (!open) return null;

  const isInflow = type === 'INCOME' || type === 'RECEIVABLE_PAYMENT' || type === 'REFUND';
  const promptText =
    type === 'INCOME'
      ? 'Berapa yang masuk?'
      : type === 'TRANSFER'
      ? 'Berapa yang dipindah?'
      : type === 'REFUND'
      ? 'Berapa dana yang kembali?'
      : type === 'DEBT_PAYMENT'
      ? 'Berapa cicilan utang?'
      : type === 'RECEIVABLE_PAYMENT'
      ? 'Berapa piutang diterima?'
      : 'Berapa yang keluar?';

  const dateDisplayLabel =
    transactionDate === getTodayISO()
      ? 'Hari ini'
      : transactionDate === shiftISODate(getTodayISO(), -1)
      ? 'Kemarin'
      : formatDateID(transactionDate);

  const heroColorStyle = selectedCategory?.color
    ? { backgroundColor: `${selectedCategory.color}22`, color: selectedCategory.color }
    : undefined;

  const HeroGlyph = selectedCategory
    ? getCategoryGlyph(selectedCategory.name)
    : type === 'TRANSFER'
    ? ArrowLeftRight
    : Wallet;

  const helperStatusText =
    evaluatedAmount <= 0
      ? type === 'TRANSFER'
        ? 'Isi jumlahnya, lalu pilih akun tujuan'
        : 'Isi jumlahnya, lalu pilih kategori'
      : type !== 'TRANSFER' && !selectedCategory
      ? `${formatIDR(evaluatedAmount)} · Pilih kategori atau langsung Catat`
      : `Siap dicatat · ${formatIDR(evaluatedAmount)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingTransaction ? 'Edit Transaksi' : 'Catat Transaksi Baru'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-[480px] rounded-t-[26px] sm:rounded-[26px] fh-surface-card shadow-2xl flex flex-col max-h-[94vh] overflow-hidden">
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-400/40 dark:bg-slate-600" />
        </div>

        {/* Top Bar: Keluar / Masuk / Pindah + ✨ Tulis + Close */}
        <div className="px-4 sm:px-5 pt-2 sm:pt-4 pb-2.5 flex items-center justify-between gap-2 border-b border-[var(--fh-border)] shrink-0">
          <div
            role="tablist"
            aria-label="Mode transaksi"
            className="flex items-center gap-1 rounded-[14px] bg-[var(--fh-surface-1)] p-1 border border-[var(--fh-border)] overflow-x-auto no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={type === 'EXPENSE'}
              onClick={() => handleModeSwitch('EXPENSE')}
              className={`min-h-[36px] px-2.5 sm:px-3 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                type === 'EXPENSE'
                  ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)] border border-rose-500/30'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] border border-transparent'
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Keluar</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={type === 'INCOME'}
              onClick={() => handleModeSwitch('INCOME')}
              className={`min-h-[36px] px-2.5 sm:px-3 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                type === 'INCOME'
                  ? 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] border border-emerald-500/30'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] border border-transparent'
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Masuk</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={type === 'TRANSFER'}
              onClick={() => handleModeSwitch('TRANSFER')}
              className={`min-h-[36px] px-2.5 sm:px-3 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                type === 'TRANSFER'
                  ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border border-blue-500/30'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] border border-transparent'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Pindah</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!editingTransaction && (
              <button
                type="button"
                onClick={() =>
                  setActivePanel((prev) => (prev === 'SMART' ? 'KEYPAD' : 'SMART'))
                }
                className={`min-h-[38px] px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                  activePanel === 'SMART'
                    ? 'bg-[var(--fh-accent)] text-white border-transparent shadow-sm'
                    : 'bg-[var(--fh-surface-1)] text-[var(--fh-accent)] border-blue-500/35 hover:bg-[var(--fh-accent-soft)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Tulis</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {activeAccounts.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <div className="h-12 w-12 rounded-[16px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] mx-auto flex items-center justify-center">
              <Wallet className="h-5 w-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--fh-text)]">
              Belum Ada Akun Keuangan Aktif
            </p>
            <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
              Buat minimal satu rekening atau dompet tunai sebelum mulai mencatat transaksi.
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onClose();
                onNeedAccount();
              }}
            >
              Buat Akun Pertama
            </Button>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="flex flex-col flex-1 min-h-0">
            {/* Upper Fixed Summary Section */}
            <div className="px-4 sm:px-5 pt-3 pb-2 space-y-2.5 shrink-0">
              {!isOnline && (
                <div className="flex items-center gap-2 rounded-[12px] border border-amber-500/25 bg-[var(--fh-amber-soft)] px-3 py-1.5 text-[11px] text-[var(--fh-amber)]">
                  <WifiOff className="h-3.5 w-3.5 shrink-0" />
                  <span>Mode offline · Transaksi tetap tersimpan dan sinkron otomatis.</span>
                </div>
              )}

              {smartBanner && (
                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-3 py-1.5 text-[11px] text-[var(--fh-mint)]">
                  <span>{smartBanner}</span>
                  <button
                    type="button"
                    onClick={() => setSmartBanner(null)}
                    aria-label="Tutup pemberitahuan"
                    className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {smartNotice && (
                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-amber-500/30 bg-[var(--fh-amber-soft)] px-3 py-1.5 text-[11px] text-[var(--fh-amber)]">
                  <span>{smartNotice}</span>
                  <button
                    type="button"
                    onClick={() => setSmartNotice(null)}
                    aria-label="Tutup peringatan"
                    className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Hero Amount Card */}
              <div
                onClick={() => {
                  if (activePanel !== 'KEYPAD') setActivePanel('KEYPAD');
                }}
                className={`rounded-[18px] border px-3.5 py-3 transition-colors cursor-pointer ${
                  activePanel === 'KEYPAD'
                    ? 'border-[var(--fh-accent)]/45 bg-[var(--fh-accent-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/90'
                }`}
              >
                <div className="flex items-center gap-3">
                    <div
                      style={heroColorStyle}
                      className={`h-11 w-11 rounded-[14px] flex items-center justify-center shrink-0 ${
                        heroColorStyle
                          ? ''
                          : isInflow
                          ? 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]'
                          : type === 'TRANSFER'
                          ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                          : 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]'
                      }`}
                    >
                      {selectedCategory ? (
                        <span className="text-xl leading-none" aria-hidden="true">
                          {resolveCategoryEmoji(selectedCategory)}
                        </span>
                      ) : (
                        <HeroGlyph className="h-5 w-5" strokeWidth={1.9} />
                      )}
                    </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--fh-text-muted)]">
                        Rp
                      </span>
                      <span
                        className={`font-display text-2xl sm:text-[28px] font-bold tabular-nums-strict tracking-tight leading-none ${
                          evaluatedAmount > 0
                            ? 'text-[var(--fh-text)]'
                            : 'text-[var(--fh-text-muted)]'
                        }`}
                      >
                        {hasMathOp
                          ? formatKeypadExpressionDisplay(amountExpr)
                          : evaluatedAmount > 0
                          ? new Intl.NumberFormat('id-ID').format(evaluatedAmount)
                          : '0'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                        {hasMathOp
                          ? `Hasil kalkulasi: ${formatIDR(evaluatedAmount)}`
                          : promptText}
                      </p>
                      {hasMathOp && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEvaluateExpression();
                          }}
                          className="px-2 py-0.5 rounded-[8px] bg-[var(--fh-accent)] text-white text-[10px] font-mono font-bold cursor-pointer"
                        >
                          = Hitung
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Inline Note Row */}
              <div className="flex items-center gap-2.5 rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-3 py-1.5 focus-within:border-[var(--fh-accent)]">
                <PenLine className="h-3.5 w-3.5 text-[var(--fh-text-muted)] shrink-0" />
                <input
                  ref={noteInputRef}
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Buat apa? (boleh kosong)"
                  className="w-full bg-transparent py-1 text-xs sm:text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none"
                />
                {description && (
                  <button
                    type="button"
                    onClick={() => setDescription('')}
                    aria-label="Hapus catatan"
                    className="text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* 3-Column Selector Strip + ••• More */}
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-stretch border-b border-[var(--fh-border)] gap-1">
                {type === 'TRANSFER' ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActivePanel((p) => (p === 'TO_ACCOUNT' ? 'KEYPAD' : 'TO_ACCOUNT'))
                    }
                    className={`py-2 px-1.5 text-left border-b-2 transition-colors cursor-pointer min-w-0 ${
                      activePanel === 'TO_ACCOUNT'
                        ? 'border-[var(--fh-accent)]'
                        : 'border-transparent hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                      KE AKUN
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--fh-text)] truncate">
                      <span className="truncate">
                        {selectedToAccount?.name ?? 'pilih tujuan'}
                      </span>
                      <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fh-text-muted)]" />
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setActivePanel((p) => (p === 'CATEGORY' ? 'KEYPAD' : 'CATEGORY'))
                    }
                    className={`py-2 px-1.5 text-left border-b-2 transition-colors cursor-pointer min-w-0 ${
                      activePanel === 'CATEGORY'
                        ? 'border-[var(--fh-accent)]'
                        : 'border-transparent hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                      KATEGORI
                    </span>
                    <span
                      className={`mt-0.5 flex items-center gap-1 text-xs font-semibold truncate ${
                        selectedCategory ? 'text-[var(--fh-text)]' : 'text-[var(--fh-accent)]'
                      }`}
                    >
                      <span className="truncate">
                        {selectedCategory
                          ? `${resolveCategoryEmoji(selectedCategory)} ${selectedCategory.name}`
                          : 'pilih'}
                      </span>
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setActivePanel((p) => (p === 'ACCOUNT' ? 'KEYPAD' : 'ACCOUNT'))
                  }
                  className={`py-2 px-1.5 text-left border-b-2 transition-colors cursor-pointer min-w-0 ${
                    activePanel === 'ACCOUNT'
                      ? 'border-[var(--fh-accent)]'
                      : 'border-transparent hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <span className="block text-[9px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    {isInflow ? 'MASUK KE' : 'DARI'}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--fh-text)] truncate">
                    <span className="truncate">{selectedAccount?.name ?? 'Pilih'}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fh-text-muted)]" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === 'DATE' ? 'KEYPAD' : 'DATE'))}
                  className={`py-2 px-1.5 text-left border-b-2 transition-colors cursor-pointer min-w-0 ${
                    activePanel === 'DATE'
                      ? 'border-[var(--fh-accent)]'
                      : 'border-transparent hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <span className="block text-[9px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)] truncate">
                    KAPAN · {getCurrentTimeLabel()}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--fh-text)] truncate">
                    <span className="truncate">{dateDisplayLabel}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fh-text-muted)]" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === 'MORE' ? 'KEYPAD' : 'MORE'))}
                  aria-label="Opsi transaksi tambahan"
                  className={`px-2.5 flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
                    activePanel === 'MORE'
                      ? 'border-[var(--fh-accent)] text-[var(--fh-accent)]'
                      : 'border-transparent text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Middle Dynamic Drawer Panel (Scrollable) */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-2.5">
              {/* PANEL 1: CALCULATOR KEYPAD */}
              {activePanel === 'KEYPAD' && (
                <div className="space-y-2">
                  {amountExpr && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleKeypadTap('CLEAR')}
                          className="px-2.5 py-1 rounded-[10px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[11px] font-semibold text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] cursor-pointer"
                        >
                          Reset Rp0
                        </button>
                        {!selectedCategory && type !== 'TRANSFER' && (
                          <button
                            type="button"
                            onClick={() => setActivePanel('CATEGORY')}
                            className="px-2.5 py-1 rounded-[10px] border border-blue-500/30 bg-[var(--fh-accent-soft)] text-[11px] font-semibold text-[var(--fh-accent)] cursor-pointer"
                          >
                            Pilih Kategori →
                          </button>
                        )}
                      </div>
                      {hasMathOp && (
                        <button
                          type="button"
                          onClick={handleEvaluateExpression}
                          className="px-3 py-1 rounded-[10px] bg-[var(--fh-accent)] text-white text-xs font-mono font-bold cursor-pointer"
                        >
                          = {formatIDR(evaluatedAmount)}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { label: '1', token: '1', kind: 'num' },
                        { label: '2', token: '2', kind: 'num' },
                        { label: '3', token: '3', kind: 'num' },
                        { label: 'DEL', token: 'BACKSPACE', kind: 'op' },
                        { label: '4', token: '4', kind: 'num' },
                        { label: '5', token: '5', kind: 'num' },
                        { label: '6', token: '6', kind: 'num' },
                        { label: '+', token: '+', kind: 'op' },
                        { label: '7', token: '7', kind: 'num' },
                        { label: '8', token: '8', kind: 'num' },
                        { label: '9', token: '9', kind: 'num' },
                        { label: '-', token: '-', kind: 'op' },
                        { label: '000', token: '000', kind: 'num' },
                        { label: '0', token: '0', kind: 'num' },
                        { label: '×', token: '×', kind: 'op' },
                        { label: '÷', token: '÷', kind: 'op' },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => handleKeypadTap(btn.token)}
                        aria-label={btn.label === 'DEL' ? 'Hapus satu digit' : btn.label}
                        className={`min-h-[48px] sm:min-h-[52px] rounded-[14px] border flex items-center justify-center font-display text-base sm:text-lg font-bold transition-all active:scale-[0.97] cursor-pointer ${
                          btn.kind === 'op'
                            ? 'bg-[var(--fh-surface-1)] border-[var(--fh-border-strong)] text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)]'
                            : 'bg-[var(--fh-surface-3)]/70 border-[var(--fh-border)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
                        }`}
                      >
                        {btn.label === 'DEL' ? (
                          <Delete className="h-5 w-5" strokeWidth={1.85} />
                        ) : (
                          btn.label
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* PANEL 2: INLINE CATEGORY GRID (Screenshot 2) */}
              {activePanel === 'CATEGORY' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--fh-text-muted)]">
                      {creatingCategory ? 'Tambah Kategori Cepat' : 'Pilih kategori transaksi'}
                    </span>
                    {!creatingCategory && (
                      <div className="inline-flex items-center rounded-full border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setCategorySort('FREQUENT')}
                          className={`px-2.5 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                            categorySort === 'FREQUENT'
                              ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                              : 'text-[var(--fh-text-muted)]'
                          }`}
                        >
                          Sering dipakai
                        </button>
                        <button
                          type="button"
                          onClick={() => setCategorySort('ALPHA')}
                          className={`px-2.5 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                            categorySort === 'ALPHA'
                              ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                              : 'text-[var(--fh-text-muted)]'
                          }`}
                        >
                          A-Z
                        </button>
                      </div>
                    )}
                  </div>

                  {creatingCategory ? (
                    <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                          Nama Kategori Baru
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={newCategoryIcon}
                            maxLength={8}
                            onChange={(e) => setNewCategoryIcon(e.target.value)}
                            aria-label="Ikon emoji kategori baru"
                            className="h-11 w-14 text-center text-lg rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] shrink-0"
                          />
                          <input
                            type="text"
                            value={newCategoryName}
                            maxLength={60}
                            onChange={(e) => setNewCategoryName(e.target.value)}
                            placeholder="Mis. Kopi, Parkir, Langganan..."
                            className={FH_INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                          Pilih Ikon / Emot
                        </label>
                        <div className="grid grid-cols-8 gap-1.5">
                          {CATEGORY_ICON_PRESETS.slice(0, 16).map((preset) => (
                            <button
                              key={preset.emoji}
                              type="button"
                              onClick={() => setNewCategoryIcon(preset.emoji)}
                              title={preset.label}
                              className={`h-9 rounded-[10px] border text-base flex items-center justify-center cursor-pointer transition-colors ${
                                newCategoryIcon === preset.emoji
                                  ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                                  : 'border-[var(--fh-border)] bg-[var(--fh-surface)] hover:border-[var(--fh-border-strong)]'
                              }`}
                            >
                              {preset.emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                          Warna Kantong
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {(CATEGORY_COLOR_PRESETS.length > 0 ? CATEGORY_COLOR_PRESETS : CATEGORY_SWATCHES).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setNewCategoryColor(hex)}
                              style={{ backgroundColor: hex }}
                              aria-label={`Pilih warna ${hex}`}
                              className={`h-7 w-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                                newCategoryColor === hex
                                  ? 'ring-2 ring-offset-2 ring-[var(--fh-accent)] scale-110'
                                  : ''
                              }`}
                            >
                              {newCategoryColor === hex && (
                                <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setCreatingCategory(false)}
                          disabled={savingCategory}
                        >
                          Batal
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleCreateInlineCategory()}
                          disabled={!newCategoryName.trim() || savingCategory}
                        >
                          {savingCategory ? 'Menyimpan...' : 'Simpan Kategori'}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {filteredCategories.map((cat: Category) => {
                        const isSelected = categoryId === cat.id;
                        const accentColor = cat.color || '#3B82F6';
                        const emoji = resolveCategoryEmoji(cat);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setCategoryId(cat.id);
                              setActivePanel('KEYPAD');
                            }}
                            className={`min-h-[78px] rounded-[16px] border p-2 flex flex-col items-center justify-center gap-1.5 text-center transition-all cursor-pointer ${
                              isSelected
                                ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] ring-1 ring-[var(--fh-accent)]'
                                : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/80 hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-3)]'
                            }`}
                          >
                            <span
                              style={{
                                backgroundColor: `${accentColor}20`,
                                borderColor: `${accentColor}40`,
                              }}
                              className="h-9 w-9 rounded-[12px] border flex items-center justify-center text-lg leading-none shrink-0"
                            >
                              {emoji}
                            </span>
                            <span className="text-[11px] font-semibold text-[var(--fh-text)] leading-tight line-clamp-2 break-words">
                              {cat.name}
                            </span>
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => setCreatingCategory(true)}
                        className="min-h-[78px] rounded-[16px] border border-dashed border-[var(--fh-accent)]/50 bg-[var(--fh-accent-soft)]/40 p-2 flex flex-col items-center justify-center gap-1.5 text-center hover:bg-[var(--fh-accent-soft)] transition-colors cursor-pointer"
                      >
                        <span className="h-9 w-9 rounded-[12px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center">
                          <Plus className="h-5 w-5" strokeWidth={2} />
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--fh-accent)]">
                          Baru
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* PANEL 3: INLINE ACCOUNT / DESTINATION ACCOUNT PICKER */}
              {(activePanel === 'ACCOUNT' || activePanel === 'TO_ACCOUNT') && (
                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-[var(--fh-text-muted)]">
                    {activePanel === 'TO_ACCOUNT'
                      ? 'Pilih akun tujuan pindah saldo'
                      : isInflow
                      ? 'Pilih akun penerima dana'
                      : 'Pilih akun sumber pembayaran'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeAccounts
                      .filter((acc) =>
                        activePanel === 'TO_ACCOUNT' ? acc.id !== selectedAccountId : true
                      )
                      .map((acc) => {
                        const isPicked =
                          activePanel === 'TO_ACCOUNT'
                            ? toAccountId === acc.id
                            : selectedAccountId === acc.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              if (activePanel === 'TO_ACCOUNT') {
                                setToAccountId(acc.id);
                              } else {
                                setAccountId(acc.id);
                                if (type === 'TRANSFER' && toAccountId === acc.id) {
                                  const alt = activeAccounts.find((a) => a.id !== acc.id);
                                  setToAccountId(alt?.id ?? '');
                                }
                              }
                              setActivePanel('KEYPAD');
                            }}
                            className={`rounded-[14px] border px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isPicked
                                ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                                : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                                {acc.name}
                              </p>
                              <p className="text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                                {formatIDR(acc.currentBalance)}
                              </p>
                            </div>
                            {isPicked && (
                              <Check className="h-4 w-4 text-[var(--fh-accent)] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* PANEL 4: QUICK DATE PICKER */}
              {activePanel === 'DATE' && (
                <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'Hari ini', iso: getTodayISO() },
                      { label: 'Kemarin', iso: shiftISODate(getTodayISO(), -1) },
                      { label: '2 hari lalu', iso: shiftISODate(getTodayISO(), -2) },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setTransactionDate(preset.iso);
                          setActivePanel('KEYPAD');
                        }}
                        className={`min-h-[36px] px-3 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          transactionDate === preset.iso
                            ? 'bg-[var(--fh-accent)] text-white border-transparent'
                            : 'bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                      Atau pilih tanggal spesifik
                    </label>
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0" />
                      <input
                        type="date"
                        required
                        value={transactionDate}
                        onChange={(e) => setTransactionDate(e.target.value)}
                        className={`${FH_INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* PANEL 5: MORE OPTIONS (Refund, Bayar Utang, Terima Piutang, Metode Pembayaran, Referensi) */}
              {activePanel === 'MORE' && (
                <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5">
                      Jenis Transaksi Lengkap
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {ADVANCED_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleModeSwitch(opt.value)}
                          className={`min-h-[36px] px-2.5 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer ${
                            type === opt.value
                              ? 'bg-[var(--fh-accent)] text-white border-transparent'
                              : 'bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                        Metode Pembayaran
                      </label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className={FH_SELECT_CLASS}
                      >
                        <option value="Transfer Bank">Transfer Bank</option>
                        <option value="Transfer Internal">Transfer Internal</option>
                        <option value="QRIS">QRIS</option>
                        <option value="Kartu Debit">Kartu Debit</option>
                        <option value="Tunai">Tunai</option>
                        <option value="E-Wallet">E-Wallet</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                        Nomor Referensi
                      </label>
                      <input
                        type="text"
                        maxLength={64}
                        value={referenceNumber}
                        onChange={(e) => setReferenceNumber(e.target.value)}
                        placeholder="INV-2026-001"
                        className={`${FH_INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* PANEL 6: ✨ TULIS SMART TOOLS (Tulis Manual / Voice Note / Baca Struk) */}
              {activePanel === 'SMART' && (
                <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
                  {/* 3-Tool Selector */}
                  <div className="grid grid-cols-3 gap-1.5 rounded-[12px] bg-[var(--fh-surface)] p-1 border border-[var(--fh-border)]">
                    <button
                      type="button"
                      onClick={() => {
                        setSmartTab('TEXT');
                        setSmartError(null);
                      }}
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
                      onClick={() => {
                        setSmartTab('VOICE');
                        setSmartError(null);
                      }}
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
                      onClick={() => {
                        setSmartTab('RECEIPT');
                        setSmartError(null);
                      }}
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
                    <div className="flex items-start justify-between gap-2 rounded-[12px] border border-rose-500/35 bg-[var(--fh-coral-soft)] px-3 py-2 text-xs text-[var(--fh-coral)]">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{smartError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSmartError(null)}
                        aria-label="Tutup pesan galat"
                        className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Tool 1: Tulis Manual (Kalimat Alami) */}
                  {smartTab === 'TEXT' && (
                    <div className="space-y-2.5">
                      <textarea
                        rows={3}
                        maxLength={800}
                        value={nlInput}
                        onChange={(e) => setNlInput(e.target.value)}
                        placeholder='Ketik bebas seperti: "Makan siang 45rb dan es teh 10rb pakai QRIS dari BCA"'
                        className="w-full rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] p-3 text-xs sm:text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Kopi susu 28rb QRIS',
                          'Belanja harian 150rb kemarin',
                          'Gaji 5jt masuk BCA',
                        ].map((sample) => (
                          <button
                            key={sample}
                            type="button"
                            onClick={() => setNlInput(sample)}
                            className="px-2.5 py-1 rounded-full border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[10px] font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
                          >
                            {sample}
                          </button>
                        ))}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="w-full"
                        disabled={parsingAI || !nlInput.trim()}
                        onClick={() => void handleParseNaturalLanguage()}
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
                        onChange={(e) => void handleVoiceFileSelected(e)}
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
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              onClick={stopVoiceRecording}
                            >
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
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => speechRecRef.current?.stop()}
                            >
                              Berhenti Dikte
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void startVoiceRecording()}
                            >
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
                                onClick={startBrowserSpeechDictation}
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
                        onChange={(e) => void handleReceiptFileSelected(e)}
                        className="hidden"
                      />
                      <input
                        ref={receiptGalleryRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleReceiptFileSelected(e)}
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
                            onClick={() => receiptCameraRef.current?.click()}
                            className="min-h-[84px] rounded-[14px] border border-blue-500/30 bg-[var(--fh-accent-soft)]/50 p-3 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)] transition-colors cursor-pointer"
                          >
                            <Camera className="h-5 w-5" />
                            <span>Foto Struk</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => receiptGalleryRef.current?.click()}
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
              )}
            </div>

            {/* Sticky Bottom Footer (+ Lagi & Catat) */}
            <div className="px-4 sm:px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:pb-4 border-t border-[var(--fh-border)] bg-[var(--fh-surface)]/85 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={
                    evaluatedAmount > 0
                      ? 'text-[var(--fh-mint)] font-medium truncate'
                      : 'text-[var(--fh-text-muted)] truncate'
                  }
                >
                  {helperStatusText}
                </span>
                {activePanel !== 'KEYPAD' && (
                  <button
                    type="button"
                    onClick={() => setActivePanel('KEYPAD')}
                    className="text-[11px] font-semibold text-[var(--fh-accent)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Tampilkan Kalkulator
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                {editingTransaction ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={onClose}
                      disabled={submitting}
                    >
                      Batal
                    </Button>
                    <Button
                      type="submit"
                      className="flex-1"
                      disabled={submitting || evaluatedAmount <= 0}
                    >
                      {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submitting || evaluatedAmount <= 0}
                      onClick={() => void submitTransaction(true)}
                      className="px-4"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Lagi</span>
                    </Button>
                    <Button
                      type="submit"
                      className="flex-1"
                      disabled={submitting || evaluatedAmount <= 0}
                    >
                      {submitting ? 'Menyimpan...' : 'Catat'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
