/**
 * ============================================================================
 *  STATUS PEMBAYARAN FEE COACH - Cheerleader Team SMPN 17 Surabaya
 *  File    : Code.gs (backend Google Apps Script)
 *  Versi   : 1.5.5
 *  Author:  Claude Nittoprima & Gemini Totok
 * ============================================================================
 *
 *  TUJUAN
 *  Web app untuk memantau status pembayaran fee coach per member:
 *  tagihan vs setoran (sheet Jurnal), lengkap dengan rincian per bulan.
 *
 *  SUMBER DATA
 *  1. Named range 'tagihan_feecoach'  -> STANDAR tagihan per bulan
 *     (kolom: BULAN | JUMLAH SESI | NILAI). Tarif: Rp 15.000 / kehadiran.
 *  2. Sheet 'FEE COACH' (kolom TAGIHAN per bulan) -> ANGKA AKTUAL, dibaca apa adanya.
 *  3. Sheet 'Jurnal' (Cash-In + TF-In) -> SETORAN.
 *  4. Sheet 'DAFTAR MEMBERS' / named range data_peserta, table_members -> daftar member.
 *  5. Folder Drive avatar (AVATAR_FOLDER_ID, fallback AVATAR_FOLDER_NAME).
 *
 *  ATURAN DISKRESI (anomali, mis. masuk tengah sesi atau cuti)
 *  - Anomali = nilai sel TAGIHAN di FEE COACH berbeda dari standar named range
 *    (selisih > ANOMALY_TOLERANCE).
 *  - Alasan diambil dari Note sel (Shift+F2). getNote() dipanggil LAZY, hanya
 *    saat anomali ditemukan (+/- 0,3% sel).
 *  - Sel = 0 dan note memuat kata "cuti"  -> status CUTI.
 *  - Sel = 0 tanpa kata "cuti"            -> KOSONG (tampil sebagai penyesuaian).
 *  - Anomali tanpa note -> label "Penyesuaian (tanpa catatan)".
 *
 *  KONSTANTA TERKUNCI (jangan diubah tanpa kesepakatan)
 *  - AVATAR_FOLDER_ID, AVATAR_FOLDER_NAME, NAMED_RANGE_TAGIHAN
 *
 *  ATURAN PESERTA BARU (n/a)
 *  - Bulan sebelum peserta bergabung: sel TAGIHAN di FEE COACH diisi =NA().
 *  - Backend mendeteksi '#N/A' -> bulan ditandai n/a: tidak ditagih, tidak dihitung
 *    kurang, dan BUKAN anomali/diskresi.
 *  - Jika ada setoran di bulan n/a, tagihan dianggap 0 sehingga muncul sebagai Lebih.
 *
 *  CHANGELOG
 *  v1.5.5 - minor update done, .... dst.
 *  v1.5.1 - Menampilkan versi modul Journal pada informasi sistem.
 *  v1.5.0 - Entry jurnal web app berbasis kredensial dengan token sesi;
 *           SSOT diperbarui untuk kontrak autentikasi dan alur posting.
 *  v1.4.1 - Input jurnal dari web app dengan verifikasi kredensial dan sesi terbatas.
 *  v1.4.0 - Modul upload foto profil anggota Active via kamera/galeri (128x128).
 *           Tautan Help membuka URL /exec?page=avatar secara absolut.
 *           Scope Drive ditambahkan untuk menyimpan avatar ke folder CometAvatars.
 *  v1.2.3 - Daftar member: tambah kandidat 'Table_Members'; rentang cadangan B4:D37 -> B4:D38
 *           (agar Salwa di baris 38 ikut terbaca). Dipakai bersama modul Events.gs.
 *  v1.2.2 - Perbaikan UI saja (filter tahun, panel filter, badge diskresi, mobile); backend tidak berubah.
 *  v1.2.1 - Perbaikan UI saja (lihat Index.html); tidak ada perubahan logika backend.
 *  v1.2  - Dukungan =NA() di sheet FEE COACH: bulan n/a (status 'NA', tagihan/bayar null).
 *        - Perbaikan label UI dan tata letak (lihat Index.html).
 *  v1.1  - Fitur diskresi: deteksi override tagihan di FEE COACH + alasan dari Note.
 *        - Status baru CUTI; field sesi/sesiStandar/diskresi di data bulanan.
 *        - FEE COACH dibaca apa adanya (tidak lagi ditimpa named range).
 *        - NAMED_RANGE_TAGIHAN direvisi: 'tagihan_feecoach' (sebelumnya 'tagihan_feecouch').
 *        - Fix: nama dikecualikan (ADMIN, COACH, dst.) -> continue; hanya TOTAL yang break.
 *        - Log peringatan jika named range tidak ditemukan.
 *        - Payload baru: tarifPerSesi, diskresiCount (untuk header UI).
 *        - Header UI baru (tema soft blue-teal) - lihat Index.html.
 *  v1.0  - Rilis awal: dashboard status, filter tahun/status, avatar base64, modal detail.
 *
 *  BACKLOG (belum dikerjakan)
 *  - Avatar lazy-load + cache/thumbnail (risiko payload besar).
 *  - Dimensi tahun pada tagihan; mode "Semua Tahun" masih menjumlah lintas tahun.
 *  - Urutan sort awal dan default urutan status.
 * ============================================================================
 */

