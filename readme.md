# Course Workflow Automator & AI Study Assistant (Chrome Extension — Manifest V3)

## 1. Project Context & Objective
Ekstensi browser personal berbasis **Chrome Extension (Manifest V3)** ini dibuat untuk mempercepat navigasi UI pada platform kursus online (Coursera) agar pengguna bisa langsung fokus pada materi **Hands-on Lab / Praktek Coding**.

Ekstensi mengotomasi alur belajar secara *end-to-end* tanpa perlu intervensi manual sampai bertemu sesi praktek:
- **Live Floating Debug HUD:** Panel status *real-time* di pojok kanan bawah halaman Coursera (bisa *minimize*, *clear log*, dan *Start/Stop* langsung) disertai penghitung progres dan *structured console log*.
- **Instant Video Skip + True `16x` Lock Fallback:** Otomatis melompat ke ujung video (`duration - 1.5s`) sambil mengirim sinyal selesai ke API Coursera (`videoEvents/ended`) agar tuntas dalam ~2–3 detik. Jika player kursus menahan *seek*, otomatis beralih ke pengunci **True `16x` Lock** (`ratechange` anti-reset) beserta indikator kecepatan nyata di HUD.
- **Auto-Complete Reading (`DOM + API Fallback`):** Melakukan *auto-scroll* pada halaman bacaan (`/supplement/`), mengeklik tombol selesai, memverifikasi perubahan status ke `Completed` / `Selesai` sebelum klik `Next`, serta menggunakan *fallback* API internal Coursera (`onDemandSupplementCompletions.v1`) bila tombol terkunci/tidak muncul.
- **AI Solver (In-Video & Practice/Graded Quiz):** Menggunakan **Custom AI Gateway** (OpenAI-compatible) untuk menjawab pertanyaan pop-up di dalam video (`SOLVE_QUESTION`) maupun mengerjakan halaman *Practice Quiz / Graded Quiz* secara *batch* (`SOLVE_QUIZ_BATCH`), termasuk mencentang *Honor Code* otomatis dan mencoba ulang maksimal 2x jika belum lulus.
- **Smart Skip Item Sudah Hijau:** Otomatis memindai daftar materi di sidebar dan **loncat langsung ke item yang belum berceklis hijau** (melewati video/bacaan/kuis yang sudah selesai, serta otomatis kembali ke item terlewat di modul yang sama sebelum pindah modul).
- **Multi-Tab Independen:** Status aktif disimpan per tab (`sessionStorage` + komunikasi per `tabId`), sehingga kamu bisa menjalankan beberapa kursus secara paralel di Tab A, Tab B, dst. Jika Tab A berhenti di *Hands-on Lab* atau di-Stop manual, Tab B tetap berjalan tanpa terganggu.
- **Auto-Stop Non-Blocking di Hands-on Lab:** Berhenti otomatis hanya pada tab yang mendeteksi *Hands-on Lab*, *Programming Assignment*, *Peer Review*, atau tugas *File Upload* (tanpa `alert()` yang membekukan tab).

---

## 2. Tech Stack & Constraints
- **Runtime:** Pure Vanilla JavaScript (ES6+), HTML5, CSS3 — **tanpa Node.js, tanpa bundler, tanpa external npm packages**.
- **Platform:** Chrome / Edge / Brave (Developer Mode — *Load unpacked*).
- **Manifest Version:** V3 (`chrome.storage.local`, `chrome.runtime.sendMessage`, `chrome.cookies`, `service_worker`).
- **AI Provider:** Custom OpenAI-compatible Gateway (`POST /v1/chat/completions`), dikonfigurasi dinamis melalui UI Popup dilengkapi tombol **Test Koneksi AI**.

---

## 3. Architecture & File Structure

