/**
 * ============================================================================
 *  GENERAL EVENTS (Iuran & Kegiatan) - Cheerleader Team SMPN 17 Surabaya
 *  File    : Events.gs (backend modul General Events)
 *  Versi   : 1.5.5
 *  Author:  Claude Nittoprima & Gemini Totok
 * ============================================================================
 *
 *  TUJUAN
 *  Memantau iuran event yang bersifat ONE-TIME CHARGE (bukan langganan seperti
 *  Fee Coach): per event, siapa wajib bayar, berapa terkumpul, siapa yang kurang.
 *
 *  SUMBER DATA (header dideteksi otomatis)
 *  Urutan pencarian tiap sumber: (1) named range bernama sama, (2) named range dengan
 *  nama sama tanpa memperhatikan huruf besar/kecil, (3) rentang cadangan terbuka ke bawah
 *  (EVENTS_CONFIG.FALLBACK). CATATAN: nama 'Table' hasil Format as table TIDAK dikenali
 *  getRangeByName; hanya named range (Data > Named ranges) yang dikenali.
 *  1. Table_Events     : KODE | NAMA BIAYA | Status | TAGIHAN. Hanya Status 'Active'.
 *  2. Table_mbrTick    : dua tata letak dikenali otomatis.
 *                        a) MATRIKS (kolom 'Peserta'/'NAMA'): satu baris per anak, kolom per KODE;
 *                           sel bertanda (checkbox TRUE / x / v / 1) = wajib bayar.
 *                           Cocok untuk Note diskresi karena menempel di sel sumber.
 *                        b) DAFTAR (tanpa kolom nama): nama peserta tertulis di bawah header KODE.
 *  3. Jurnal_Iuran     : Tanggal | NAMA | KODE | DESCRIPTION | TRX_ID | CASHIN | CASHOUT | Saldo | REC | Keterangan
 *                        Hanya CASHIN yang dihitung (transfer juga tercatat sebagai CASHIN).
 *                        CASHOUT diabaikan. Kolom tanggal dipetakan dengan posisi
 *                        (header kolom tanggal berisi tanggal, bukan label).
 *  4. Table_EventAdj   : OPSIONAL. KODE | NAMA | TAGIHAN | ALASAN. Satu baris per
 *                        pengecualian; TAGIHAN menggantikan iuran standar (0 = dibebaskan).
 *  5. Daftar member    : memakai readMembersSource_() dari Code.gs (nama lengkap, status).
 *
 *  ATURAN HITUNG (per peserta per event)
 *  - tagihan = TAGIHAN dari Table_EventAdj bila ada, selain itu TAGIHAN standar event.
 *  - bayar   = jumlah CASHIN dengan pasangan KODE + NAMA (nama dinormalisasi). Cicilan dijumlah.
 *  - kurang  = max(tagihan - bayar, 0); lebih = max(bayar - tagihan, 0).
 *  - Status  : LUNAS | KURANG | LEBIH | BEBAS (tagihan 0 dan bayar 0).
 *  - Event  : target = jumlah tagihan semua peserta;
 *             terkumpul = jumlah min(bayar, tagihan) per peserta (lebih bayar tidak menutupi kurang);
 *             persen = terkumpul / target;
 *             fullPaid = ada peserta dan tidak ada yang kurang.
 *  - Gauge  : <=25 red, <=50 orange, <=75 amber, >75 green.
 *  - Urutan peserta: yang kurang dulu (kurang terbesar), lalu yang lain A-Z.
 *
 *  PERINGATAN (payload.warnings, untuk halaman Config/Help)
 *  - Setoran dengan KODE aktif tetapi nama tidak ada di daftar peserta event itu.
 *  - Setoran dengan KODE yang tidak ada di Table_Events.
 *  - Event aktif tanpa kolom di Table_mbrTick; baris Table_EventAdj yang tidak cocok.
 *
 *  UJI MANDIRI
 *  Jalankan debugEventsSummary() di editor Apps Script, lalu lihat Executions/Logs.
 *
 *  CHANGELOG
 *  v1.5.5 - minor update done, .... dst.
 *  v1.1.1 - Penyesuaian struktur tabel Jurnal_Iuran (EVENTS!J3:S, 10 kolom):
 *           TGL | NAMA | KODE | DESCRIPTION | TRX_ID | CASHIN | CASHOUT | Saldo | REC | Keterangan.
 *           * readJurnalIuran_: kode event dibaca dari header KODE (alias lama TRX tetap
 *             diterima agar data lama kompatibel). Header TRX_ID kini kode transaksi
 *             (E<yymmdd><seq>) dan tidak dipakai dashboard.
 *           * Indeks cadangan bila header tidak terdeteksi disesuaikan: CASHIN=5, KETERANGAN=9
 *             (sebelumnya 4 dan 8, yang kini menunjuk TRX_ID dan REC).
 *           * Baris header ikut dilewati bila bernilai 'KODE' selain 'TRX'.
 *           * Rentang cadangan Jurnal_Iuran diperluas dari J3:R menjadi J3:S.
 *           Selaras dengan JournalEntry.js v1.6.0 (kode transaksi otomatis, kolom
 *           description dan saldo terisi saat posting).
 *           PERHATIAN: bila named range 'Jurnal_Iuran' ada di spreadsheet, perluas
 *           ke kolom S secara manual.
 *  v1.0.2 - Fix: Table_mbrTick berbentuk matriks checkbox (DAFTAR MEMBERS!F4:M50) dibaca
 *           sebagai daftar nama, sehingga semua setoran tampil 'di luar daftar peserta'.
 *           Kini tata letak matriks dan daftar dikenali otomatis; sources memuat 'layout'.
 *  v1.0.1 - Fix: 'Table_Events' tidak ditemukan (nama Table bukan named range).
 *           Tambah pencarian tidak sensitif huruf + rentang cadangan terbuka ke bawah:
 *           Table_Events=EVENTS!B3:F, Table_mbrTick='DAFTAR MEMBERS'!R4:Z, Jurnal_Iuran=EVENTS!J3:R.
 *           Payload baru 'sources' (sumber yang dipakai tiap tabel).
 *  v1.0  - Rilis awal backend: getEventsDashboardData(), debugEventsSummary().
 *
 *  BACKLOG
 *  - Halaman Events.html, Bottom Navigation Bar, halaman Config/Help.
 *  - Cache hasil dan avatar bersama dengan Fee Coach.
 * ============================================================================
 */