const APP_VERSION = '1.5.5';

const CONFIG = {
  SHEET_JURNAL: 'Jurnal',
  SHEET_FEE_COACH: 'FEE COACH',
  SHEET_MEMBERS: 'DAFTAR MEMBERS',
  DEFAULT_MEMBERS_A1: 'B4:D38',
  MEMBER_RANGE_NAMES: ['data_peserta', 'table_members', 'Table_Members'],
  NAMED_RANGE_TAGIHAN: 'tagihan_feecoach',
  AVATAR_FOLDER_ID: '1gu4XjXNdYTvflCF921p8eAUkCeUIVqK0',
  AVATAR_FOLDER_NAME: 'CometAvatars',
  TARIF_PER_SESI: 15000,
  ANOMALY_TOLERANCE: 0.5,
  JURNAL_HEADER_ROW: 4,
  FEE_HEADER_MONTH_ROW: 3,
  FEE_HEADER_SUB_ROW: 4,
  FEE_DATA_START_ROW: 5,
  EXCLUDED_STATUSES: ['OTHERS', 'OTHER'],
  EXCLUDED_NAMES: ['ADMIN', 'PRIVE', 'COACH', 'TOTAL', '']
};

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};

  // Halaman mandiri unggah avatar untuk anggota Active.
  if (String(params.page || '').trim().toLowerCase() === 'avatar') {
    return HtmlService.createTemplateFromFile('AvatarUploadDialog').evaluate()
      .setTitle('Foto Profil Anggota - Comet Cheerleader')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  if (String(params.api || '') === '1') {
    const type = String(params.type || 'feecoach').trim().toLowerCase();
    let payload;
    if (type === 'events') {
      payload = typeof getEventsDashboardData === 'function' ? getEventsDashboardData() : { error: 'Events module not found' };
    } else if (type === 'info') {
      payload = getAppInfo();
    } else if (type === 'all') {
      payload = {
        feeCoach: getFeeCoachDashboardData(),
        events: typeof getEventsDashboardData === 'function' ? getEventsDashboardData() : null,
        appInfo: getAppInfo()
      };
    } else {
      payload = getFeeCoachDashboardData();
    }
    return ContentService
      .createTextOutput(JSON.stringify(payload))
      .setMimeType(ContentService.MimeType.JSON);
  }

  const rawPage = String(params.page || '').trim().toLowerCase();
  let initialTab = 'feecoach';
  if (rawPage === 'events' || rawPage === 'event') initialTab = 'events';
  else if (rawPage === 'help' || rawPage === 'config') initialTab = 'help';

  const tpl = HtmlService.createTemplateFromFile('Index');
  tpl.initialTab = initialTab;

  return tpl.evaluate()
    .setTitle('Comet Administrator — Fee Coach & Events')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** Menu input jurnal pada spreadsheet yang terikat ke project ini. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Comet Administrator')
    .addItem('Input Jurnal Transfer', 'showJournalEntryDialog')
    .addToUi();
}

