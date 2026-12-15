import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Type, type GoogleGenAI } from '@google/genai';
import {
  isAdminAuthReady,
  verifyActiveWorkspaceMembership,
  verifyFirebaseBearerToken,
  type VerifiedCaller,
} from './server/firebaseAdmin.ts';
import {
  formatGeminiErrorMessage,
  getGeminiClient,
  getGeminiRuntimeConfig,
  withGeminiTimeoutAndRetry,
} from './server/geminiConfig.ts';
import {
  consumeRateLimit,
  getActiveRateLimiterMode,
  type RateLimitBucket,
} from './server/rateLimiter.ts';
import { attachCorrelationId, logSecurityEvent } from './server/securityLogger.ts';
import {
  sanitizeTodayISO,
  validateInsightPayload,
  validateParseTextPayload,
  validateReceiptPayload,
  validateVoicePayload,
  validateWorkspaceId,
} from './server/validators.ts';
import type { RecurringTransaction } from './src/types/finance.ts';
import { buildRecurringExecutionPlan } from './src/utils/recurringUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface AuthenticatedRequest extends Request {
  authCaller?: VerifiedCaller;
}

const parsedTransactionSchema = {
  type: Type.OBJECT,
  properties: {
    type: {
      type: Type.STRING,
      description:
        'Salah satu dari: EXPENSE, INCOME, TRANSFER, REFUND, DEBT_PAYMENT, RECEIVABLE_PAYMENT',
    },
    amount: {
      type: Type.NUMBER,
      description: 'Total nominal transaksi dalam angka bulat IDR (> 0)',
    },
    description: {
      type: Type.STRING,
      description: 'Deskripsi singkat transaksi atau nama toko/merchant maksimal 180 karakter',
    },
    accountName: {
      type: Type.STRING,
      description: 'Nama akun sumber yang paling cocok dari daftar akun, atau string kosong',
    },
    toAccountName: {
      type: Type.STRING,
      description:
        'Jika TRANSFER, nama akun tujuan yang paling cocok dari daftar akun, atau string kosong',
    },
    categoryName: {
      type: Type.STRING,
      description: 'Nama kategori yang paling cocok dari daftar kategori, atau string kosong',
    },
    paymentMethod: {
      type: Type.STRING,
      description:
        'Salah satu dari: Transfer Bank, Transfer Internal, QRIS, Kartu Debit, Tunai, E-Wallet, atau string kosong',
    },
    transactionDate: {
      type: Type.STRING,
      description: 'Tanggal transaksi format YYYY-MM-DD',
    },
  },
  required: ['type', 'amount', 'description', 'transactionDate'],
};

async function extractTransactionFromText(
  ai: GoogleGenAI,
  params: {
    text: string;
    accountNames: string[];
    categoryNames: string[];
    todayISO: string;
  }
) {
  const { model } = getGeminiRuntimeConfig();
  const prompt = [
    `Tanggal hari ini (ISO): ${params.todayISO}`,
    `Daftar akun tersedia: ${params.accountNames.length > 0 ? params.accountNames.join(', ') : '-'}`,
    `Daftar kategori tersedia: ${params.categoryNames.length > 0 ? params.categoryNames.join(', ') : '-'}`,
    `Kalimat pengguna: "${params.text}"`,
  ].join('\n');

  const response = await withGeminiTimeoutAndRetry(() =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'Ekstrak detail transaksi keuangan Indonesia dari kalimat pengguna. Kembalikan JSON terstruktur. Jika ada beberapa item pengeluaran dalam satu kalimat, jumlahkan totalnya ke field amount dan gabungkan ringkasannya di description. Jika nominal memakai kata "rb/ribu/k" kalikan 1000, "jt/juta" kalikan 1000000. Jika tidak disebut tanggal, gunakan tanggal hari ini.',
        responseMimeType: 'application/json',
        responseSchema: parsedTransactionSchema,
      },
    })
  );

  return JSON.parse((response.text ?? '{}').trim());
}

async function requireAiAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authResult = await verifyFirebaseBearerToken(req.headers.authorization);
  if (authResult.ok === false) {
    logSecurityEvent({
      eventType: authResult.status === 403 ? 'AUTHZ_DENIED' : 'AUTH_REJECTED',
      endpoint: req.path,
      status: authResult.status,
      correlationId: req.correlationId,
      reason: authResult.reason,
    });
    res.status(authResult.status).json({ error: authResult.error });
    return;
  }
  req.authCaller = authResult.caller;
  next();
}

