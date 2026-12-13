/**
 * Dialog input transfer dan posting ke Jurnal Fee Coach / Jurnal_Iuran.
 * Fee Coach: nominal transfer disimpan di TF-IN. Events: CASHIN menyimpan
 * semua setoran masuk dan TRX harus berisi kode event.
 */
const JOURNAL_ENTRY_CONFIG = {
  FEE_SHEET: 'Jurnal',
  FEE_HEADER_ROW: 4,
  EVENTS_SHEET: 'EVENTS',
  EVENTS_FALLBACK_HEADER_ROW: 3,
  MONTHS: ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGT', 'SEP', 'OKT', 'NOV', 'DES']
};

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
        t.sheet.getRange(start, t.startCol, t.rows.length, t.width).setValues(t.rows);
        written.push({ sheet: t.sheet, start: start, rows: t.rows.length, col: t.startCol, width: t.width });
      });
    } catch (err) {
      written.forEach(w => w.sheet.getRange(w.start, w.col, w.rows, w.width).clearContent());
      throw err;
    }

    return {
      ok: true,
      message: 'Transfer berhasil diposting ke ' + targets.map(t => t.label).join(' dan ') + '.',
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
      return { type: type, amount: amount, eventCode: code };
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
    cashIn: ['CASHIN', 'CASH IN'], tfIn: ['TFIN', 'TF IN'], note: ['KETERANGAN']
  });
  ['date', 'trx', 'name', 'month', 'year', 'tfIn', 'note'].forEach(k => {
    if (cols[k] < 0) throw new Error("Kolom " + k + " tidak ditemukan pada header sheet 'Jurnal' baris " + headerRow + '.');
  });

  const width = lastCol;
  const rows = allocations.map(a => {
    const row = Array(width).fill('');
    row[cols.date] = entry.date;
    row[cols.trx] = entry.reference;
    row[cols.name] = entry.name;
    row[cols.month] = a.month;
    row[cols.year] = entry.year;
    if (cols.cashIn >= 0) row[cols.cashIn] = 0;
    row[cols.tfIn] = a.amount;
    if (cols.note >= 0) row[cols.note] = entry.transferSummary;
    return row;
  });
  return {
    label: 'Jurnal Fee Coach', sheet: sheet, rows: rows, startCol: 1, width: width,
    dataStartRow: headerRow + 1, keyCols: [cols.date, cols.name, cols.month, cols.year, cols.tfIn]
  };
}

function prepareEventsJournalRows_(ss, entry, allocations) {
  const sheet = ss.getSheetByName(JOURNAL_ENTRY_CONFIG.EVENTS_SHEET);
  if (!sheet) throw new Error("Sheet 'EVENTS' tidak ditemukan untuk jurnal kegiatan.");
  const startCol = 10; // fallback J3:R pada Events.js
  const width = 9;
  const headerRow = JOURNAL_ENTRY_CONFIG.EVENTS_FALLBACK_HEADER_ROW;
  const headers = sheet.getRange(headerRow, startCol, 1, width).getDisplayValues()[0];
  const cols = journalColumnMap_(headers, {
    date: ['TANGGAL', 'TGL'], name: ['NAMA'], trx: ['TRX'], cashIn: ['CASHIN', 'CASH IN'],
    cashOut: ['CASHOUT', 'CASH OUT'], note: ['KETERANGAN']
  });
  // Events.js memakai J sebagai tanggal pada layout cadangan J3:R, meskipun
  // header tanggal di sheet bisa berupa tanggal contoh, bukan kata "TANGGAL".
  if (cols.date < 0) cols.date = 0;
  ['name', 'trx', 'cashIn', 'note'].forEach(k => {
    if (cols[k] < 0) throw new Error("Header jurnal kegiatan tidak memiliki kolom " + k + ' pada EVENTS!J3:R.');
  });

  const rows = allocations.map(a => {
    const row = Array(width).fill('');
    row[cols.date] = entry.date;
    row[cols.name] = entry.name;
    row[cols.trx] = a.eventCode;
    row[cols.cashIn] = a.amount;
    if (cols.cashOut >= 0) row[cols.cashOut] = 0;
    if (cols.note >= 0) row[cols.note] = entry.transferSummary;
    return row;
  });
  return {
    label: 'Jurnal Events', sheet: sheet, rows: rows, startCol: startCol, width: width,
    dataStartRow: headerRow + 1, keyCols: [cols.date, cols.name, cols.trx, cols.cashIn]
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
