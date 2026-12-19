/**
 * ============================================================================
 *  COMET ADMINISTRATOR — SPLIT TRANSFER JOURNAL ENTRY & WEB APP AUTH
 *  Nama File : JournalEntry.js (dikonversi menjadi JournalEntry.gs saat clasp push)
 *  Version   : 1.5.5
 *  Author    : Claude Nittoprima & Gemini Totok
 *  Purpose   : Menyediakan opsi dropdown anggota & event aktif, autentikasi
 *              kredensial per sesi modal dari named range 'rng_credential'
 *              (sheet 'Helper'), serta memproses transaksi transfer gabungan
 *              ke sheet 'Jurnal' dan/atau 'EVENTS' secara atomik.
 *  CHANGELOG
 *  v1.5.5 - minor update done, .... dst.
 *  v1.5.2 - Perbaikan logika penulisan jurnal untuk menghindari kesalahan kolom.
 *  v1.5.1 - Kode transaksi otomatis: C<yymm><seq> (Fee Coach) dan E<yymm><seq> (Events);
 *           seq reset tiap bulan (C260318, C260401, C260402) dan dilanjutkan dari isi sheet
 *           sehingga konsisten lintas sesi. Kode format lama diabaikan saat hitung seq.
 *           Jurnal Events: kolom DESCRIPTION diisi dari nama biaya (Table_Events); struktur
 *           diperluas menjadi J..S (10 kolom). Saldo dihitung otomatis (formula berantai
 *           atau array formula SCAN di kolom Saldo).
 *           Referensi transfer dari form kini hanya tersimpan di Keterangan.
 *  v1.5.0 - SSOT dan kontrak autentikasi entry jurnal web app dijadikan kanonis.
 *  v1.4.1 - Input jurnal web app memakai autentikasi kredensial dan token sesi;
 *           semua posting jurnal mewajibkan sesi valid.
 * ============================================================================
 */

const JOURNAL_VERSION = '1.5.5';

const JOURNAL_ENTRY_CONFIG = {
  FEE_SHEET: 'Jurnal',
  FEE_HEADER_ROW: 4,
  EVENTS_SHEET: 'EVENTS',
  EVENTS_FALLBACK_HEADER_ROW: 3,
  HELPER_SHEET: 'Helper',
  CREDENTIAL_RANGE: 'rng_credential',
  SESSION_TTL_SEC: 1800, // 30 menit maksimal per sesi modal terbuka
  MONTHS: ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGT', 'SEP', 'OKT', 'NOV', 'DES']
};

/**
 * Memverifikasi USER & PASSWORD terhadap named range 'rng_credential' (sheet 'Helper').
 * Menghasilkan token sesi sekali pakai selama modal terbuka.
 */