const EVENTS_VERSION = '1.5.5';
var EVENTS_SOURCES_ = {};

const EVENTS_CONFIG = {
  TABLE_EVENTS: 'Table_Events',
  TABLE_MBRTICK: 'Table_mbrTick',
  TABLE_JURNAL: 'Jurnal_Iuran',
  TABLE_ADJ: 'Table_EventAdj',
  ACTIVE_STATUS: 'ACTIVE',
  MAX_WARNINGS: 50,
  // Rentang cadangan (terbuka ke bawah) bila named range tidak ada
  FALLBACK: {
    'Table_Events':  { sheet: 'EVENTS', a1: 'B3:F' },
    'Table_mbrTick': { sheet: 'DAFTAR MEMBERS', a1: 'R4:Z' },
    'Jurnal_Iuran':  { sheet: 'EVENTS', a1: 'J3:S' }
  }
};

/* ========================= ENTRY POINT ========================= */

function getEventsDashboardData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const warnings = [];
  EVENTS_SOURCES_ = {};

  const master = readEventsMaster_(ss);
  const ticks = readMbrTick_(ss, master.allCodes);
  const payments = readJurnalIuran_(ss);
  const adj = readEventAdj_(ss, warnings);

  const memberByKey = {};
  (readMembersSource_(ss) || []).forEach(m => { memberByKey[m.namaKey] = m; });

  const participantMetas = {};
  const participantSetByCode = {};
  const events = [];
  let diskresiTotal = 0;

  master.active.forEach(ev => {
    const names = ticks[ev.kode];
    if (!names) warnings.push('Event ' + ev.kode + ' tidak punya kolom daftar peserta di ' + EVENTS_CONFIG.TABLE_MBRTICK + '.');

    const parts = [];
    let target = 0;
    let terkumpul = 0;
    let totalKurang = 0;
    let totalLebih = 0;
    let diskresiCount = 0;
    participantSetByCode[ev.kode] = {};

    (names || []).forEach(p => {
      participantSetByCode[ev.kode][p.key] = true;

      const pay = payments.byKey[ev.kode + '|' + p.key] || { total: 0, tx: [] };
      const a = adj[ev.kode + '|' + p.key] || null;
      const tagihan = a ? a.tagihan : ev.tagihan;
      const bayar = pay.total;
      const selisih = tagihan - bayar;
      const kurang = selisih > 0 ? selisih : 0;
      const lebih = selisih < 0 ? -selisih : 0;

      let stat = 'LUNAS';
      if (tagihan === 0 && bayar === 0) stat = 'BEBAS';
      else if (kurang > 0) stat = 'KURANG';
      else if (lebih > 0) stat = 'LEBIH';

      target += tagihan;
      terkumpul += Math.min(bayar, tagihan);
      totalKurang += kurang;
      totalLebih += lebih;
      if (a) diskresiCount++;

      const meta = memberByKey[p.key] || {
        namaKey: p.key, namaSingkat: p.raw, namaLengkap: p.raw, statusMember: 'Active', statusBucket: 'active'
      };
      participantMetas[p.key] = meta;

      parts.push({
        nama: meta.namaSingkat,
        namaLengkap: meta.namaLengkap,
        statusBucket: meta.statusBucket,
        tagihan: tagihan,
        tagihanStd: ev.tagihan,
        bayar: bayar,
        kurang: kurang,
        lebih: lebih,
        stat: stat,
        diskresi: a ? { alasan: a.alasan || 'Penyesuaian (tanpa catatan)' } : null,
        transactions: pay.tx.slice().reverse()
      });
    });

    parts.sort((x, y) => {
      const xk = x.kurang > 0, yk = y.kurang > 0;
      if (xk !== yk) return xk ? -1 : 1;
      if (xk && x.kurang !== y.kurang) return y.kurang - x.kurang;
      return x.nama.localeCompare(y.nama, 'id', { sensitivity: 'base' });
    });

    let persen = 0;
    if (target > 0) persen = Math.round(terkumpul / target * 1000) / 10;
    else if (parts.length > 0) persen = 100;

    diskresiTotal += diskresiCount;
    events.push({
      kode: ev.kode,
      nama: ev.nama,
      tagihan: ev.tagihan,
      peserta: parts.length,
      target: target,
      terkumpul: terkumpul,
      kurang: totalKurang,
      lebih: totalLebih,
      persen: persen,
      gauge: gaugeTier_(persen),
      fullPaid: parts.length > 0 && totalKurang === 0,
      diskresiCount: diskresiCount,
      participants: parts
    });
  });

  // Setoran yatim / KODE tidak dikenal
  Object.keys(payments.byKey).forEach(k => {
    const p = payments.byKey[k];
    if (master.allCodes.indexOf(p.kode) === -1) {
      warnings.push('KODE tidak dikenal di jurnal: ' + p.kode + ' (' + p.nama + ', Rp ' + p.total + ').');
    } else if (participantSetByCode[p.kode] && !participantSetByCode[p.kode][normalizeNameKey_(p.nama)]) {
      warnings.push('Setoran di luar daftar peserta: ' + p.nama + ' (' + p.kode + ', Rp ' + p.total + ').');
    }
  });

  const avatars = getMemberAvatarsBase64_(Object.keys(participantMetas).map(k => participantMetas[k]));

  return {
    version: EVENTS_VERSION,
    updatedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd MMM yyyy, HH:mm') + ' WIB',
    diskresiCount: diskresiTotal,
    events: events,
    sources: EVENTS_SOURCES_,
    avatars: avatars,
    warnings: warnings.slice(0, EVENTS_CONFIG.MAX_WARNINGS)
  };
}

