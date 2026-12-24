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
  Calculator,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Gift,
  GraduationCap,
  Heart,
  Home,
  Mic,
  MoreHorizontal,
  Music,
  PenLine,
  Plus,
  ReceiptText,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { authenticatedApiPost } from '../../lib/apiClient';
import {
  captureNativeReceiptPhoto,
  checkNativeSpeechSupport,
  ensureAndroidAudioPermission,
  getApiBaseUrl,
  hasConfiguredApiBackend,
  isNativeCapacitor,
  openNativeAppSettings,
  saveCustomApiBaseUrl,
  startNativeSpeechRecognition,
  stopNativeSpeechRecognition,
} from '../../lib/capacitor';
import { subscribeDailyAllowanceSettings } from '../../services/budgetSettingsService';
import type {
  Category,
  DailyAllowanceSettings,
  Transaction,
  TransactionType,
} from '../../types/finance';
import { calculateDailyAllowance } from '../../utils/budgetTools';
import {
  formatDateID,
  formatIDR,
  getTodayISO,
  getTransactionTypeLabel,
  shiftISODate,
} from '../../utils/formatters';
import { isPermissionDeniedError } from '../../utils/nativeHelpers';
import { CATEGORY_COLOR_PRESETS, CATEGORY_ICON_PRESETS } from '../../utils/categoryVisuals';
import {
  appendKeypadToken,
  blobToBase64,
  compressImageForReceipt,
  evaluateKeypadExpression,
  formatKeypadExpressionDisplay,
  hasArithmeticOperator,
  parseTransactionTextLocal,
  sortCategoriesForPicker,
  type KeypadToken,
} from '../../utils/transactionEntry';
import { useToast } from '../ToastProvider';
import { Button, CategoryIconBadge, FH_INPUT_CLASS, FH_SELECT_CLASS } from '../ui/DesignSystem';
import { QuickTxCalculatorPanel } from './QuickTxCalculatorPanel';
import { QuickTxSmartPanel, type SmartToolTab } from './QuickTxSmartPanel';

interface QuickTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onNeedAccount: () => void;
  editingTransaction?: Transaction | null;
  initialType?: TransactionType;
  initialAccountId?: string;
}

type ActivePanel = 'KEYPAD' | 'CATEGORY' | 'ACCOUNT' | 'TO_ACCOUNT' | 'DATE' | 'MORE' | 'SMART';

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

interface AiReviewSummary {
  sourceLabel: string;
  missingAmount: boolean;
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

function CategoryGlyphIcon({
  categoryName,
  txType,
}: {
  categoryName?: string;
  txType: TransactionType;
}) {
  if (!categoryName) {
    return txType === 'TRANSFER' ? (
      <ArrowLeftRight className="h-5 w-5" strokeWidth={1.9} />
    ) : (
      <Wallet className="h-5 w-5" strokeWidth={1.9} />
    );
  }
  const n = categoryName.toLowerCase();
  if (n.includes('makan') || n.includes('minum') || n.includes('kopi') || n.includes('kuliner')) {
    return <Utensils className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('harian') || n.includes('grocer') || n.includes('pasar')) {
    return <ShoppingCart className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('belanja') || n.includes('shop')) {
    return <ShoppingBag className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('transport') || n.includes('bensin') || n.includes('ojek')) {
    return <Car className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (
    n.includes('listrik') ||
    n.includes('air') ||
    n.includes('tagihan') ||
    n.includes('utilitas')
  ) {
    return <Zap className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('hiburan') || n.includes('game') || n.includes('musik')) {
    return <Music className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('sehat') || n.includes('medis') || n.includes('obat')) {
    return <Heart className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (
    n.includes('gaji') ||
    n.includes('honor') ||
    n.includes('bisnis') ||
    n.includes('operasional')
  ) {
    return <Briefcase className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('invest') || n.includes('saham') || n.includes('emas')) {
    return <TrendingUp className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('sewa') || n.includes('kos') || n.includes('rumah')) {
    return <Home className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('hadiah') || n.includes('bonus') || n.includes('sedekah')) {
    return <Gift className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('didik') || n.includes('kursus') || n.includes('buku')) {
    return <GraduationCap className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('keluarga') || n.includes('anak')) {
    return <Users className="h-5 w-5" strokeWidth={1.9} />;
  }
  if (n.includes('saldo')) return <Wallet className="h-5 w-5" strokeWidth={1.9} />;
  return <Tag className="h-5 w-5" strokeWidth={1.9} />;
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
  const { firebaseUser } = useAuth();
  const {
    activeWorkspaceId,
    accounts,
    categories,
    transactions,
    addTransaction,
    editTransaction,
    addCategory,
  } = useWorkspace();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === 'ACTIVE'), [accounts]);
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
  const [receiptStatus, setReceiptStatus] = useState<'idle' | 'success' | 'warning' | 'error'>(
    'idle'
  );
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [smartBanner, setSmartBanner] = useState<string | null>(null);
  const [smartNotice, setSmartNotice] = useState<string | null>(null);
  const [smartError, setSmartError] = useState<string | null>(null);
  const [smartErrorCanOpenSettings, setSmartErrorCanOpenSettings] = useState(false);
  const [showInlineAiSetup, setShowInlineAiSetup] = useState(false);
  const [inlineAiServerUrl, setInlineAiServerUrl] = useState(() => getApiBaseUrl());
  const [inlineAiServerError, setInlineAiServerError] = useState<string | null>(null);
  const [dailySettings, setDailySettings] = useState<DailyAllowanceSettings | null>(null);
  const [overspendConfirmed, setOverspendConfirmed] = useState(false);
  const [showOverspendGuard, setShowOverspendGuard] = useState(false);
  const [aiReviewPending, setAiReviewPending] = useState<AiReviewSummary | null>(null);
  const [aiConfirmed, setAiConfirmed] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceFileInputRef = useRef<HTMLInputElement>(null);
  const receiptCameraRef = useRef<HTMLInputElement>(null);
  const receiptGalleryRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);

  const [nativeSpeechSupported, setNativeSpeechSupported] = useState(false);