function verifyJournalCredential(username, password) {
  const userIn = String(username || '').trim().toLowerCase();
  const passIn = String(password || '').trim();
  if (!userIn || !passIn) {
    throw new Error('User dan password wajib diisi.');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let rng = null;
  try {
    rng = ss.getRangeByName(JOURNAL_ENTRY_CONFIG.CREDENTIAL_RANGE);
  } catch (e) {
    rng = null;
  }

  if (!rng) {
    const namedRanges = ss.getNamedRanges();
    for (let i = 0; i < namedRanges.length; i++) {
      if (namedRanges[i].getName().toLowerCase() === JOURNAL_ENTRY_CONFIG.CREDENTIAL_RANGE.toLowerCase()) {
        rng = namedRanges[i].getRange();
        break;
      }
    }
  }

  if (!rng) {
    throw new Error("Named range '" + JOURNAL_ENTRY_CONFIG.CREDENTIAL_RANGE + "' tidak ditemukan di sheet '" + JOURNAL_ENTRY_CONFIG.HELPER_SHEET + "'.");
  }

  const rows = rng.getDisplayValues();
  if (!rows || rows.length < 2) {
    throw new Error('Data kredensial kosong.');
  }

  const header = rows[0].map(h => String(h || '').trim().toUpperCase());
  let cUser = header.indexOf('USER');
  let cPass = header.indexOf('PASSWORD');
  if (cUser === -1) cUser = 0;
  if (cPass === -1) cPass = 1;

  let authenticatedUser = '';
  for (let r = 1; r < rows.length; r++) {
    const rowUser = String(rows[r][cUser] || '').trim();
    const rowPass = String(rows[r][cPass] || '').trim();
    if (!rowUser) continue;
    if (rowUser.toLowerCase() === userIn && rowPass === passIn) {
      authenticatedUser = rowUser;
      break;
    }
  }

  if (!authenticatedUser) {
    throw new Error('User atau password tidak sesuai.');
  }

  const options = getJournalEntryOptions();
  const token = Utilities.getUuid();
  const cache = CacheService.getScriptCache();
  cache.put('JRN_SESS_' + token, authenticatedUser, JOURNAL_ENTRY_CONFIG.SESSION_TTL_SEC);

  return {
    ok: true,
    token: token,
    user: authenticatedUser,
    options: options
  };
}

/** Menghanguskan sesi segera setelah modal ditutup oleh user. */
function closeJournalSession(token) {
  const clean = String(token || '').trim();
  if (clean) {
    CacheService.getScriptCache().remove('JRN_SESS_' + clean);
  }
  return { ok: true };
}

function validateJournalSessionToken_(token) {
  const clean = String(token || '').trim();
  if (!clean) {
    throw new Error('Sesi tidak valid atau sudah berakhir. Silakan masukkan kredensial kembali.');
  }
  const cache = CacheService.getScriptCache();
  const user = cache.get('JRN_SESS_' + clean);
  if (!user) {
    throw new Error('Sesi input jurnal telah kedaluwarsa atau ditutup. Silakan masukkan kredensial kembali.');
  }
  // Perpanjang TTL selama modal masih aktif dipakai
  cache.put('JRN_SESS_' + clean, user, JOURNAL_ENTRY_CONFIG.SESSION_TTL_SEC);
  return user;
}

function getJournalEntryOptions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const members = readMembersSource_(ss) || [];
  const events = readEventsMaster_(ss).active || [];
  return {
    members: members.map(m => ({ name: m.namaSingkat, fullName: m.namaLengkap, status: m.statusMember })),
    events: events.map(e => ({ code: e.kode, name: e.nama })),
    months: JOURNAL_ENTRY_CONFIG.MONTHS
  };
}

function submitJournalEntry(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Data input tidak valid.');
  validateJournalSessionToken_(payload.sessionToken);

  const lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try {
    const entry = validateJournalEntry_(payload);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const feeRows = [];
    const eventRows = [];

    entry.allocations.forEach(a => {
      if (a.type === 'FEECOACH') feeRows.push(a);
      else eventRows.push(a);
    });

    const targets = [];
    if (feeRows.length) targets.push(prepareFeeJournalRows_(ss, entry, feeRows));
    if (eventRows.length) targets.push(prepareEventsJournalRows_(ss, entry, eventRows));

    // Semua validasi dan pemetaan kolom selesai sebelum ada penulisan.
    const written = [];
    try {
      targets.forEach(t => {
        const start = findFirstEmptyJournalRow_(t.sheet, t.dataStartRow, t.startCol, t.width, t.keyCols, t.rows.length);
        const skip = t.skipCol === undefined ? -1 : t.skipCol;
        journalWriteBlock_(t.sheet, start, t.startCol, t.rows, skip, false);
        written.push({ sheet: t.sheet, start: start, rows: t.rows.length, col: t.startCol, width: t.width, skip: skip, data: t.rows });
        if (t.saldo) applySaldoFormula_(t, start);   // hanya untuk target yang masih pakai formula per baris
      });
    } catch (err) {
      written.forEach(w => journalWriteBlock_(w.sheet, w.start, w.col, w.data, w.skip, true));      throw err;
    }

    return {
      ok: true,
      message: 'Transfer berhasil diposting ke ' + 
      targets.map(t => t.label + ' [' + t.trxId + ']').join(' dan ') + '.',
      rows: entry.allocations.length
    };
  } finally {
    lock.releaseLock();
  }
}