/** Uji mandiri: ringkasan per event di log (bandingkan dengan hitungan manual). */
function debugEventsSummary() {
  const d = getEventsDashboardData();
  d.events.forEach(e => {
    Logger.log([e.kode, e.peserta + ' org', 'target ' + e.target, 'terkumpul ' + e.terkumpul,
      'kurang ' + e.kurang, e.persen + '% ' + e.gauge, e.fullPaid ? 'FULL PAID' : ''].join(' | '));
  });
  Logger.log('Sumber: ' + JSON.stringify(d.sources));
  Logger.log('Warnings: ' + JSON.stringify(d.warnings));
}

/* ========================= PEMBACA TABEL ========================= */

function readEventsMaster_(ss) {
  const t = getTableValues_(ss, EVENTS_CONFIG.TABLE_EVENTS, true);
  const hdr = findHeaderRow_(t.values, [['KODE'], ['NAMA BIAYA'], ['TAGIHAN']]);
  if (!hdr) throw new Error("Header KODE / NAMA BIAYA / TAGIHAN tidak ditemukan di '" + EVENTS_CONFIG.TABLE_EVENTS + "'.");

  const cKode = colIndex_(hdr.up, ['KODE'], 0);
  const cNama = colIndex_(hdr.up, ['NAMA BIAYA'], 1);
  const cStatus = colIndex_(hdr.up, ['STATUS'], -1);
  const cTagihan = colIndex_(hdr.up, ['TAGIHAN'], 3);

  const all = [];
  const active = [];
  for (let r = hdr.row + 1; r < t.values.length; r++) {
    const row = t.values[r];
    const kode = normalizeKode_(row[cKode]);
    if (!kode) continue;
    const status = cStatus === -1 ? EVENTS_CONFIG.ACTIVE_STATUS : String(row[cStatus] || '').trim().toUpperCase();
    all.push(kode);
    if (status === EVENTS_CONFIG.ACTIVE_STATUS) {
      active.push({
        kode: kode,
        nama: String(row[cNama] || '').trim() || kode,
        tagihan: toNumber_(row[cTagihan])
      });
    }
  }
  return { allCodes: all, active: active };
}

