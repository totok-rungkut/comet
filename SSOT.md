# Comet Administrator - Single Source of Truth

Dokumen ini adalah acuan kanonis untuk **perilaku aplikasi yang saat ini diterapkan di source lokal**. Jika `README.md`, `arsitektur.md`, komentar lama di kode, atau catatan lain berbeda dengan dokumen ini, gunakan kode saat ini dan SSOT ini. Perbarui dokumen ini saat mengubah kontrak data, alur aplikasi, akses, atau deployment.

## 1. Tujuan dan cakupan

Comet Administrator adalah aplikasi Google Apps Script yang membaca Google Sheets untuk menampilkan administrasi iuran tim Cheerleader SMPN 17 Surabaya. Aplikasi mencakup Fee Coach, General Events, Config/Help, pencatatan alokasi transfer dari web app dan dialog spreadsheet, serta pengunggahan avatar anggota.

Tidak ada login umum untuk membuka dashboard. Web app diatur untuk dapat diakses siapa pun secara anonim dan berjalan sebagai akun yang melakukan deployment. Fitur posting jurnal memiliki autentikasi tersendiri: hanya pengguna dengan kredensial pada named range `rng_credential` yang dapat memperoleh token sesi untuk mengirim jurnal. Fungsi server lain yang dipanggil dari halaman publik tetap harus dianggap dapat diakses publik; mutasi jurnal memakai izin akun deploy dan memvalidasi token sesi di server.

## 2. Source dan struktur modul

| File | Tanggung jawab |
| --- | --- |
| `Code.js` | Router `doGet`, endpoint JSON, menu spreadsheet, data Fee Coach, sumber anggota, avatar untuk tampilan, utilitas normalisasi, dan `getAppInfo`. |
| `Events.js` | Membaca master kegiatan, daftar peserta, jurnal setoran, penyesuaian, lalu menghitung ringkasan Events dan peringatan data. |
| `JournalEntry.js` | Menu/dialog transfer, validasi alokasi, dan penulisan baris ke jurnal Fee Coach dan Events. |
| `AvatarUpload.js` | Daftar peserta Active, otorisasi awal Drive, validasi gambar, penggantian file avatar di Drive. |
| `Index.html` | Shell aplikasi, UI Fee Coach, navigasi bawah, modal detail, refresh, dan pemuatan lazy tab. |
| `Event.html` | Partial UI General Events; di-include oleh `Index.html`. |
| `Help.html` | Partial Config/Help; papan informasi, panduan status, informasi sistem, warnings, akses avatar, dan form jurnal web app. |
| `JournalEntryDialog.html` | Form input transfer dan beberapa alokasi dengan verifikasi kredensial; dibuka dari menu spreadsheet. |
| `AvatarUploadDialog.html` | Halaman mandiri `?page=avatar`, kamera/file picker, center-crop dan kompresi JPEG 128 x 128. |
| `appsscript.json` | Runtime V8, timezone `Asia/Bangkok`, OAuth scopes, konfigurasi web app anonim. |
| `.clasp.json`, `.claspignore`, `.gitignore` | Sinkronisasi clasp, filter file push, dan file lokal yang diabaikan. |

Nama `Event.html` sengaja tunggal agar tidak bentrok dengan `Events.js` saat sinkronisasi clasp. Tidak ada `css.html` dalam struktur source saat ini; styling utama berada di `Index.html`, styling partial pada `Event.html`, `Help.html`, dan dialog masing-masing.

## 3. Router dan cara membuka aplikasi

- `GET /exec` membuka tab Fee Coach.
- `?page=events` / `?page=event` membuka tab Events sebagai tab awal.
- `?page=help` / `?page=config` membuka tab Help sebagai tab awal.
- `?page=avatar` membuka halaman mandiri penggantian foto.
- `?api=1&type=feecoach|events|info|all` mengembalikan JSON melalui `ContentService`.
- Fungsi HTML Service dipanggil dengan `google.script.run`.
- Ketiga tab utama adalah Fee Coach, General Events, dan Config/Help. Events dimuat saat dibuka; data Fee Coach dimuat saat aplikasi mulai. Tombol refresh memuat ulang data tab aktif.
- Tautan penggantian foto hanya ditampilkan sebagai teks kecil di Help: "Anda bisa mengganti profile picture dengan klik disini". URL produksi avatar di Help mengarah ke deployment `/exec?page=avatar`.

## 4. Sumber data Google Sheets

### Anggota

Urutan sumber `readMembersSource_()`:

1. Named range pertama yang ditemukan di `data_peserta`, `table_members`, `Table_Members`.
2. Fallback `DAFTAR MEMBERS!B4:D38`.
3. Jika header tidak dikenali, pemindaian sheet mencari baris yang berisi `NAMA MEMBER` dan `STATUS`.