```text
coursera-skipper/
├── manifest.json    # Konfigurasi Manifest V3 (v1.3), permissions, host_permissions, content_scripts
├── background.js    # Service Worker untuk AI Gateway (TEST_AI, SOLVE_QUESTION, SOLVE_QUIZ_BATCH) & CSRF cookie
├── popup.html       # UI konfigurasi (Base URL, API Key, Model ID), Test AI, & tombol Start/Stop
├── popup.js         # Logika penyimpanan konfigurasi, test ping AI, & sinkronisasi status live
├── content.js       # Script utama di tab Coursera (Debug HUD, video 16x, reading DOM+API, quiz AI)
└── readme.md        # Dokumentasi proyek
```

### Alur Kerja Sistem (`content.js` Polling Loop — `2000ms`)

1. **Deteksi Lab / Tugas Praktek:** Cek URL (`/ungradedLab/`, `/programming/`, `/peer/`, `/staff-graded/`, `/workspace/`) atau tombol `Launch App` / `Open Tool` / `Open Lab`. Jika terdeteksi, matikan `autoSkipActive` dan tampilkan status `LAB/MANUAL` di HUD.
2. **Practice / Graded Quiz (`/exam/`, `/quiz/`, `/assignment-submission/`):**
   - Klik `Start` / `Mulai` / `Resume` (dan dialog konfirmasi jika muncul).
   - Ekstrak seluruh soal aktif (pilihan tunggal, ganda, maupun isian singkat) → kirim 1 *batch request* `SOLVE_QUIZ_BATCH` ke `background.js`.
   - Isi jawaban dengan simulasi event React, ceklis *Honor Code*, lalu klik `Submit`.
   - Jika status `Passed` / `Lulus`, lanjut ke item berikutnya. Jika gagal, coba lagi hingga maksimal `2x` percobaan.
3. **In-Video Pop-up Question:** Ekstrak soal & opsi di atas video → kirim `SOLVE_QUESTION` → pilih opsi → klik `Submit` → klik `Continue` / `Lanjutkan`.
4. **Video 16x:** Tunggu metadata `<video>` termuat agar tidak lompat prematur, set `muted = true` & `playbackRate = 16`, lalu tunggu selesai sebelum lanjut.
5. **Reading (`/supplement/`):** Tahan navigasi `Next` sampai bacaan terkonfirmasi selesai. Lakukan *auto-scroll* ke bawah, klik `Mark as completed` / `Tandai sebagai selesai`, tunggu konfirmasi status `Completed` / `Selesai`, atau jalankan *fallback* `POST /api/onDemandSupplementCompletions.v1` jika tombol masih *disabled*/tersembunyi setelah 3 siklus.
6. **Next Item Navigation:** Klik tombol `Go to next item` / `Pergi ke item berikutnya` dengan *cooldown* anti *double-click* saat transisi SPA.

---

## 4. AI Gateway Configuration

* **Default Base URL:** `https://ai.servernusa.com/v1`
* **Endpoint:** `POST {baseUrl}/chat/completions`
* **Auth Header:** `Authorization: Bearer <API_KEY>`
* **Verifikasi:** Klik tombol **Test Koneksi AI** pada popup ekstensi untuk mengecek latensi (`ms`) dan validitas kredensial sebelum memulai otomatisasi.

---

## 5. Debugging Guide

* **On-Page HUD:** Lihat panel `⚡ Auto-Skip` di pojok kanan bawah halaman Coursera untuk memantau langkah aktif, penghitung (`Video`, `Bacaan`, `AI`, `Next`), serta *log* waktu nyata.
* **Content Script Console:** Buka tab Coursera → `F12` → **Console** → filter `[Auto-Skipper]`.
* **Service Worker Console:** Buka `chrome://extensions/` → klik tautan **service worker** pada kartu ekstensi → filter `[AI Worker]` untuk melihat request/response ke AI Gateway.
* **Reload Rule:** Setiap perubahan kode mewajibkan klik **Reload** di `chrome://extensions/` **dan** `F5` (Refresh) pada tab Coursera yang sedang terbuka.