function readMbrTick_(ss, allCodes) {
  const t = getTableValues_(ss, EVENTS_CONFIG.TABLE_MBRTICK, true);

  let headerRow = -1;
  const limit = Math.min(t.values.length, 5);
  for (let r = 0; r < limit && headerRow === -1; r++) {
    if (t.values[r].some(c => allCodes.indexOf(normalizeKode_(c)) !== -1)) headerRow = r;
  }
  if (headerRow === -1) throw new Error("Header KODE event tidak ditemukan di '" + EVENTS_CONFIG.TABLE_MBRTICK + "'.");

  const header = t.values[headerRow];
  const headerUp = header.map(c => String(c === undefined || c === null ? '' : c).trim().toUpperCase());
  const cName = colIndex_(headerUp, ['PESERTA', 'NAMA', 'NAMA MEMBER'], -1);
  EVENTS_SOURCES_['Table_mbrTick layout'] = cName >= 0 ? 'matriks (kolom nama: ' + header[cName] + ')' : 'daftar nama per KODE';

  const result = {};
  for (let c = 0; c < header.length; c++) {
    const kode = normalizeKode_(header[c]);
    if (c === cName || !kode || allCodes.indexOf(kode) === -1) continue;

    const seen = {};
    const list = [];
    for (let r = headerRow + 1; r < t.values.length; r++) {
      const cell = t.values[r][c];
      let raw;
      if (cName >= 0) {
        if (!isMarked_(cell)) continue;
        raw = String(t.values[r][cName] === undefined || t.values[r][cName] === null ? '' : t.values[r][cName]).trim();
      } else {
        if (typeof cell === 'boolean') continue;
        raw = String(cell === undefined || cell === null ? '' : cell).trim();
      }
      if (!raw || raw.charAt(0) === '#') continue;
      const key = normalizeNameKey_(raw);
      if (!key || isExcludedName_(key) || seen[key]) continue;
      seen[key] = true;
      list.push({ raw: raw, key: key });
    }
    result[kode] = list;
  }
  return result;
}

/** Sel penanda matriks: checkbox TRUE, angka bukan 0, atau x / v / ya. */
function isMarked_(v) {
  if (v === true) return true;
  if (typeof v === 'number') return v !== 0;
  const s = String(v === undefined || v === null ? '' : v).trim().toUpperCase();
  return ['TRUE', 'X', 'V', 'Y', 'YA', '1', '\u2713', '\u2714', 'OK'].indexOf(s) !== -1;
}

function readJurnalIuran_(ss) {
  const t = getTableValues_(ss, EVENTS_CONFIG.TABLE_JURNAL, true);
  const hdr = findHeaderRow_(t.values, [['NAMA'], ['KODE', 'TRX'], ['CASHIN', 'CASH-IN', 'CASH IN']]);

  let cNama = 1, cTrx = 2, cIn = 5, cKet = 9, cTgl = 0, start = 0;
  if (hdr) {
    cNama = colIndex_(hdr.up, ['NAMA'], 1);
    cTrx  = colIndex_(hdr.up, ['KODE', 'TRX'], 2);
    cIn   = colIndex_(hdr.up, ['CASHIN', 'CASH-IN', 'CASH IN'], 5);
    cKet  = colIndex_(hdr.up, ['KETERANGAN'], 9);
    cTgl  = colIndex_(hdr.up, ['TANGGAL', 'TGL'], 0);
    start = hdr.row + 1;
  }

  const byKey = {};
  for (let r = start; r < t.values.length; r++) {
    const row = t.values[r];
    const kode = normalizeKode_(row[cTrx]);
    const namaRaw = String(row[cNama] || '').trim();
    if (!kode || !namaRaw || kode === 'TRX' || kode === 'KODE') continue;

    const key = normalizeNameKey_(namaRaw);
    if (!key || isExcludedName_(key)) continue;

    const nominal = toNumber_(row[cIn]);
    if (nominal <= 0) continue;

    const k = kode + '|' + key;
    if (!byKey[k]) byKey[k] = { kode: kode, nama: namaRaw, total: 0, tx: [] };
    byKey[k].total += nominal;
    byKey[k].tx.push({
      tanggal: String(t.display[r][cTgl] || '').trim(),
      nominal: nominal,
      keterangan: String(t.display[r][cKet] || '').trim()
    });
  }
  return { byKey: byKey };
}

