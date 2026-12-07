import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  const defaultAllowedOrigins = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'https://localhost:3000',
  ]);
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    defaultAllowedOrigins.add(process.env.APP_URL.replace(/\/+$/, ''));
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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(getGeminiClient()) });
  });

  app.post('/api/ai/insight', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Layanan AI belum dikonfigurasi. Pastikan GEMINI_API_KEY tersedia pada server.',
      });
      return;
    }

    const { question, summary } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim() || question.length > 1000) {
      res.status(400).json({ error: 'Pertanyaan analisis tidak valid.' });
      return;
    }
    if (!summary || typeof summary !== 'object') {
      res.status(400).json({ error: 'Ringkasan data ruang kerja tidak tersedia.' });
      return;
    }

    try {
      const prompt = [
        'Berikut ringkasan data keuangan ruang kerja pengguna saat ini (mata uang IDR):',
        JSON.stringify(summary),
        '',
        `Pertanyaan pengguna: ${question.trim()}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Anda adalah FINANCE AI, asisten analis keuangan profesional untuk platform FINANCE HUB di Indonesia. Jawab dalam bahasa Indonesia yang ringkas, jelas, akurat berdasarkan angka yang diberikan, tanpa mengarang angka di luar data. Gunakan format Rupiah (Rp) saat menyebut nominal. Jangan pernah mengeksekusi transaksi otomatis; hanya berikan analisis dan saran.',
        },
      });

      res.json({
        answer: response.text ?? 'Tidak ada respons dari asisten AI.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menghubungi layanan Gemini AI.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/parse-transaction', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Layanan AI belum dikonfigurasi pada server.',
      });
      return;
    }

    const { text, accountNames, categoryNames, todayISO } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim() || text.length > 500) {
      res.status(400).json({ error: 'Teks transaksi tidak valid.' });
      return;
    }

    try {
      const prompt = [
        `Tanggal hari ini (ISO): ${typeof todayISO === 'string' ? todayISO : new Date().toISOString().slice(0, 10)}`,
        `Daftar akun tersedia: ${Array.isArray(accountNames) ? accountNames.join(', ') : '-'}`,
        `Daftar kategori tersedia: ${Array.isArray(categoryNames) ? categoryNames.join(', ') : '-'}`,
        `Kalimat pengguna: "${text.trim()}"`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Ekstrak detail transaksi keuangan Indonesia dari kalimat pengguna. Kembalikan JSON terstruktur. Jika nominal memakai kata "rb/ribu" kalikan 1000, "jt/juta" kalikan 1000000. Jika tidak disebut tanggal, gunakan tanggal hari ini.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                description: 'Salah satu dari: EXPENSE, INCOME, TRANSFER',
              },
              amount: {
                type: Type.NUMBER,
                description: 'Nominal transaksi dalam angka bulat IDR',
              },
              description: {
                type: Type.STRING,
                description: 'Deskripsi singkat transaksi',
              },
              accountName: {
                type: Type.STRING,
                description: 'Nama akun yang paling cocok dari daftar akun, atau string kosong',
              },
              categoryName: {
                type: Type.STRING,
                description: 'Nama kategori yang paling cocok dari daftar kategori, atau string kosong',
              },
              transactionDate: {
                type: Type.STRING,
                description: 'Tanggal format YYYY-MM-DD',
              },
            },
            required: ['type', 'amount', 'description', 'transactionDate'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal mengenali kalimat transaksi.';
      res.status(502).json({ error: message });
    }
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
    app.get('*', (_req, res) => {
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
