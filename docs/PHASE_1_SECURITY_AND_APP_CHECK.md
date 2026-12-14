# Finance Hub — Security Hardening, Firebase Restrictions & App Check Guide

Dokumen ini melengkapi **Phase 1 — Security Hardening** untuk langkah konfigurasi konsol eksternal (Firebase Console, Google Cloud Console, Google Play Console) serta menjalankan emulator security test secara lokal atau di CI.

---

## 1. Pembatasan Kunci API Firebase (`apiKey` Web & Android)

Walaupun `firebase-applet-config.json` bersifat publik untuk klien SDK, kunci API Google Cloud harus dibatasi agar tidak bisa disalahgunakan di luar origin resmi atau paket Android resmi:

1. Buka **Google Cloud Console -> APIs & Services -> Credentials**.
2. Pilih API Key yang digunakan oleh proyek `striking-run-54cnq`:
   - **Application restrictions**:
     - Untuk Web API Key: pilih **HTTP referrers (web sites)** dan daftarkan domain produksi (`https://meld.my.id/*`, `https://striking-run-54cnq.firebaseapp.com/*`) serta preview domain yang digunakan.
     - Untuk Android API Key terpisah (direkomendasikan saat rilis Play Store): pilih **Android apps**, masukkan package name `id.financehub.app` beserta **SHA-1** & **SHA-256** dari release keystore (Google Play App Signing) maupun debug keystore tim.
   - **API restrictions**: pilih **Restrict key** dan hanya izinkan API yang dibutuhkan oleh aplikasi klien:
     - Identity Toolkit API (Firebase Auth)
     - Token Service API
     - Cloud Firestore API
     - Firebase Installations API
     - Firebase App Check API
     - Firebase Storage (jika mengunggah lampiran)
3. **Catatan Penting**: Jangan pernah mengizinkan `Generative Language API` (`GEMINI_API_KEY`) menggunakan key klien! Kunci `GEMINI_API_KEY` harus berada **eksklusif di environment server Cloud Run / backend**, tidak pernah dibundel ke `dist/` atau APK.

---

## 2. Firebase Authorized Domains

1. Buka **Firebase Console -> Authentication -> Settings -> Authorized domains**.
2. Pastikan hanya domain resmi yang diizinkan (misalnya `localhost`, `striking-run-54cnq.firebaseapp.com`, `striking-run-54cnq.web.app`, dan domain kustom produksi Anda). Hapus domain uji coba yang sudah tidak digunakan.

---

## 3. Firebase App Check (Play Integrity untuk Android & reCAPTCHA Enterprise / v3 untuk Web)

Untuk melindungi Firestore, Storage, dan Authentication dari skrip bot / klien tidak sah:

1. **Android (`id.financehub.app`)**:
   - Daftarkan aplikasi Android pada **Firebase Console -> Project Settings -> Your apps -> Android app (`id.financehub.app`)** dengan SHA-256 signing certificate dari Google Play Console & keystore internal.
   - Buka **Firebase Console -> App Check -> Apps**, klik `Register` pada aplikasi Android, pilih **Play Integrity**, atur TTL token (default 1 jam / disarankan 1–24 jam).
   - Untuk debug build lokal developer (`debug` APK / emulator Android tanpa Play Store integrity), buat **Debug token** di App Check -> Manage debug tokens dan masukkan ke environment debug saja.
2. **Web (`meld.my.id` / WebView)**:
   - Aktifkan **reCAPTCHA Enterprise** atau **reCAPTCHA v3** di App Check untuk Web App (`1:619655352883:web:a9a012a34834f9fcb14946`), isi `recaptchaSiteKey` pada `firebase-applet-config.json` jika mengaktifkan App Check SDK di klien web.
3. **Staged Enforcement Warning (PENTING)**:
   - **JANGAN langsung menyalakan "Enforce" di App Check** sebelum memantau metrik **App Check -> Requests / Unverified requests** selama minimal 3–7 hari setelah rilis update klien yang sudah membawa token App Check.
   - Jika Enforcement dinyalakan saat pengguna masih memakai versi aplikasi/PWA lama tanpa App Check token, request Firestore mereka akan langsung ditolak (`PERMISSION_DENIED`).

---

## 4. Kebijakan TTL Firestore untuk `rateLimits`

Endpoint AI backend menyimpan state pembatasan laju terdistribusi per pengguna di dokumen `rateLimits/ai_{uid}` (akses klien diblokir total oleh default-deny `firestore.rules`) dengan field timestamp `expiresAt`.

Untuk pembersihan otomatis dokumen kadaluwarsa di Cloud Firestore:
1. Buka **Firebase Console -> Firestore Database -> Time-to-live (TTL)** (atau via `gcloud firestore fields ttls update`).
2. Buat TTL policy pada collection group `rateLimits` dengan field `expiresAt`.
3. Firestore akan menghapus dokumen rate limit lama secara otomatis tanpa biaya read/write tambahan dari server aplikasi.

---

## 5. Menjalankan Automated Firestore Rules Emulator Tests (Lokal / GitHub Actions)

Suite uji aturan keamanan tersedia di `tests/firestoreRules.emulator.test.ts` menggunakan `@firebase/rules-unit-testing` dan memverifikasi:
1. Isolasi lintas-workspace (read/write lintas workspace ditolak, anggota sah diizinkan).
2. Akses tanpa login / akun belum terverifikasi email (`email_verified == false`) ditolak.
3. Eskalasi peran oleh anggota (`MEMBER` -> `OWNER`) ditolak.
4. Persetujuan transaksi oleh pihak tidak berwenang maupun self-approval `APPROVER` ditolak.
5. Proteksi kepemilikan & validasi rasio `users/{uid}/budgetSettings/{daily|smart}`.
6. Imutabilitas penuh `auditLogs` (update dan delete ditolak untuk semua peran).
7. Pemalsuan identitas (`createdBy` spoofing) ditolak.
8. Penghapusan transaksi berstatus `APPROVED` oleh `MEMBER` ditolak.
9. Ketidakcocokan `id` / `workspaceId` di payload ditolak.
10. Koleksi `rateLimits` tidak dapat dibaca maupun ditulis oleh klien SDK manapun.

Persyaratan sistem untuk menjalankan emulator: **JDK 11 atau lebih baru (`java` di PATH)** dan **Firebase CLI**.

Perintah eksekusi:
```bash
npx firebase emulators:exec --only firestore "npx tsx --test tests/firestoreRules.emulator.test.ts"
```
