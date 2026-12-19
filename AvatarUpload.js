
/**
 * ============================================================================
 *  COMET ADMINISTRATOR — PROFILE PICTURE UPLOAD & CAPTURE HANDLER
 *  Nama File : AvatarUpload.js (dikonversi menjadi AvatarUpload.gs saat clasp push)
 *  Version   : 1.5.5
 *  Author    : Claudenitto & Totokgemini
 *  Purpose   : Mengambil daftar peserta berstatus Active beserta foto profil
 *              terkini untuk dropdown unggah, menerima gambar hasil crop 1:1
 *              (128x128 px) dari kamera atau galeri, menghapus file avatar
 *              lama milik peserta terkait di folder Google Drive CometAvatars,
 *              dan menyimpan berkas baru dengan format <NAMA_SINGKAT>.jpg.
 *
 *  Changelog :
 *  v1.5.5 - minor update done, .... dst.
 *  v1.0.0 - Rilis awal backend unggah & pembaruan foto profil anggota Active
 *           ke Google Drive dengan pembersihan otomatis file avatar lama.
 * ============================================================================
 */



function getActiveMembersForAvatar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const members = (readMembersSource_(ss) || [])
    .filter(m => m.statusBucket === 'active')
    .sort((a, b) => a.namaSingkat.localeCompare(b.namaSingkat, 'id', { sensitivity: 'base' }));

  const avatars = getMemberAvatarsBase64_(members);

  return {
    members: members.map(m => ({
      namaSingkat: m.namaSingkat,
      namaLengkap: m.namaLengkap,
      avatar: avatars[m.namaKey] || ''
    }))
  };
}

function authorizeAvatarDriveAccess() {
  const folder = resolveAvatarFolder_();
  if (!folder) {
    throw new Error('Folder Drive avatar tidak ditemukan.');
  }

  const probe = folder.createFile('avatar-drive-auth-probe.txt', '');
  probe.setTrashed(true);
  return 'Authorization Drive untuk upload avatar berhasil.';
}

function uploadMemberAvatar(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Data unggahan tidak valid.');
  }

  const namaSingkat = String(payload.namaSingkat || '').trim();
  const dataUrl = String(payload.dataUrl || '').trim();
  if (!namaSingkat) throw new Error('Pilih nama peserta terlebih dahulu.');
  if (!/^data:image\/jpeg;base64,/i.test(dataUrl)) {
    throw new Error('Format gambar tidak valid. Silakan pilih atau ambil foto kembali.');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const namaKey = normalizeNameKey_(namaSingkat);
  const validMember = (readMembersSource_(ss) || []).find(
    m => m.namaKey === namaKey && m.statusBucket === 'active'
  );
  if (!validMember) {
    throw new Error('Peserta tidak ditemukan atau statusnya tidak Active.');
  }

  // Ekstrak base64 dari data URL hasil kompresi 128x128
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) throw new Error('Data gambar rusak.');
  const base64Data = dataUrl.substring(commaIdx + 1).replace(/\s/g, '');
  const bytes = Utilities.base64Decode(base64Data);

  // Batas wajar untuk gambar 128x128 (maks ~250 KB)
  if (bytes.length > 300 * 1024) {
    throw new Error('Ukuran file hasil kompresi terlalu besar.');
  }

  // Validasi ulang ukuran di server agar pemanggil API tidak dapat menyimpan
  // gambar berukuran besar atau bukan avatar persegi 128x128.
  const dimensions = getJpegDimensions_(bytes);
  if (!dimensions || dimensions.width !== 128 || dimensions.height !== 128) {
    throw new Error('Ukuran foto harus tepat 128 x 128 piksel.');
  }

  const folder = resolveAvatarFolder_();
  if (!folder) {
    throw new Error('Folder Drive avatar tidak ditemukan.');
  }

  // Bersihkan nama file: gunakan namaSingkat bersih + .jpg
  const safeBaseName = validMember.namaSingkat.replace(/[\\/:*?"<>|]/g, '').trim();
  const targetFileName = safeBaseName + '.jpg';

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Pindahkan avatar lama milik peserta ke Trash sebelum membuat pengganti.
    const existingFiles = folder.getFiles();
    while (existingFiles.hasNext()) {
      const f = existingFiles.next();
      const mime = f.getMimeType() || '';
      if (mime.indexOf('image/') !== 0) continue;

      const noExt = f.getName().replace(/\.[^/.]+$/, '').trim().toUpperCase();
      const prefix = noExt.split(/[_\s-]+/)[0];
      if (noExt === namaKey || prefix === namaKey) {
        f.setTrashed(true);
      }
    }

    const blob = Utilities.newBlob(bytes, 'image/jpeg', targetFileName);
    folder.createFile(blob);
  } finally {
    lock.releaseLock();
  }

  return {
    ok: true,
    namaSingkat: validMember.namaSingkat,
    fileName: targetFileName,
    dataUrl: 'data:image/jpeg;base64,' + base64Data,
    message: 'Foto profil ' + validMember.namaSingkat + ' berhasil diperbarui!'
  };
}

function resolveAvatarFolder_() {
  try {
    const rawId = String(CONFIG.AVATAR_FOLDER_ID || '').trim();
    if (rawId) {
      const m = rawId.match(/[-\w]{25,}/);
      return DriveApp.getFolderById(m ? m[0] : rawId);
    }
  } catch (e) {
    Logger.log('Fallback ke nama folder avatar: ' + e.message);
  }

  if (CONFIG.AVATAR_FOLDER_NAME) {
    const it = DriveApp.getFoldersByName(CONFIG.AVATAR_FOLDER_NAME);
    if (it.hasNext()) return it.next();
    return DriveApp.createFolder(CONFIG.AVATAR_FOLDER_NAME);
  }
  return null;
}

/** Membaca dimensi JPEG dari header tanpa layanan image processing tambahan. */
function getJpegDimensions_(bytes) {
  const u8 = index => bytes[index] & 0xFF;
  if (!bytes || bytes.length < 4 || u8(0) !== 0xFF || u8(1) !== 0xD8) return null;

  const sofMarkers = [0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF];
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (u8(offset) !== 0xFF) { offset++; continue; }
    while (offset < bytes.length && u8(offset) === 0xFF) offset++;
    if (offset >= bytes.length) return null;

    const marker = u8(offset++);
    if (marker === 0xD9 || marker === 0xDA) return null;
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
    if (offset + 1 >= bytes.length) return null;

    const segmentLength = (u8(offset) << 8) + u8(offset + 1);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    if (sofMarkers.indexOf(marker) !== -1) {
      if (segmentLength < 7) return null;
      return {
        height: (u8(offset + 3) << 8) + u8(offset + 4),
        width: (u8(offset + 5) << 8) + u8(offset + 6)
      };
    }
    offset += segmentLength;
  }
  return null;
}