async function guardWorkspaceAndRateLimit(params: {
  req: AuthenticatedRequest;
  res: Response;
  workspaceId: string;
  bucket: RateLimitBucket;
}): Promise<VerifiedCaller | null> {
  const { req, res, workspaceId, bucket } = params;
  const caller = req.authCaller;
  if (!caller) {
    res.status(401).json({ error: 'Sesi autentikasi tidak valid.' });
    return null;
  }

  const membership = await verifyActiveWorkspaceMembership({
    workspaceId,
    uid: caller.uid,
    idToken: caller.rawToken,
  });

  if (!membership.allowed) {
    logSecurityEvent({
      eventType: 'AUTHZ_DENIED',
      endpoint: req.path,
      status: 403,
      correlationId: req.correlationId,
      uid: caller.uid,
      reason: membership.reason || 'workspace_membership_denied',
    });
    res.status(403).json({
      error: 'Anda tidak memiliki akses aktif ke ruang kerja yang dipilih.',
    });
    return null;
  }

  const rate = await consumeRateLimit(caller.uid, bucket);
  res.setHeader('X-RateLimit-Limit', String(rate.limit));
  res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
  res.setHeader('X-RateLimit-Reset', String(rate.resetEpochSec));

  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    logSecurityEvent({
      eventType: 'RATE_LIMIT_EXCEEDED',
      endpoint: req.path,
      status: 429,
      correlationId: req.correlationId,
      uid: caller.uid,
      meta: {
        bucket,
        retryAfterSec: rate.retryAfterSec,
      },
    });
    res.status(429).json({
      error: `Batas permintaan AI sementara tercapai. Silakan coba lagi dalam ${rate.retryAfterSec} detik.`,
      retryAfterSec: rate.retryAfterSec,
    });
    return null;
  }

  return caller;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Validate Gemini runtime config at startup without leaking secrets
  const startupGeminiCfg = getGeminiRuntimeConfig();
  if (!startupGeminiCfg.apiKeyConfigured) {
    logSecurityEvent({
      eventType: 'CONFIG_WARNING',
      endpoint: 'startup',
      status: 200,
      reason: 'gemini_api_key_not_configured',
    });
  }

  // Baseline security headers (keep iframe-compatible for AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=()');
    next();
  });

  app.use(attachCorrelationId);

  const defaultAllowedOrigins = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'https://localhost:3000',
  ]);
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    const cleanAppUrl = process.env.APP_URL.replace(/\/+$/, '');
    defaultAllowedOrigins.add(cleanAppUrl);
    defaultAllowedOrigins.add(cleanAppUrl.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-'));
  }
  if (process.env.ALLOWED_CORS_ORIGINS) {
    for (const origin of process.env.ALLOWED_CORS_ORIGINS.split(',')) {
      const clean = origin.trim().replace(/\/+$/, '');
      if (clean) defaultAllowedOrigins.add(clean);
    }
  }

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && defaultAllowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Correlation-Id');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (req, res) => {
    const geminiCfg = getGeminiRuntimeConfig();
    const authVerifierReady = isAdminAuthReady();
    const rateLimiterMode = getActiveRateLimiterMode();
    logSecurityEvent({
      eventType: 'HEALTH_CHECK',
      endpoint: req.path,
      status: 200,
      correlationId: req.correlationId,
    });
    res.json({
      ok: true,
      status: 'ok',
      service: 'finance-hub-api',
      timestamp: new Date().toISOString(),
      aiConfigured: geminiCfg.apiKeyConfigured,
      dependencies: {
        geminiConfigured: geminiCfg.apiKeyConfigured,
        authVerifierReady,
        rateLimiterMode,
      },
    });
  });

  // Server-side recurring transaction schedule evaluation (authenticated + workspace member check)
  app.post(
    '/api/recurring/evaluate',
    express.json({ limit: '128kb' }),
    requireAiAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const workspaceId = validateWorkspaceId(body.workspaceId);
      if (!workspaceId || !Array.isArray(body.schedules) || body.schedules.length > 50) {
        logSecurityEvent({
          eventType: 'VALIDATION_FAILED',
          endpoint: req.path,
          status: 400,
          correlationId: req.correlationId,
          uid: req.authCaller?.uid,
          reason: 'invalid_recurring_evaluate_payload',
        });
        res.status(400).json({ error: 'Payload evaluasi jadwal berulang tidak valid.' });
        return;
      }

      const caller = await guardWorkspaceAndRateLimit({
        req,
        res,
        workspaceId,
        bucket: 'general',
      });
      if (!caller) return;

      const todayISO = sanitizeTodayISO(body.todayISO);
      const duePlans = [];
      for (const raw of body.schedules) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as RecurringTransaction;
        if (
          typeof item.id !== 'string' ||
          item.workspaceId !== workspaceId ||
          item.status !== 'ACTIVE' ||
          typeof item.nextRunDate !== 'string' ||
          item.nextRunDate > todayISO
        ) {
          continue;
        }
        const planResult = buildRecurringExecutionPlan(item, todayISO);
        if (planResult.ok) {
          duePlans.push({
            recurringId: item.id,
            ...planResult.plan,
          });
        }
      }

      logSecurityEvent({
        eventType: 'AI_REQUEST_OK',
        endpoint: req.path,
        status: 200,
        correlationId: req.correlationId,
        uid: caller.uid,
        meta: { dueCount: duePlans.length },
      });
      res.json({ todayISO, duePlans });
    }
  );

  // Protected AI endpoints with endpoint-specific body size caps
  app.post(
    '/api/ai/insight',
    express.json({ limit: '128kb' }),
    requireAiAuth,
    async (req: AuthenticatedRequest, res) => {
      const validation = validateInsightPayload(req.body);
      if (validation.ok === false) {
        logSecurityEvent({
          eventType: 'VALIDATION_FAILED',
          endpoint: req.path,
          status: 400,
          correlationId: req.correlationId,
          uid: req.authCaller?.uid,
          reason: 'invalid_insight_payload',
        });
        res.status(400).json({ error: validation.error });
        return;
      }

      const caller = await guardWorkspaceAndRateLimit({
        req,
        res,
        workspaceId: validation.data.workspaceId,
        bucket: 'general',
      });
      if (!caller) return;

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Layanan AI belum dikonfigurasi pada server.',
        });
        return;
      }

      const { model } = getGeminiRuntimeConfig();
      try {
        const prompt = [
          'Berikut ringkasan data keuangan ruang kerja pengguna saat ini (mata uang IDR):',
          JSON.stringify(validation.data.summary),
          '',
          `Pertanyaan pengguna: ${validation.data.question}`,
        ].join('\n');

        const response = await withGeminiTimeoutAndRetry(() =>
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              systemInstruction:
                'Anda adalah FINANCE AI, asisten analis keuangan profesional untuk platform FINANCE HUB di Indonesia. Jawab dalam bahasa Indonesia yang ringkas, jelas, akurat berdasarkan angka yang diberikan, tanpa mengarang angka di luar data. Gunakan format Rupiah (Rp) saat menyebut nominal. Jangan pernah mengeksekusi transaksi otomatis; hanya berikan analisis dan saran.',
            },
          })
        );

        logSecurityEvent({
          eventType: 'AI_REQUEST_OK',
          endpoint: req.path,
          status: 200,
          correlationId: req.correlationId,
          uid: caller.uid,
          meta: { model },
        });
        res.json({
          answer: response.text ?? 'Tidak ada respons dari asisten AI.',
        });
      } catch (error) {
        logSecurityEvent({
          eventType: 'AI_REQUEST_ERROR',
          endpoint: req.path,
          status: 502,
          correlationId: req.correlationId,
          uid: caller.uid,
          reason: 'gemini_insight_failed',
        });
        res.status(502).json({
          error: formatGeminiErrorMessage(error, 'Gagal menghubungi layanan Gemini AI.'),
        });
      }
    }
  );

  app.post(
    '/api/ai/parse-transaction',
    express.json({ limit: '64kb' }),
    requireAiAuth,
    async (req: AuthenticatedRequest, res) => {
      const validation = validateParseTextPayload(req.body);
      if (validation.ok === false) {
        logSecurityEvent({
          eventType: 'VALIDATION_FAILED',
          endpoint: req.path,
          status: 400,
          correlationId: req.correlationId,
          uid: req.authCaller?.uid,
          reason: 'invalid_parse_text_payload',
        });
        res.status(400).json({ error: validation.error });
        return;
      }

      const caller = await guardWorkspaceAndRateLimit({
        req,
        res,
        workspaceId: validation.data.workspaceId,
        bucket: 'general',
      });
      if (!caller) return;

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Layanan AI belum dikonfigurasi pada server.',
        });
        return;
      }

      try {
        const parsed = await extractTransactionFromText(ai, validation.data);
        logSecurityEvent({
          eventType: 'AI_REQUEST_OK',
          endpoint: req.path,
          status: 200,
          correlationId: req.correlationId,
          uid: caller.uid,
          meta: { model: getGeminiRuntimeConfig().model },
        });
        res.json({ parsed });
      } catch (error) {
        logSecurityEvent({
          eventType: 'AI_REQUEST_ERROR',
          endpoint: req.path,
          status: 502,
          correlationId: req.correlationId,
          uid: caller.uid,
          reason: 'gemini_parse_failed',
        });
        res.status(502).json({
          error: formatGeminiErrorMessage(error, 'Gagal mengenali kalimat transaksi.'),
        });
      }
    }
  );

  app.post(
    '/api/ai/voice-transaction',
    express.json({ limit: '11mb' }),
    requireAiAuth,
    async (req: AuthenticatedRequest, res) => {
      const validation = validateVoicePayload(req.body);
      if (validation.ok === false) {
        logSecurityEvent({
          eventType: 'VALIDATION_FAILED',
          endpoint: req.path,
          status: 400,
          correlationId: req.correlationId,
          uid: req.authCaller?.uid,
          reason: 'invalid_voice_payload',
        });
        res.status(400).json({ error: validation.error });
        return;
      }

      const caller = await guardWorkspaceAndRateLimit({
        req,
        res,
        workspaceId: validation.data.workspaceId,
        bucket: 'expensive',
      });
      if (!caller) return;

      const ai = getGeminiClient();
      const aiBeta = getGeminiClient('v1beta');
      if (!ai || !aiBeta) {
        res.status(503).json({
          error: 'Layanan AI belum dikonfigurasi pada server.',
        });
        return;
      }

      const { model, transcribeModel } = getGeminiRuntimeConfig();

      try {
        const audioPart = {
          inlineData: {
            mimeType: validation.data.mimeType,
            data: validation.data.audioBase64Clean,
          },
        };

        let transcript = '';

        try {
          const transcribeResponse = await withGeminiTimeoutAndRetry(() =>
            aiBeta.models.generateContent({
              model: transcribeModel,
              contents: {
                parts: [
                  audioPart,
                  {
                    text: 'Transkripsikan rekaman suara catatan transaksi keuangan berbahasa Indonesia ini secara persis dan jelas. Jika audio hening tanpa kata yang jelas, kembalikan string kosong.',
                  },
                ],
              },
            })
          );
          transcript = (transcribeResponse.text ?? '').trim();
        } catch {
          transcript = '';
        }

        if (!transcript) {
          const fallbackResponse = await withGeminiTimeoutAndRetry(() =>
            aiBeta.models.generateContent({
              model,
              contents: {
                parts: [
                  audioPart,
                  {
                    text: 'Dengarkan rekaman audio ini dan transkripsikan kalimat bahasa Indonesia tentang transaksi keuangannya saja secara persis. Jika audio benar-benar hening atau tidak ada ucapan yang bisa dipahami, balas tepat: TIDAK_TERDETEKSI',
                  },
                ],
              },
            })
          );
          const candidate = (fallbackResponse.text ?? '').trim();
          if (candidate && !candidate.toUpperCase().includes('TIDAK_TERDETEKSI')) {
            transcript = candidate;
          }
        }

        if (!transcript) {
          res.status(422).json({
            error:
              'Suara tidak terdengar jelas atau terlalu hening. Coba dekatkan mikrofon dan ucapkan lebih jelas.',
          });
          return;
        }

        const parsed = await extractTransactionFromText(ai, {
          text: transcript.slice(0, 800),
          accountNames: validation.data.accountNames,
          categoryNames: validation.data.categoryNames,
          todayISO: validation.data.todayISO,
        });

        logSecurityEvent({
          eventType: 'AI_REQUEST_OK',
          endpoint: req.path,
          status: 200,
          correlationId: req.correlationId,
          uid: caller.uid,
          meta: {
            model,
            detectedMime: validation.data.mimeType,
            audioBytes: validation.data.audioBytes.length,
          },
        });
        res.json({ transcript, parsed });
      } catch (error) {
        logSecurityEvent({
          eventType: 'AI_REQUEST_ERROR',
          endpoint: req.path,
          status: 502,
          correlationId: req.correlationId,
          uid: caller.uid,
          reason: 'gemini_voice_failed',
        });
        res.status(502).json({
          error: formatGeminiErrorMessage(error, 'Gagal memproses rekaman suara transaksi.'),
        });
      }
    }
  );

  app.post(
    '/api/ai/scan-receipt',
    express.json({ limit: '9mb' }),
    requireAiAuth,
    async (req: AuthenticatedRequest, res) => {
      const validation = validateReceiptPayload(req.body);
      if (validation.ok === false) {
        logSecurityEvent({
          eventType: 'VALIDATION_FAILED',
          endpoint: req.path,
          status: 400,
          correlationId: req.correlationId,
          uid: req.authCaller?.uid,
          reason: 'invalid_receipt_payload',
        });
        res.status(400).json({ error: validation.error });
        return;
      }

      const caller = await guardWorkspaceAndRateLimit({
        req,
        res,
        workspaceId: validation.data.workspaceId,
        bucket: 'expensive',
      });
      if (!caller) return;

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Layanan AI belum dikonfigurasi pada server.',
        });
        return;
      }

      const { model } = getGeminiRuntimeConfig();

      try {
        const imagePart = {
          inlineData: {
            mimeType: validation.data.mimeType,
            data: validation.data.imageBase64Clean,
          },
        };

        const textPart = {
          text: [
            `Tanggal hari ini (ISO): ${validation.data.todayISO}`,
            `Daftar akun tersedia: ${
              validation.data.accountNames.length > 0
                ? validation.data.accountNames.join(', ')
                : '-'
            }`,
            `Daftar kategori tersedia: ${
              validation.data.categoryNames.length > 0
                ? validation.data.categoryNames.join(', ')
                : '-'
            }`,
            'Baca foto struk/nota/invoice ini dan ekstrak: total akhir pembayaran (amount dalam IDR; isi 0 jika gambar bukan struk atau nominal tidak terbaca), nama merchant + ringkasan item utama (description), tanggal transaksi di struk jika terbaca (format YYYY-MM-DD, fallback ke tanggal hari ini), metode pembayaran (paymentMethod), serta kategori dan akun yang paling relevan.',
          ].join('\n'),
        };

        const response = await withGeminiTimeoutAndRetry(() =>
          ai.models.generateContent({
            model,
            contents: { parts: [imagePart, textPart] },
            config: {
              systemInstruction:
                'Anda adalah pembaca struk/nota belanja keuangan Indonesia. Fokus pada TOTAL AKHIR yang dibayarkan (bukan subtotal sebelum pajak/diskon jika ada total akhir, dan jangan keliru membaca kembalian atau nomor telepon sebagai nominal). Jika gambar bukan struk/nota atau angka total tidak terlihat jelas, isi amount dengan 0 dan jelaskan singkat di description. Kembalikan JSON sesuai skema.',
              responseMimeType: 'application/json',
              responseSchema: parsedTransactionSchema,
            },
          })
        );

        const parsed = JSON.parse((response.text ?? '{}').trim()) as { amount?: number };
        const unreadableReceipt = !parsed.amount || Number(parsed.amount) <= 0;
        logSecurityEvent({
          eventType: 'AI_REQUEST_OK',
          endpoint: req.path,
          status: 200,
          correlationId: req.correlationId,
          uid: caller.uid,
          meta: {
            model,
            detectedMime: validation.data.mimeType,
            imageBytes: validation.data.imageBytes.length,
          },
        });
        res.json({ parsed, unreadableReceipt });
      } catch (error) {
        logSecurityEvent({
          eventType: 'AI_REQUEST_ERROR',
          endpoint: req.path,
          status: 502,
          correlationId: req.correlationId,
          uid: caller.uid,
          reason: 'gemini_receipt_failed',
        });
        res.status(502).json({
          error: formatGeminiErrorMessage(error, 'Gagal membaca gambar struk transaksi.'),
        });
      }
    }
  );

  // Safe JSON/body error handler (never leaks stack traces)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const status = (err as { status?: number; type?: string })?.status;
    const errType = (err as { type?: string })?.type;
    if (errType === 'entity.too.large' || status === 413) {
      logSecurityEvent({
        eventType: 'VALIDATION_FAILED',
        endpoint: req.path,
        status: 413,
        correlationId: req.correlationId,
        reason: 'payload_too_large',
      });
      res.status(413).json({ error: 'Ukuran data yang dikirim melebihi batas maksimal server.' });
      return;
    }
    if (err instanceof SyntaxError || status === 400) {
      logSecurityEvent({
        eventType: 'VALIDATION_FAILED',
        endpoint: req.path,
        status: 400,
        correlationId: req.correlationId,
        reason: 'malformed_json',
      });
      res.status(400).json({ error: 'Format JSON permintaan tidak valid.' });
      return;
    }
    logSecurityEvent({
      eventType: 'AI_REQUEST_ERROR',
      endpoint: req.path,
      status: 500,
      correlationId: req.correlationId,
      reason: 'unhandled_api_error',
    });
    res.status(500).json({ error: 'Terjadi gangguan internal sementara pada server.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: !hmrDisabled,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build belum tersedia.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FINANCE HUB server berjalan di http://0.0.0.0:${PORT}`);
  });
}

void startServer();