function validateJournalEntry_(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Data input tidak valid.');
  const dateText = String(payload.date || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) throw new Error('Tanggal harus diisi.');
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) {
    throw new Error('Tanggal tidak valid.');
  }

  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Nama anak harus dipilih.');
  const total = journalAmount_(payload.total, 'Jumlah transfer');
  const reference = String(payload.reference || '').trim();
  if (!Array.isArray(payload.allocations) || payload.allocations.length === 0) throw new Error('Tambahkan minimal satu alokasi jurnal.');

  const options = getJournalEntryOptions();
  const memberKey = journalNameKey_(name);
  if (!options.members.some(m => journalNameKey_(m.name) === memberKey)) throw new Error('Nama anak tidak ditemukan di daftar anggota.');

  const eventCodes = new Set(options.events.map(e => e.code));
  const allocations = payload.allocations.map((raw, i) => {
    const type = String(raw.type || '').toUpperCase();
    const amount = journalAmount_(raw.amount, 'Nominal alokasi ' + (i + 1));
    if (type === 'FEECOACH') {
      const month = String(raw.month || '').trim().toUpperCase();
      if (JOURNAL_ENTRY_CONFIG.MONTHS.indexOf(month) === -1) throw new Error('Pilih bulan untuk alokasi Fee Coach ' + (i + 1) + '.');
      return { type: type, amount: amount, month: month };
    }
if (type === 'EVENT') {
  const code = String(raw.eventCode || '').trim().toUpperCase();
  if (!eventCodes.has(code)) throw new Error('Pilih kode event aktif untuk alokasi ' + (i + 1) + '.');
  const ev = options.events.find(e => e.code === code);
  return { type: type, amount: amount, eventCode: code, eventName: ev ? ev.name : code };
}
    throw new Error('Jenis alokasi ' + (i + 1) + ' tidak valid.');
  });

  const allocated = allocations.reduce((sum, a) => sum + a.amount, 0);
  if (allocated !== total) throw new Error('Jumlah alokasi (' + allocated + ') harus sama dengan total transfer (' + total + ').');
  return {
    date: date,
    dateText: dateText,
    year: Number(match[1]),
    name: name,
    total: total,
    reference: reference,
    allocations: allocations,
    transferSummary: buildTransferSummary_(total, allocations, reference)
  };
}

function buildTransferSummary_(total, allocations, reference) {
  let feeTotal = 0;
  const eventTotals = {};
  const eventOrder = [];
  allocations.forEach(a => {
    if (a.type === 'FEECOACH') {
      feeTotal += a.amount;
    } else {
      if (!Object.prototype.hasOwnProperty.call(eventTotals, a.eventCode)) eventOrder.push(a.eventCode);
      eventTotals[a.eventCode] = (eventTotals[a.eventCode] || 0) + a.amount;
    }
  });

  const details = [];
  if (feeTotal > 0) details.push('FC=' + formatTransferK_(feeTotal));
  eventOrder.forEach(code => details.push(code + '=' + formatTransferK_(eventTotals[code])));
  let summary = 'TF:' + formatTransferK_(total) + '; ' + details.join(', ');
  if (reference) summary += '; REF=' + reference;
  return summary;
}

function formatTransferK_(amount) {
  const inThousands = Number((amount / 1000).toFixed(3));
  return String(inThousands) + 'K';
}

