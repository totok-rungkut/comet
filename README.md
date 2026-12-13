# Comet Administrator

Web app administrasi iuran & kegiatan **Cheerleader Team SMPN 17 Surabaya** berbasis **Google Apps Script (GAS)** dan **Google Sheets** agar pemantauan pembayaran selalu *up-to-date* tanpa perlu *copy-paste* rekap manual di grup WhatsApp.

- **Kolaborasi:** Gemini Totok & Claude Nittoprima (gSheet: Cakra)
- **Versi:** Aplikasi `v1.4.0` • Fee Coach `v1.4.0` • General Events `v1.0.2` • Help `v1.0.1`

---

## Fitur Utama

Aplikasi terdiri dari 3 tampilan yang dihubungkan melalui *Bottom Navigation Bar*:

1. **Fee Coach** ([`Index.html`](Index.html) + [`Code.js`](Code.js))
   - Memantau status tagihan vs setoran bulanan per member (`Lunas`, `Kurang`, `Lebih`, `Cuti`, `n.a`).
   - Filter tahun (berdasarkan data `Jurnal` + `Semua Tahun`), filter status anggota (`Active`, `Inactive`, `All`), pencarian nama, dan pengurutan (`Nama`, `Status`, `Nominal`).
   - Deteksi otomatis **diskresi/anomali** (selisih tagihan terhadap standar `tagihan_feecoach`) dengan pembacaan *Note* sel secara *lazy* (ikon `⚙️`).
   - Dukungan `=NA()` untuk bulan sebelum peserta bergabung (`n.a`).
   - Modal detail berisi rincian tagihan per bulan dan riwayat setoran.

2. **General Events** ([`Event.html`](Event.html) + [`Events.js`](Events.js))
   - Memantau iuran kegiatan sekali bayar (*one-time charge*) yang berstatus `Active`.
   - Kartu akordeon per event dengan *gauge bar* 4 warna (`<=25%` merah, `<=50%` oranye, `<=75%` amber, `>75%` hijau) dan badge **`FULL PAID`**.
   - Daftar peserta otomatis diurutkan dari yang masih menunggak terbesar lalu abjad `A–Z`, lengkap dengan modal riwayat setoran per peserta.

3. **Config / Help** ([`Help.html`](Help.html) + `getAppInfo()` di [`Code.js`](Code.js))
   - Panduan simbol dan warna status.
   - **Papan Informasi Tim** dinamis dari named range opsional `Info_Tim` (`LABEL | ISI`) untuk rekening, jadwal latihan, dan kontak tanpa *deploy* ulang.
   - Informasi versi modul, stempel waktu pembaruan data, serta daftar peringatan validasi data dari modul Events (`warnings`).

4. **Input Jurnal Transfer** ([`JournalEntryDialog.html`](JournalEntryDialog.html) + [`JournalEntry.js`](JournalEntry.js))
   - Dialog dibuka dari menu spreadsheet **Comet Administrator → Input Jurnal Transfer**.
   - Satu transfer dapat dibagi ke beberapa alokasi Fee Coach dan/atau Event; total alokasi wajib sama dengan jumlah transfer.
   - Setiap alokasi menjadi satu baris jurnal. Fee Coach masuk ke `Jurnal` (`TF-IN`, bulan, dan tahun); Event masuk ke `EVENTS` sebagai `CASHIN` dengan `TRX` berisi kode event.
   - Posting mencari blok baris kosong pertama di area jurnal, sehingga baris kosong di tengah tabel digunakan sebelum menambahkan baris setelah data terakhir.
   - Semua baris hasil posting memuat ringkasan identik di `KETERANGAN`, misalnya `TF:150K; FC=100K, BASIC=30K, UNIFORM=20K`. Referensi transfer opsional ditambahkan sebagai `REF=...`; pada Fee Coach juga disimpan di `TRX`.

---

## Struktur File