function showJournalEntryDialog() {
  const html = HtmlService.createHtmlOutputFromFile('JournalEntryDialog')
    .setWidth(760)
    .setHeight(720);
  SpreadsheetApp.getUi().showModalDialog(html, 'Input Jurnal Transfer');
}

function getAppInfo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const info = [];
  let rng = null;

  try {
    rng = ss.getRangeByName('Info_Tim');
  } catch (e) {
    rng = null;
  }
  if (!rng) {
    const namedRanges = ss.getNamedRanges();
    for (let i = 0; i < namedRanges.length; i++) {
      if (namedRanges[i].getName().toUpperCase() === 'INFO_TIM') {
        rng = namedRanges[i].getRange();
        break;
      }
    }
  }

  if (rng) {
    const rows = rng.getDisplayValues();
    rows.forEach((row, idx) => {
      const label = String(row[0] || '').trim();
      const value = String(row.length > 1 ? (row[1] || '') : '').trim();
      if (!label && !value) return;
      if (idx === 0 && label.toUpperCase() === 'LABEL' && value.toUpperCase() === 'ISI') return;
      info.push({ label: label, value: value });
    });
  }

  return {
    version: APP_VERSION,
    eventsVersion: typeof EVENTS_VERSION !== 'undefined' ? EVENTS_VERSION : '-',
    journalVersion: typeof JOURNAL_VERSION !== 'undefined' ? JOURNAL_VERSION : '-',
    env: 'GAS Web App',
    info: info
  };
}

/* ========================= DASHBOARD UTAMA ========================= */