Header nama/status/nama lengkap dikenali berdasarkan teks; status Active, Inactive, dan X-tra dikenali eksplisit. Status kosong atau nilai status lain saat ini masuk bucket Active secara default. Nama dinormalisasi dengan trim, spasi tunggal, dan huruf kapital. Anggota duplikat dan nama administratif (mis. ADMIN, COACH, TOTAL) dilewati. Sumber ini dipakai bersama oleh Fee Coach, Events, pencatatan jurnal, dan upload avatar.

### Fee Coach

- Named range `tagihan_feecoach`: standar sesi dan nominal tagihan per bulan; nilai fallback per sesi adalah Rp15.000.
- Sheet `FEE COACH`: nilai aktual tagihan, dengan baris header bulan di 3, subheader jenis nilai di 4, data mulai 5. Kolom `TAGIHAN` adalah tagihan aktual.
- `=NA()`/nilai `#N/A` pada tagihan berarti bulan sebelum bergabung: status `NA`, tidak dihitung sebagai kurang atau lebih jika belum ada pembayaran.
- Sheet `Jurnal`, header di baris 4. Pemasukan bulanan dihitung dari `CASH-IN + TF-IN`; bulan/tahun dibaca dari kolom jurnal. Detail transaksi disertakan pada modal.
- Diskresi ditandai saat tagihan aktual berbeda dari standar lebih dari Rp0,50. Note sel hanya dibaca ketika anomali ditemukan. Tagihan nol dengan note berisi “cuti” ditampilkan sebagai CUTI.
- Data Fee Coach menghasilkan dataset `ALL` dan dataset per tahun yang ditemukan dalam jurnal. Tahun aktif terbaru menjadi pilihan awal; filter status awal Active.
- Status ringkasan dapat memuat LUNAS, KURANG, LEBIH, CUTI, KOSONG, dan NA.

### General Events

Konfigurasi sumber berada di `EVENTS_CONFIG` (`Events.js`):

| Data | Named range | Fallback kode saat ini |
| --- | --- | --- |
| Master kegiatan | `Table_Events` | `EVENTS!B3:F` |
| Peserta/kotak centang | `Table_mbrTick` | `DAFTAR MEMBERS!R4:Z` |
| Jurnal iuran | `Jurnal_Iuran` | `EVENTS!J3:R` |
| Penyesuaian tagihan (opsional) | `Table_EventAdj` | Tidak ada |

Named range dicari tanpa membedakan kapitalisasi. Pembaca tabel mencari baris header pada lima baris pertama. `Table_mbrTick` mendukung bentuk matriks (kolom nama + tanda checkbox TRUE/angka/x/v/ya/1/tanda centang) maupun daftar nama di bawah kode kegiatan.

- `Table_Events` memakai `KODE`, `NAMA BIAYA`, `TAGIHAN`, `STATUS`; hanya status ACTIVE yang ditampilkan. Jika kolom status tidak ditemukan, baris dianggap aktif.
- `Table_EventAdj` opsional memetakan `KODE + NAMA` ke `TAGIHAN` individual dan `ALASAN`; nominal 0 membebaskan peserta.
- Jurnal mencocokkan `TRX` sebagai kode event dan `NAMA` setelah normalisasi. Hanya `CASHIN` dihitung; `CASHOUT` diabaikan. Cicilan dijumlahkan dan rincian transaksi tersedia di modal.
- Kurang = max(tagihan - bayar, 0), lebih = max(bayar - tagihan, 0). Pengumpulan event menjumlah `min(bayar, tagihan)` per peserta, jadi kelebihan peserta tidak menutup kekurangan peserta lain.
- Target adalah total tagihan seluruh peserta. `FULL PAID` berarti ada peserta dan jumlah kekurangan nol. Daftar peserta mengurutkan yang kurang terlebih dahulu (kurang terbesar), berikutnya berdasarkan nama A-Z.
- Backend mengembalikan `sources` dan hingga 50 `warnings` untuk sumber tidak cocok, setoran di luar daftar peserta, atau kegiatan tanpa daftar peserta.

### Papan informasi

Named range opsional `Info_Tim` berisi dua kolom `LABEL | ISI`. Isinya ditampilkan di Config/Help tanpa perubahan kode.

### Kredensial input jurnal

