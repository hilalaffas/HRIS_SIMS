import { creditedOvertimeMinutes } from '../../../utils/holidayOvertime';
import { lateAttendanceStatus } from '../../../utils/lateAttendanceStatus';
import { formatLateDuration } from '../../../utils/formatLateDuration.js';
import { isSickDocumentExpired } from '../../../utils/sickDocumentDeadline';
// src/pages/Absensi/utils/monthlyAttendance.js
//
// [BARU] Logika pembentukan baris "Jadwal & Log Absensi Bulanan". Dipisah dari
// komponen supaya tabel di layar, ekspor CSV, dan ekspor PDF memakai data
// yang PERSIS sama (satu sumber kebenaran).
//
// Input : records mentah hasil toDisplayRecord() (per event Masuk/Keluar).
// Output: satu baris per hari untuk periode yang dipilih, terurut dari
//         tanggal terbaru ke terlama.
//
// [UBAH] Periode memakai siklus TUTUP BUKU, bukan bulan kalender: tanggal 21
// bulan sebelumnya s/d tanggal 20 bulan periode. Contoh: periode
// "September 2026" = 21 Agustus 2026 - 20 September 2026. Periode
// diidentifikasi lewat bulan AKHIR-nya ({ year, month }, month = 0-11).
import { jakartaWallClock, shiftBounds, shiftCheckoutDeadline } from './activeWorkShift';
import { normalWorkMinutes, regularDurationSchedule } from './normalWorkDuration';
import { LOCAL_HOLIDAYS_2026 } from '../../../constants/holidays';
import { breakMinutesOf, formatRegularLabel, resolveRegularDay } from '../../../utils/regularSchedule'; // [BARU]
import { formatDateLabel, parseLocalDate } from '../../../services/attendanceService'; // [UBAH] + parseLocalDate
import { formatOvertimeDuration, getOvertimeStatus } from '../../../services/overtimeService'; // [UBAH] + formatOvertimeDuration

export const SHIFT_LABEL = 'Shift Normal (08:00 - 17:00)';
// [BARU] "Shift Normal (08:00 - 17:00)" -> "08:00 - 17:00" (dipakai popup absen)
export const SHIFT_HOURS = SHIFT_LABEL.match(/\((.+)\)/)?.[1] ?? SHIFT_LABEL;

const pad = (value) => String(value).padStart(2, '0');

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isWeekend(date) {
  const day = date.getDay();
  return day === 0 || day === 6;
}

// "07:55:12" -- jam tercatat lengkap dengan detik (sesuai desain).
function formatClock(date) {
  if (!date) return null;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// "9 Jam 7 Mnt" / "45 Mnt"
export function formatDuration(totalMinutes) { // [UBAH] + export (dipakai utils/attendanceNote.js)
  if (totalMinutes == null || totalMinutes <= 0) return null;
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes} Mnt`;
  return `${hours} Jam ${minutes} Mnt`;
}

export const CLOSING_START_DAY = 21;
export const CLOSING_END_DAY = 20;

// Rentang tanggal periode tutup buku yang berakhir di bulan (year, month).
export function getPeriodRange(year, month) {
  return {
    start: new Date(year, month - 1, CLOSING_START_DAY),
    end: new Date(year, month, CLOSING_END_DAY),
  };
}

// Periode yang memuat tanggal `now`: tanggal >= 21 sudah masuk periode
// bulan berikutnya (mis. 29 Sep 2026 -> periode Oktober 2026).
export function getCurrentPeriod(now = new Date()) {
  const target = new Date(now.getFullYear(), now.getMonth() + (now.getDate() >= CLOSING_START_DAY ? 1 : 0), 1);
  return { year: target.getFullYear(), month: target.getMonth() };
}

// "21 Agu 2026 - 20 Sep 2026"
export function formatPeriodLabel(year, month) {
  const { start, end } = getPeriodRange(year, month);
  const fmt = (date) => date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${fmt(start)} - ${fmt(end)}`;
}

