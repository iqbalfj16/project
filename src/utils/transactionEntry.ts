import type { Category, FinancialAccount, Transaction, TransactionType } from '../types/finance';
import { getTodayISO, roundIDR, shiftISODate } from './formatters';

export type KeypadOperator = '+' | '-' | '×' | '÷';
export type KeypadToken =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '000'
  | KeypadOperator
  | 'BACKSPACE'
  | 'CLEAR';

const OPERATORS = new Set<string>(['+', '-', '×', '÷']);

function isOperatorChar(ch: string | undefined): boolean {
  return Boolean(ch && OPERATORS.has(ch));
}

/**
 * Appends a calculator keypad token cleanly to the current expression string.
 */
export function appendKeypadToken(currentExpr: string, token: KeypadToken): string {
  const expr = currentExpr.trim();

  if (token === 'CLEAR') {
    return '';
  }

  if (token === 'BACKSPACE') {
    if (!expr) return '';
    return expr.slice(0, -1);
  }

  if (isOperatorChar(token)) {
    if (!expr) return '';
    const lastChar = expr[expr.length - 1];
    if (isOperatorChar(lastChar)) {
      return expr.slice(0, -1) + token;
    }
    return expr + token;
  }

  // Determine the trailing numeric segment after the last operator
  let lastOpIndex = -1;
  for (let i = expr.length - 1; i >= 0; i -= 1) {
    if (isOperatorChar(expr[i])) {
      lastOpIndex = i;
      break;
    }
  }
  const prefix = lastOpIndex >= 0 ? expr.slice(0, lastOpIndex + 1) : '';
  const currentNum = lastOpIndex >= 0 ? expr.slice(lastOpIndex + 1) : expr;

  if (currentNum.length >= 13) {
    return expr;
  }

  if (token === '000') {
    if (!currentNum || currentNum === '0') {
      return prefix + '0';
    }
    const combined = (currentNum + '000').slice(0, 14);
    return prefix + combined;
  }

  // Single digit '0'..'9'
  if (currentNum === '0') {
    return prefix + token;
  }
  if (!currentNum && token === '0') {
    return prefix + '0';
  }
  return prefix + currentNum + token;
}

/**
 * Checks whether the expression contains at least one arithmetic operator.
 */
export function hasArithmeticOperator(expr: string): boolean {
  for (let i = 1; i < expr.length; i += 1) {
    if (OPERATORS.has(expr[i])) return true;
  }
  return false;
}

/**
 * Safely evaluates an IDR calculator expression (+, -, ×, ÷) with standard operator precedence.
 * Never uses eval() or Function().
 */
export function evaluateKeypadExpression(rawExpr: string): number {
  const cleaned = rawExpr.replace(/\s+/g, '').replace(/\*+/g, '×').replace(/\/+/g, '÷');
  if (!cleaned) return 0;

  // Strip trailing operator if user hasn't typed the second operand yet
  const expr = isOperatorChar(cleaned[cleaned.length - 1]) ? cleaned.slice(0, -1) : cleaned;
  if (!expr) return 0;

  const numbers: number[] = [];
  const ops: string[] = [];

  let i = 0;
  while (i < expr.length) {
    let numStr = '';
    while (i < expr.length && !isOperatorChar(expr[i])) {
      if ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.') {
        numStr += expr[i];
      }
      i += 1;
    }
    const parsedNum = Number(numStr);
    if (!Number.isFinite(parsedNum)) return 0;
    numbers.push(parsedNum);

    if (i < expr.length && isOperatorChar(expr[i])) {
      ops.push(expr[i]);
      i += 1;
    }
  }

  if (numbers.length === 0) return 0;

  // First pass: × and ÷
  const reducedNums: number[] = [numbers[0]];
  const reducedOps: string[] = [];

  for (let idx = 0; idx < ops.length; idx += 1) {
    const op = ops[idx];
    const nextVal = numbers[idx + 1] ?? 0;
    if (op === '×') {
      reducedNums[reducedNums.length - 1] = reducedNums[reducedNums.length - 1] * nextVal;
    } else if (op === '÷') {
      if (nextVal === 0) {
        reducedNums[reducedNums.length - 1] = 0;
      } else {
        reducedNums[reducedNums.length - 1] = reducedNums[reducedNums.length - 1] / nextVal;
      }
    } else {
      reducedOps.push(op);
      reducedNums.push(nextVal);
    }
  }

  // Second pass: + and -
  let total = reducedNums[0];
  for (let idx = 0; idx < reducedOps.length; idx += 1) {
    const op = reducedOps[idx];
    const nextVal = reducedNums[idx + 1] ?? 0;
    if (op === '+') total += nextVal;
    else if (op === '-') total -= nextVal;
  }

  if (!Number.isFinite(total) || total <= 0) return 0;
  return roundIDR(total);
}

/**
 * Formats expression numbers with id-ID thousand separators for crisp display.
 */