function prepareFeeJournalRows_(ss, entry, allocations) {
  const sheet = ss.getSheetByName(JOURNAL_ENTRY_CONFIG.FEE_SHEET);
  if (!sheet) throw new Error("Sheet 'Jurnal' tidak ditemukan.");
  const headerRow = JOURNAL_ENTRY_CONFIG.FEE_HEADER_ROW;
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(headerRow, 1, 1, lastCol).getDisplayValues()[0];
  const cols = journalColumnMap_(headers, {
    date: ['TANGGAL', 'TGL'], trx: ['TRX'], name: ['NAMA'], month: ['BULAN'], year: ['TAHUN'],
    cashIn: ['CASHIN', 'CASH IN'], tfIn: ['TFIN', 'TF IN'], tfOut: ['TFOUT', 'TF OUT'],
    saldo: ['SALDO'], note: ['KETERANGAN']
  });
  ['date', 'trx', 'name', 'month', 'year', 'tfIn', 'saldo', 'note'].forEach(k => {
    if (cols[k] < 0) throw new Error("Kolom " + k + " tidak ditemukan pada header sheet 'Jurnal' baris " + headerRow + '.');
  });

  const dataStartRow = headerRow + 1;
  const trxId = nextJournalTrxId_(sheet, 'C', entry.dateText, dataStartRow, 1, cols.trx);
  const width = lastCol;
  const rows = allocations.map(a => {
    const row = Array(width).fill('');
    row[cols.date] = entry.date;
    row[cols.trx] = trxId;
    row[cols.name] = entry.name;
    row[cols.month] = a.month;
    row[cols.year] = entry.year;
    if (cols.cashIn >= 0) row[cols.cashIn] = 0;
    row[cols.tfIn] = a.amount;
    if (cols.tfOut >= 0) row[cols.tfOut] = 0;
    row[cols.note] = entry.transferSummary;
    return row;
  });
  return {
    label: 'Jurnal Fee Coach', sheet: sheet, rows: rows, startCol: 1, width: width, trxId: trxId,
    dataStartRow: dataStartRow, keyCols: [cols.date, cols.name, cols.month, cols.year, cols.tfIn],
    saldo: { col: cols.saldo, plus: [cols.cashIn, cols.tfIn], minus: [cols.tfOut] }
  };
}

function prepareEventsJournalRows_(ss, entry, allocations) {
  const sheet = ss.getSheetByName(JOURNAL_ENTRY_CONFIG.EVENTS_SHEET);
  if (!sheet) throw new Error("Sheet 'EVENTS' tidak ditemukan untuk jurnal kegiatan.");
  const startCol = 10; // J
  const width = 10;    // J..S: TGL NAMA KODE DESCRIPTION TRX_ID CASHIN CASHOUT Saldo REC Keterangan
  const headerRow = JOURNAL_ENTRY_CONFIG.EVENTS_FALLBACK_HEADER_ROW;
  const headers = sheet.getRange(headerRow, startCol, 1, width).getDisplayValues()[0];
  const cols = journalColumnMap_(headers, {
    date: ['TANGGAL', 'TGL'], name: ['NAMA'], kode: ['KODE'], desc: ['DESCRIPTION', 'DESKRIPSI'],
    trxId: ['TRXID'], cashIn: ['CASHIN', 'CASH IN'], cashOut: ['CASHOUT', 'CASH OUT'],
    note: ['KETERANGAN']
  });
  if (cols.date < 0) cols.date = 0; // header tanggal bisa berisi tanggal contoh
  ['name', 'kode', 'desc', 'trxId', 'cashIn', 'note'].forEach(k => {
    if (cols[k] < 0) throw new Error("Header jurnal kegiatan tidak memiliki kolom " + k + ' pada EVENTS!J3:S.');
  });

  const dataStartRow = headerRow + 1;
  const trxId = nextJournalTrxId_(sheet, 'E', entry.dateText, dataStartRow, startCol, cols.trxId);
  const rows = allocations.map(a => {
    const row = Array(width).fill('');
    row[cols.date] = entry.date;
    row[cols.name] = entry.name;
    row[cols.kode] = a.eventCode;
    row[cols.desc] = a.eventName;
    row[cols.trxId] = trxId;
    row[cols.cashIn] = a.amount;
    if (cols.cashOut >= 0) row[cols.cashOut] = 0;
    row[cols.note] = entry.transferSummary;
    return row;
  });
  return {
    label: 'Jurnal Events', sheet: sheet, rows: rows, startCol: startCol, width: width, trxId: trxId,
    dataStartRow: dataStartRow, keyCols: [cols.date, cols.name, cols.kode, cols.cashIn],
    skipCol: headers.map(journalHeaderKey_).indexOf('SALDO') // kolom yang diisi rumus spill
  };
}


