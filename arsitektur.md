Rangkuman spesifikasi teknis dan desain visual secara menyeluruh untuk modul **General Events (Iuran & Kegiatan)**—sebagai dokumen acuan (*blueprint*) sebelum penulisan kode—telah disusun dengan mempertahankan identitas visual dari modul **Fee Coach** sekaligus memisahkan arsitektur filenya.

---

> **Status dokumen:** Blueprint historis/prarilis. Untuk arsitektur, aturan data, dan implementasi terkini, gunakan [SSOT.md](SSOT.md). Jika ada perbedaan, SSOT dan kode aktif yang berlaku.

## 1. Arsitektur File & Pemisahan Modul

Untuk menjaga kebersihan kode dan memudahkan pemeliharaan ke depan (termasuk kesiapan *iframe* untuk deployment statis Cloudflare Pages), aplikasi dipisahkan menjadi modul-modul terstruktur di dalam proyek Google Apps Script:

| Nama File | Peran & Tanggung Jawab |
| --- | --- |
| **`Code.gs`** | *Router* utama `doGet(e)` (mendukung parameter `?page=events` atau multi-view, serta mode API JSON `?api=1`), utilitas bersama (normalisasi nama, angka, pembacaan avatar Drive Base64), dan backend `getFeeCoachDashboardData()`. |
| **`Events.gs`** | Backend khusus modul **General Events** (`getEventsDashboardData()`), bertugas membaca dan mengolah `Table_Events`, `Table_mbrTick`, `Jurnal_Iuran`, dan `Table_Members`. |
| **`Index.html`** | Halaman utama **Fee Coach** (status 99,9% final), dilengkapi komponen *Bottom Navigation Bar*. |
| **`Events.html`** *(atau `page2.html`)* | Halaman khusus **General Events** dan **Config/Help** (atau berdiri sendiri sebagai file terpisah yang dipanggil via navigasi/include GAS), berbagi sistem desain dan *Bottom Navigation Bar* yang identik dengan `Index.html`. |

*(Catatan: Di Google Apps Script, pemisahan file menjadi `Index.html` dan `Events.html` dapat dijalankan baik sebagai **2 halaman terpisah** via parameter URL `?page=events` maupun disatukan saat build/include menggunakan `HtmlService.createHtmlOutputFromFile()` agar transisi antar-tab berlangsung instan tanpa reload).*

---

## 2. Konsistensi Gaya Visual, Tipografi, & Sistem Warna

Seluruh halaman baru wajib mewarisi variabel CSS `:root` dari **Fee Coach** agar terasa sebagai satu kesatuan aplikasi tim *Cheerleader SMPN 17 Surabaya*:

### A. Tipografi (Google Fonts)

* **Judul Utama & Subjudul Header:** `'Fredoka', 'Inter', sans-serif` (bulat, ramah, enerjik)
* **Antarmuka Umum, Label, & Tabel:** `'Inter', -apple-system, BlinkMacSystemFont, sans-serif`
* **Nama Singkat Peserta (Panggilan):** `'Ubuntu', sans-serif` (`font-weight: 700`)
* **Nama Lengkap Peserta (Header Modal):** `'Berkshire Swash', cursive`
* **Angka Rupiah, Persentase, & Nominal:** `'Varela Round', sans-serif`

### B. Palet Warna Dasar (`:root` Soft Blue-Teal)

* **Latar Halaman (`--bg`):** `#eef6f8`
* **Latar Kartu (`--card`):** `#ffffff` dengan bingkai `1.5px solid #8fb3c0` dan sudut membulat `16px`
* **Gradasi Header (`--head-from` → `--head-to`):** `#3b8fc0` → `#32b3a6`
* **Warna Primer & Aksen (`--primary` / `--primary-deep`):** `#2b7a9e` / `#1f5f7d`
* **Teks Utama & Sekunder (`--text` / `--muted`):** `#12303b` / `#52707b`
* **Tombol Aksen Lembut (`--btn-bg`):** `#d3ecf2` (border `#9fcbd8`)
* **Status Kurang (`--kurang-bg` / `--kurang-text`):** `#f8d7d4` / `#9b2c2c`
* **Status Lunas (`--lunas-text`):** `#1b8a5a`
* **Catatan Diskresi (`--note-bg` / `--note-text`):** `#f7dccd` / `#7a3418`

### C. Palet Warna Khusus *Gauge Bar* (Progress Pengumpulan Dana)

Indikator *progress bar* pada setiap kartu event berubah warna secara dinamis berdasarkan rasio `Terkumpul / Target`:

* **Rasio `<= 25%`:** Merah (`#dc2626` / `#e25c5c`)
* **Rasio `<= 50%` (`25.01% – 50%`):** Oranye (`#ea580c` / `#f97316`)
* **Rasio `<= 75%` (`50.01% – 75%`):** Kuning / Amber (`#d97706` / `#eab308`)
* **Rasio `> 75%` (`75.01% – 100%`):** Hijau (`#1b8a5a` / `#22c55e`)
* **Latar Trek Kosong (*Track*):** `#dcebef` (tinggi bar `8px`, `border-radius: 999px`)

---

## 3. Sumber Data & Aturan Logika Backend (`Events.gs`)

Backend memproses **4 Named Range** dari Google Sheet secara terstruktur:

1. **`Table_Events` (Master Kegiatan & Tarif):**
* **Filter Utama:** Hanya memproses baris dengan kolom `Status === 'Active'`. Event dengan status selain `Active` otomatis disembunyikan dari halaman *summary*.
* **Atribut yang Diambil:**
* `KODE`: Kunci relasi unik (misal: `ICA`, `UNIFORM`, `BASIC`, `GSMED`).
* `NAMA BIAYA`: Judul utama yang tampil di kartu event (misal: *"Membership ICA"*, *"Kostum seragam Comet"*).
* `TAGIHAN`: Nominal iuran standar per orang (`Rp`).
* *(Kolom `DROPDOWN` diabaikan karena hanya digunakan untuk validasi input di Google Sheet).*




2. **`Table_mbrTick` (Daftar Peserta Wajib Bayar / *Spectators*):**
* Header kolom merujuk pada `KODE` event yang sama dengan `Table_Events` (`UNIFORM`, `ICA`, `BASIC`, dst.).
* Seluruh nama peserta yang tercantum di bawah kolom `KODE` tersebut dihitung sebagai **Peserta Wajib Bayar** (`Jumlah Peserta = N orang`).
* **Perhitungan Target Event:** `Target Dana = Jumlah Peserta × Tagihan per orang` (atau menjumlahkan tagihan individual jika terdapat penyesuaian).
* **Mekanisme Diskresi (0,1% *Edge Case*):** Mendukung pembacaan **Note sel** secara *lazy* pada `Table_mbrTick` (atau penyesuaian nominal per anak) apabila sewaktu-waktu ada peserta dengan tarif khusus/subsidi.


3. **`Jurnal_Iuran` (Mutasi Setoran):**
* **Kunci Pencocokan:** Pasangan `KODE` (kolom `TRX`) + `NAMA` (dinormalisasi huruf kapital & spasi tunggal).
* **Aturan Nominal:** Hanya menjumlahkan kolom **`CASHIN`**. Kolom `CASHOUT` diabaikan dalam perhitungan kredit peserta karena merupakan pencatatan penyaluran dana keluar ke vendor/pelatih (seperti transfer langsung ke vendor kostum).
* **Riwayat Transaksi:** Menyimpan daftar rincian setoran per peserta per event (`Tanggal`, `Nominal`, `Keterangan/Metode`) untuk ditampilkan pada jendela modal.


4. **`Table_Members` (Kamus Profil Anggota):**
* Digunakan untuk melengkapi `Nama Lengkap` dan mencocokkan `Avatar Base64` dari folder Drive `CometAvatars` berdasarkan `Nama Singkat` peserta.



---

## 4. Perilaku Komponen UI & Interaksi (`Events.html`)

### A. Kartu Ringkasan Event (*Accordion Card*)

* **Kondisi Default:** Tertutup (*collapsed*).
* **Header & Ringkasan Kartu:**
* **Kiri Atas:** Nama Event (`NAMA BIAYA`, font *Fredoka* / *Ubuntu* tebal).
* **Kanan Atas:** Badge **`FULL PAID`** (latar hijau lembut, muncul otomatis jika `Terkumpul >= Target` atau semua peserta lunas) + tombol indikator ekspansi (`∨` yang berotasi `180°` saat dibuka, diberi highlight hijau lembut saat aktif).
* **Metadata:** Baris informasi `Peserta: X orang` dan `Iuran per orang: Rp XXX.XXX`.
* **Progress & Gauge Bar:** Teks `Terkumpul Rp XXX.XXX dari target Rp YYY.YYY` diikuti batang *gauge bar* 4 warna sesuai persentase ketercapaian.


* **Kondisi Terbuka (*Expanded*):**
* Dapat dibuka/tutup dengan mengklik tombol `∨` maupun mengklik area header kartu.
* Menampilkan tabel seluruh peserta yang terdaftar pada event tersebut (baik yang masih menunggak maupun yang sudah lunas) dengan kolom: **`Nama peserta` | `Bayar` | `Kurang` | `Status` | `[Ikon Detail]**`.
* **Aturan Pengurutan (*Sort Order*):**
1. Peserta yang **masih kurang (`Kurang > 0`)** selalu berada di urutan teratas, diurutkan dari **nominal kurang terbesar ke terkecil (*descending*)**.
2. Peserta yang **sudah lunas (`Kurang = 0`)** berada di bawahnya, diurutkan berdasarkan abjad `A–Z`.