function readEventAdj_(ss, warnings) {
  const map = {};
  const t = getTableValues_(ss, EVENTS_CONFIG.TABLE_ADJ, false);
  if (!t) return map;

  const hdr = findHeaderRow_(t.values, [['KODE'], ['NAMA'], ['TAGIHAN']]);
  if (!hdr) {
    warnings.push("Header KODE / NAMA / TAGIHAN tidak ditemukan di '" + EVENTS_CONFIG.TABLE_ADJ + "'; diskresi diabaikan.");
    return map;
  }
  const cKode = colIndex_(hdr.up, ['KODE'], 0);
  const cNama = colIndex_(hdr.up, ['NAMA'], 1);
  const cTagihan = colIndex_(hdr.up, ['TAGIHAN'], 2);
  const cAlasan = colIndex_(hdr.up, ['ALASAN', 'KETERANGAN'], 3);

  for (let r = hdr.row + 1; r < t.values.length; r++) {
    const row = t.values[r];
    const kode = normalizeKode_(row[cKode]);
    const key = normalizeNameKey_(row[cNama]);
    if (!kode || !key) continue;
    if (String(row[cTagihan] === undefined || row[cTagihan] === null ? '' : row[cTagihan]).trim() === '') continue;

    map[kode + '|' + key] = {
      tagihan: toNumber_(row[cTagihan]),
      alasan: String(row[cAlasan] || '').trim()
    };
  }
  return map;
}

/* ============================ UTILITAS ============================ */

function getTableValues_(ss, name, required) {
  let rng = findNamedRange_(ss, name);
  let via = 'named range';

  if (!rng) {
    const fb = EVENTS_CONFIG.FALLBACK[name];
    if (fb) {
      rng = rangeFromOpenA1_(ss, fb);
      via = 'rentang cadangan ' + fb.sheet + '!' + fb.a1;
    }
  }

  if (!rng) {
    if (required) throw new Error("Sumber '" + name + "' tidak ditemukan (named range maupun rentang cadangan).");
    Logger.log("Info: sumber opsional '" + name + "' tidak ditemukan; dilewati.");
    return null;
  }

  EVENTS_SOURCES_[name] = via + ' -> ' + rng.getSheet().getName() + '!' + rng.getA1Notation();
  return { values: rng.getValues(), display: rng.getDisplayValues() };
}

function findNamedRange_(ss, name) {
  try {
    const r = ss.getRangeByName(name);
    if (r) return r;
  } catch (e) { /* lanjut */ }

  const want = String(name).toUpperCase();
  const list = ss.getNamedRanges();
  for (let i = 0; i < list.length; i++) {
    if (list[i].getName().toUpperCase() === want) return list[i].getRange();
  }
  return null;
}

/** fb = { sheet, a1: 'J3:R' } -> dari baris awal sampai baris terakhir sheet. */
function rangeFromOpenA1_(ss, fb) {
  const sh = ss.getSheetByName(fb.sheet);
  if (!sh) return null;
  const m = /^([A-Z]+)(\d+):([A-Z]+)$/.exec(fb.a1);
  if (!m) return null;
  const c1 = colToNum_(m[1]);
  const r1 = parseInt(m[2], 10);
  const c2 = colToNum_(m[3]);
  const rows = sh.getLastRow() - r1 + 1;
  if (rows < 1) return null;
  return sh.getRange(r1, c1, rows, c2 - c1 + 1);
}

function colToNum_(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n;
}

/** Cari baris header dalam 5 baris pertama yang memuat semua grup alias. */
function findHeaderRow_(values, mustHave) {
  const limit = Math.min(values.length, 5);
  for (let r = 0; r < limit; r++) {
    const up = values[r].map(c => String(c === undefined || c === null ? '' : c).trim().toUpperCase());
    const ok = mustHave.every(aliases => up.some(h => aliases.indexOf(h) !== -1));
    if (ok) return { row: r, up: up };
  }
  return null;
}

function colIndex_(up, aliases, fallback) {
  const i = up.findIndex(h => aliases.indexOf(h) !== -1);
  return i === -1 ? fallback : i;
}

function normalizeKode_(val) {
  return String(val === undefined || val === null ? '' : val).trim().toUpperCase();
}

function gaugeTier_(persen) {
  if (persen <= 25) return 'red';
  if (persen <= 50) return 'orange';
  if (persen <= 75) return 'amber';
  return 'green';
}