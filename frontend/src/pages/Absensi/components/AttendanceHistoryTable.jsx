import useAttendanceClock from '../hooks/useAttendanceClock';
// src/pages/Absensi/components/AttendanceHistoryTable.jsx
//
// [UBAH] Tabel riwayat sekarang bertajuk "JADWAL & LOG ABSENSI BULANAN
// KARYAWAN": ada filter PERIODE BULAN (panah sebelumnya/berikutnya) berbasis
// TUTUP BUKU (tgl 21 s/d tgl 20, mis. 21 Agu - 20 Sep), tombol
// Unduh CSV & Unduh PDF untuk rekap bulan yang dipilih, dan kolom tabel
// disamakan dengan desain: Tanggal, Jadwal Shift, Jam Masuk, Jam Pulang,
// Durasi, Status Presence, Keterangan / Catatan, Bukti / Foto.
// Kontrol "Lihat semua / Ringkas" + paginasi TETAP dipertahankan; di mode
// "Lihat semua" ada pilihan jumlah baris per halaman (10 / 20 / 30).
//
// [UBAH] Kolom tabel kini 7 (mengikuti desain referensi): Tanggal, Jadwal
// Shift, Jam Masuk, Jam Pulang, Durasi, Lembur, Keterangan / Catatan.
// Badge status (Hadir / Terlambat / Cuti / dst) dan link Foto & Peta
// DIPINDAH ke dalam kolom Keterangan / Catatan (badge di atas, catatan di
// bawahnya) -- kolom "Status Presence" dan "Lokasi & Foto" dihapus.
//
// Header kolom bisa diklik untuk sort naik/turun (asc/desc); nilai kosong ("-")
// selalu diurutkan paling bawah, apa pun arahnya.
//
// "Lihat semua" menampilkan SETIAP tanggal dalam periode (21 s/d 20, sampai
// hari ini); tanggal tanpa data tetap muncul dengan isi "-".
//
// Pembentukan baris (per hari, status, keterangan, dst) ada di
// ../utils/monthlyAttendance.js -- dipakai bersama oleh tabel, CSV, dan PDF
// supaya isinya selalu sama.
//
// [CATATAN PENGEMBANGAN] Status "CUTI" saat ini hanya berasal dari
// pengajuan Izin lewat halaman Absensi. Untuk memasukkan cuti tahunan yang
// disetujui di modul Cuti (leave_requests), tambahkan sumber datanya di
// buildMonthlyRows() -- struktur tabel tidak perlu diubah.
//
// [UBAH] Mode ringkas = minggu berjalan; "Lihat semua" = navigasi mingguan Senin-Minggu di dalam periode
// tutup buku 21-20 (utils/attendanceWeeks.js), menggantikan paginasi 10/20/30 baris. Ekspor CSV/PDF tetap satu periode penuh.

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, FileDown, FileText } from 'lucide-react'; // CircleCheck, MapPin, Upload dipindah ke AttendanceNoteCell
import { downloadCsv } from '../../../utils/csvExport';
import {
  REPORT_HEADERS,
  attachOvertime,
  buildMonthlyRows,
  formatPeriodLabel,
  getCurrentPeriod,
  toReportRows,
} from '../utils/monthlyAttendance';
import { buildAttendanceWeeks, currentAttendanceWeek } from '../utils/attendanceWeeks';
import AttendanceNoteCell from './AttendanceNoteCell'; // [BARU]
import { resolveNoteMeta } from '../utils/attendanceNote';
import { IS_NOTE_DEMO_ENABLED, buildDemoNoteRows } from '../utils/dummyAttendanceNotes'; // [BARU][SEMENTARA] data dummy, hapus saat backend siap
import './AttendanceHistoryTable.css';
import { getMyWorkSchedule } from '../../../services/attendanceService';
import { LOCAL_HOLIDAYS_2026 } from '../../../constants/holidays';
import { buildHolidayMap, toHolidayList } from '../../../utils/holidayMap'; // [BARU]
import { formatRegularHours, resolveRegularDay } from '../../../utils/regularSchedule'; // [BARU]
import { getHolidaysByMonth } from '../../../services/holidayService';
import { getRiwayatByUser } from '../../../services/CutiService'; // [BARU] cuti disetujui
import { attachApprovedLeave } from '../utils/approvedLeave';