function getFeeCoachDashboardData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetJurnal = ss.getSheetByName(CONFIG.SHEET_JURNAL);
  const sheetFee = ss.getSheetByName(CONFIG.SHEET_FEE_COACH);

  if (!sheetJurnal) {
    throw new Error("Sheet '" + CONFIG.SHEET_JURNAL + "' tidak ditemukan.");
  }

  const rateRef = readTagihanNamedRange_(ss);
  const feeData = readFeeCoachBills_(sheetFee, rateRef);
  const months = feeData.months;

  let diskresiCount = 0;
  Object.keys(feeData.overrides).forEach(k => {
    diskresiCount += Object.keys(feeData.overrides[k]).length;
  });

  const jurnalLastRow = sheetJurnal.getLastRow();
  const jurnalLastCol = sheetJurnal.getLastColumn();
  const hasJurnal = jurnalLastRow >= CONFIG.JURNAL_HEADER_ROW && jurnalLastCol >= 1;
  const jurnalRange = hasJurnal
    ? sheetJurnal.getRange(CONFIG.JURNAL_HEADER_ROW, 1, jurnalLastRow - CONFIG.JURNAL_HEADER_ROW + 1, jurnalLastCol)
    : null;
  const jurnalValues = hasJurnal ? jurnalRange.getValues() : [];
  const jurnalDisplay = hasJurnal ? jurnalRange.getDisplayValues() : [];

  const colIdx = mapJurnalHeaders_(jurnalValues[0] || []);

  const paidByYear = {};
  const txByMember = {};
  const yearSet = new Set();
  const discoveredFromTx = new Map();

  for (let r = 1; r < jurnalValues.length; r++) {
    const row = jurnalValues[r];
    const disp = jurnalDisplay[r];

    const namaRaw = String(row[colIdx.nama] || '').trim();
    if (!namaRaw) continue;
    const namaKey = normalizeNameKey_(namaRaw);
    if (!namaKey || isExcludedName_(namaKey)) continue;

    const bulan = normalizeMonth_(row[colIdx.bulan]);
    const tahun = normalizeYear_(row[colIdx.tahun] || disp[colIdx.tahun]);
    const cashIn = toNumber_(row[colIdx.cashIn]);
    const tfIn = toNumber_(row[colIdx.tfIn]);
    const totalIn = cashIn + tfIn;

    if (totalIn > 0) {
      if (!discoveredFromTx.has(namaKey)) discoveredFromTx.set(namaKey, namaRaw);
      if (tahun) yearSet.add(tahun);

      const yKey = tahun || 'TANPA_TAHUN';
      if (!paidByYear[yKey]) paidByYear[yKey] = {};
      if (!paidByYear[yKey][namaKey]) paidByYear[yKey][namaKey] = {};
      paidByYear[yKey][namaKey][bulan] = (paidByYear[yKey][namaKey][bulan] || 0) + totalIn;

      if (!txByMember[namaKey]) txByMember[namaKey] = [];
      txByMember[namaKey].push({
        tanggal: String(disp[colIdx.tanggal] || '').trim(),
        trx: String(disp[colIdx.trx] || '').trim(),
        bulan: bulan,
        tahun: tahun || '-',
        metode: cashIn > 0 && tfIn > 0 ? 'Cash & TF' : (tfIn > 0 ? 'Transfer' : 'Cash'),
        nominal: totalIn,
        keterangan: String(disp[colIdx.keterangan] || '').trim()
      });
    }
  }

  let membersMeta = readMembersSource_(ss);

  if (!membersMeta || membersMeta.length === 0) {
    const fallbackMap = new Map();
    Object.keys(feeData.namesMap || {}).forEach(k => {
      fallbackMap.set(k, {
        namaKey: k, namaSingkat: feeData.namesMap[k], namaLengkap: feeData.namesMap[k],
        statusMember: 'Active', statusBucket: 'active'
      });
    });
    discoveredFromTx.forEach((rawName, k) => {
      if (!fallbackMap.has(k)) {
        fallbackMap.set(k, {
          namaKey: k, namaSingkat: rawName, namaLengkap: rawName,
          statusMember: 'Active', statusBucket: 'active'
        });
      }
    });
    membersMeta = Array.from(fallbackMap.values());
  }

  const years = Array.from(yearSet).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const currentYear = String(new Date().getFullYear());
  const defaultYear = years.includes(currentYear) ? currentYear : (years[0] || 'ALL');

  const sortedMembers = membersMeta.slice().sort(compareMembers_);
  const avatars = getMemberAvatarsBase64_(sortedMembers);

  const datasetsByYear = {};

  ['ALL'].concat(years).forEach(yKey => {
    datasetsByYear[yKey] = sortedMembers.map(mem => {
      const memberBills = feeData.billsByName[mem.namaKey] || rateRef.amountByMonth || {};
      const memberOv = feeData.overrides[mem.namaKey] || {};

      const memberPaid = {};
      if (yKey === 'ALL') {
        Object.keys(paidByYear).forEach(k => {
          const pNama = (paidByYear[k] && paidByYear[k][mem.namaKey]) || {};
          Object.keys(pNama).forEach(bln => {
            memberPaid[bln] = (memberPaid[bln] || 0) + toNumber_(pNama[bln]);
          });
        });
      } else {
        const pNama = (paidByYear[yKey] && paidByYear[yKey][mem.namaKey]) || {};
        Object.keys(pNama).forEach(bln => {
          memberPaid[bln] = toNumber_(pNama[bln]);
        });
      }

      let totalKurang = 0;
      let totalLebih = 0;
      const unpaidMonths = [];
      const monthlyList = [];

      months.forEach(bln => {
        const sesiStd = toNumber_(rateRef.sessionsByMonth[bln]);
        const nilaiStd = toNumber_(rateRef.amountByMonth[bln]);
        const isNA = memberBills[bln] === null;      // bulan n/a (=NA())
        const tagihan = isNA ? 0 : toNumber_(memberBills[bln]);
        const bayar = toNumber_(memberPaid[bln]);
        const ov = memberOv[bln] || null;

        const perSesi = (sesiStd > 0 && nilaiStd > 0) ? nilaiStd / sesiStd : rateRef.tarifPerSesi;
        const sesiWajib = perSesi > 0 ? Math.round(tagihan / perSesi * 10) / 10 : 0;

        const selisih = tagihan - bayar;
        const kurangBulan = selisih > 0 ? selisih : 0;
        const lebihBulan = selisih < 0 ? -selisih : 0;

        totalKurang += kurangBulan;
        totalLebih += lebihBulan;
        if (kurangBulan > 0) unpaidMonths.push(bln);

        const isCuti = !!ov && tagihan === 0 && /cuti/i.test(ov.note);
        let stat = 'LUNAS';
        if (isNA && bayar === 0) stat = 'NA';
        else if (tagihan === 0 && bayar === 0) stat = isCuti ? 'CUTI' : 'KOSONG';
        else if (kurangBulan > 0) stat = 'KURANG';
        else if (lebihBulan > 0) stat = 'LEBIH';

        monthlyList.push({
          bulan: bln,
          sesi: isNA ? sesiStd : sesiWajib,
          sesiStandar: sesiStd,
          tagihan: (isNA && bayar === 0) ? null : tagihan,
          bayar: (isNA && bayar === 0) ? null : bayar,
          kurang: kurangBulan,
          lebih: lebihBulan,
          stat: stat,
          diskresi: ov ? { alasan: ov.note || 'Penyesuaian (tanpa catatan)' } : null
        });
      });

      const txFiltered = (txByMember[mem.namaKey] || [])
        .filter(t => yKey === 'ALL' || t.tahun === yKey)
        .slice()
        .reverse();

      return {
        namaSingkat: mem.namaSingkat,
        namaLengkap: mem.namaLengkap,
        statusMember: mem.statusMember,
        statusBucket: mem.statusBucket,
        kurang: totalKurang,
        lebih: totalLebih,
        unpaidMonths: unpaidMonths,
        monthly: monthlyList,
        transactions: txFiltered
      };
    });
  });

  return {
    version: APP_VERSION,
    updatedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd MMM yyyy, HH:mm') + ' WIB',
    tarifPerSesi: rateRef.tarifPerSesi,
    diskresiCount: diskresiCount,
    years: years,
    defaultYear: defaultYear,
    defaultStatusFilter: 'Active',
    months: months,
    avatars: avatars,
    datasetsByYear: datasetsByYear
  };
}