* **Ikon Status & Detail:**
* Menunggak: Badge/ikon `⛔` dengan angka `Kurang` berwarna merah (`#9b2c2c`).
* Lunas: Ikon `✅` dengan kolom `Kurang` bertanda `-`.
* Ikon Detail di ujung kanan baris: Menggunakan tombol pill lembut (`Detail` atau ikon kaca pembesar/panah `›` bergaya soft blue-teal) yang selaras dengan tema *Fee Coach*.





### B. Modal Detail Setoran Peserta

* Dipicu saat salah satu baris peserta di dalam kartu event diklik (mendukung klik mouse, tap layar sentuh, dan navigasi *keyboard* `Enter`/`Space`).
* **Header Modal:** Menampilkan foto avatar (atau SVG *placeholder*), `Nama Singkat`, `Nama Lengkap` (font *Berkshire Swash*), nama event terkait, serta ringkasan status bayar (`Tagihan`, `Sudah Bayar`, `Sisa Kurang` atau `Lunas`).
* **Isi Modal:** Tabel riwayat transaksi/cicilan **khusus untuk event yang sedang diklik** dari `Jurnal_Iuran` dengan kolom: **`Tanggal` | `Nominal` | `Keterangan**`. Jika belum pernah menyetor sama sekali, tampilkan pesan informatif *"Belum ada riwayat setoran untuk kegiatan ini."*

---

## 5. Navigasi Global, Layering (`z-index`), & Halaman `Config/Help`

### A. Bottom Navigation Bar (`fixed` di Bawah Layar)

* Terdiri dari **3 menu utama** dengan lebar proporsional (berlaku seragam di desktop maupun mobile):
1. **`Fee Coach`** (membuka `Index.html`)
2. **`General Events`** (membuka `Events.html`)
3. **`Config/Help`** (membuka panel/halaman panduan & informasi tim)


* **Manajemen Layer (`z-index`) & Anti-Tabrakan:**
* `Bottom Navigation Bar`: `z-index: 1000`, `position: fixed; bottom: 0; left: 0; right: 0;`, dilengkapi `padding-bottom: env(safe-area-inset-bottom, 0px)` agar kompatibel penuh dengan *iframe* Cloudflare Pages dan *safe area* ponsel.
* `Tombol Melayang Refresh Data (#fabRefresh)`: `z-index: 900`. Posisi awal ditempatkan otomatis di atas *Bottom Navigation Bar* (`bottom: calc(var(--nav-height) + 14px)`). Batas geser (*drag boundary*) dikunci agar tidak pernah bisa masuk ke area navbar, serta otomatis disembunyikan saat modal detail terbuka (`body.modal-open`) atau saat berada di halaman `Config/Help`.
* `Modal Detail (#detailModal)`: `z-index: 1100` (tampil paling depan menutupi navbar saat dibuka).
* `Konten Utama (main)`: Diberi `padding-bottom: 130px` agar kartu terbawah tetap lega dan tidak tertutup navbar.



### B. Halaman / Tab `Config/Help`

* Menggunakan gaya kartu putih (`--card`) dan tipografi yang sama dengan halaman utama, berisi 3 blok informasi:
1. **Panduan Simbol & Warna Status:** Penjelasan ringkas warna *gauge bar* (Merah `<=25%`, Oranye `<=50%`, Kuning `<=75%`, Hijau `>75%`), arti badge `FULL PAID`, ikon `⛔ Kurang`, `✅ Lunas`, `💰 Lebih Bayar`, `⚙️ Diskresi`, dan `n.a`.
2. **Papan Informasi & Rekening Tim:** Area terstruktur yang mudah diedit untuk menampilkan informasi nomor rekening/QRIS pembayaran kas & event, jadwal latihan rutin, serta kontak pengurus/bendahara.
3. **Informasi Sistem:** Menampilkan versi aplikasi, mode lingkungan (*GAS Web App* / *Static Iframe*), dan stempel waktu pembaruan data terakhir.



---

Jika seluruh poin dalam rangkuman di atas sudah sesuai dengan ekspektasi Anda, kita siap masuk ke tahap penulisan kode lengkap (**`Events.gs`**, **`Events.html`**, dan penyesuaian *Bottom Navigation Bar* pada **`Index.html`** & **`Code.gs`**).