// [BARU] Definisi kolom: `value` = nilai yang dipakai untuk sort. Nilai kosong
// (null / '' / '-') selalu ditaruh paling bawah.
const COLUMNS = [
  { key: 'date', label: 'TANGGAL', value: (row) => row.date },
  { key: 'shift', label: 'JADWAL SHIFT', value: (row) => row.shift },
  { key: 'checkIn', label: 'JAM MASUK', value: (row) => row.checkIn },
  { key: 'checkOut', label: 'JAM PULANG', value: (row) => row.checkOut },
  { key: 'duration', label: 'DURASI', value: (row) => row.durationMinutes },
  { key: 'overtime', label: 'LEMBUR', value: (row) => (row.overtime && row.overtime.tone !== 'rejected' ? row.overtime.minutes : null) },
  // [UBAH] Kolom ini sekarang bisa di-sort berdasarkan teks status (badge).
  { key: 'note', label: 'KETERANGAN / CATATAN', value: (row) => (row.tone ? row.status : null) },
];

const isBlank = (value) => value === null || value === undefined || value === '' || value === '-';

const REPORT_TITLE = 'JADWAL & LOG ABSENSI BULANAN KARYAWAN';

// [UBAH] Sel Lembur: durasi berwarna oranye (sesuai referensi). Badge status
// hanya muncul bila pengajuan belum ACC (Menunggu / Ditolak).
function OvertimeCell({ overtime }) {
  if (!overtime) return <span className="abs-empty-cell">-</span>;
  if (overtime.tone === 'rejected') {
    return <span className="abs-overtime-badge abs-overtime-rejected">{overtime.statusLabel}</span>;
  }
  return (
    <div className="abs-overtime-stack" title={overtime.detail /* [BARU] rincian bila >1 lembur dalam sehari */}>
      <strong className="abs-overtime-value">{overtime.duration}</strong>
      {overtime.tone !== 'approved' && (
        <span className={`abs-overtime-badge abs-overtime-${overtime.tone}`}>{overtime.statusLabel}</span>
      )}
    </div>
  );
}