/* ============================== AVATAR ============================== */

function getMemberAvatarsBase64_(membersMeta) {
  const avatars = {};
  if (!membersMeta || membersMeta.length === 0) return avatars;

  const neededKeys = new Set();
  membersMeta.forEach(mem => {
    const key = normalizeNameKey_(mem.namaSingkat);
    if (key) neededKeys.add(key);
  });
  if (neededKeys.size === 0) return avatars;

  const imageMapByKey = {};

  try {
    let folder = null;
    const rawFolderId = String(CONFIG.AVATAR_FOLDER_ID || '').trim();
    if (rawFolderId) {
      const idMatch = rawFolderId.match(/[-\w]{25,}/);
      folder = DriveApp.getFolderById(idMatch ? idMatch[0] : rawFolderId);
    } else if (CONFIG.AVATAR_FOLDER_NAME) {
      const folders = DriveApp.getFoldersByName(CONFIG.AVATAR_FOLDER_NAME);
      if (folders.hasNext()) folder = folders.next();
    }

    if (folder) {
      const files = folder.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const mime = file.getMimeType() || '';
        if (mime.indexOf('image/') !== 0) continue;

        const fileNameNoExt = file.getName().replace(/\.[^/.]+$/, '').trim().toUpperCase();
        if (!fileNameNoExt) continue;
        const prefixCode = fileNameNoExt.split(/[_\s-]+/)[0];
        if (!neededKeys.has(fileNameNoExt) && !(prefixCode && neededKeys.has(prefixCode))) continue;

        const blob = file.getBlob();
        const lowerName = file.getName().toLowerCase();
        let resolvedMime = mime;
        if (lowerName.endsWith('.webp')) {
          resolvedMime = 'image/webp';
        } else if (!resolvedMime || resolvedMime === 'application/octet-stream') {
          resolvedMime = (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) ? 'image/jpeg' : 'image/png';
        }

        const dataUrl = 'data:' + resolvedMime + ';base64,' + Utilities.base64Encode(blob.getBytes());

        if (!imageMapByKey[fileNameNoExt]) imageMapByKey[fileNameNoExt] = dataUrl;
        if (prefixCode && !imageMapByKey[prefixCode]) imageMapByKey[prefixCode] = dataUrl;
      }
    }
  } catch (e) {
    Logger.log('Peringatan baca folder avatar: ' + e.message);
  }

  membersMeta.forEach(mem => {
    const key = normalizeNameKey_(mem.namaSingkat);
    if (key && imageMapByKey[key]) avatars[mem.namaKey] = imageMapByKey[key];
  });

  return avatars;
}

