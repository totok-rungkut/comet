# Comet Administrator

Aplikasi administrasi iuran tim Cheerleader SMPN 17 Surabaya berbasis Google Apps Script dan Google Sheets.

## Acuan kanonis

Baca **[SSOT.md](SSOT.md)** untuk arsitektur aktual, daftar modul, sumber data, aturan bisnis, route/API, akses, unggah avatar, serta alur pengembangan dan deployment. SSOT menggantikan spesifikasi implementasi yang tersebar atau sudah usang di dokumen lain.

## Modul

- Fee Coach — `Index.html` + `Code.js`
- General Events — `Event.html` + `Events.js`
- Config/Help — `Help.html`
- Input jurnal — dari tab Config/Help web app dengan kredensial; dialog spreadsheet tetap tersedia sebagai alternatif (`Help.html`, `JournalEntry.js`, `JournalEntryDialog.html`)
- Upload avatar — `AvatarUploadDialog.html` + `AvatarUpload.js`

Web app: `/exec`; halaman awal dapat dipilih dengan `?page=events`, `?page=help`, atau `?page=avatar`. Endpoint baca JSON: `?api=1&type=feecoach|events|info|all`.

## Sinkronisasi

Project lokal dikelola dengan `clasp` dan Git. File Apps Script lokal memakai `.js`; jangan membuat duplikat `.gs`. Untuk push/deploy produksi, ikuti langkah aman di [SSOT.md](SSOT.md) dan ID deployment yang dikunci di `gemini.md`.