Named range `rng_credential` harus menunjuk ke `Helper!I1:J3` (atau range dengan struktur ekuivalen) dan berisi baris header `USER | PASSWORD` serta satu baris untuk tiap pengguna yang diizinkan. Backend membaca range tersebut dari spreadsheet aktif melalui `getRangeByName('rng_credential')`; bila named range tidak ditemukan, backend mencari named range yang namanya cocok tanpa membedakan kapitalisasi. Baris pertama diperlakukan sebagai header; username dibandingkan tanpa membedakan kapitalisasi, sedangkan password dibandingkan persis setelah trim. Kredensial diverifikasi server sebelum token sesi dibuat; password tidak dikirim kembali ke browser. Lindungi sheet/range tersebut dari akses dan pengeditan yang tidak berwenang.

## 5. Aturan bisnis dan UI

### Fee Coach

Halaman utama menampilkan kartu anggota, pencarian nama, filter tahun, filter status Active/Inactive/All, urutan nama/status/nominal, badge kondisi pembayaran, badge diskresi, dan modal rincian tagihan per bulan serta jurnal. Avatar dicari dari Drive dengan kunci nama peserta; bila tidak ditemukan UI menampilkan placeholder. Avatar yang tersedia dapat dibuka ke pratinjau lebih besar dengan klik, Enter, atau Space; klik foto tidak membuka modal detail peserta. Pratinjau ditutup melalui tombol, klik latar, atau Escape.

### General Events

Kartu kegiatan berstatus awal tertutup dan dapat dibuka dengan mouse atau keyboard. Kartu menampilkan jumlah peserta, iuran per orang, target, terkumpul, progres 4 warna, dan badge FULL PAID. Klik/tap/Enter/Space pada baris peserta membuka modal avatar, nama, ringkasan tagihan, alasan diskresi, dan rincian setoran.

### Config/Help

Menampilkan informasi tim, penjelasan warna/status, versi dan waktu data, environment GAS Web App, peringatan Events, serta tautan teks kecil ke halaman avatar.

### Gaya bersama

Tema soft blue-teal dengan variabel warna di `Index.html`; font utama Inter/Fredoka dan font pendukung Ubuntu, Berkshire Swash, Varela Round. Navigasi bawah fixed berada di atas konten; modal berada di lapisan tertinggi. FAB refresh disembunyikan di Help/modal dan posisi drag dibatasi di atas navigasi bawah.

## 6. Pencatatan transfer

Input jurnal tersedia dari ikon gear pada kartu **Informasi sistem** di tab Config/Help web app. Pengguna memasukkan kredensial, lalu mengisi transfer dan satu atau lebih alokasi Fee Coach/Events dalam sesi tersebut; menutup modal mengakhiri sesi. Token disimpan pada Script Cache dengan TTL 30 menit dan diperpanjang saat posting. Backend mewajibkan token valid untuk setiap panggilan posting, terlepas dari asal UI.

Dialog spreadsheet **Comet Administrator -> Input Jurnal Transfer** tetap tersedia sebagai jalur alternatif dan memakai autentikasi/token yang sama. Pengguna tidak perlu membuka UI spreadsheet untuk entry dari web app.

- `verifyJournalCredential(username, password)` memvalidasi kredensial dan mengembalikan `{ ok, token, user, options }`.
- `closeJournalSession(token)` menghapus token dari Script Cache saat modal ditutup atau halaman ditinggalkan.
- `validateJournalSessionToken_(token)` membaca token dari Script Cache; token kosong/tidak ada ditolak, dan TTL diperpanjang saat posting.
- Callback sukses web app memvalidasi bahwa `token` serta `options.members/events/months` tersedia sebelum membuka dialog entry. Bila inisialisasi gagal, token dibersihkan dan error ditampilkan di dialog kredensial.

- Form mengambil pilihan anggota dan kegiatan aktif dari backend. Tiap transfer dapat dialokasikan ke satu atau lebih bulan Fee Coach/kode Events.
- Server memvalidasi tanggal kalender, anggota, kegiatan aktif, bulan, nominal bulat positif, dan jumlah alokasi harus tepat sama dengan total transfer.
- Fee Coach menulis nominal ke `TF-IN`, mengisi `TRX` dengan referensi opsional, serta bulan/tahun. Events menulis nominal ke `CASHIN` dan `TRX` dengan kode kegiatan.
- Ringkasan transfer yang sama disimpan di `KETERANGAN`; contoh `TF:150K; FC=100K, BASIC=30K, UNIFORM=20K; REF=...`.
- Penulisan dilindungi `DocumentLock`; validasi/pemetaan selesai sebelum menulis. Jika penulisan ke salah satu target gagal, baris yang sudah dibuat dalam transaksi tersebut dibersihkan. Pencarian slot menulis memakai blok kosong pertama pada kolom kunci jurnal.

## 7. Avatar dan akses