/* ============================== MEMBER ============================== */

function readMembersSource_(ss) {
  let rows = [];

  for (let i = 0; i < CONFIG.MEMBER_RANGE_NAMES.length; i++) {
    try {
      const nr = ss.getRangeByName(CONFIG.MEMBER_RANGE_NAMES[i]);
      if (nr) {
        const vals = nr.getValues();
        if (vals && vals.length > 0 && vals.some(r => r.some(c => String(c || '').trim() !== ''))) {
          rows = vals;
          break;
        }
      }
    } catch (e) {
      // lanjut ke kandidat berikutnya
    }
  }

  if (rows.length === 0) {
    const shMembers = ss.getSheetByName(CONFIG.SHEET_MEMBERS);
    if (shMembers) {
      const defVals = shMembers.getRange(CONFIG.DEFAULT_MEMBERS_A1).getValues();
      if (defVals && defVals.some(r => r.some(c => String(c || '').trim() !== ''))) rows = defVals;
    }
  }

  const startsWithHeader = rows.length > 0 &&
    rows[0].some(cell => String(cell || '').trim().toUpperCase() === 'NAMA MEMBER');

  if (!startsWithHeader) {
    const found = findMemberTableRowsInSheets_(ss);
    if (found.length > 0) rows = found;
  }

  if (!rows || rows.length < 2) return [];

  const header = rows[0].map(h => String(h || '').trim().toUpperCase());
  let idxNama = header.indexOf('NAMA MEMBER');
  let idxStatus = header.findIndex(h => h.indexOf('STATUS') !== -1 || h.indexOf('SETATUS') !== -1);
  let idxLengkap = header.findIndex(h => h.indexOf('LENGKAP') !== -1);

  if (idxNama === -1) idxNama = 0;
  if (idxStatus === -1) idxStatus = 1;
  if (idxLengkap === -1) idxLengkap = 2;

  const list = [];
  const seen = new Set();

  for (let r = 1; r < rows.length; r++) {
    const namaSingkat = String(rows[r][idxNama] || '').trim();
    if (!namaSingkat) continue;

    if (namaSingkat.indexOf('🟢') !== -1 || namaSingkat.indexOf('💰') !== -1 || namaSingkat.indexOf('⛔') !== -1) break;

    const namaKey = normalizeNameKey_(namaSingkat);
    if (!namaKey || isExcludedName_(namaKey) || seen.has(namaKey)) continue;

    const rawStatus = String(rows[r][idxStatus] || '').trim();
    const upperStatus = rawStatus.toUpperCase().replace(/[^A-Z]/g, '');
    if (CONFIG.EXCLUDED_STATUSES.includes(upperStatus)) continue;

    let bucket = 'active';
    let normalizedStatus = rawStatus || 'Active';
    if (upperStatus === 'ACTIVE') {
      bucket = 'active'; normalizedStatus = 'Active';
    } else if (upperStatus === 'INACTIVE' || upperStatus === 'NONACTIVE') {
      bucket = 'inactive'; normalizedStatus = 'Inactive';
    } else if (upperStatus === 'XTRA' || upperStatus === 'EXTRA') {
      bucket = 'xtra'; normalizedStatus = 'X-tra';
    }

    seen.add(namaKey);
    list.push({
      namaKey: namaKey,
      namaSingkat: namaSingkat,
      namaLengkap: String(rows[r][idxLengkap] || '').trim() || namaSingkat,
      statusMember: normalizedStatus,
      statusBucket: bucket
    });
  }

  return list;
}