export function formatKeypadExpressionDisplay(expr: string): string {
  if (!expr) return '0';
  return expr
    .replace(/\d+/g, (digits) => {
      const n = Number(digits);
      return Number.isFinite(n) ? new Intl.NumberFormat('id-ID').format(n) : digits;
    })
    .replace(/([+\-×÷])/g, ' $1 ');
}

export interface ParsedTransactionDraft {
  type: TransactionType;
  amount: number;
  description: string;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  paymentMethod?: string;
  transactionDate: string;
}

/**
 * Parses Indonesian natural-language transaction notes locally (offline & instant fallback).
 */
export function parseTransactionTextLocal(
  rawText: string,
  accounts: FinancialAccount[],
  categories: Category[],
  todayISO: string = getTodayISO()
): ParsedTransactionDraft {
  const raw = rawText.trim();
  const lower = raw.toLowerCase();

  let type: TransactionType = 'EXPENSE';
  if (
    lower.includes('transfer') ||
    lower.includes('pindah saldo') ||
    lower.includes('pindah ke') ||
    lower.includes('top up') ||
    lower.includes('topup')
  ) {
    type = 'TRANSFER';
  } else if (
    lower.includes('refund') ||
    lower.includes('pengembalian dana') ||
    lower.includes('retur') ||
    lower.includes('cashback')
  ) {
    type = 'REFUND';
  } else if (lower.includes('bayar utang') || lower.includes('cicilan utang')) {
    type = 'DEBT_PAYMENT';
  } else if (lower.includes('terima piutang') || lower.includes('bayar piutang')) {
    type = 'RECEIVABLE_PAYMENT';
  } else if (
    lower.includes('pemasukan') ||
    lower.includes('gaji') ||
    lower.includes('terima uang') ||
    lower.includes('dapat bonus') ||
    lower.includes('penjualan') ||
    lower.includes('pendapatan') ||
    lower.includes('masuk ')
  ) {
    type = 'INCOME';
  }

  // Extract amounts: sum multiple tagged amounts like "kopi 25rb dan parkir 5rb"
  let totalAmount = 0;
  const unitRegex = /(\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu|k)\b/gi;
  let match: RegExpExecArray | null;
  let matchedUnits = 0;

  while ((match = unitRegex.exec(lower)) !== null) {
    const base = parseFloat(match[1].replace(',', '.'));
    if (!Number.isFinite(base)) continue;
    const unit = match[2];
    const mult = unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000;
    totalAmount += Math.round(base * mult);
    matchedUnits += 1;
  }

  if (matchedUnits === 0) {
    // Match formatted IDR numbers (e.g. Rp 75.000, 1.250.000, 75000)
    const plainMatches = raw.match(/(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{4,7})/gi);
    if (plainMatches && plainMatches.length > 0) {
      for (const token of plainMatches) {
        const digits = token.replace(/[^\d]/g, '');
        const val = Number(digits);
        if (Number.isFinite(val) && val >= 500 && !(val >= 2020 && val <= 2035)) {
          totalAmount += val;
        }
      }
    }
  }

  // Date detection
  let transactionDate = todayISO;
  if (lower.includes('kemarin lusa')) {
    transactionDate = shiftISODate(todayISO, -2);
  } else if (lower.includes('kemarin')) {
    transactionDate = shiftISODate(todayISO, -1);
  }

  // Account matching
  const activeAccounts = accounts.filter((a) => a.status === 'ACTIVE');
  let accountId: string | undefined;
  let toAccountId: string | undefined;

  if (type === 'TRANSFER') {
    const keMatch = lower.match(/\b(?:ke|menuju)\s+([a-z0-9\s-]{2,25})/);
    const dariMatch = lower.match(/\b(?:dari)\s+([a-z0-9\s-]{2,25})/);

    if (dariMatch) {
      const found = activeAccounts.find(
        (acc) =>
          dariMatch[1].includes(acc.name.toLowerCase()) ||
          (acc.institution && dariMatch[1].includes(acc.institution.toLowerCase()))
      );
      if (found) accountId = found.id;
    }
    if (keMatch) {
      const found = activeAccounts.find(
        (acc) =>
          acc.id !== accountId &&
          (keMatch[1].includes(acc.name.toLowerCase()) ||
            (acc.institution && keMatch[1].includes(acc.institution.toLowerCase())))
      );
      if (found) toAccountId = found.id;
    }
  }

  if (!accountId) {
    const matchedAcc = activeAccounts.find(
      (acc) =>
        lower.includes(acc.name.toLowerCase()) ||
        (acc.institution && lower.includes(acc.institution.toLowerCase()))
    );
    if (matchedAcc) accountId = matchedAcc.id;
  }

  // Payment method detection
  let paymentMethod: string | undefined;
  if (lower.includes('qris')) paymentMethod = 'QRIS';
  else if (lower.includes('tunai') || lower.includes('cash')) paymentMethod = 'Tunai';
  else if (lower.includes('debit')) paymentMethod = 'Kartu Debit';
  else if (
    lower.includes('gopay') ||
    lower.includes('ovo') ||
    lower.includes('dana') ||
    lower.includes('shopeepay')
  ) {
    paymentMethod = 'E-Wallet';
  }

  // Category matching (prioritize compatible type)
  const expectedCategoryType =
    type === 'INCOME' || type === 'RECEIVABLE_PAYMENT' ? 'INCOME' : 'EXPENSE';
  const candidateCats = categories.filter((c) => c.isActive && c.type === expectedCategoryType);

  let matchedCat = candidateCats.find((cat) => lower.includes(cat.name.toLowerCase()));
  if (!matchedCat) {
    matchedCat = candidateCats.find((cat) =>
      cat.name
        .toLowerCase()
        .split(/[\s/&,+]+/)
        .some((kw) => kw.length >= 3 && lower.includes(kw))
    );
  }
  if (!matchedCat && expectedCategoryType === 'EXPENSE') {
    const keywordMap: Array<[string[], string[]]> = [
      [
        ['makan', 'kopi', 'sarapan', 'dinner', 'lunch', 'nasi', 'bakso', 'mie', 'jajan'],
        ['makan', 'konsumsi', 'kuliner'],
      ],
      [
        ['gojek', 'grab', 'bensin', 'pertamax', 'parkir', 'tol', 'ojol', 'kereta', 'mrt', 'tj'],
        ['transport', 'transportasi'],
      ],
      [
        ['listrik', 'pln', 'pdam', 'wifi', 'internet', 'pulsa', 'paket data', 'tagihan'],
        ['tagihan', 'utilitas'],
      ],
      [
        ['indomaret', 'alfamart', 'supermarket', 'belanja', 'shopee', 'tokopedia', 'lazada'],
        ['belanja'],
      ],
      [['obat', 'dokter', 'apotek', 'klinik', 'rs', 'vitamin'], ['kesehatan']],
      [['nonton', 'bioskop', 'netflix', 'spotify', 'game', 'hiburan'], ['hiburan']],
    ];
    for (const [triggers, catHints] of keywordMap) {
      if (triggers.some((t) => lower.includes(t))) {
        matchedCat = candidateCats.find((c) =>
          catHints.some((hint) => c.name.toLowerCase().includes(hint))
        );
        if (matchedCat) break;
      }
    }
  }

  return {
    type,
    amount: totalAmount,
    description: raw.slice(0, 240),
    accountId,
    toAccountId,
    categoryId: type === 'TRANSFER' ? undefined : matchedCat?.id,
    paymentMethod,
    transactionDate,
  };
}