- Folder Drive ditentukan `CONFIG.AVATAR_FOLDER_ID`; fallback mencari/membuat folder `CometAvatars`.
- Daftar pada dropdown hanya anggota Active. Nama file hasil adalah `<NAMA_SINGKAT>.jpg`; avatar lama dengan nama/prefix peserta yang sama dipindahkan ke Trash.
- Pengguna dapat memilih kamera langsung (WebRTC, depan/belakang), fallback kamera/file picker perangkat, atau memilih gambar. Browser melakukan center-crop 1:1 dan canvas JPEG 128 x 128, kualitas 0,85. Foto diunggah otomatis setelah capture/pemilihan.
- Backend memverifikasi anggota masih Active, MIME data URL JPEG, ukuran maksimum 300 KB, dan dimensi JPEG tepat 128 x 128 dengan membaca header. Penggantian file menggunakan ScriptLock.
- `uploadMemberAvatar` tidak mensyaratkan login; ini disengaja. Siapa pun dapat mengganti avatar anggota Active mana pun. Fungsi berjalan dengan otorisasi Drive pemilik deployment.
- Jalankan `authorizeAvatarDriveAccess()` sekali dari editor Apps Script bila otorisasi Drive belum diberikan. Fungsi membuat lalu membuang file probe di folder avatar untuk memicu scope tulis.
- Web app saat ini `ANYONE_ANONYMOUS`, `USER_DEPLOYING`. `submitJournalEntry` mewajibkan token sesi yang diterbitkan oleh `verifyJournalCredential`; token divalidasi di backend sebelum lock dan penulisan sheet. Fungsi ini tetap tidak memeriksa peran Google account, jadi keamanan mutasi bergantung pada kredensial named range dan kerahasiaan token.

## 8. API backend saat ini

Fungsi publik HTML Service yang dipakai UI:

- `getFeeCoachDashboardData()`
- `getEventsDashboardData()`
- `getAppInfo()`
- `verifyJournalCredential(username, password)` / `closeJournalSession(token)`
- `getJournalEntryOptions()` / `submitJournalEntry(payload)`
- `getActiveMembersForAvatar()` / `uploadMemberAvatar(payload)`

Endpoint `?api=1` mendukung `type=feecoach`, `events`, `info`, dan `all`. Upload dilakukan melalui `google.script.run`, bukan endpoint JSON.

## 9. Konfigurasi, versi, dan perilaku deployment

Nilai versi source saat ini: aplikasi/Fee Coach `1.5.0` (`APP_VERSION`), Journal Entry `1.5.0`, Help `1.5.0`, Journal Entry dialog `1.5.0`, Events `1.0.2` (`EVENTS_VERSION`), Avatar upload `1.0.0`. Versi Events UI di komentar HTML dapat tertinggal; konstanta backend dan perilaku kode adalah rujukan implementasi.

`appsscript.json`: runtime V8, timezone `Asia/Bangkok`, scopes Drive, Spreadsheet current-only, dan container UI. `.claspignore` mengirim `.js`, `.gs`, `.html`, dan manifest. File lokal GAS menggunakan `.js`; jangan membuat duplikat `.gs`.

Aturan rilis produksi dari `gemini.md`:

1. Sinkronkan perubahan editor GAS bila relevan, lalu periksa status clasp dan hindari file `.gs` duplikat.
2. Push dengan `clasp push`.
3. Untuk deploy/update produksi, gunakan deployment ID yang sudah tercatat di `gemini.md` dengan `clasp deploy -i <ID_PRODUKSI> -d "<ringkasan>"`; jangan menjalankan `clasp deploy` tanpa `-i` tersebut karena dapat membuat URL `/exec` baru.
4. Simpan perubahan lokal dengan Git setelah rilis sesuai prosedur tim. Jangan melakukan deploy/push kecuali diminta.

## 10. Status dokumen pendamping

- `README.md` adalah halaman masuk dan ringkasan singkat; tautkan pembaca ke SSOT ini.
- `arsitektur.md` adalah blueprint historis General Events. Detail implementasi yang telah berubah atau backlog lama tidak menggantikan SSOT/kode.
- `gemini.md` memuat instruksi clasp/deployment dan ID deployment produksi; jangan menghapus ID tersebut atau mengubah alur rilis tanpa instruksi eksplisit.
- Komentar changelog di source berguna sebagai riwayat, bukan spesifikasi lengkap.

## 11. Prosedur menjaga SSOT

Saat mengubah fitur, perbarui bagian SSOT terkait bersama perubahan kode: kontrak sumber data, rumus bisnis, fungsi server, akses/otorisasi, route, perilaku UI, atau release. README tetap ringkas dan mengarah ke dokumen ini. Bila kode dan dokumen menyimpang, verifikasi kode yang benar-benar akan dirilis lalu perbaiki SSOT pada perubahan yang sama.