function findMemberTableRowsInSheets_(ss) {
  const preferred = ss.getSheetByName(CONFIG.SHEET_MEMBERS);
  const sheets = preferred
    ? [preferred].concat(ss.getSheets().filter(s => s.getName() !== CONFIG.SHEET_MEMBERS))
    : ss.getSheets();

  for (let s = 0; s < sheets.length; s++) {
    const vals = sheets[s].getDataRange().getValues();
    for (let r = 0; r < vals.length; r++) {
      let cNama = -1;
      let cStatus = -1;
      for (let c = 0; c < vals[r].length; c++) {
        const cellUpper = String(vals[r][c] || '').trim().toUpperCase();
        if (cellUpper === 'NAMA MEMBER') cNama = c;
        if (cellUpper.indexOf('STATUS') !== -1 || cellUpper.indexOf('SETATUS') !== -1) cStatus = c;
      }
      if (cNama !== -1 && cStatus !== -1) {
        return vals.slice(r).map(row => row.slice(cNama));
      }
    }
  }
  return [];
}

function compareMembers_(a, b) {
  const rank = { 'active': 1, 'inactive': 2, 'xtra': 3 };
  const ra = rank[a.statusBucket] || 99;
  const rb = rank[b.statusBucket] || 99;
  if (ra !== rb) return ra - rb;
  return a.namaSingkat.localeCompare(b.namaSingkat, 'id', { sensitivity: 'base' });
}

/* ===================== TAGIHAN & DETEKSI DISKRESI ===================== */

/**
 * Membaca sheet FEE COACH apa adanya. Jika nilai sel menyimpang dari standar
 * named range (> ANOMALY_TOLERANCE), catat sebagai override dan baca Note-nya
 * (lazy: getNote() hanya dipanggil saat anomali).
 */
function readFeeCoachBills_(sheetFee, rateRef) {
  const defaultMonths = ['JUN', 'JUL', 'AGT', 'SEP', 'OKT', 'NOV', 'DES'];
  const billsByName = {};
  const namesMap = {};
  const overrides = {};

  if (!sheetFee) {
    return { months: defaultMonths, billsByName, namesMap, overrides };
  }

  const lastRow = sheetFee.getLastRow();
  const lastCol = Math.min(sheetFee.getLastColumn(), 40);
  if (lastRow < CONFIG.FEE_DATA_START_ROW || lastCol < 1) {
    return { months: defaultMonths, billsByName, namesMap, overrides };
  }
  const values = sheetFee.getRange(1, 1, lastRow, lastCol).getValues();

  const rowMonth = values[CONFIG.FEE_HEADER_MONTH_ROW - 1] || [];
  const rowSub = values[CONFIG.FEE_HEADER_SUB_ROW - 1] || [];

  let colNama = 4;
  const monthTagihanCols = [];

  for (let c = 0; c < lastCol; c++) {
    const topLabel = String(rowMonth[c] || '').trim().toUpperCase();
    const subLabel = String(rowSub[c] || '').trim().toUpperCase();

    if (topLabel === 'NAMA' || subLabel === 'NAMA') colNama = c;

    if (subLabel === 'TAGIHAN') {
      let mName = '';
      for (let k = c; k >= Math.max(0, c - 3); k--) {
        const candidate = normalizeMonth_(rowMonth[k]);
        if (candidate && candidate !== 'NAMA' && candidate !== 'REG') {
          mName = candidate;
          break;
        }
      }
      if (mName) monthTagihanCols.push({ bulan: mName, col: c });
    }
  }

  const months = monthTagihanCols.length > 0 ? monthTagihanCols.map(m => m.bulan) : defaultMonths;

  for (let r = CONFIG.FEE_DATA_START_ROW - 1; r < values.length; r++) {
    const namaRaw = String(values[r][colNama] || '').trim();
    if (!namaRaw) continue;
    const namaKey = normalizeNameKey_(namaRaw);
    if (!namaKey) continue;
    if (namaKey.startsWith('TOTAL')) break;
    if (isExcludedName_(namaKey)) continue;

    namesMap[namaKey] = namaRaw;

    const bills = {};
    monthTagihanCols.forEach(m => {
      const rawCell = values[r][m.col];
      if (isNaCell_(rawCell)) {       // =NA() -> belum bergabung / tidak berlaku
        bills[m.bulan] = null;
        return;
      }
      const cell = toNumber_(rawCell);
      const std = rateRef.amountByMonth[m.bulan];
      bills[m.bulan] = cell;

      if (std !== undefined && Math.abs(cell - std) > CONFIG.ANOMALY_TOLERANCE) {
        // Anomali ditemukan -> baru sekarang baca Note (lazy)
        const note = String(sheetFee.getRange(r + 1, m.col + 1).getNote() || '').trim();
        if (!overrides[namaKey]) overrides[namaKey] = {};
        overrides[namaKey][m.bulan] = { std: std, aktual: cell, note: note };
      }
    });

    billsByName[namaKey] = bills;
  }

  return { months, billsByName, namesMap, overrides };
}