function MobileAttendanceHistory({ rows, columns, sort, onSort, corrections, onUploadDocument, onRequestCorrection }) {
  return (
    <div className="abs-mobile-history">
      <div className="abs-mobile-sort">
        <label>Urutkan
          <select value={sort.key} onChange={(event) => onSort(event.target.value)}>
            {columns.map(column => <option value={column.key} key={column.key}>{column.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => onSort(sort.key)} aria-label={`Ubah urutan menjadi ${sort.dir === 'asc' ? 'menurun' : 'menaik'}`}>
          {sort.dir === 'asc' ? <ArrowUp size={15} aria-hidden="true" /> : <ArrowDown size={15} aria-hidden="true" />}
          {sort.dir === 'asc' ? 'Menaik' : 'Menurun'}
        </button>
      </div>
      {rows.length === 0 && <p className="abs-mobile-empty">Belum ada riwayat absensi pada periode ini.</p>}
      {rows.map(row => {
        const correctionStatus = corrections[row.date];
        const { badge } = resolveNoteMeta(row, { correctionStatus });
        return (
          <article className={`abs-mobile-day${row.isToday ? ' is-today' : ''}`} key={row.date} aria-label={`Absensi ${row.dateLabel}`}>
            <header className="abs-mobile-day-heading">
              <div><strong>{row.dateLabel}</strong>{row.isToday && <span className="abs-mobile-today">Hari ini</span>}</div>
              <div className="abs-mobile-status-stack">
                {badge && <span className={`abs-mobile-status abs-mobile-status--${badge.tone}`}>{badge.label}</span>}
                {/Tidak Absen Pulang/i.test(row.noteDetail || '') && (
                  <strong className="abs-mobile-status abs-mobile-status--absen">TIDAK ABSEN PULANG</strong>
                )}
                {row.leaveCancelled && <span className="abs-mobile-status abs-mobile-status--menunggu">BATAL CUTI</span>}
              </div>
            </header>
            <p className="abs-mobile-shift"><span>Jadwal:</span> {row.shift || '-'}</p>
            <dl className="abs-mobile-times">
              <div><dt>Jam masuk</dt><dd>{row.checkIn || '—'}</dd></div>
              <div><dt>Jam pulang</dt><dd>{row.checkOut || '—'}</dd></div>
              <div><dt>Durasi</dt><dd>{row.duration || '—'}</dd></div>
            </dl>
            <div className="abs-mobile-day-footer">
              <div className="abs-mobile-overtime"><span>Lembur:</span><OvertimeCell overtime={row.overtime} /></div>
              <details className="abs-mobile-details">
                <summary>Rincian <ChevronDown size={14} aria-hidden="true" /></summary>
                <div className="abs-mobile-detail-content">
                  <span className="abs-mobile-detail-label">Keterangan / Catatan</span>
                  <AttendanceNoteCell row={row} correctionStatus={correctionStatus}
                    onUploadDocument={onUploadDocument} onRequestCorrection={onRequestCorrection} />
                </div>
              </details>
            </div>
          </article>
        );
      })}
    </div>
  );
}

// [BARU] Pilihan baris per halaman di mode "Lihat semua". WEEKLY_MODE = navigasi mingguan (perilaku sebelumnya).
const PAGE_SIZE_OPTIONS = [5, 10, 20, 31];
const WEEKLY_MODE = 'week';
const DEFAULT_PAGE_SIZE = 5;

export default function AttendanceHistoryTable({ records, overtimeRecords = [], corrections = {}, onUploadDocument, onRequestCorrection }) { // [UBAH] + corrections, onRequestCorrection
  const currentPeriod = useMemo(() => getCurrentPeriod(new Date()), []);
  const [period, setPeriod] = useState(currentPeriod);
  const [expanded, setExpanded] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE); // [BARU] baris per halaman, atau WEEKLY_MODE
  const [pageIndex, setPageIndex] = useState(0); // [BARU] halaman aktif (mulai 0) pada mode baris
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [exporting, setExporting] = useState(false);
  const [schedules, setSchedules] = useState([]);
  const [divisionType, setDivisionType] = useState('REGULAR');
  const [regularSchedule, setRegularSchedule] = useState(null); // [BARU] jam kerja divisi Regular
  const [scheduleLoaded, setScheduleLoaded] = useState(false);
  const [holidaysByDate, setHolidaysByDate] = useState(LOCAL_HOLIDAYS_2026);
  const [approvedLeaves, setApprovedLeaves] = useState([]); // Termasuk riwayat batal untuk keterangan per tanggal.

  // Muat juga pembatalan; segarkan saat data absensi dimuat ulang (termasuk setelah batal cuti hari ini).
  useEffect(() => {
    let active = true;
    getRiwayatByUser({ silent: true })
      .then((leaves) => { if (active) setApprovedLeaves(leaves || []); })
      .catch(() => { if (active) setApprovedLeaves([]); });
    return () => { active = false; };
  }, [records]);

  useEffect(() => {
    let active = true;
    const previousMonth = new Date(period.year, period.month - 1, 1); // aman untuk Januari -> Desember tahun lalu
    Promise.all([
      getMyWorkSchedule(period.year, period.month + 1),
      // [UBAH] Periode tutup buku (21 s/d 20) melewati DUA bulan kalender: libur bulan
      // sebelumnya (tgl 21-akhir bulan) ikut diambil, sebelumnya hanya bulan akhir.
      // [UBAH] Gagal memuat = null (bukan []) supaya buildHolidayMap tahu kapan memakai data cadangan.
      Promise.all([
        getHolidaysByMonth(previousMonth.getFullYear(), previousMonth.getMonth() + 1, { silent: true }).then(toHolidayList).catch(() => null),
        getHolidaysByMonth(period.year, period.month + 1, { silent: true }).then(toHolidayList).catch(() => null),
      ]),
    ])
      .then(([result, holidayResults]) => {
        if (!active) return;
        setSchedules(result?.schedules || []);
        setDivisionType(result?.divisionType || 'REGULAR');
        setRegularSchedule(result?.regularSchedule || null); // [BARU]
        // [UBAH] API = sumber utama; data lokal hanya untuk bulan yang gagal dimuat.
        setHolidaysByDate(buildHolidayMap([
          { year: previousMonth.getFullYear(), month: previousMonth.getMonth() + 1, holidays: holidayResults[0] },
          { year: period.year, month: period.month + 1, holidays: holidayResults[1] },
        ]));
        setScheduleLoaded(true);
      })
      .catch(() => { if (active) { setSchedules([]); setScheduleLoaded(true); } });
    return () => { active = false; };
  }, [period.year, period.month]);

  const isCurrentPeriod = period.year === currentPeriod.year && period.month === currentPeriod.month;
  const periodLabel = formatPeriodLabel(period.year, period.month);
  const upcomingSchedules = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const byDate = new Map(schedules.map((item) => [item.date, item]));
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const published = byDate.get(dateKey);
      const weekend = date.getDay() === 0 || date.getDay() === 6;
      if (divisionType === 'SHIFTING') {
        return { dateKey, date, label: !scheduleLoaded ? 'Memuat jadwal…' : !published ? 'Belum dipublikasikan' : published.shiftName ? `${published.shiftName} · ${published.startTime?.slice(0, 5)}–${published.endTime?.slice(0, 5)}` : 'Libur', off: Boolean(published && !published.shiftName) };
      }
      const nationalHoliday = holidaysByDate[dateKey];
      return { dateKey, date, label: weekend ? 'Libur' : nationalHoliday ? `Libur · ${nationalHoliday}` : `Reguler · ${formatRegularHours(resolveRegularDay(regularSchedule, dateKey)).replace(' - ', '–')}`, off: weekend || Boolean(nationalHoliday) };
    });
  }, [schedules, divisionType, scheduleLoaded, holidaysByDate, regularSchedule]); // [UBAH] + regularSchedule

  const attendanceNow = useAttendanceClock();
  const dailyRows = useMemo(
    () => (IS_NOTE_DEMO_ENABLED && isCurrentPeriod
      ? buildDemoNoteRows() // [SEMENTARA] pratinjau desain tanpa backend
      : attachApprovedLeave( // [UBAH] hari cuti disetujui tidak lagi terbaca Alpha
        attachOvertime(buildMonthlyRows(records, period.year, period.month, attendanceNow, schedules, divisionType, holidaysByDate, regularSchedule), overtimeRecords),
        approvedLeaves,
      )),
    [records, overtimeRecords, period.year, period.month, isCurrentPeriod, schedules, divisionType, holidaysByDate, regularSchedule, approvedLeaves, attendanceNow],
  );

  // Urutan di layar mengikuti sort; ekspor CSV/PDF tetap urut tanggal
  // (dailyRows) supaya rekap konsisten.
  const sortedRows = useMemo(() => {
    const column = COLUMNS.find((item) => item.key === sort.key) || COLUMNS[0];
    const factor = sort.dir === 'asc' ? 1 : -1;
    const byDateDesc = (a, b) => (a.date < b.date ? 1 : -1);
    return [...dailyRows].sort((a, b) => {
      const valueA = column.value(a);
      const valueB = column.value(b);
      const blankA = isBlank(valueA);
      const blankB = isBlank(valueB);
      if (blankA && blankB) return byDateDesc(a, b);
      if (blankA) return 1;
      if (blankB) return -1;
      const result = typeof valueA === 'number' && typeof valueB === 'number'
        ? valueA - valueB
        : String(valueA).localeCompare(String(valueB), 'id');
      return result === 0 ? byDateDesc(a, b) : result * factor;
    });
  }, [dailyRows, sort]);

  const toggleSort = (key) => {
    setPageIndex(0); // [BARU] urutan berubah -> kembali ke halaman pertama
    setSort((current) => (
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' }
    ));
  };

  const weeks = useMemo(() => buildAttendanceWeeks(period.year, period.month), [period.year, period.month]);
  const defaultWeek = currentAttendanceWeek(weeks);
  const weekIndex = expanded && selectedWeek !== null
    ? Math.min(Math.max(0, selectedWeek), weeks.length - 1)
    : defaultWeek;
  const activeWeek = weeks[weekIndex];
  // [UBAH] Mode baris (Lihat semua + pilihan 5/10/20/31): halaman = potongan baris dari urutan layar.
  // Mode ringkas dan "Per minggu" tetap menampilkan satu minggu Senin-Minggu.
  const rowMode = expanded && pageSize !== WEEKLY_MODE;
  const totalPages = rowMode ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const currentPage = Math.min(pageIndex, totalPages - 1);
  const visibleRows = rowMode
    ? sortedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    : sortedRows.filter((row) => row.date >= activeWeek.from && row.date <= activeWeek.to);
  const firstRowNumber = visibleRows.length ? currentPage * pageSize + 1 : 0;
  const formatWeekDate = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
  const weekLabel = `${formatWeekDate(activeWeek.from)} – ${formatWeekDate(activeWeek.to)}`;

  const toggleExpanded = () => {
    setExpanded((current) => !current);
    setSelectedWeek(null);
    setPageIndex(0); // [BARU]
  };

  // [BARU] Ganti jumlah baris per halaman -> kembali ke halaman pertama.
  const handlePageSizeChange = (event) => {
    const { value } = event.target;
    setPageSize(value === WEEKLY_MODE ? WEEKLY_MODE : Number(value));
    setPageIndex(0);
    setSelectedWeek(null);
  };

  const shiftPeriod = (delta) => {
    setScheduleLoaded(false);
    setPeriod((current) => {
      const target = new Date(current.year, current.month + delta, 1);
      // Tidak boleh melewati periode yang sedang berjalan.
      if (target > new Date(currentPeriod.year, currentPeriod.month, 1)) return current;
      return { year: target.getFullYear(), month: target.getMonth() };
    });
    setSelectedWeek(null);
    setPageIndex(0); // [BARU]
  };

  const filePrefix = `rekap_absensi_tutup-buku_${period.year}-${String(period.month + 1).padStart(2, '0')}`;

  const handleExportCsv = () => {
    downloadCsv({
      headers: REPORT_HEADERS,
      rows: toReportRows(dailyRows, { includeUrl: true }),
      fileNamePrefix: filePrefix,
    });
  };

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // jsPDF di-load lazy: baru diunduh browser saat tombol ini diklik.
      const { downloadAttendancePdf } = await import('../../../utils/attendancePdfExport');
      downloadAttendancePdf({
        title: REPORT_TITLE,
        periodLabel,
        fileNamePrefix: filePrefix,
        headers: REPORT_HEADERS,
        rows: toReportRows(dailyRows),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="abs-history-section">
      <div className="abs-section-heading">
        <div>
          <h2>{REPORT_TITLE}</h2>
          <div className="abs-period-filter">
            <span className="abs-period-label">Periode Bulan:</span>
            <div className="abs-period-picker">
              <button type="button" onClick={() => shiftPeriod(-1)} aria-label="Bulan sebelumnya">
                <ChevronLeft aria-hidden="true" />
              </button>
              <span className="abs-period-value">{periodLabel}</span>
              <button type="button" onClick={() => shiftPeriod(1)} disabled={isCurrentPeriod} aria-label="Bulan berikutnya">
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="abs-heading-actions">
          <button type="button" className="abs-outline-button" onClick={toggleExpanded}>
            {expanded ? 'Ringkas' : 'Lihat semua'}
            <ChevronDown className={expanded ? 'is-flipped' : ''} aria-hidden="true" />
          </button>
          <button type="button" className="abs-outline-button" onClick={handleExportCsv}>
            <FileText aria-hidden="true" />
            Unduh Rekap CSV
          </button>
          <button type="button" className="abs-dark-button" onClick={handleExportPdf} disabled={exporting}>
            <FileDown aria-hidden="true" />
            {exporting ? 'Menyiapkan...' : 'Unduh Rekap PDF'}
          </button>
        </div>
      </div>

      <section className="abs-upcoming-schedule" aria-label="Jadwal kerja tujuh hari ke depan">
        <div className="abs-upcoming-schedule-heading">
          <h3>Jadwal Kerja Saya</h3>
          <span>{divisionType === 'SHIFTING' ? 'Non Regular (Shift)' : 'Regular'}</span>
        </div>
        <div className="abs-upcoming-schedule-list">
          {upcomingSchedules.map(({ dateKey, date, label, off }) => (
            <div className={`abs-upcoming-schedule-item${off ? ' is-off' : ''}`} key={dateKey}>
              <b>{date.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </section>

      <MobileAttendanceHistory rows={visibleRows} columns={COLUMNS} sort={sort} onSort={toggleSort}
        corrections={corrections} onUploadDocument={onUploadDocument} onRequestCorrection={onRequestCorrection} />

      <div className="abs-table-wrap abs-history-desktop">
        <table className="abs-log-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => {
                if (column.sortable === false) 
                  return <th key={column.key}>{column.label}</th>;
                
                const active = sort.key === column.key;
                const SortIcon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th key={column.key} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button
                      type="button"
                      className={`abs-sort-button${active ? ' is-active' : ''}`}
                      onClick={() => toggleSort(column.key)}
                      title={`Urutkan ${column.label}`}
                    >
                      <span>{column.label}</span>
                      <SortIcon aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          {/* key={...} memaksa remount <tbody> supaya animasi baris
              (abs-tbody-page) terpicu ulang tiap ganti halaman/bulan. */}
          <tbody key={`${period.year}-${period.month}-${sort.key}-${sort.dir}-${rowMode ? `p${currentPage}-${pageSize}` : weekIndex}-${expanded ? 'expanded' : 'collapsed'}`} className="abs-tbody-page">
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={COLUMNS.length} className="abs-empty-row">Belum ada riwayat absensi pada periode ini.</td>
              </tr>
            )}
            {visibleRows.map((row, index) => (
              <tr key={row.date} className={row.isToday ? 'is-today' : ''} style={{ '--abs-row-delay': `${index * 0.05}s` }}>
                <td className="abs-date-cell">
                  {/* [UBAH] Tanggal + penanda "Hari ini" dibungkus flex supaya titik hijau sejajar & berjarak tetap */}
                  <div className="abs-date-line">
                    <strong>{row.dateLabel}</strong>
                    {row.isToday && <span className="abs-today-tag">(Hari ini)</span>}
                  </div>
                </td>
                <td className="abs-shift-cell">{row.shift === '-' ? <span className="abs-empty-cell">-</span> : row.shift}</td>
                <td className="abs-mono-cell">{row.checkIn || <span className="abs-empty-cell">{row.isToday ? '--:--:--' : '-'}</span>}</td>
                <td className="abs-mono-cell">{row.checkOut || <span className="abs-empty-cell">{row.isToday ? '--:--:--' : '-'}</span>}</td>
                <td className="abs-duration-cell">{row.duration || <span className="abs-empty-cell">-</span>}</td>
                <td><OvertimeCell overtime={row.overtime} /></td>
                <td className="abs-note-cell">
                  <AttendanceNoteCell
                    row={row}
                    correctionStatus={corrections[row.date]}
                    onUploadDocument={onUploadDocument}
                    onRequestCorrection={onRequestCorrection}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="abs-footer-bar" aria-label="Paginasi riwayat absensi">
        {/* [UBAH] Mode "Lihat semua": pilihan baris per halaman di kiri; mode ringkas tetap label minggu berjalan. */}
        {expanded ? (
          <label className="abs-page-size">
            Tampilkan
            <select value={pageSize} onChange={handlePageSizeChange} aria-label="Jumlah baris per halaman">
              {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size} / halaman</option>)}
              <option value={WEEKLY_MODE}>Per minggu</option>
            </select>
          </label>
        ) : (
          <span className="abs-page-range" aria-live="polite">
            {isCurrentPeriod ? 'Minggu berjalan' : 'Minggu terakhir periode'} · {weekLabel}
          </span>
        )}
        {expanded && (
          <div className="abs-pagination">
            <button type="button" className="abs-page-nav"
              onClick={() => (rowMode ? setPageIndex(currentPage - 1) : setSelectedWeek(weekIndex - 1))}
              disabled={rowMode ? currentPage === 0 : weekIndex === 0}
              aria-label={rowMode ? 'Halaman sebelumnya' : 'Minggu sebelumnya'}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <span className="abs-page-indicator">{rowMode ? `Halaman ${currentPage + 1} dari ${totalPages}` : 'Senin–Minggu'}</span>
            <button type="button" className="abs-page-nav"
              onClick={() => (rowMode ? setPageIndex(currentPage + 1) : setSelectedWeek(weekIndex + 1))}
              disabled={rowMode ? currentPage >= totalPages - 1 : weekIndex === weeks.length - 1}
              aria-label={rowMode ? 'Halaman berikutnya' : 'Minggu berikutnya'}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        )}
        <span className="abs-page-range" aria-live="polite">
          {!expanded || visibleRows.length === 0
            ? `${visibleRows.length} hari`
            : rowMode
              ? `${firstRowNumber}–${firstRowNumber + visibleRows.length - 1} dari ${sortedRows.length} hari`
              : `Minggu ${weekIndex + 1} dari ${weeks.length} · ${weekLabel}`}
        </span>
      </div>
    </section>
  );
}
