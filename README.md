# FINANCE HUB

Aplikasi manajemen keuangan kolaboratif berbasis **React 19 + TypeScript + Tailwind CSS 4 + Firebase + Express + Google Gemini API + Capacitor Android (`id.financehub.app`)**.

Mendukung manajemen multi-ruang kerja (*Personal*, *Family*, *Business*), peran & persetujuan transaksi, akun & rekonsiliasi saldo, penganggaran & *Smart Budget*, *Daily Allowance*, target tabungan (*Savings Goals*), catatan utang-piutang, input cepat (kalkulator, tulis manual kalimat alami, *Voice Note*, dan baca struk), ekspor laporan (CSV & cetak/PDF), backup terenkripsi AES-256-GCM, PWA *offline-ready*, serta Android APK melalui Capacitor.

---

## Prasyarat

- **Node.js** >= 20 LTS & **npm** >= 10
- **Firebase CLI** (`npm install -g firebase-tools`) untuk emulator & deploy rules
- **JDK 21** + **Android SDK** (untuk build Android APK secara lokal; atau gunakan GitHub Actions)

---

## 1. Pengembangan Lokal (*Local Development*)

1. Instal dependensi:
   ```bash
   npm install
   ```
2. Salin konfigurasi lingkungan:
   ```bash
   cp .env.example .env
   ```
3. Jalankan server pengembangan (Express API + Vite middleware pada port `3000`):
   ```bash
   npm run dev
   ```
4. Buka `http://localhost:3000`.

---

## 2. Konfigurasi Lingkungan (*Environment Configuration*)

Lihat `.env.example` untuk daftar lengkap variabel:

| Variabel | Sisi | Fungsi |
|---|---|---|
| `GEMINI_API_KEY` | Server | Kunci API Google Gemini untuk parsing teks, *Voice Note*, scan struk, dan *Finance AI*. **Jangan pernah mengekspos kunci ini di client bundle.** |
| `GEMINI_MODEL` | Server | Model Gemini utama (default `gemini-4-hydrogen`). |
| `GEMINI_TRANSCRIBE_MODEL` | Server | Model transkripsi audio (default `gemini-3.5-transcribe`). |
| `GEMINI_TIMEOUT_MS` | Server | Batas waktu request Gemini di server (`5000`–`60000` ms). |
| `AI_RATE_LIMIT_ENABLED` / `MAX` / `EXPENSIVE_MAX` / `WINDOW_MS` | Server | Pembatasan laju (*rate limit*) per UID Firebase. |
| `APP_URL` | Server | Origin aplikasi web ter-deploy (digunakan untuk validasi CORS). |
| `ALLOWED_CORS_ORIGINS` | Server | Daftar origin tambahan (dipisahkan koma) yang diizinkan mengakses `/api/*`. |
| `VITE_API_BASE_URL` | Client | URL HTTPS backend Express untuk build Capacitor Android (mis. `https://finance-hub.run.app`). |
| `VITE_SENTRY_DSN` | Client | Opsional DSN HTTPS Sentry untuk pelaporan error terpusat tanpa data finansial sensitif. |
| `VITE_SENTRY_ENVIRONMENT` | Client | Label lingkungan (`production` / `staging` / `development`). |
| `VITE_APP_RELEASE` | Client | Tag rilis aplikasi untuk metadata log/Sentry. |

---

## 3. Pengaturan Firebase (*Firebase Setup*)

Konfigurasi klien Firebase berada pada `firebase-applet-config.json`:
- **Project ID**: `striking-run-54cnq`
- **Firestore Database ID**: `ai-studio-bebfe3cf-851b-4079-9958-f36331a3e40d`

Langkah terkait Firebase:
- **Security Rules Firestore**: `firestore.rules` (validasi RBAC ruang kerja, transaksi atomik, pelaporan keamanan).
- **Security Rules Storage**: `storage.rules` (lampiran struk per anggota ruang kerja).
- **Deploy Rules**:
  ```bash
  firebase deploy --only firestore:rules,storage
  ```
- **Firebase Authentication**: Pastikan provider *Email/Password* dan *Google Sign-In* aktif, serta tambahkan SHA-1 & SHA-256 keystore Android untuk Google Sign-In native.

---

## 4. Deployment Backend (Express + Gemini Proxy)

Server produksi dijalankan via `server.ts`:

```bash
npm run build
NODE_ENV=production npm start
```

Saat mendeploy ke Cloud Run / VM / Container:
1. Set `GEMINI_API_KEY`, `NODE_ENV=production`, `APP_URL`, dan `ALLOWED_CORS_ORIGINS` (sertakan `https://localhost` dan `capacitor://localhost` bila Android APK mengakses backend).
2. Pastikan endpoint `GET /api/health` merespons HTTP `200`.
3. Jangan menyimpan berkas `.env` atau *service account key* di dalam repositori Git.

---

## 5. Build Android APK (Capacitor)

Identitas aplikasi Android (`id.financehub.app`) dikonfigurasi pada `capacitor.config.ts` dan `android/app/build.gradle`.

1. Pastikan `VITE_API_BASE_URL` mengarah ke URL backend HTTPS aktif (opsional juga dapat diatur dari layar *Profil & Keamanan* atau tab fitur pintar di dalam aplikasi).
2. Bangun aset web mode Capacitor (`CAPACITOR_BUILD=true`) dan sinkronkan ke proyek Android:
   ```bash
   npm run build:mobile
   ```
3. Build APK dari folder `android/`:
   - **Debug APK**:
     ```bash
     cd android && ./gradlew assembleDebug
     ```
   - **Signed Release APK / AAB**: Konfigurasikan variabel *signing* (`KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`) lalu jalankan:
     ```bash
     cd android && ./gradlew assembleRelease
     ```
4. **CI/CD GitHub Actions**: Workflow `.github/workflows/build-android-apk.yml` mendukung build APK otomatis saat push atau *workflow dispatch*.

---

## 6. Pengujian & Kualitas Kode (*Testing & Code Quality*)

| Perintah | Deskripsi |
|---|---|
| `npm run typecheck` | Verifikasi penuh TypeScript (`tsc --noEmit`). |
| `npm run lint` | Menjalankan ESLint (TypeScript ESLint, React Hooks, `jsx-a11y`, dan `@firebase/eslint-plugin-security-rules`). |
| `npm run format:check` | Memeriksa konsistensi format kode menggunakan Prettier. |
| `npm run test` | Menjalankan seluruh suite unit, komponen (`jsdom`), dan integrasi alur kritis (`tsx --test`). |
| `npm run test:rules` | Menjalankan pengujian aturan keamanan Firestore pada Firebase Emulator (`firebase emulators:exec --only firestore "npm run test:rules"`). |

---

## 7. Panduan Rilis (*Release Instructions*)

Sebelum merilis versi web/PWA atau Android APK baru:
1. Jalankan seluruh pemeriksaan lokal:
   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   ```
2. Jika ada perubahan aturan Firestore, jalankan uji emulator dan deploy rules terlebih dahulu (`firebase deploy --only firestore:rules`).
3. Tingkatkan `versionCode` dan `versionName` di `android/app/build.gradle` untuk rilis Android.
4. Uji *smoke test* alur kritis: Login/Registrasi, Catat Transaksi, Transfer antar akun, Persetujuan transaksi, *Daily Allowance*, Anggaran, Ekspor Laporan, serta Backup/Restore terenkripsi.