/** Cari blok kosong pertama pada area jurnal, tanpa terpengaruh isi tabel lain di sheet. */
function findFirstEmptyJournalRow_(sheet, dataStartRow, startCol, width, keyCols, neededRows) {
  const scanEnd = Math.max(sheet.getLastRow(), dataStartRow - 1, dataStartRow + neededRows - 1);
  const values = sheet.getRange(dataStartRow, startCol, scanEnd - dataStartRow + 1, width).getValues();
  let emptyRun = 0;
  let runStart = dataStartRow;
  for (let r = 0; r < values.length; r++) {
    const occupied = keyCols.some(c => {
      const value = values[r][c];
      return value !== '' && value !== null && value !== undefined;
    });
    if (!occupied) {
      if (emptyRun === 0) runStart = dataStartRow + r;
      emptyRun++;
      if (emptyRun >= neededRows) return runStart;
    } else {
      emptyRun = 0;
    }
  }
  return scanEnd + 1;
}

/**
 * Kode transaksi: <prefix><yymm><seq 2 digit>, seq reset tiap bulan
 * (contoh: C260318, C260401, C260402). Seq = maks seq bulan itu di sheet + 1,
 * jadi lanjut otomatis lintas sesi. Bulan diambil dari tanggal transfer.
 * Panggil hanya di dalam DocumentLock.
 */
function nextJournalTrxId_(sheet, prefix, dateText, dataStartRow, startCol, trxColIdx) {
  const base = prefix + dateText.replace(/-/g, '').slice(2, 6); // contoh: C2603
  const last = sheet.getLastRow();
  let max = 0;
  if (last >= dataStartRow) {
    const vals = sheet.getRange(dataStartRow, startCol + trxColIdx, last - dataStartRow + 1, 1).getDisplayValues();
    const re = new RegExp('^' + base + '(\\d{2,3})$');
    vals.forEach(v => {
      const m = re.exec(String(v[0] || '').trim().toUpperCase());
      if (m) max = Math.max(max, Number(m[1]));
    });
  }
  return base + String(max + 1).padStart(2, '0');
}

/** Saldo = saldo baris atas + kolom plus - kolom minus (formula R1C1 relatif). */
function applySaldoFormula_(t, start) {
  const rel = idx => 'N(RC[' + (idx - t.saldo.col) + '])';
  const plus = t.saldo.plus.filter(i => i >= 0).map(i => '+' + rel(i)).join('');
  const minus = t.saldo.minus.filter(i => i >= 0).map(i => '-' + rel(i)).join('');
  t.sheet.getRange(start, t.startCol + t.saldo.col, t.rows.length, 1)
    .setFormulaR1C1('=N(R[-1]C)' + plus + minus);
}
/** Tulis/hapus blok baris dengan melewati satu kolom (kolom array formula). */
function journalWriteBlock_(sheet, startRow, startCol, rows, skipCol, clearOnly) {
  const n = rows.length;
  const segs = skipCol >= 0
    ? [[0, skipCol], [skipCol + 1, rows[0].length]]
    : [[0, rows[0].length]];
  segs.forEach(function (s) {
    const w = s[1] - s[0];
    if (w <= 0) return;
    const rng = sheet.getRange(startRow, startCol + s[0], n, w);
    if (clearOnly) rng.clearContent();
    else rng.setValues(rows.map(r => r.slice(s[0], s[1])));
  });
}


function journalColumnMap_(headers, aliases) {
  const normalized = headers.map(journalHeaderKey_);
  const out = {};
  Object.keys(aliases).forEach(key => {
    const wanted = aliases[key].map(journalHeaderKey_);
    out[key] = normalized.findIndex(h => wanted.indexOf(h) !== -1);
  });
  return out;
}

function journalHeaderKey_(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function journalNameKey_(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function journalAmount_(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || Math.floor(n) !== n) throw new Error(label + ' harus berupa angka bulat lebih dari nol.');
  return n;
}