/**
 * Sorts categories for the inline picker either by recent transaction frequency or A-Z.
 */
export function sortCategoriesForPicker(
  categories: Category[],
  transactions: Transaction[],
  sortBy: 'FREQUENT' | 'ALPHA'
): Category[] {
  if (sortBy === 'ALPHA') {
    return [...categories].sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
  }

  const freqMap = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.categoryId) {
      freqMap.set(tx.categoryId, (freqMap.get(tx.categoryId) ?? 0) + 1);
    }
  }

  return [...categories].sort((a, b) => {
    const diff = (freqMap.get(b.id) ?? 0) - (freqMap.get(a.id) ?? 0);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'id-ID');
  });
}

export function formatRecordingTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (!base64) {
        reject(new Error('Gagal membaca file audio/gambar.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Gagal mengonversi file.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Resizes and compresses a receipt photo on canvas to stay lightweight while keeping text crisp.
 * Falls back to raw FileReader data URL when browser canvas cannot decode formats like HEIC/AVIF.
 */
export async function compressImageForReceipt(
  file: File,
  maxDimension = 1400,
  quality = 0.84
): Promise<{ base64: string; mimeType: string; previewDataUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('File tidak dapat didekode oleh pratinjau browser.'));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] ?? '';
    if (!base64) {
      throw new Error('Gagal mengonversi gambar struk.');
    }
    return {
      base64,
      mimeType: 'image/jpeg',
      previewDataUrl: dataUrl,
    };
  } catch (canvasErr) {
    const fallbackMime = file.type && file.type.startsWith('image/') ? file.type : '';
    const looksLikeImage =
      Boolean(fallbackMime) || /\.(heic|heif|jpg|jpeg|png|webp|avif)$/i.test(file.name);
    if (looksLikeImage && file.size > 0 && file.size <= 8 * 1024 * 1024) {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string' && reader.result.includes(',')) {
            resolve(reader.result);
          } else {
            reject(new Error('Gagal membaca file gambar struk.'));
          }
        };
        reader.onerror = () => reject(new Error('Gagal membaca file gambar struk.'));
        reader.readAsDataURL(file);
      });
      const base64 = rawDataUrl.split(',')[1] ?? '';
      return {
        base64,
        mimeType: fallbackMime || 'image/jpeg',
        previewDataUrl: rawDataUrl,
      };
    }
    throw canvasErr instanceof Error ? canvasErr : new Error('File bukan gambar yang valid.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