| File | Peran |
| --- | --- |
| [`Code.js`](Code.js) | Router `doGet(e)` (multi-view `?page=` dan JSON API `?api=1`), `include()`, `getAppInfo()`, `getFeeCoachDashboardData()`, pembacaan avatar Drive Base64, dan utilitas bersama. |
| [`Events.js`](Events.js) | Backend modul General Events (`getEventsDashboardData()`, `debugEventsSummary()`). |
| [`JournalEntry.js`](JournalEntry.js) | Menu dialog, validasi jumlah transfer/alokasi, dan posting ke jurnal Fee Coach/Events. |
| [`Index.html`](Index.html) | Shell utama aplikasi (tema *soft blue-teal*, halaman Fee Coach, *Bottom Navigation Bar*, tombol *refresh* melayang). |
| [`Event.html`](Event.html) | *Partial view* General Events (di-include oleh `Index.html`). |
| [`Help.html`](Help.html) | *Partial view* Config/Help (di-include oleh `Index.html`). |
| [`JournalEntryDialog.html`](JournalEntryDialog.html) | Form dialog input transfer dan rincian alokasinya. |
| [`css.html`](css.html) | Stylesheet *legacy* yang tersimpan di proyek GAS. |
| [`appsscript.json`](appsscript.json) | Manifest runtime GAS (`V8`, `Asia/Bangkok`, akses Web App). |
| [`arsitektur.md`](arsitektur.md) | Dokumen spesifikasi arsitektur dan desain UI modul General Events & navigasi. |
| [`.clasp.json`](.clasp.json) | Konfigurasi koneksi `clasp` ke Script ID Google Apps Script. |
| [`.claspignore`](.claspignore) | Hanya mengizinkan `*.js`, `*.gs`, `*.html`, dan `appsscript.json` saat `clasp push`. |
| [`.gitignore`](.gitignore) | Mengabaikan `node_modules/` dan `.clasprc.json` (kredensial login lokal `clasp`). |

> **Catatan penamaan GAS:** Google Apps Script tidak mengizinkan dua file dengan nama dasar yang sama meskipun berbeda ekstensi. Oleh karena itu, *partial view* untuk modul `Events.js` dinamai **`Event.html`** (bukan `Events.html`).

---

## Sumber Data (Google Sheets & Drive)

- **Fee Coach:**
  - Named range `tagihan_feecoach` (standar sesi & nominal tagihan per bulan, default Rp 15.000/kehadiran).
  - Sheet `FEE COACH` (tagihan aktual per member + *Cell Note* untuk diskresi + `=NA()` untuk `n.a`).
  - Sheet `Jurnal` (`Cash-In` + `TF-In`).
  - Sheet `DAFTAR MEMBERS` / named range `data_peserta`, `table_members`, `Table_Members`.
- **General Events:**
  - `Table_Events` (fallback `EVENTS!B3:F`), `Table_mbrTick` (matriks checkbox atau daftar per `KODE`, fallback `DAFTAR MEMBERS!R4:Z`), `Jurnal_Iuran` (fallback `EVENTS!J3:R`), dan `Table_EventAdj` (opsional).
- **Lainnya:**
  - Named range opsional `Info_Tim` (2 kolom: `LABEL | ISI`) untuk papan informasi di tab Config/Help.
  - Folder Google Drive `CometAvatars` (berdasarkan `AVATAR_FOLDER_ID` atau nama folder) untuk foto profil member.

---

## Parameter URL Web App

- **Halaman awal spesifik:** `?page=feecoach`, `?page=events`, atau `?page=help`
- **Endpoint JSON:** `?api=1&type=feecoach|events|info|all`

---

## Alur Pengembangan (`clasp` & Git)

Proyek ini terhubung dengan Google Apps Script melalui `clasp` dan GitHub (`origin/main`).

```powershell
# Ambil perubahan dari editor GAS (jika ada edit langsung di web)
clasp pull

# Kirim perubahan lokal ke Google Apps Script
clasp status
clasp push

# Simpan dan sinkronkan ke GitHub
git add -A
git commit -m "pesan perubahan"
git push
```

> Setelah `clasp push`, lakukan **Deploy → Manage deployments** di editor Google Apps Script jika perubahan perlu dirilis ke URL Web App produksi.