// [BARU] Versi ringkas tanpa tahun: "21 Des - 20 Jan". Dipakai catatan kecil di kartu Dashboard.
// Label bulan tunggal (mis. "Jan 2027") MENYESATKAN karena periode tutup buku melewati dua bulan.
export function formatPeriodShortLabel(year, month) {
  const { start, end } = getPeriodRange(year, month);
  const fmt = (date) => date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  return `${fmt(start)} - ${fmt(end)}`;
}

// [UBAH] Lama izin sakit dihitung dalam HARI KERJA: Sabtu & Minggu tidak dihitung.
// Hari pengajuan dihitung hari ke-1 bila hari kerja; bila jatuh di akhir pekan,
// hitungan mulai Senin berikutnya. Aturan sama dengan AttendanceService.getSickEndDate().
function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

// Tanggal (Date) tiap HARI KERJA lanjutan izin sakit setelah hari pengajuan,
// beserta nomor harinya ("Hari ke-N").
function getSickFollowUpDays(record) {
  const start = parseLocalDate(record.sickStartDate || record.attendanceDate);
  const days = [];
  if (record.sickEndDate) {
    const end = parseLocalDate(record.sickEndDate);
    for (let cursor = addDays(start, 1), dayNumber = 2; cursor <= end; cursor = addDays(cursor, 1), dayNumber++) {
      days.push({ date: cursor, dayNumber });
    }
    return days;
  }
  let counted = isWeekend(start) ? 0 : 1;
  let cursor = start;
  while (counted < (record.leaveDays || 1)) {
    cursor = addDays(cursor, 1);
    if (!isWeekend(cursor)) {
      counted += 1;
      days.push({ date: cursor, dayNumber: counted });
    }
  }
  return days;
}

// Tanggal terakhir (YYYY-MM-DD) izin sakit.
export function getSickEndKey(record) {
  if (record.sickEndDate) return record.sickEndDate;
  const followUps = getSickFollowUpDays(record);
  return followUps.length > 0 ? dateKey(followUps[followUps.length - 1].date) : record.attendanceDate;
}

// [BARU] Pengajuan sakit yang DITOLAK: tidak dianggap sakit dan tidak memakai jatah
// Masuk hari itu (karyawan boleh Absen Masuk / mengajukan lagi). Hanya jadi riwayat.
export function isRejectedSick(record) {
  return record.reasonCode === 'SAKIT' && record.approvalStatus === 'REJECTED';
}

// [BARU] Catatan sakit/izin yang berlaku pada tanggal `key` (dipakai halaman
// Absensi untuk status hari ini). Hari pengajuan: perilaku lama (MASUK dengan
// reason bukan ABSEN). Hari lanjutan izin sakit multi-hari: hanya Sakit yang
// belum ditolak dan hanya hari kerja.
export function isAttendanceWorkday(key, schedules = [], divisionType = 'REGULAR', holidaysByDate = LOCAL_HOLIDAYS_2026) {
  if (String(divisionType).toUpperCase() === 'SHIFTING') {
    return Boolean(schedules.find((schedule) => schedule.date === key)?.shiftName);
  }
  return !isWeekend(parseLocalDate(key)) && !holidaysByDate[key];
}

export function getSickRecordCovering(records, key, scheduleData = {}) {
  if (!isAttendanceWorkday(key, scheduleData.schedules, scheduleData.divisionType, scheduleData.holidaysByDate)) return undefined;
  return records.find((record) => {
    if (record.actionCode !== 'MASUK' || isSickDocumentExpired(record)) return false;
    const startKey = record.reasonCode === 'SAKIT' ? record.sickStartDate || record.attendanceDate : record.attendanceDate;
    if (startKey === key) return record.reasonCode !== 'ABSEN' && !isRejectedSick(record);
    return record.reasonCode === 'SAKIT'
      && !isRejectedSick(record)
      && key > startKey
      && key <= getSickEndKey(record)
      && (Boolean(record.sickEndDate) || !isWeekend(parseLocalDate(key)));
  });
}

// [BARU] Status hari ini dari catatan sakit/izin: sakit baru dianggap "sick" SETELAH
// disetujui. Pending -> sickPending. Izin lama (tanpa alur
// persetujuan) tetap "sick". Kunci sama dengan utils/todayStatusConfig.js.
// (Sakit yang ditolak tidak sampai sini: getSickRecordCovering mengabaikannya.)
export function resolveSickTodayStatus(record) {
  if (!record) return null;
  return record.reasonCode === 'SAKIT' && record.approvalStatus === 'PENDING' ? 'sickPending' : 'sick';
}