  const hasBrowserSpeechRecognition = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  }, []);

  useEffect(() => {
    if (!isNativeCapacitor()) return;
    let active = true;
    void checkNativeSpeechSupport().then((available) => {
      if (active) setNativeSpeechSupported(available);
    });
    return () => {
      active = false;
    };
  }, []);

  const hasSpeechRecognition = hasBrowserSpeechRecognition || nativeSpeechSupported;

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
    if (isNativeCapacitor()) {
      void stopNativeSpeechRecognition();
    }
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
    setSmartErrorCanOpenSettings(false);
    setShowInlineAiSetup(false);
    setInlineAiServerError(null);
    setInlineAiServerUrl(getApiBaseUrl());
    setVoiceTranscript('');
    setReceiptPreview(null);
    setReceiptStatus('idle');
    setRecordingSeconds(0);
    setAiReviewPending(null);
    setAiConfirmed(false);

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
          ? (activeAccounts.find((a) => a.id !== defaultSource)?.id ?? '')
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

  useEffect(() => {
    if (!open || !firebaseUser?.uid) return;
    return subscribeDailyAllowanceSettings(firebaseUser.uid, setDailySettings);
  }, [open, firebaseUser?.uid]);

  useEffect(() => {
    setOverspendConfirmed(false);
    setShowOverspendGuard(false);
  }, [open, amountExpr, type, categoryId, transactionDate]);

  const dailyOverspendWarning = useMemo(() => {
    if (
      editingTransaction ||
      type !== 'EXPENSE' ||
      !dailySettings?.isEnabled ||
      evaluatedAmount <= 0 ||
      transactionDate !== getTodayISO()
    ) {
      return null;
    }
    const excluded = new Set(dailySettings.excludedCategoryIds ?? []);
    if (categoryId && excluded.has(categoryId)) return null;
    const result = calculateDailyAllowance(dailySettings, transactions, transactionDate);
    const projectedSpent = result.spentToday + evaluatedAmount;
    if (projectedSpent <= result.effectiveDailyLimit) return null;
    return {
      effectiveDailyLimit: result.effectiveDailyLimit,
      spentToday: result.spentToday,
      projectedSpent,
      overBy: projectedSpent - result.effectiveDailyLimit,
    };
  }, [
    editingTransaction,
    type,
    dailySettings,
    evaluatedAmount,
    transactionDate,
    categoryId,
    transactions,
  ]);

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

      if (parsed.description && parsed.description.trim()) {
        setDescription(parsed.description.trim().slice(0, 200));
      }

      if (parsed.accountName && parsed.accountName.trim()) {
        const needle = parsed.accountName.trim().toLowerCase();
        const matchedAccount = activeAccounts.find(
          (a) => a.name.toLowerCase() === needle || a.name.toLowerCase().includes(needle)
        );
        if (matchedAccount) {
          setAccountId(matchedAccount.id);
        }
      }

      if (nextType === 'TRANSFER' && parsed.toAccountName && parsed.toAccountName.trim()) {
        const needleTo = parsed.toAccountName.trim().toLowerCase();
        const matchedTo = activeAccounts.find(
          (a) => a.name.toLowerCase() === needleTo || a.name.toLowerCase().includes(needleTo)
        );
        if (matchedTo) {
          setToAccountId(matchedTo.id);
        }
      }

      if (parsed.categoryName && parsed.categoryName.trim() && nextType !== 'TRANSFER') {
        const catNeedle = parsed.categoryName.trim().toLowerCase();
        const targetCatType =
          nextType === 'INCOME' || nextType === 'REFUND' || nextType === 'RECEIVABLE_PAYMENT'
            ? 'INCOME'
            : 'EXPENSE';
        const matchedCategory = categories.find(
          (c) =>
            c.isActive &&
            c.type === targetCatType &&
            (c.name.toLowerCase() === catNeedle || c.name.toLowerCase().includes(catNeedle))
        );
        if (matchedCategory) {
          setCategoryId(matchedCategory.id);
        }
      }

      if (parsed.paymentMethod && parsed.paymentMethod.trim()) {
        setPaymentMethod(parsed.paymentMethod.trim().slice(0, 60));
      }

      if (parsed.transactionDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.transactionDate)) {
        setTransactionDate(parsed.transactionDate);
      }

      if (parsed.amount && Number.isFinite(parsed.amount) && parsed.amount > 0) {
        setAmountExpr(String(Math.round(parsed.amount)));
        setSmartNotice(null);
        setSmartBanner(
          `${sourceLabel} mengisi draf transaksi. Konfirmasi detailnya sebelum menekan Simpan.`
        );
        setAiReviewPending({ sourceLabel, missingAmount: false });
      } else {
        setSmartBanner(null);
        setSmartNotice(
          `${sourceLabel} membaca detail catatan, namun nominal belum terbaca. Isi nominal lalu konfirmasi hasilnya.`
        );
        setAiReviewPending({ sourceLabel, missingAmount: true });
      }
      setAiConfirmed(false);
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

    if (isOnline && hasConfiguredApiBackend() && activeWorkspaceId) {
      setParsingAI(true);
      try {
        const data = await authenticatedApiPost<{ parsed?: AIParsedPayload }>(
          '/api/ai/parse-transaction',
          {
            workspaceId: activeWorkspaceId,
            text: raw,
            accountNames: activeAccounts.map((a) => a.name),
            categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
            todayISO: getTodayISO(),
          }
        );
        if (data.parsed) {
          applyParsedPayload(data.parsed, 'Tulis Pintar AI');
          showToast('Kalimat transaksi berhasil dikenali otomatis.', 'info');
          setParsingAI(false);
          return;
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
          ? 'Pembacaan teks mengisi draf transaksi. Konfirmasi detail sebelum menyimpan.'
          : 'Mode offline: teks dikenali secara lokal. Konfirmasi detail sebelum menyimpan.'
      );
      setAiReviewPending({ sourceLabel: 'Input Teks', missingAmount: false });
    } else {
      setSmartNotice(
        'Teks dikenali, namun nominal belum terdeteksi. Isi nominal lalu konfirmasi hasilnya.'
      );
      setAiReviewPending({ sourceLabel: 'Input Teks', missingAmount: true });
    }
    setAiConfirmed(false);
    setActivePanel('KEYPAD');
  };

  const processVoiceBlob = async (audioBlob: Blob, rawMimeType: string) => {
    setSmartErrorCanOpenSettings(false);
    if (!isOnline) {
      const msg = 'Voice Note memerlukan koneksi internet. Gunakan tab Tulis Manual saat offline.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!hasConfiguredApiBackend()) {
      const msg =
        'URL Server AI HTTPS belum diatur untuk aplikasi Android. Masukkan URL server Anda di bawah agar Voice Note dapat diproses.';
      setSmartError(msg);
      setShowInlineAiSetup(true);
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
    const normalizedMime = cleanMime === 'video/webm' ? 'audio/webm' : cleanMime || 'audio/webm';

    setProcessingVoice(true);
    setSmartError(null);
    setSmartNotice(null);
    try {
      if (!activeWorkspaceId) {
        throw new Error('Pilih ruang kerja aktif terlebih dahulu.');
      }
      const audioBase64 = await blobToBase64(audioBlob);
      const data = await authenticatedApiPost<{
        transcript?: string;
        parsed?: AIParsedPayload;
      }>(
        '/api/ai/voice-transaction',
        {
          workspaceId: activeWorkspaceId,
          audioBase64,
          mimeType: normalizedMime,
          accountNames: activeAccounts.map((a) => a.name),
          categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
          todayISO: getTodayISO(),
        },
        { timeoutMs: 45_000 }
      );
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
      const baseMsg = err instanceof Error ? err.message : 'Gagal memproses rekaman suara.';
      const msg = hasSpeechRecognition
        ? `${baseMsg} Anda tetap bisa menekan tombol Dikte Cepat untuk langsung mengisi transaksi lewat suara.`
        : baseMsg;
      setSmartError(msg);
      showToast(baseMsg, 'error');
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
    setSmartErrorCanOpenSettings(false);
    setVoiceTranscript('');

    if (!isOnline) {
      const msg =
        'Input suara memerlukan koneksi internet. Gunakan tab Angka atau Teks saat offline.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!hasConfiguredApiBackend()) {
      if (hasSpeechRecognition) {
        showToast('Menggunakan dikte suara langsung perangkat (Bahasa Indonesia).', 'info');
        await startBrowserSpeechDictation();
        return;
      }
      const msg =
        'Perangkat ini belum mendukung dikte suara langsung dan URL Server AI HTTPS belum diatur. Anda dapat mengisi URL Server AI di bawah atau gunakan tab Teks.';
      setSmartError(msg);
      setShowInlineAiSetup(true);
      showToast(msg, 'error');
      return;
    }

    if (isNativeCapacitor()) {
      const audioPerm = await ensureAndroidAudioPermission();
      if (audioPerm === 'denied') {
        const msg =
          'Izin mikrofon ditolak di perangkat Android. Aktifkan izin Mikrofon di Pengaturan Aplikasi atau unggah file audio.';
        setSmartError(msg);
        setSmartErrorCanOpenSettings(true);
        showToast(msg, 'error');
        return;
      }
    }

    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      if (hasSpeechRecognition) {
        await startBrowserSpeechDictation();
      } else {
        setSmartError(
          'Browser/WebView ini belum mendukung rekam mikrofon langsung. Gunakan tombol Unggah Audio atau tab Teks.'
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
      const permDenied =
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        isPermissionDeniedError(err);
      if (permDenied && isNativeCapacitor()) {
        setSmartErrorCanOpenSettings(true);
      }
      const msg = permDenied
        ? 'Izin mikrofon ditolak oleh perangkat. Aktifkan izin mikrofon atau gunakan tombol Unggah File Audio di bawah.'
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

  const applyDictatedTranscript = (transcriptText: string) => {
    const clean = transcriptText.trim();
    if (!clean) return;
    setVoiceTranscript(clean);
    setNlInput(clean);
    const local = parseTransactionTextLocal(clean, activeAccounts, categories, getTodayISO());
    setType(local.type);
    if (local.amount > 0) setAmountExpr(String(local.amount));
    if (local.description) setDescription(local.description);
    if (local.accountId) setAccountId(local.accountId);
    if (local.toAccountId) setToAccountId(local.toAccountId);
    if (local.categoryId) setCategoryId(local.categoryId);
    if (local.paymentMethod) setPaymentMethod(local.paymentMethod);
    setTransactionDate(local.transactionDate);
    if (local.amount > 0) {
      setSmartBanner(`Dikte suara ("${clean}") mengisi draf transaksi.`);
      setAiReviewPending({ sourceLabel: 'Dikte Suara', missingAmount: false });
    } else {
      setSmartNotice(`Dikte menangkap "${clean}", silakan lengkapi nominalnya.`);
      setAiReviewPending({ sourceLabel: 'Dikte Suara', missingAmount: true });
    }
    setAiConfirmed(false);
    setActivePanel('KEYPAD');
  };

  const startBrowserSpeechDictation = async () => {
    setSmartError(null);
    setSmartErrorCanOpenSettings(false);
    setSmartNotice(null);

    if (!isOnline) {
      const msg =
        'Dikte suara memerlukan koneksi internet. Gunakan tab Angka atau Teks saat offline.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (isNativeCapacitor()) {
      const audioPerm = await ensureAndroidAudioPermission();
      if (audioPerm === 'denied') {
        const msg =
          'Izin mikrofon ditolak di perangkat Android. Aktifkan izin Mikrofon di Pengaturan Aplikasi lalu coba lagi.';
        setSmartError(msg);
        setSmartErrorCanOpenSettings(true);
        showToast(msg, 'error');
        return;
      }

      if (nativeSpeechSupported || !hasBrowserSpeechRecognition) {
        setIsLiveDictating(true);
        const result = await startNativeSpeechRecognition('id-ID');
        setIsLiveDictating(false);

        if (result.ok && result.transcript) {
          applyDictatedTranscript(result.transcript);
          return;
        }
        if (result.permissionDenied) {
          setSmartErrorCanOpenSettings(true);
        }
        if (!result.unavailable) {
          const msg =
            result.error ||
            'Tidak dapat menangkap suara dikte. Pastikan mikrofon aktif dan coba lagi.';
          setSmartError(msg);
          showToast(msg, 'error');
          return;
        }
      }
    }

    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      const msg =
        'Dikte suara langsung belum tersedia di perangkat ini. Gunakan Mulai Rekam, Unggah Audio, atau tab Teks.';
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
        speechRecRef.current = null;
        const errCode = ev.error ?? '';
        const isPermError = errCode === 'not-allowed' || errCode === 'service-not-allowed';
        if (isPermError && isNativeCapacitor()) {
          setSmartErrorCanOpenSettings(true);
        }
        const msg = isPermError
          ? 'Izin mikrofon diblokir. Aktifkan izin mikrofon di perangkat atau gunakan Unggah Audio.'
          : errCode === 'no-speech'
            ? 'Tidak ada suara yang terdeteksi. Coba tekan Dikte Cepat lalu ucapkan lebih dekat.'
            : errCode === 'audio-capture'
              ? 'Mikrofon sedang tidak tersedia atau dipakai aplikasi lain.'
              : errCode === 'network'
                ? 'Koneksi ke layanan dikte suara terganggu. Periksa jaringan lalu coba lagi.'
                : 'Tidak dapat menangkap suara dikte. Pastikan mikrofon aktif dan coba lagi.';
        setSmartError(msg);
        showToast(msg, 'error');
      };

      rec.onend = () => {
        setIsLiveDictating(false);
        speechRecRef.current = null;
        if (latestTranscript) {
          applyDictatedTranscript(latestTranscript);
        }
      };

      setIsLiveDictating(true);
      rec.start();
    } catch {
      setIsLiveDictating(false);
      speechRecRef.current = null;
      const msg =
        'Gagal memulai dikte suara perangkat. Gunakan Mulai Rekam, Unggah Audio, atau tab Teks.';
      setSmartError(msg);
      showToast(msg, 'error');
    }
  };

  // Receipt OCR Scanner (shared payload processor for Web File Input + Native Android Camera)
  const submitReceiptPayload = async (payload: {
    base64: string;
    mimeType: string;
    previewDataUrl: string;
  }) => {
    setScanningReceipt(true);
    setSmartBanner(null);
    setSmartError(null);
    setSmartErrorCanOpenSettings(false);
    setSmartNotice(null);
    setReceiptStatus('idle');
    setReceiptPreview(payload.previewDataUrl);
    try {
      if (!activeWorkspaceId) {
        throw new Error('Pilih ruang kerja aktif terlebih dahulu.');
      }

      const data = await authenticatedApiPost<{
        parsed?: AIParsedPayload;
        unreadableReceipt?: boolean;
      }>(
        '/api/ai/scan-receipt',
        {
          workspaceId: activeWorkspaceId,
          imageBase64: payload.base64,
          mimeType: payload.mimeType,
          accountNames: activeAccounts.map((a) => a.name),
          categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
          todayISO: getTodayISO(),
        },
        { timeoutMs: 45_000 }
      );
      if (!data.parsed) {
        throw new Error('Gagal membaca data dari gambar struk.');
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
        setAiReviewPending({ sourceLabel: 'Baca Struk', missingAmount: true });
        setAiConfirmed(false);
        showToast(warnMsg, 'info');
        return;
      }

      setReceiptStatus('success');
      applyParsedPayload(data.parsed, 'Baca Struk');
      showToast('Struk berhasil dibaca. Konfirmasi hasil sebelum menyimpan.', 'success');
    } catch (err) {
      setReceiptStatus('error');
      const msg = err instanceof Error ? err.message : 'Gagal membaca foto struk belanja.';
      setSmartError(msg);
      showToast(msg, 'error');
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleReceiptFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSmartError(null);
    setSmartErrorCanOpenSettings(false);
    setSmartNotice(null);

    if (!isOnline) {
      const msg = 'Fitur Baca Struk memerlukan koneksi internet untuk membaca gambar nota.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!hasConfiguredApiBackend()) {
      const msg =
        'URL Server AI HTTPS belum diatur untuk APK Android. Masukkan URL Server AI di bawah agar Baca Struk dapat digunakan.';
      setSmartError(msg);
      setShowInlineAiSetup(true);
      showToast(msg, 'error');
      return;
    }

    try {
      const compressed = await compressImageForReceipt(file);
      await submitReceiptPayload(compressed);
    } catch (err) {
      setReceiptStatus('error');
      const msg = err instanceof Error ? err.message : 'Gagal menyiapkan foto struk belanja.';
      setSmartError(msg);
      showToast(msg, 'error');
    }
  };

  const handleNativeReceiptPick = async (mode: 'camera' | 'gallery') => {
    setSmartError(null);
    setSmartErrorCanOpenSettings(false);
    setSmartNotice(null);

    if (!isOnline) {
      const msg = 'Fitur Baca Struk memerlukan koneksi internet untuk membaca gambar nota.';
      setSmartError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!hasConfiguredApiBackend()) {
      const msg =
        'URL Server AI HTTPS belum diatur untuk APK Android. Masukkan URL Server AI di bawah agar Baca Struk dapat digunakan.';
      setSmartError(msg);
      setShowInlineAiSetup(true);
      showToast(msg, 'error');
      return;
    }

    try {
      const captured = await captureNativeReceiptPhoto(mode);
      if (!captured) return;
      await submitReceiptPayload(captured);
    } catch (err) {
      if (isPermissionDeniedError(err) && isNativeCapacitor()) {
        setSmartErrorCanOpenSettings(true);
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mengambil foto struk dari kamera/galeri Android.';
      setSmartError(msg);
      showToast(msg, 'error');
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
      showToast('Nominal transaksi harus lebih dari Rp 0.', 'error');
      return;
    }

    if (aiReviewPending && !aiConfirmed) {
      showToast('Konfirmasi hasil AI terlebih dahulu sebelum menyimpan transaksi.', 'error');
      return;
    }

    if (type === 'TRANSFER' && (!toAccountId || toAccountId === selectedAccountId)) {
      showToast('Pilih akun tujuan pindah dana yang berbeda dari akun asal.', 'error');
      setActivePanel('TO_ACCOUNT');
      return;
    }

    if (dailyOverspendWarning && !overspendConfirmed) {
      setShowOverspendGuard(true);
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
              : `Transaksi ${formatIDR(numericAmount)} disimpan (menunggu konfirmasi).`,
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
          setSmartNotice(null);
          setAiReviewPending(null);
          setAiConfirmed(false);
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

  const helperStatusText =
    aiReviewPending && !aiConfirmed
      ? 'Wajib konfirmasi hasil AI sebelum menekan Simpan'
      : evaluatedAmount <= 0
        ? type === 'TRANSFER'
          ? 'Isi nominal, lalu pilih akun tujuan'
          : 'Isi nominal, lalu pilih chip kategori'
        : type !== 'TRANSFER' && !selectedCategory
          ? `${formatIDR(evaluatedAmount)} · Pilih chip kategori atau langsung Simpan`
          : `Siap disimpan · ${formatIDR(evaluatedAmount)}`;

  const signPrefix = type === 'TRANSFER' ? '⇄' : isInflow ? '+' : '−';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingTransaction ? 'Edit Transaksi' : 'Catat Transaksi Baru'}
      className="fh-backdrop-enter fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => {
          if (!submitting) onClose();
        }}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 fh-sheet-enter w-full sm:max-w-[520px] rounded-t-[20px] sm:rounded-[20px] fh-surface-card fh-surface-modal flex flex-col max-h-[94vh] overflow-hidden">
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-400/40 dark:bg-slate-600" />
        </div>

        {/* Top Header: Keluar / Masuk / Pindah + Close */}
        <div className="px-4 sm:px-5 pt-2 sm:pt-4 pb-3 border-b border-[var(--fh-border)] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Jenis transaksi"
              className="flex flex-1 items-center gap-1 rounded-[12px] bg-[var(--fh-surface-3)]/65 p-1 border border-[var(--fh-border)] overflow-x-auto no-scrollbar"
            >
              <button
                type="button"
                role="tab"
                aria-selected={type === 'EXPENSE'}
                onClick={() => handleModeSwitch('EXPENSE')}
                className={`min-h-[48px] flex-1 px-2.5 rounded-[12px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  type === 'EXPENSE'
                    ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)] border border-[#BE123C]/30 dark:border-[#FB7185]/35'
                    : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] border border-transparent'
                }`}
              >
                <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>− Keluar</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={type === 'INCOME'}
                onClick={() => handleModeSwitch('INCOME')}
                className={`min-h-[48px] flex-1 px-2.5 rounded-[12px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  type === 'INCOME'
                    ? 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] border border-[#047857]/30 dark:border-[#34D399]/35'
                    : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] border border-transparent'
                }`}
              >
                <ArrowDownLeft className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>+ Masuk</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={type === 'TRANSFER'}
                onClick={() => handleModeSwitch('TRANSFER')}
                className={`min-h-[48px] flex-1 px-2.5 rounded-[12px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  type === 'TRANSFER'
                    ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border border-[#1D4ED8]/30 dark:border-[#60A5FA]/35'
                    : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] border border-transparent'
                }`}
              >
                <ArrowLeftRight className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>Pindah</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela catat transaksi"
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors shrink-0 cursor-pointer"
            >
              <X className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>

        {activeAccounts.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <div className="h-12 w-12 rounded-[16px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] mx-auto flex items-center justify-center">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--fh-text)]">
              Belum Ada Akun Keuangan Aktif
            </p>
            <p className="text-xs text-[var(--fh-text-secondary)] leading-relaxed">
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
            {/* Scrollable Body (Header & Save Footer stay permanently anchored) */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3 space-y-3">
              {/* Direct Input Mode Bar inside scroll area so sticky header stays compact */}
              {!editingTransaction && (
                <div
                  role="group"
                  aria-label="Pilihan metode input"
                  className="grid grid-cols-4 gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() => setActivePanel('KEYPAD')}
                    aria-pressed={activePanel !== 'SMART'}
                    className={`fh-press min-h-[48px] px-2 rounded-[12px] border inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                      activePanel !== 'SMART'
                        ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] border-transparent'
                        : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Angka</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSmartTab('TEXT');
                      setSmartError(null);
                      setActivePanel('SMART');
                    }}
                    aria-pressed={activePanel === 'SMART' && smartTab === 'TEXT'}
                    className={`fh-press min-h-[48px] px-2 rounded-[12px] border inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                      activePanel === 'SMART' && smartTab === 'TEXT'
                        ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] border-transparent'
                        : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <PenLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Teks</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSmartTab('VOICE');
                      setSmartError(null);
                      setActivePanel('SMART');
                    }}
                    aria-pressed={activePanel === 'SMART' && smartTab === 'VOICE'}
                    className={`fh-press min-h-[48px] px-2 rounded-[12px] border inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                      activePanel === 'SMART' && smartTab === 'VOICE'
                        ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] border-transparent'
                        : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Suara</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSmartTab('RECEIPT');
                      setSmartError(null);
                      setActivePanel('SMART');
                    }}
                    aria-pressed={activePanel === 'SMART' && smartTab === 'RECEIPT'}
                    className={`fh-press min-h-[48px] px-2 rounded-[12px] border inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                      activePanel === 'SMART' && smartTab === 'RECEIPT'
                        ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] border-transparent'
                        : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Struk</span>
                  </button>
                </div>
              )}

              {!isOnline && (
                <div className="flex items-center gap-2 rounded-[12px] border border-[#B45309]/30 dark:border-[#FBBF24]/35 bg-[var(--fh-amber-soft)] px-3 py-2 text-xs text-[var(--fh-amber)]">
                  <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Mode offline · Transaksi tetap tersimpan dan sinkron otomatis.</span>
                </div>
              )}

              {/* Mandatory AI Confirmation Card */}
              {aiReviewPending && !aiConfirmed && (
                <div
                  role="region"
                  aria-label="Konfirmasi hasil AI"
                  className="rounded-[16px] border-2 border-[#B45309]/45 dark:border-[#FBBF24]/55 bg-[var(--fh-amber-soft)] p-3.5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-[12px] bg-[#B45309] text-white dark:bg-[#FBBF24] dark:text-[#0A1020] flex items-center justify-center shrink-0">
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--fh-text)]">
                          Konfirmasi Hasil {aiReviewPending.sourceLabel}
                        </p>
                        <p className="text-xs text-[var(--fh-text-secondary)]">
                          Periksa hasil baca otomatis di bawah sebelum disimpan.
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--fh-surface)] text-xs font-semibold text-[var(--fh-amber)] shrink-0">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Wajib Konfirmasi
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-[var(--fh-surface)]/90 border border-[var(--fh-border)] p-3 text-xs">
                    <div>
                      <span className="block text-[var(--fh-text-muted)]">Jenis &amp; Nominal</span>
                      <span className="font-bold tabular-nums-strict text-[var(--fh-text)]">
                        {getTransactionTypeLabel(type)} ·{' '}
                        {evaluatedAmount > 0
                          ? `${signPrefix}${formatIDR(evaluatedAmount)}`
                          : 'Belum terisi'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[var(--fh-text-muted)]">
                        {type === 'TRANSFER' ? 'Ke Akun' : 'Kategori'}
                      </span>
                      <span className="font-bold text-[var(--fh-text)] truncate block">
                        {type === 'TRANSFER'
                          ? (selectedToAccount?.name ?? 'Pilih tujuan')
                          : (selectedCategory?.name ?? 'Belum dipilih')}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[var(--fh-text-muted)]">Akun &amp; Tanggal</span>
                      <span className="font-semibold text-[var(--fh-text)] truncate block">
                        {selectedAccount?.name ?? '-'} · {dateDisplayLabel}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[var(--fh-text-muted)]">Catatan</span>
                      <span className="font-semibold text-[var(--fh-text)] truncate block">
                        {description.trim() || '-'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setAiConfirmed(true);
                        setSmartBanner(
                          `Hasil ${aiReviewPending.sourceLabel} dikonfirmasi. Tekan Simpan untuk mencatat.`
                        );
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Konfirmasi Hasil
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setAiReviewPending(null);
                        setAiConfirmed(false);
                        setSmartBanner(null);
                        setSmartNotice(null);
                      }}
                    >
                      Batalkan AI
                    </Button>
                  </div>
                </div>
              )}

              {aiReviewPending && aiConfirmed && (
                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#047857]/35 dark:border-[#34D399]/35 bg-[var(--fh-mint-soft)] px-3 py-2 text-xs font-semibold text-[var(--fh-mint)]">
                  <span className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Hasil {aiReviewPending.sourceLabel} telah dikonfirmasi. Siap disimpan.
                    </span>
                  </span>
                </div>
              )}

              {smartBanner && (!aiReviewPending || aiConfirmed) && (
                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#047857]/25 bg-[var(--fh-mint-soft)] px-3 py-2 text-xs text-[var(--fh-mint)]">
                  <span>{smartBanner}</span>
                  <button
                    type="button"
                    onClick={() => setSmartBanner(null)}
                    aria-label="Tutup pemberitahuan"
                    className="min-h-[48px] min-w-[48px] -my-2 -mr-2 flex items-center justify-center rounded-[12px] shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {smartNotice && (
                <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#B45309]/30 bg-[var(--fh-amber-soft)] px-3 py-2 text-xs text-[var(--fh-amber)]">
                  <span>{smartNotice}</span>
                  <button
                    type="button"
                    onClick={() => setSmartNotice(null)}
                    aria-label="Tutup peringatan"
                    className="min-h-[48px] min-w-[48px] -my-2 -mr-2 flex items-center justify-center rounded-[12px] shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Hero Nominal Besar */}
              <div
                className={`rounded-[20px] border px-4 py-4 transition-colors ${
                  activePanel === 'KEYPAD'
                    ? type === 'TRANSFER'
                      ? 'border-blue-500/40 bg-[var(--fh-accent-soft)]'
                      : isInflow
                        ? 'border-emerald-500/40 bg-[var(--fh-mint-soft)]'
                        : 'border-rose-500/35 bg-[var(--fh-coral-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  {heroColorStyle ? (
                    <div
                      style={heroColorStyle}
                      className="h-12 w-12 rounded-full flex items-center justify-center shrink-0"
                    >
                      <CategoryGlyphIcon categoryName={selectedCategory?.name} txType={type} />
                    </div>
                  ) : (
                    <CategoryIconBadge
                      categoryKey={selectedCategory?.name || type}
                      tone={type === 'TRANSFER' ? 'blue' : isInflow ? 'mint' : 'rose'}
                      size="lg"
                      icon={
                        <CategoryGlyphIcon categoryName={selectedCategory?.name} txType={type} />
                      }
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (activePanel !== 'KEYPAD') setActivePanel('KEYPAD');
                      }}
                      className="w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] rounded-[8px]"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className={`text-xs font-semibold ${
                            type === 'TRANSFER'
                              ? 'text-[var(--fh-accent)]'
                              : isInflow
                                ? 'text-[var(--fh-mint)]'
                                : 'text-[var(--fh-coral)]'
                          }`}
                        >
                          {signPrefix} {getTransactionTypeLabel(type)}
                        </span>
                        {selectedCategory && (
                          <span className="text-xs font-semibold text-[var(--fh-text-secondary)] truncate">
                            {selectedCategory.name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="font-display text-lg sm:text-xl font-bold text-[var(--fh-text-secondary)]">
                          {type === 'TRANSFER' ? '' : signPrefix}Rp
                        </span>
                        <span
                          className={`font-display text-3xl sm:text-[34px] font-bold tabular-nums-strict tracking-tight leading-none ${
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
                    </button>

                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <p className="text-xs text-[var(--fh-text-secondary)] truncate">
                        {hasMathOp ? `Hasil kalkulasi: ${formatIDR(evaluatedAmount)}` : promptText}
                      </p>
                      {hasMathOp && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEvaluateExpression();
                          }}
                          className="fh-press min-h-[48px] px-3 rounded-[12px] bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] text-xs tabular-nums-strict font-bold cursor-pointer"
                        >
                          = Hitung
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Catatan Singkat */}
              <div className="flex items-center gap-2.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3.5 min-h-[48px] focus-within:border-[var(--fh-accent)]">
                <PenLine
                  className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0"
                  aria-hidden="true"
                />
                <input
                  ref={noteInputRef}
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  aria-label="Catatan transaksi"
                  placeholder="Catatan transaksi (boleh kosong)"
                  className="w-full bg-transparent py-2 text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none"
                />
                {description && (
                  <button
                    type="button"
                    onClick={() => setDescription('')}
                    aria-label="Hapus catatan"
                    className="min-h-[48px] min-w-[48px] -mr-2 flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Chip Kategori (langsung tersedia di luar drawer) */}
              {type !== 'TRANSFER' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                      Kategori
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setActivePanel((p) => (p === 'CATEGORY' ? 'KEYPAD' : 'CATEGORY'))
                      }
                      className="fh-press min-h-[48px] px-2.5 rounded-[12px] text-xs font-semibold text-[var(--fh-teal)] hover:bg-[var(--fh-teal-soft)] cursor-pointer"
                    >
                      {activePanel === 'CATEGORY' ? 'Tutup Semua' : 'Semua Kategori'}
                    </button>
                  </div>
                  <div
                    role="group"
                    aria-label="Chip kategori transaksi"
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
                  >
                    {filteredCategories.slice(0, 10).map((cat: Category) => {
                      const isSelected = categoryId === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategoryId(isSelected ? '' : cat.id)}
                          aria-pressed={isSelected}
                          className={`fh-press min-h-[48px] pl-2 pr-3.5 rounded-[12px] border inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] border-transparent'
                              : 'bg-[var(--fh-surface-1)] text-[var(--fh-text)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                          }`}
                        >
                          {isSelected ? (
                            <span className="h-7 w-7 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </span>
                          ) : (
                            <CategoryIconBadge
                              categoryKey={cat.name}
                              size="sm"
                              className="!h-7 !w-7 [&_svg]:h-3.5 [&_svg]:w-3.5"
                              icon={<CategoryGlyphIcon categoryName={cat.name} txType={type} />}
                            />
                          )}
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingCategory(true);
                        setActivePanel('CATEGORY');
                      }}
                      className="fh-press min-h-[48px] px-3.5 rounded-[12px] border border-dashed border-teal-600/45 dark:border-teal-400/45 bg-[var(--fh-teal-soft)] text-xs font-semibold text-[var(--fh-teal)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Baru</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Akun & Tanggal + Opsi Tambahan */}
              <div
                className={`grid ${
                  type === 'TRANSFER' ? 'grid-cols-[1fr_1fr_1fr_auto]' : 'grid-cols-[1fr_1fr_auto]'
                } items-stretch gap-2`}
              >
                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === 'ACCOUNT' ? 'KEYPAD' : 'ACCOUNT'))}
                  className={`min-h-[48px] px-3 py-2 rounded-[12px] border text-left transition-colors cursor-pointer min-w-0 ${
                    activePanel === 'ACCOUNT'
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <span className="block text-xs font-medium text-[var(--fh-text-secondary)]">
                    {isInflow ? 'Masuk ke' : 'Akun'}
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-1 text-xs font-bold text-[var(--fh-text)]">
                    <span className="truncate">{selectedAccount?.name ?? 'Pilih akun'}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-[var(--fh-text-muted)]"
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {type === 'TRANSFER' && (
                  <button
                    type="button"
                    onClick={() =>
                      setActivePanel((p) => (p === 'TO_ACCOUNT' ? 'KEYPAD' : 'TO_ACCOUNT'))
                    }
                    className={`min-h-[48px] px-3 py-2 rounded-[12px] border text-left transition-colors cursor-pointer min-w-0 ${
                      activePanel === 'TO_ACCOUNT'
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                        : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <span className="block text-xs font-medium text-[var(--fh-text-secondary)]">
                      Ke Akun
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-1 text-xs font-bold text-[var(--fh-text)]">
                      <span className="truncate">{selectedToAccount?.name ?? 'Pilih tujuan'}</span>
                      <ChevronDown
                        className="h-4 w-4 shrink-0 text-[var(--fh-text-muted)]"
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === 'DATE' ? 'KEYPAD' : 'DATE'))}
                  className={`min-h-[48px] px-3 py-2 rounded-[12px] border text-left transition-colors cursor-pointer min-w-0 ${
                    activePanel === 'DATE'
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <span className="block text-xs font-medium text-[var(--fh-text-secondary)] truncate">
                    Tanggal · {getCurrentTimeLabel()}
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-1 text-xs font-bold text-[var(--fh-text)]">
                    <span className="truncate">{dateDisplayLabel}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-[var(--fh-text-muted)]"
                      aria-hidden="true"
                    />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === 'MORE' ? 'KEYPAD' : 'MORE'))}
                  aria-label="Opsi transaksi tambahan: jenis lanjutan, metode pembayaran, dan nomor referensi"
                  aria-expanded={activePanel === 'MORE'}
                  className={`min-h-[48px] min-w-[48px] px-2.5 rounded-[12px] border flex items-center justify-center transition-colors cursor-pointer ${
                    activePanel === 'MORE'
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {/* PANEL 1: CALCULATOR KEYPAD */}
              {activePanel === 'KEYPAD' && (
                <QuickTxCalculatorPanel
                  amountExpr={amountExpr}
                  evaluatedAmount={evaluatedAmount}
                  hasMathOp={hasMathOp}
                  showPickCategoryShortcut={!selectedCategory && type !== 'TRANSFER'}
                  onKeypadTap={handleKeypadTap}
                  onEvaluateExpression={handleEvaluateExpression}
                  onOpenCategoryPicker={() => setActivePanel('CATEGORY')}
                />
              )}

              {/* PANEL 2: FULL CATEGORY GRID & INLINE CREATOR */}
              {activePanel === 'CATEGORY' && (
                <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                      {creatingCategory ? 'Tambah Kategori Cepat' : 'Semua Kategori'}
                    </span>
                    {!creatingCategory && (
                      <div className="inline-flex items-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => setCategorySort('FREQUENT')}
                          className={`min-h-[48px] px-3 rounded-[12px] text-xs font-semibold transition-colors cursor-pointer ${
                            categorySort === 'FREQUENT'
                              ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
                              : 'text-[var(--fh-text-secondary)]'
                          }`}
                        >
                          Sering dipakai
                        </button>
                        <button
                          type="button"
                          onClick={() => setCategorySort('ALPHA')}
                          className={`min-h-[48px] px-3 rounded-[12px] text-xs font-semibold transition-colors cursor-pointer ${
                            categorySort === 'ALPHA'
                              ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
                              : 'text-[var(--fh-text-secondary)]'
                          }`}
                        >
                          A-Z
                        </button>
                      </div>
                    )}
                  </div>

                  {creatingCategory ? (
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="fh-new-cat-name"
                          className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                        >
                          Nama Kategori Baru
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={newCategoryIcon}
                            maxLength={8}
                            onChange={(e) => setNewCategoryIcon(e.target.value)}
                            aria-label="Ikon kategori baru"
                            className="min-h-[48px] w-14 text-center text-base rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] shrink-0"
                          />
                          <input
                            id="fh-new-cat-name"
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
                        <p className="text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                          Pilih Simbol Cepat
                        </p>
                        <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
                          {CATEGORY_ICON_PRESETS.slice(0, 16).map((preset) => (
                            <button
                              key={preset.emoji}
                              type="button"
                              onClick={() => setNewCategoryIcon(preset.emoji)}
                              aria-label={`Pilih simbol ${preset.label}`}
                              title={preset.label}
                              className={`min-h-[48px] rounded-[12px] border text-base flex items-center justify-center cursor-pointer transition-colors ${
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
                        <p className="text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                          Warna Kategori
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {(CATEGORY_COLOR_PRESETS.length > 0
                            ? CATEGORY_COLOR_PRESETS
                            : CATEGORY_SWATCHES
                          ).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setNewCategoryColor(hex)}
                              style={{ backgroundColor: hex }}
                              aria-label={`Pilih warna ${hex}`}
                              className={`min-h-[48px] min-w-[48px] rounded-[12px] flex items-center justify-center transition-transform cursor-pointer ${
                                newCategoryColor === hex
                                  ? 'ring-2 ring-offset-2 ring-[var(--fh-accent)]'
                                  : ''
                              }`}
                            >
                              {newCategoryColor === hex && (
                                <Check
                                  className="h-4 w-4 text-white"
                                  strokeWidth={2.5}
                                  aria-hidden="true"
                                />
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
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {filteredCategories.map((cat: Category) => {
                        const isSelected = categoryId === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setCategoryId(cat.id);
                              setActivePanel('KEYPAD');
                            }}
                            className={`fh-press min-h-[56px] rounded-[12px] border px-3 py-2 flex items-center gap-2.5 text-left cursor-pointer ${
                              isSelected
                                ? 'border-teal-500/45 bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                                : 'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text)] hover:border-[var(--fh-border-strong)]'
                            }`}
                          >
                            <CategoryIconBadge
                              categoryKey={cat.name}
                              size="sm"
                              className="[&_svg]:h-4 [&_svg]:w-4"
                              icon={<CategoryGlyphIcon categoryName={cat.name} txType={type} />}
                            />
                            <span className="text-xs font-semibold leading-tight line-clamp-2 break-words flex-1">
                              {cat.name}
                            </span>
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => setCreatingCategory(true)}
                        className="fh-press min-h-[56px] rounded-[12px] border border-dashed border-teal-600/45 dark:border-teal-400/45 bg-[var(--fh-teal-soft)]/60 px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[var(--fh-teal-soft)] cursor-pointer"
                      >
                        <span className="h-9 w-9 rounded-full bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center shrink-0">
                          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        </span>
                        <span className="text-xs font-semibold text-[var(--fh-teal)]">
                          Kategori Baru
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* PANEL 3: INLINE ACCOUNT / DESTINATION ACCOUNT PICKER */}
              {(activePanel === 'ACCOUNT' || activePanel === 'TO_ACCOUNT') && (
                <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-[var(--fh-text-secondary)]">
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
                            className={`min-h-[52px] rounded-[12px] border px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isPicked
                                ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                                : 'border-[var(--fh-border)] bg-[var(--fh-surface)] hover:border-[var(--fh-border-strong)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                                {acc.name}
                              </p>
                              <p className="text-xs tabular-nums-strict text-[var(--fh-text-secondary)]">
                                {formatIDR(acc.currentBalance)}
                              </p>
                            </div>
                            {isPicked && (
                              <Check
                                className="h-4 w-4 text-[var(--fh-accent)] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* PANEL 4: QUICK DATE PICKER */}
              {activePanel === 'DATE' && (
                <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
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
                        className={`min-h-[48px] px-3.5 rounded-[12px] text-xs font-semibold border transition-colors cursor-pointer ${
                          transactionDate === preset.iso
                            ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020] border-transparent'
                            : 'bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label
                      htmlFor="fh-tx-date-input"
                      className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                    >
                      Atau pilih tanggal spesifik
                    </label>
                    <div className="flex items-center gap-2">
                      <Calendar
                        className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                      <input
                        id="fh-tx-date-input"
                        type="date"
                        required
                        value={transactionDate}
                        onChange={(e) => setTransactionDate(e.target.value)}
                        className={FH_INPUT_CLASS}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* PANEL 5: MORE OPTIONS */}
              {activePanel === 'MORE' && (
                <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3.5">
                  <div>
                    <p className="text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5">
                      Jenis Transaksi Lengkap
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {ADVANCED_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleModeSwitch(opt.value)}
                          className={`min-h-[48px] px-2.5 rounded-[12px] text-xs font-semibold border transition-colors cursor-pointer ${
                            type === opt.value
                              ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020] border-transparent'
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
                      <label
                        htmlFor="fh-tx-payment-method"
                        className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                      >
                        Metode Pembayaran
                      </label>
                      <select
                        id="fh-tx-payment-method"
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
                      <label
                        htmlFor="fh-tx-ref-number"
                        className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                      >
                        Nomor Referensi
                      </label>
                      <input
                        id="fh-tx-ref-number"
                        type="text"
                        maxLength={64}
                        value={referenceNumber}
                        onChange={(e) => setReferenceNumber(e.target.value)}
                        placeholder="INV-2026-001"
                        className={FH_INPUT_CLASS}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* PANEL 6: INPUT TEKS / SUARA / STRUK */}
              {activePanel === 'SMART' && (
                <QuickTxSmartPanel
                  smartTab={smartTab}
                  onChangeSmartTab={(tab) => {
                    setSmartTab(tab);
                    setSmartError(null);
                  }}
                  smartError={smartError}
                  onClearSmartError={() => {
                    setSmartError(null);
                    setSmartErrorCanOpenSettings(false);
                  }}
                  smartErrorCanOpenSettings={smartErrorCanOpenSettings}
                  isNative={isNativeCapacitor()}
                  onOpenNativeSettings={() => void openNativeAppSettings()}
                  showInlineAiSetup={showInlineAiSetup}
                  onCloseInlineAiSetup={() => setShowInlineAiSetup(false)}
                  inlineAiServerUrl={inlineAiServerUrl}
                  onChangeInlineAiServerUrl={(val) => {
                    setInlineAiServerUrl(val);
                    setInlineAiServerError(null);
                  }}
                  inlineAiServerError={inlineAiServerError}
                  onSaveInlineAiServerUrl={() => {
                    const saved = saveCustomApiBaseUrl(inlineAiServerUrl);
                    if (!saved.ok || !saved.normalized) {
                      setInlineAiServerError(
                        saved.error || 'Masukkan URL HTTPS backend Finance Hub yang valid.'
                      );
                      return;
                    }
                    setInlineAiServerUrl(saved.normalized);
                    setInlineAiServerError(null);
                    setShowInlineAiSetup(false);
                    setSmartError(null);
                    showToast(
                      'URL Server AI tersimpan. Silakan ulangi Suara atau Struk.',
                      'success'
                    );
                  }}
                  nlInput={nlInput}
                  onChangeNlInput={setNlInput}
                  parsingAI={parsingAI}
                  onParseNaturalLanguage={() => void handleParseNaturalLanguage()}
                  voiceFileInputRef={voiceFileInputRef}
                  onVoiceFileSelected={(e) => void handleVoiceFileSelected(e)}
                  processingVoice={processingVoice}
                  isRecordingVoice={isRecordingVoice}
                  recordingSeconds={recordingSeconds}
                  onStopVoiceRecording={stopVoiceRecording}
                  isLiveDictating={isLiveDictating}
                  onStopLiveDictation={() => {
                    speechRecRef.current?.stop();
                    if (isNativeCapacitor()) {
                      void stopNativeSpeechRecognition();
                    }
                  }}
                  onStartVoiceRecording={() => void startVoiceRecording()}
                  hasSpeechRecognition={hasSpeechRecognition}
                  onStartBrowserSpeechDictation={() => void startBrowserSpeechDictation()}
                  voiceTranscript={voiceTranscript}
                  receiptCameraRef={receiptCameraRef}
                  receiptGalleryRef={receiptGalleryRef}
                  onReceiptFileSelected={(e) => void handleReceiptFileSelected(e)}
                  scanningReceipt={scanningReceipt}
                  onNativeReceiptPick={(source) => void handleNativeReceiptPick(source)}
                  receiptPreview={receiptPreview}
                  receiptStatus={receiptStatus}
                />
              )}
            </div>

            {/* Sticky Bottom Footer — Tombol Simpan Selalu Terlihat */}
            <div className="px-4 sm:px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:pb-4 border-t border-[var(--fh-border)] bg-[var(--fh-surface)] space-y-2.5 shrink-0">
              {showOverspendGuard && dailyOverspendWarning && (
                <div className="rounded-[16px] border border-[#B45309]/40 dark:border-[#FBBF24]/45 bg-[var(--fh-amber-soft)] p-3 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs">
                    <AlertTriangle
                      className="h-4 w-4 text-[var(--fh-amber)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--fh-text)]">
                        Melebihi Jatah Harian (+{formatIDR(dailyOverspendWarning.overBy)})
                      </p>
                      <p className="text-xs text-[var(--fh-text-secondary)]">
                        Total belanja hari ini akan menjadi{' '}
                        {formatIDR(dailyOverspendWarning.projectedSpent)} dari batas{' '}
                        {formatIDR(dailyOverspendWarning.effectiveDailyLimit)}.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setShowOverspendGuard(false);
                        setActivePanel('KEYPAD');
                      }}
                    >
                      Ubah Nominal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setOverspendConfirmed(true);
                        setShowOverspendGuard(false);
                        showToast(
                          'Konfirmasi melebihi jatah harian disetujui. Tekan Simpan untuk menyimpan.',
                          'info'
                        );
                      }}
                    >
                      Tetap Lanjutkan
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={
                    aiReviewPending && !aiConfirmed
                      ? 'text-[var(--fh-amber)] font-semibold truncate'
                      : evaluatedAmount > 0
                        ? 'text-[var(--fh-mint)] font-medium truncate'
                        : 'text-[var(--fh-text-secondary)] truncate'
                  }
                >
                  {helperStatusText}
                </span>
                {activePanel !== 'KEYPAD' && (
                  <button
                    type="button"
                    onClick={() => setActivePanel('KEYPAD')}
                    className="min-h-[48px] px-2.5 rounded-[12px] text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Kalkulator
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
                      variant="teal"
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
                      disabled={
                        submitting ||
                        evaluatedAmount <= 0 ||
                        Boolean(aiReviewPending && !aiConfirmed)
                      }
                      onClick={() => void submitTransaction(true)}
                      className="px-4"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Lagi</span>
                    </Button>
                    <Button
                      type="submit"
                      variant="teal"
                      className="flex-1"
                      disabled={
                        submitting ||
                        evaluatedAmount <= 0 ||
                        Boolean(aiReviewPending && !aiConfirmed)
                      }
                    >
                      {submitting ? 'Menyimpan...' : 'Simpan'}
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
