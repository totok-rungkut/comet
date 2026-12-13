# Aturan Pengembangan Google Apps Script (GAS)

> Spesifikasi dan struktur aplikasi terkini dipusatkan di [SSOT.md](SSOT.md). File ini mempertahankan aturan operasional khusus untuk `clasp` dan deployment produksi.

## Konteks & Spesifikasi Proyek
- Proyek ini adalah Google Apps Script (terhubung ke Google Sheet) yang dikelola secara lokal menggunakan `clasp` dan `git`.
- File kode di lokal menggunakan ekstensi `.js` (bawaan `clasp`), yang otomatis dikonversi menjadi `.gs` saat di-push ke server Google. Jangan membuat file `.gs` duplikat di lokal.
- **Deployment ID Produksi (URL `/exec` Tetap):** `AKfycbyEtpIMjf69Gg--VEarX_8A4y2Qf6SYeT4n7zHmO2oSX7FHtMSiiez9VScXE01Suh4jyQ`
- **ATURAN KRITIS:** JANGAN PERNAH menjalankan `clasp deploy` tanpa menyertakan `-i AKfycbyEtpIMjf69Gg--VEarX_8A4y2Qf6SYeT4n7zHmO2oSX7FHtMSiiez9VScXE01Suh4jyQ`, karena akan membuat URL `/exec` baru dan merusak integrasi produksi.

## Alur Kerja Standar (Testing / Push Saja)
Jika pengguna meminta **"push"** atau **"test"**:
1. Pastikan tidak ada file `.gs` duplikat di folder lokal.
2. Jalankan perintah terminal:
   ```bash
   clasp push
   ```
3. Konfirmasikan bahwa kode terbaru sudah terunggah ke server GAS.

## Alur Kerja Deploy Produksi (URL `/exec` Tetap Sama)
Jika pengguna meminta **"deploy"**, **"rilis"**, atau **"update versi baru"**:
1. Jalankan `clasp push` dan perbarui deployment produksi yang sama dalam satu rangkaian perintah:
   ```bash
   clasp push && clasp deploy -i AKfycbyEtpIMjf69Gg--VEarX_8A4y2Qf6SYeT4n7zHmO2oSX7FHtMSiiez9VScXE01Suh4jyQ -d "<ringkasan singkat perubahan>"
   ```
2. Simpan perubahan ke riwayat Git lokal:
   ```bash
   git add . && git commit -m "Deploy: <ringkasan singkat perubahan>"
   ```
3. Konfirmasikan nomor versi baru yang aktif (misalnya `@25`, `@26`, dst.) dan pastikan URL `/exec` tetap sama.