function groupByDate(records) {
  const byDate = new Map();
  records.forEach((record) => {
    const key = record.reasonCode === 'SAKIT' && record.actionCode === 'MASUK'
      ? record.sickStartDate || record.attendanceDate : record.attendanceDate;
    if (!key) return;
    const entry = byDate.get(key) || { checkIn: null, checkOut: null, lateNotice: null, rejectedSick: null };
    if (record.actionCode === 'SAKIT' && record.reasonCode === 'SAKIT') {
      if (isRejectedSick(record)) entry.rejectedSick = record;
      else entry.sickNotice = record;
    } else if (isRejectedSick(record)) {
      entry.rejectedSick = record; // [BARU] riwayat saja -- bukan check-in
    } else if (record.actionCode === 'IZIN') {
      entry.lateNotice = record; // [BARU] izin terlambat: bukan check-in, hanya catatan
    } else if (record.actionCode === 'KELUAR') {
      entry.checkOut = record;
    } else if (!entry.checkIn || (record.recordedAt && entry.checkIn.recordedAt && record.recordedAt < entry.checkIn.recordedAt)) {
      entry.checkIn = record; // kalau ada >1 Masuk di hari yang sama, pakai yang paling awal
    }
    byDate.set(key, entry);
  });

  // [UBAH] Izin sakit multi-hari: hari kerja lanjutan (tanpa Sabtu & Minggu) diisi
  // salinan catatan sakit selama belum ada catatan masuk di hari itu.
  records.forEach((record) => {
    if (record.actionCode !== 'MASUK' || record.reasonCode !== 'SAKIT' || record.leaveDays <= 1) return;
    if (isRejectedSick(record)) return;
    getSickFollowUpDays(record).forEach(({ date, dayNumber }) => {
      const key = dateKey(date);
      const entry = byDate.get(key) || { checkIn: null, checkOut: null, lateNotice: null, rejectedSick: null };
      if (!entry.checkIn) {
        entry.checkIn = { ...record, attendanceDate: key, dayNumber };
        byDate.set(key, entry);
      }
    });
  });
  return byDate;
}

// [BARU] Hari tanpa data sama sekali (akhir pekan, libur, atau sebelum
// catatan absensi pertama): semua kolom "-", tanpa status.
function blankRow(key) {
  return {
    date: key,
    dateLabel: formatDateLabel(key),
    isToday: false,
    shift: '-',
    checkIn: null,
    checkOut: null,
    duration: null,
    durationMinutes: null,
    status: '-',
    tone: '',
    note: '-',
    photoUrl: '',
    mapsUrl: '',
    locationName: '', // [BARU]
    locationType: '',
    proofLabel: '',
    document: null, // [BARU]
    lateMinutes: 0, // [BARU]
    noteDetail: '', // [BARU]
    plannedBreakMinutes: null, // [BARU]
  };
}

function getScheduleLabel(key, schedulesByDate, divisionType, holidaysByDate = LOCAL_HOLIDAYS_2026, regularSchedule = null) { // [UBAH] + regularSchedule
  const schedule = String(divisionType).toUpperCase() === 'SHIFTING' ? schedulesByDate[key] : null;
  if (schedule) return schedule.shiftName
    ? `${schedule.shiftName} (${schedule.startTime?.slice(0, 5) || '--:--'} - ${schedule.endTime?.slice(0, 5) || '--:--'})`
    : 'Libur';
  if (String(divisionType || '').toUpperCase() === 'SHIFTING') return 'Belum dipublikasikan';
  // [UBAH] Jam hari kerja Regular mengikuti jadwal divisi (jam dasar / jadwal khusus hari itu), bukan 08:00 - 17:00 tetap.
  return isWeekend(parseLocalDate(key)) || holidaysByDate[key] ? 'Libur' : formatRegularLabel(resolveRegularDay(regularSchedule, key));
}