function readTagihanNamedRange_(ss) {
  let namedRange = null;
  try {
    namedRange = ss.getRangeByName(CONFIG.NAMED_RANGE_TAGIHAN);
  } catch (e) {
    namedRange = null;
  }

  const amountByMonth = {};
  const sessionsByMonth = {};
  const tarifPerSesi = CONFIG.TARIF_PER_SESI;
  const validMonths = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGT', 'SEP', 'OKT', 'NOV', 'DES'];

  if (!namedRange) {
    Logger.log("PERINGATAN: named range '" + CONFIG.NAMED_RANGE_TAGIHAN + "' tidak ditemukan; deteksi diskresi nonaktif.");
    return { tarifPerSesi, amountByMonth, sessionsByMonth };
  }

  const values = namedRange.getValues();
  for (let r = 0; r < values.length; r++) {
    const row = values[r];
    const col0 = normalizeMonth_(row[0]);

    if (validMonths.includes(col0)) {
      if (row.length >= 3) {
        const sesi = toNumber_(row[1]);
        const nilai = toNumber_(row[2]);
        sessionsByMonth[col0] = sesi;
        amountByMonth[col0] = nilai > 0 ? nilai : (sesi * tarifPerSesi);
      } else if (row.length === 2) {
        const val = toNumber_(row[1]);
        if (val > 0 && val <= 31) {
          sessionsByMonth[col0] = val;
          amountByMonth[col0] = val * tarifPerSesi;
        } else {
          amountByMonth[col0] = val;
          sessionsByMonth[col0] = tarifPerSesi > 0 ? Math.round(val / tarifPerSesi) : 0;
        }
      }
    }
  }

  return { tarifPerSesi, amountByMonth, sessionsByMonth };
}

/* ============================== UTILITAS ============================== */

function mapJurnalHeaders_(headerRow) {
  const findCol = (keywords, fallback) => {
    for (let i = 0; i < headerRow.length; i++) {
      const h = String(headerRow[i] || '').trim().toUpperCase();
      if (keywords.includes(h)) return i;
    }
    return fallback;
  };

  return {
    tanggal: findCol(['TANGGAL'], 1),
    trx: findCol(['TRX'], 2),
    nama: findCol(['NAMA'], 3),
    bulan: findCol(['BULAN'], 4),
    tahun: findCol(['TAHUN'], 5),
    cashIn: findCol(['CASH-IN', 'CASH IN'], 6),
    tfIn: findCol(['TF-IN', 'TF IN'], 7),
    keterangan: findCol(['KETERANGAN'], 11)
  };
}

function normalizeNameKey_(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function normalizeYear_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) return String(val.getFullYear());
  const s = String(val || '').trim();
  const match = s.match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : s;
}

function normalizeMonth_(val) {
  const s = String(val || '').trim().toUpperCase();
  const map = {
    'JANUARI': 'JAN', 'FEBRUARI': 'FEB', 'MARET': 'MAR', 'APRIL': 'APR',
    'MEI': 'MEI', 'JUNI': 'JUN', 'JULI': 'JUL', 'AGUSTUS': 'AGT', 'AGU': 'AGT',
    'SEPTEMBER': 'SEP', 'OKTOBER': 'OKT', 'NOVEMBER': 'NOV', 'DESEMBER': 'DES'
  };
  return map[s] || s;
}

function isNaCell_(val) {
  return String(val === undefined || val === null ? '' : val).trim().toUpperCase() === '#N/A';
}

function isExcludedName_(nameUpper) {
  return CONFIG.EXCLUDED_NAMES.includes(nameUpper);
}

function toNumber_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleaned = String(val || '').replace(/[^\d\-]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}