function resolveRow(key, entry, todayKey, schedulesByDate = {}, divisionType = 'REGULAR', holidaysByDate = LOCAL_HOLIDAYS_2026, regularSchedule = null, now = new Date()) {
  const { checkIn, checkOut, lateNotice, rejectedSick, sickNotice } = entry;
  const isToday = key === todayKey;
  // [BARU] Pemberitahuan izin terlambat & penolakan sakit ikut tampil di keterangan hari itu.
  const lateLabel = { PENDING: 'Menunggu ACC', APPROVED: 'Disetujui', REJECTED: 'Ditolak', NOT_REQUIRED: 'Tercatat' }[lateNotice?.approvalStatus] || 'Menunggu ACC';
  const lateDescription = lateNotice ? `Izin terlambat (${lateLabel}): ${lateNotice.note}${lateNotice.reviewNote ? ` · Catatan HRD: ${lateNotice.reviewNote}` : ''}` : '';
  const lateSuffix = lateDescription ? ` · ${lateDescription}` : '';
  const rejectionText = rejectedSick ? `Izin sakit ditolak${rejectedSick.reviewNote ? ` · Alasan Penolakan HRD: ${rejectedSick.reviewNote}` : ''}` : '';
  const noticeSuffix = `${lateSuffix}${rejectionText ? ` · ${rejectionText}` : ''}`;
  const scheduleLabel = getScheduleLabel(key, schedulesByDate, divisionType, holidaysByDate, regularSchedule);
  // [BARU] Jam kerja Regular hari ini; plannedBreakMinutes terisi hanya bila jadwal khusus punya istirahat eksplisit.
  const regularDay = String(divisionType).toUpperCase() === 'SHIFTING' ? null : resolveRegularDay(regularSchedule, key);
  const base = { date: key, dateLabel: formatDateLabel(key), isToday, shift: scheduleLabel, lateMinutes: 0, noteDetail: '', plannedBreakMinutes: regularDay ? breakMinutesOf(regularDay) : null }; // [UBAH] + lateMinutes, noteDetail (jadwal shift dari teman)
  const documentRecord = sickNotice || rejectedSick;
  const sickDocument = documentRecord?.documentRequired
    ? { recordId: documentRecord.id, url: documentRecord.documentUrl, expired: documentRecord.documentDeadlineExpired,
      reviewStatus: rejectedSick ? 'REJECTED' : documentRecord.documentReviewStatus,
      reviewNote: rejectedSick ? documentRecord.reviewNote : documentRecord.documentReviewNote,
      startDate: documentRecord.documentStartDate, endDate: documentRecord.documentEndDate }
    : null;
  const empty = { checkIn: null, checkOut: null, duration: null, durationMinutes: null };

  // [BARU] Hari lampau yang hanya punya pengajuan sakit DITOLAK: tampil "DITOLAK"
  // (bukan sakit, bukan hadir). Hari ini tetap "BELUM ABSEN" karena masih bisa absen.
  if (!checkIn && !checkOut && rejectedSick && !isToday) {
    return {
      ...base, ...empty,
      status: 'DITOLAK', tone: 'ditolak',
      note: `${rejectedSick.note || 'Sakit'}${rejectedSick.reviewNote ? ` · Alasan Penolakan HRD: ${rejectedSick.reviewNote}` : ''}${lateSuffix}`,
      photoUrl: '', mapsUrl: '', proofLabel: '', document: sickDocument,
    };
  }

  // Hari kerja tanpa catatan apa pun
  if (!checkIn && !checkOut) {
    return isToday
      ? { ...base, ...empty, status: 'BELUM ABSEN', tone: 'belum', note: `Menunggu Absen Masuk${noticeSuffix}`, photoUrl: '', mapsUrl: '', proofLabel: '', document: sickDocument }
      : { ...base, ...empty, status: 'TANPA KETERANGAN', tone: 'alpha', note: `Tanpa Keterangan (Alpha)${noticeSuffix}`, photoUrl: '', mapsUrl: '', proofLabel: '', document: sickDocument };
  }

  const proof = { photoUrl: checkIn?.photoUrl || '', mapsUrl: checkIn?.mapsUrl || '', locationName: checkIn?.locationName || '', locationType: checkIn?.locationType || '', officeDistanceMeters: checkIn?.officeDistanceMeters ?? null, officeLocationStatus: checkIn?.officeLocationStatus || '' }; // geofence kantor

  // Sakit / Izin: tidak bekerja, jam & durasi tidak ditampilkan.
  if (checkIn?.reasonCode === 'SAKIT' || checkIn?.reasonCode === 'IZIN') {
    const isSick = checkIn.reasonCode === 'SAKIT';
    // [UBAH] Status baris mengikuti persetujuan: SAKIT hanya SETELAH disetujui; selama
    // menunggu tampil "MENUNGGU APPROVAL". (Yang ditolak tidak sampai sini -- lihat
    // rejectedSick di groupByDate.)
    if (isSick && checkIn.documentDeadlineExpired) return {
      ...base, ...empty, status: key > todayKey ? 'BELUM ABSEN' : 'TANPA KETERANGAN', tone: key > todayKey ? 'belum' : 'alpha',
      note: 'Batas upload surat dokter terlewati',
      photoUrl: '', mapsUrl: '', proofLabel: '',
      document: { recordId: checkIn.id, url: checkIn.documentUrl, expired: true },
    };
    const isPending = isSick && checkIn.approvalStatus === 'PENDING';
    // [BARU] Izin sakit multi-hari: "Hari ke-2 dari 3".
    const dayInfo = isSick && checkIn.leaveDays > 1 ? ` · Hari ke-${checkIn.dayNumber || 1} dari ${checkIn.leaveDays}` : '';
    return {
      ...base,
      ...empty,
      status: isSick ? (isPending ? 'MENUNGGU APPROVAL' : 'SAKIT') : 'CUTI',
      tone: isSick ? (isPending ? 'menunggu' : 'sakit') : 'cuti',
      note: `${checkIn.note || (isSick ? 'Sakit' : 'Izin')}${dayInfo}`,
      ...proof,
      proofLabel: 'Foto Bukti',
      // [BARU] Surat dokter: link bila sudah diunggah, tombol upload susulan bila belum.
      document: isSick && checkIn.documentRequired
        ? { recordId: checkIn.id, url: checkIn.documentUrl, expired: checkIn.documentDeadlineExpired, reviewStatus: checkIn.documentReviewStatus, reviewNote: checkIn.documentReviewNote, startDate: checkIn.documentStartDate, endDate: checkIn.documentEndDate } // [UBAH] + reviewStatus
        : null,
    };
  }

  const publishedShift = schedulesByDate[key];
  const shifting = String(divisionType).toUpperCase() === 'SHIFTING';
  const bounds = shiftBounds(key, shifting ? publishedShift?.startTime : regularDay.startTime, shifting ? publishedShift?.endTime : regularDay.endTime); // [UBAH] jam jadwal hari itu
  const sessionEvidence = checkIn?.scheduledWorkStart ? checkIn : checkOut?.scheduledWorkStart ? checkOut : null;
  const lateStart = sessionEvidence?.scheduledWorkStart || bounds?.startsAt;
  const lateMinutes = checkIn?.recordedAt && lateStart ? Math.max(0, Math.floor((checkIn.recordedAt - lateStart) / 60000)) : 0;
  const isHolidayOvertime = Boolean(checkIn?.holidayOvertime);
  const isLate = !isHolidayOvertime && Boolean(checkIn?.isLate);
  // Display-only estimate for completed regular workdays; never create attendance
  // evidence or use an assumed checkout to credit holiday overtime.
  const scheduledEnd = sessionEvidence?.scheduledWorkEnd || bounds?.endsAt;
  const shiftExpired = shifting && scheduledEnd
    && jakartaWallClock(now) >= shiftCheckoutDeadline(scheduledEnd, Object.values(schedulesByDate), key);
  const regularExpired = !shifting && key < todayKey && isAttendanceWorkday(key, [], divisionType, holidaysByDate);
  const automaticCheckoutAt = !isHolidayOvertime && checkIn && !checkOut && (shiftExpired || regularExpired) ? scheduledEnd : null;
  const waitingCheckout = !automaticCheckoutAt && (isToday || (shifting && !shiftExpired));

  let note = 'Bekerja Normal';
  if (isLate) note = lateMinutes > 0 ? `Terlambat ${formatLateDuration(lateMinutes)}` : 'Terlambat';
  if (!checkOut) note += waitingCheckout ? ' (Sedang Bekerja)' : ' (Tidak Absen Pulang)';
  // [BARU] Keterangan saat check-out (mis. "Pulang cepat: ...") ikut tampil di catatan.
  if (checkOut?.note) note += ` · ${checkOut.note}`;
  note += noticeSuffix; // [BARU]

  // [BARU] Catatan TAMBAHAN untuk kolom Keterangan / Catatan (tanpa mengulang
  // kata "Bekerja Normal" / "Terlambat N Menit" yang sudah jadi badge).
  const workLocationLabel = proof.locationType === 'WFH_DINAS' ? 'Absen WFH / Dinas' : proof.locationType === 'KANTOR' ? 'Absen di Kantor' : '';
  const officeDistanceNotice = proof.officeLocationStatus === 'TOO_FAR'
    ? `Lokasi di luar jangkauan kantor (+${Math.max(0, Number(proof.officeDistanceMeters || 0) - 50).toLocaleString('id-ID')} m). Pastikan user berada di area kantor`
    : proof.officeLocationStatus === 'NOT_CONFIGURED' && proof.locationType === 'KANTOR'
      ? 'Validasi titik kantor belum dikonfigurasi' : '';
  const noteDetail = [
    workLocationLabel,
    officeDistanceNotice,
    !checkOut ? (waitingCheckout ? 'Sedang bekerja' : 'Tidak Absen Pulang') : '',
    checkOut?.note || '',
    lateDescription,
    rejectionText,
  ].filter(Boolean).join(' · ');

  // [UBAH] Lembur hari libur tidak dihitung sebagai jam kerja normal (dihitung lewat pengajuan lembur).
  const minutesWorked = isHolidayOvertime ? (checkOut ? 0 : null) : shifting && !bounds ? null : normalWorkMinutes(
    checkIn?.recordedAt, checkOut?.recordedAt || automaticCheckoutAt, key, sessionEvidence ? { ...sessionEvidence, requiredMinutes:sessionEvidence.scheduledWorkMinutes } : shifting ? publishedShift : regularDurationSchedule(regularDay),
  );

  return {
    ...base,
    checkIn: formatClock(checkIn?.recordedAt),
    checkOut: automaticCheckoutAt ? `${formatClock(automaticCheckoutAt)} (otomatis sistem)` : formatClock(checkOut?.recordedAt),
    automaticCheckout: Boolean(automaticCheckoutAt),
    duration: formatDuration(minutesWorked),
    durationMinutes: minutesWorked, // angka mentah, dipakai untuk sort kolom Durasi
    status: isHolidayOvertime ? 'LEMBUR HARI LIBUR' : isLate ? lateAttendanceStatus(lateNotice?.approvalStatus) : 'HADIR TEPAT WAKTU',
    shift: isHolidayOvertime ? 'Libur' : base.shift,
    holidayOvertime: isHolidayOvertime,
    attendanceCheckInAt: checkIn?.recordedAt || null,
    attendanceCheckOutAt: checkOut?.recordedAt || null,
    lateApprovalStatus: lateNotice?.approvalStatus || null,
    tone: isLate ? 'telat' : 'hadir',
    lateMinutes: isLate ? lateMinutes : 0, // [BARU]
    document: sickDocument,
    noteDetail, // [BARU]
    note,
    photoUrl: proof.photoUrl || checkOut?.photoUrl || '',
    mapsUrl: proof.mapsUrl || checkOut?.mapsUrl || '',
    locationName: proof.locationName || checkOut?.locationName || '', // [BARU]
    locationType: proof.locationType || checkOut?.locationType || '',
    officeDistanceMeters: proof.officeDistanceMeters,
    officeLocationStatus: proof.officeLocationStatus,
    proofLabel: 'Selfie GPS',
  };
}

// [UBAH] + regularSchedule (jam kerja divisi Regular dari /api/jadwal/me atau data laporan; null = 08:00 - 17:00).
export function buildMonthlyRows(records, year, month, now = new Date(), schedules = [], divisionType = 'REGULAR', holidaysByDate = LOCAL_HOLIDAYS_2026, regularSchedule = null) {
  const byDate = groupByDate(records.map((record) => ({ ...record, documentDeadlineExpired: isSickDocumentExpired(record, now) })));
  const schedulesByDate = Object.fromEntries((schedules || []).map((item) => [item.date, item]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = dateKey(today);
  const { start, end } = getPeriodRange(year, month);

  // Jangan menuduh "Alpha" untuk hari sebelum catatan absensi pertama
  // karyawan (mis. sebelum ia bergabung / sebelum modul ini dipakai) --
  // hari-hari itu tetap tampil, tapi berisi "-".
  const firstRecordKey = Array.from(byDate.keys()).sort()[0] || null;

  const rows = [];
  for (let date = new Date(start); date <= end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) {
    const key = dateKey(date);
    let entry = byDate.get(key);
    // The certificate covers calendar dates; attendance only counts scheduled workdays.
    if (entry && !isAttendanceWorkday(key, schedules, divisionType, holidaysByDate)) {
      entry = { ...entry };
      if (entry.checkIn?.reasonCode === 'SAKIT') entry.checkIn = null;
      entry.sickNotice = null;
      entry.rejectedSick = null;
      entry.lateNotice = null;
      if (!entry.checkIn && !entry.checkOut && !entry.lateNotice) entry = null;
    }

    if (date > today && !entry) {
      const future = blankRow(key);
      const schedule = schedulesByDate[key];
      future.shift = getScheduleLabel(key, schedulesByDate, divisionType, holidaysByDate, regularSchedule);
      const isRegularWorkday = String(divisionType || '').toUpperCase() !== 'SHIFTING'
        && !isWeekend(date) && !holidaysByDate[key];
      const isShiftWorkday = String(divisionType || '').toUpperCase() === 'SHIFTING'
        && Boolean(schedule?.shiftName);
      if (isRegularWorkday || isShiftWorkday) {
        future.status = 'BELUM ABSEN';
        future.tone = 'belum';
        future.note = 'Jadwal kerja belum dimulai';
      }
      rows.push(future);
      continue;
    }

    if (!entry) {
      // Tidak ada data. Hari kerja yang sudah lewat (dan tidak libur, serta
      // setelah catatan absensi pertama) dinilai "Tanpa Keterangan (Alpha)";
      // hari ini "Belum Absen". Selain itu barisnya tetap tampil, isinya "-".
      const isToday = key === todayKey;
      const isWorkday = !isWeekend(date) && !holidaysByDate[key];
      const schedule = schedulesByDate[key];
      const isScheduledWorkday = String(divisionType || '').toUpperCase() === 'SHIFTING'
        ? Boolean(schedule?.shiftName)
        : isWorkday;
      const isEvaluable = isToday || (firstRecordKey && key >= firstRecordKey) || isScheduledWorkday;
      if (!(isScheduledWorkday && isEvaluable)) {
        const blank = blankRow(key);
        blank.shift = getScheduleLabel(key, schedulesByDate, divisionType, holidaysByDate, regularSchedule);
        rows.push(blank);
        continue;
      }
    }
    const row = resolveRow(key, entry || { checkIn: null, checkOut: null }, todayKey, schedulesByDate, divisionType, holidaysByDate, regularSchedule, now);
    // An early-checkout sick notice is subject to the same certificate obligation;
    // retain recorded timestamps and duration as evidence while changing its status.
    if (entry?.sickNotice?.documentDeadlineExpired && date <= today) {
      row.status = 'TANPA KETERANGAN'; row.tone = 'alpha';
      row.note = 'Batas upload surat dokter terlewati';
      row.noteDetail = row.note;
    }
    rows.push(row);
  }

  return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// [BARU] Tempelkan data lembur (dari Pengajuan Lembur) ke baris per hari.
// Dipakai di semua baris -- termasuk akhir pekan/libur tanpa absensi, karena
// lembur justru sering terjadi di hari tersebut.
// [UBAH] Satu tanggal sekarang bisa punya BEBERAPA lembur sah (pengajuan awal +
// "Tambah Lembur" saat check-out, mis. 17:00-19:00 lalu 19:00-20:00), jadi yang
// tidak ditolak DIJUMLAH. Ada yang masih menunggu -> status MENUNGGU; semuanya
// ACC -> ACC. Bila semuanya ditolak, tampil "Ditolak" seperti sebelumnya.
export function attachOvertime(rows, overtimeRecords = []) {
  const byDate = new Map();
  overtimeRecords.forEach((record) => {
    if (!byDate.has(record.date)) byDate.set(record.date, []);
    byDate.get(record.date).push(record);
  });

  return rows.map((row) => {
    const records = byDate.get(row.date);
    if (!records) return { ...row, overtime: null };

    const active = records.filter((record) => record.statusCode !== 'REJECTED');
    if (active.length === 0) {
      const status = getOvertimeStatus('REJECTED');
      return {
        ...row,
        overtime: {
          minutes: records[0].totalMinutes,
          duration: records[0].duration,
          startTime: records[0].startTime, // [BARU] jam mulai/selesai untuk kolom laporan
          endTime: records[0].endTime,
          statusLabel: status.shortLabel,
          tone: status.tone,
        },
      };
    }

    const totalMinutes = active.reduce((sum, record) => sum + (record.statusCode === 'APPROVED' ? creditedOvertimeMinutes(record, row) : record.totalMinutes || 0), 0);
    const pendingMinutes = active
      .filter((record) => record.statusCode === 'PENDING')
      .reduce((sum, record) => sum + (record.totalMinutes || 0), 0);
    const status = getOvertimeStatus(pendingMinutes > 0 ? 'PENDING' : 'APPROVED');
    // [BARU] Lebih dari satu sesi lembur di hari yang sama: mulai = sesi paling awal,
    // selesai = akhir sesi paling akhir ("HH:mm" bisa diurutkan sebagai teks).
    const bySession = [...active].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
    return {
      ...row,
      overtime: {
        minutes: totalMinutes,
        duration: formatOvertimeDuration(totalMinutes),
        startTime: bySession[0].startTime,
        endTime: bySession[bySession.length - 1].endTime,
        statusLabel: status.shortLabel,
        tone: status.tone,
        // Rincian untuk tooltip: "17:00-19:00 (ACC) | 19:00-20:00 (MENUNGGU)"
        detail: active
          .map((record) => `${record.startTime}-${record.endTime} (${getOvertimeStatus(record.statusCode).shortLabel})`)
          .join(' | '),
      },
    };
  });
}

// Teks lembur untuk CSV & PDF: "2 Jam (ACC)" / "Ditolak" / "-"
function toOvertimeText(overtime) {
  if (!overtime) return '-';
  if (overtime.tone === 'rejected') return 'Ditolak';
  return `${overtime.duration} (${overtime.statusLabel})`;
}

// [UBAH] Urutan kolom: ... Status Presence, Lokasi & Foto, Lembur, Keterangan / Catatan
export const REPORT_HEADERS = [
  'Tanggal',
  'Jadwal Shift',
  'Jam Masuk',
  'Jam Pulang',
  'Durasi',
  'Status Presence',
  'Lokasi & Foto',
  'Lembur',
  'Keterangan / Catatan',
];

// Baris teks untuk CSV & PDF (kolom sama dengan tabel di layar).
// includeUrl=true (CSV) menyertakan link foto; PDF cukup label-nya saja.
export function toReportRows(rows, { includeUrl = false } = {}) {
  return rows.map((row) => [
    row.isToday ? `${row.dateLabel} (Hari ini)` : row.dateLabel,
    row.shift,
    row.checkIn || '-',
    row.checkOut || '-',
    row.duration || '-',
    row.status,
    row.photoUrl ? (includeUrl ? row.photoUrl : row.proofLabel) : '-',
    toOvertimeText(row.overtime),
    // [BARU] Rekap ikut menandai sakit yang surat dokternya belum diunggah.
    row.document && !row.document.url ? `${row.note} (Surat dokter belum diunggah)` : row.note,
  ]);
}
