import { cancellationText, getLeaveCancellationSummary } from '../utils/leaveCancellation';
import { api, getStoredToken } from './api'; // [UBAH] + getStoredToken (dipakai berbagi hasil polling approval)

const statusLabel = (value) => ({ 
  CANCELLED: 'Batal Cuti', PENDING: 'Dalam Proses', APPROVED: 'Disetujui (ACC)', RETURNED: 'Dikembalikan', REJECTED: 'Ditolak' 
}[String(value || '').toUpperCase()] || value || 'Dalam Proses');

const statusCode = (value) => ({ 
  CANCELLED: 'DIBATALKAN', PENDING: 'PROSES', APPROVED: 'DISETUJUI', RETURNED: 'DIKEMBALIKAN', REJECTED: 'DITOLAK' 
}[String(value || '').toUpperCase()] || 'PROSES');

const dateText = (value) => {
  if (!value) return '-';
  const cleanDate = String(value).split('T')[0];
  const parsed = new Date(`${cleanDate}T00:00:00`);
  return isNaN(parsed.getTime()) ? '-' : parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

const logDateText = (value) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return '-';
  return new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(parsed).replace(',', '');
};

const logStatusLabel = (value) => ({
  CANCELLED: 'BATAL CUTI', PENDING: 'DIAJUKAN', APPROVED: 'DISETUJUI (ACC)', RETURNED: 'DIKEMBALIKAN (RETURN)', REJECTED: 'DITOLAK',
}[String(value || '').toUpperCase()] || value || '-');

const normalizedLeaveDays = (item) => {
  if (item?.totalDays != null && Number(item.totalDays) === 0) return 0;
  const leaveTypeName = item?.leaveType?.name || item?.leaveType || item?.jenisCuti || '';
  return String(leaveTypeName).trim().toLowerCase() === 'cuti setengah hari'
    ? 0.5
    : Number(item?.totalDays || 0);
};

// [BARU] Label sesi Cuti setengah hari. Kode "PAGI"/"SIANG" dikirim &
// diterima dari backend (kolom leave_requests.session); label lengkap ini
// yang ditampilkan ke user.
export const SESSION_LABELS = {
  PAGI: 'Sesi Pagi (08.00 - 12.00)',
  SIANG: 'Sesi Siang (13.00 - 17.00)',
};

// [BARU] Label sesi untuk satu record, dipakai popup detail & dropdown edit.
export const sessionLabel = (sessionCode) => SESSION_LABELS[String(sessionCode || '').trim().toUpperCase()] || '';

// [BARU] Suffix " • Sesi Pagi (...)" yang disisipkan ke teks durasi
// ("totalHari"/"durasi") supaya sesi otomatis tampil di mana pun durasi
// itu dirender -- popup Detail Cuti (Form.jsx), Riwayat & Status Cuti
// (LeaveHistory.jsx), dan daftar/detail approval (ListSection.jsx) --
// tanpa perlu mengubah komponen tampilan satu per satu.
const sessionSuffix = (item) => {
  const label = sessionLabel(item?.session);
  return label ? ` • ${label}` : '';
};

// [UBAH] Diekspor (sebelumnya private) supaya bisa dipakai ulang di
// ApproveSection.jsx & ListSection.jsx untuk format angka "Sisa Cuti"
// per-karyawan pemohon, yang sekarang bisa berupa desimal (mis. 1,5 hari)
// sejak manual_leave_balance & remainingAnnualLeave mendukung BigDecimal.
export const dayText = (value) => Number(value).toLocaleString('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export const getLeaveBalance = () => api.get('/api/cuti/balance/me');

// [BARU] Dipakai ModalDetailKaryawan.jsx (HR) untuk melihat sisa cuti
// tahunan karyawan lain -- bukan dirinya sendiri.
export const getLeaveBalanceByEmployeeId = (employeeId) => api.get(`/api/cuti/balance/${employeeId}`);

// [UBAH] Tambah parameter config opsional ({ silent }) -- diteruskan ke
// api.get supaya polling silent Karyawan.jsx (fetchKaryawan) tidak memicu
// LoadingScreen global berulang-ulang. Lihat services/api.js.
// Total sisa cuti (Tahunan + Lama) SEMUA karyawan sekaligus,
// dipakai TableKaryawan.jsx lewat Karyawan.jsx (fetchKaryawan).
export const getAllLeaveBalances = (config = {}) => api.get('/api/cuti/balance/all', config);

// [BARU] Ringkasan cuti global SEMUA karyawan sejak tanggal masuk sampai hari ini (khusus admin),
// dipakai tab "Ringkasan Cuti" di halaman Laporan (pages/Laporan/components/LeaveSummaryTable.jsx).
export const getAllLeaveSummaries = () => api.get('/api/cuti/summary/all');

// [UBAH] Tambah employeeId opsional -- dipakai form Cuti Susulan (HR pilih
// approver ATAS NAMA karyawan lain, bukan dirinya sendiri). Pemanggilan lama
// tanpa employeeId (mis. Ajukan Cuti normal) tetap jalan persis seperti sebelumnya,
// karena query hanya menambahkan &employeeId=... kalau parameter itu diisi.
export const getApprovers = (role, employeeId) => {
  const query = employeeId ? `role=${role}&employeeId=${employeeId}` : `role=${role}`;
  return api.get(`/api/karyawan/approvers?${query}`);
};

// [BARU] Daftar HRD (HRD_Admin & HRD_Karyawan) aktif yang boleh dipilih sebagai approver.
// Pemohon sendiri sudah dikeluarkan oleh backend.
export const getHrdApprovers = () => api.get('/api/karyawan/hrd-approvers');

export const getCoverOptions = (employeeId) => {
  const query = employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : '';
  return api.get(`/api/karyawan/cover-options${query}`);
};

export const getLeaveTypes = () => api.get('/api/jenis-cuti');
export const getCalendarLeaves = (year) => api.get(`/api/cuti/calendar?year=${year}`);

export async function submitCuti(payload) {
  const body = {
    leaveType: { leaveTypeId: Number(payload.leaveTypeId) },
    startDate: payload.startDate || payload.dariTanggal,
    endDate: payload.endDate || payload.sampaiTanggal,
    reason: payload.reason || payload.alasan,
    pendingWork: payload.pendingWork || payload.pekerjaanTertunda,
    coveredBy: payload.coveredBy || payload.coverOleh,
    // [BARU] Sesi Cuti setengah hari ("PAGI"/"SIANG"). Backend yang
    // memvalidasi & mengabaikan nilai ini untuk jenis cuti selain
    // setengah hari.
    session: payload.session || null,
    leaderEmployeeId: payload.leaderEmployeeId ? Number(payload.leaderEmployeeId) : null,
    spvEmployeeId: payload.spvEmployeeId ? Number(payload.spvEmployeeId) : null,
    managerEmployeeId: payload.managerEmployeeId ? Number(payload.managerEmployeeId) : null,
    // Khusus pemohon ber-role HRD (satu approver HRD).
    hrdEmployeeId: payload.hrdEmployeeId ? Number(payload.hrdEmployeeId) : null,
  };
  return api.post('/api/cuti', body);
}

// [BARU MERGED] Cuti Susulan/Darurat oleh HR Admin/Super Admin
export async function submitUrgentCuti(payload) {
  const body = {
    employee: { employeeId: Number(payload.karyawanId) },
    leaveType: { leaveTypeId: Number(payload.leaveTypeId) },
    startDate: payload.startDate,
    endDate: payload.endDate,
    reason: payload.alasan || payload.reason,
    pendingWork: payload.pekerjaanTertunda || payload.pendingWork,
    coveredBy: payload.dicoverOleh || payload.coveredBy,
    // [BARU] Sesi Cuti setengah hari, sama seperti submitCuti().
    session: payload.session || null,
    // [UBAH] leader/spv/managerEmployeeId dihapus -- Cuti Susulan tidak punya alur approval.
  };
  return api.post('/api/cuti/urgent', body);
}

export const resubmitCuti = (id, payload) => api.put(`/api/cuti/${id}/resubmit`, {
  leaveType: { leaveTypeId: Number(payload.leaveTypeId) },
  startDate: payload.startDate || payload.dariTanggal,
  endDate: payload.endDate || payload.sampaiTanggal,
  reason: payload.reason || payload.alasan,
  pendingWork: payload.pendingWork || payload.pekerjaanTertunda,
  coveredBy: payload.coveredBy || payload.coverOleh,
  // [BARU] Sesi Cuti setengah hari, sama seperti submitCuti().
  session: payload.session || null,
  leaderEmployeeId: payload.leaderEmployeeId ? Number(payload.leaderEmployeeId) : null,
  spvEmployeeId: payload.spvEmployeeId ? Number(payload.spvEmployeeId) : null,
  managerEmployeeId: payload.managerEmployeeId ? Number(payload.managerEmployeeId) : null,
  hrdEmployeeId: payload.hrdEmployeeId ? Number(payload.hrdEmployeeId) : null,
});

export function mapMyLeave(item) {
  if (!item) return {};
  const status = item.status?.statusName || item.status || 'PENDING';
  const rawTanggal = `${dateText(item.startDate)} - ${dateText(item.endDate)}`;
  const totalDays = normalizedLeaveDays(item);
  return {
    cancellations: item.cancellations || [],
    activeLeaveDates: item.activeLeaveDates,
    approvedAt: item.approvedAt || null,
    originalTotalDays: item.originalTotalDays,
    id: item.leaveRequestId || item.id,
    userName: item.employee?.fullName || item.employeeName,
    jenisCuti: item.leaveType?.name || 'Cuti',
    stringTanggal: rawTanggal.split('(')[0].trim(),
    // [UBAH] Sesi Pagi/Siang disisipkan di sini supaya otomatis tampil di
    // Riwayat & Status Cuti (LeaveHistory.jsx) dan popup Detail Cuti.
    totalHari: `${dayText(item.originalTotalDays ?? totalDays)} Hari${sessionSuffix(item)}${item.cancellations?.length ? ` · ${item.cancellations.map(c => `Batal Cuti ${dateText(c.date)}`).join(" · ")}` : ""}`,
    totalDays,
    reportedTotalDays: Number(item.totalDays || 0),
    // [BARU] Kode sesi mentah ("PAGI"/"SIANG"/null), dipakai handleEditKembali
    // di ApplyCuti.jsx untuk mengisi ulang dropdown sesi saat cuti diedit.
    session: item.session ?? null,
    status: statusLabel(status),
    statusChangedAt: item.returnedAt || item.approvedAt || item.submittedAt || null,
    // [BARU] Waktu pengajuan dikirim ("2026-10-25T10:34:00"), dipakai halaman Pengajuan
    // untuk kolom "Tanggal" & urutan riwayat gabungan. statusChangedAt di atas tidak
    // cocok karena berubah mengikuti status.
    submittedAt: item.submittedAt ?? null,
    rawDetail: { 
      jenisCuti: item.leaveType?.name, 
      startDate: item.startDate, 
      endDate: item.endDate, 
      reason: item.reason, 
      pendingWork: item.pendingWork, 
      coveredBy: item.coveredBy, 
      reviewNote: item.reviewNote,
      // [BARU] Dibaca ulang oleh handleEditKembali (ApplyCuti.jsx).
      session: item.session ?? null,
      // [CATATAN] Sengaja TIDAK menyertakan leaderEmployeeId/spvEmployeeId/
      // managerEmployeeId di sini. Field itu ADA di response /api/cuti/me
      // (raw entity LeaveRequest), TAPI di backend ditandai @Transient --
      // artinya selalu null saat entity dibaca ulang dari database (field
      // itu cuma dipakai satu arah waktu SUBMIT). ID approver yang BENAR
      // tersimpan di tabel terpisah (leave_request_approvals) & baru bisa
      // didapat lewat endpoint detail /api/cuti/{id}/detail
      // (LeaveApprovalResponse.leaderEmployeeId dst). Lihat handleEditKembali
      // di ApplyCuti.jsx -- fetch ulang khusus ke endpoint itu untuk approver.
    },
  };
}

// [UBAH] Tambah parameter config opsional ({ silent }) -- diteruskan ke
// api.get. Dipakai Navbar.jsx (polling notifikasi, selalu silent) dan
// ApplyCuti.jsx/RiwayatCuti.jsx (silent hanya saat polling background,
// TIDAK saat initial load) supaya LoadingScreen global tidak muncul
// berulang-ulang tiap 15-30 detik. Lihat services/api.js.
export async function getRiwayatByUser(config = {}) {
  const res = await api.get('/api/cuti/me', config);
  return Array.isArray(res) ? res.map(mapMyLeave) : []; 
}

// [UBAH] + config opsional ({ silent }) supaya prefetch detail di halaman Pengajuan tidak memicu LoadingScreen global.
export const getMyLeaveDetail = (id, config = {}) => api.get(`/api/cuti/${id}/detail`, config);

// [BARU] Progres approval per-tahap milik user yang sedang login -- dipakai
// lonceng notifikasi Navbar.jsx supaya karyawan tahu begitu SALAH SATU
// approver (Leader/SPV/Manager) sudah ACC, walau berkas belum final/lengkap
// (masih menunggu approver lain). Begitu berkas final, baris terkait otomatis
// tidak ikut lagi (lihat LeaveService.getMyApprovalStepUpdates di backend).
// [UBAH] Tambah parameter config opsional ({ silent }) -- dipakai Navbar.jsx
// (selalu silent, ini murni polling badge notifikasi). Lihat services/api.js.
export const getMyApprovalUpdates = (config = {}) => api.get('/api/cuti/me/approval-updates', config);

// [BARU] Reminder "Dicover Oleh": daftar pengajuan cuti REKAN LAIN
// (PENDING/APPROVED) yang mencantumkan user yang sedang login sebagai
// "Dicover Oleh". Dipakai ApplyCuti.jsx untuk menampilkan warning di form
// pengajuan cuti supaya user sadar sudah punya tanggung jawab cover.
export const getMyCoverageReminders = (config = {}) => api.get('/api/cuti/me/covering', config);

// [UBAH] Tambah parameter config opsional ({ silent }) -- dipakai
// CalendarCard.jsx (widget kalender Dashboard, polling tiap 30 detik selalu
// silent). Lihat services/api.js.
//
// [UBAH] Return value sekarang { byDate, list } (sebelumnya cuma peta harian
// yang setara `byDate`):
// - byDate: peta tanggal ('YYYY-MM-DD') -> array cuti di hari itu. Dipakai
//   untuk mewarnai kotak kalender (tidak berubah dari sebelumnya).
// - list: satu rentang jika berurutan; per hari jika ada tanggal terputus, dengan
//   rentang startDate/endDate yang masih berlaku (terpisah jika tanggal tengah dibatalkan). Dipakai KaryawanCutiPanel untuk
//   menampilkan "Karyawan Cuti Bulan Ini" (menggantikan HariLiburPanel).
export async function getTeamLeaveByYear(year, config = {}) {
  const requests = await api.get(`/api/cuti/calendar?year=${year}`, config);
  const byDate = {};
  const list = [];

  if (!Array.isArray(requests)) return { byDate, list };

  requests
    .filter((item) => item?.startDate && item?.endDate && ['PENDING', 'APPROVED'].includes(String(item.status?.statusName || item.status || '').toUpperCase()))
    .forEach((item) => {
      const cleanStart = String(item.startDate).split('T')[0];
      const cleanEnd = String(item.endDate).split('T')[0];
      const start = new Date(`${cleanStart}T00:00:00`);
      const end = new Date(`${cleanEnd}T00:00:00`);

      if (isNaN(start.getTime()) || isNaN(end.getTime())) return;

      const rawStatus = item.status?.statusName || item.status;

      // Both the calendar cells and its employee list use active ranges only.
      const { ranges } = getLeaveCancellationSummary({ ...item, totalDays: item.totalDays ?? 1 });
      const splitIntoDays = ranges.length > 1;
      if (ranges.length && !splitIntoDays) list.push({
        id: item.leaveRequestId ?? item.id ?? `${item.employee?.fullName || 'karyawan'}-${cleanStart}`,
        nama: item.employee?.fullName || 'Karyawan', jenisCuti: item.leaveType?.name || 'Cuti',
        status: statusLabel(rawStatus), statusCode: statusCode(rawStatus),
        startDate: ranges[0].start, endDate: ranges[ranges.length - 1].end, activeRanges: ranges,
      });
      ranges.forEach(range => {
        const entry = {
          id: `${item.leaveRequestId ?? item.id ?? item.employee?.fullName ?? 'karyawan'}-${range.start}`,
          leaveRequestId: item.leaveRequestId ?? item.id,
          nama: item.employee?.fullName || 'Karyawan',
          jenisCuti: item.leaveType?.name || 'Cuti',
          status: statusLabel(rawStatus),
          statusCode: statusCode(rawStatus),
          startDate: range.start,
          endDate: range.end,
        };
        const rangeEnd = new Date(`${range.end}T00:00:00`);
        for (let date = new Date(`${range.start}T00:00:00`); date <= rangeEnd; date.setDate(date.getDate() + 1)) {
          const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
          const dailyEntry = splitIntoDays ? { ...entry,
            id: `${entry.leaveRequestId ?? entry.id}-${key}`, startDate: key, endDate: key } : entry;
          // Keep consecutive dates in one range; split into daily rows only
          // when a cancellation leaves a gap in the middle.
          if (splitIntoDays) list.push(dailyEntry);
          if (date.getFullYear() !== Number(year)) continue;
          (byDate[key] ??= []).push(dailyEntry);
        }
      });
    });

  return { byDate, list };
}

// [BARU] Status tiap approver (Leader/SPV/Manager) dari log approval backend, dipakai stepper progres
// di popup detail cuti. Role yang tidak ada di log (mis. pemohon level atasan) otomatis dilewati.
// [UBAH] + HRD (pengajuan baru). LEADER/SPV/MANAGER tetap untuk pengajuan lama yang masih berjalan.
const APPROVER_ROLES = ['LEADER', 'SPV', 'MANAGER', 'HRD'];
const buildApprovalSteps = (logs, chain) => APPROVER_ROLES.map((role) => {
  const log = logs.find((entry) => String(entry.approverRole || '').toUpperCase() === role);
  if (!log) return null;
  const action = String(log.action || 'PENDING').toUpperCase();
  return {
    role,
    name: log.approverName || chain[role.toLowerCase()] || '-',
    action,
    actedAt: action === 'PENDING' ? null : logDateText(log.actedAt),
  };
}).filter(Boolean);

export function mapApproval(item, employeeLookup = {}) {
  if (!item) return {};
  const logs = Array.isArray(item.approvalLogs) ? item.approvalLogs : [];
  const totalDays = normalizedLeaveDays(item);

  const leaderAssigned = item.leader?.fullName || item.leader?.nama || item.leaderEmployee?.fullName || item.leaderName;
  const spvAssigned = item.spv?.fullName || item.spv?.nama || item.spvEmployee?.fullName || item.spvName;
  const managerAssigned = item.manager?.fullName || item.manager?.nama || item.managerEmployee?.fullName || item.managerName;

  const leaderById = employeeLookup[item.leaderEmployeeId] || employeeLookup[item.leaderId];
  const spvById = employeeLookup[item.spvEmployeeId] || employeeLookup[item.spvId];
  const managerById = employeeLookup[item.managerEmployeeId] || employeeLookup[item.managerId];

  const getApproverFromLog = (role) => logs.find(log => String(log.approverRole).toUpperCase() === role)?.approverName;

  const chain = {
    leader: getApproverFromLog('LEADER') || leaderAssigned || leaderById || '-',
    spv: getApproverFromLog('SPV') || spvAssigned || spvById || '-',
    manager: getApproverFromLog('MANAGER') || managerAssigned || managerById || '-',
    // [BARU] Approver HRD (pengajuan baru) -- dari log, atau field hrdName di respons detail.
    hrd: getApproverFromLog('HRD') || item.hrdName || employeeLookup[item.hrdEmployeeId] || '-',
  };

  const submissionLog = item.submittedAt ? [{
    nama: item.employeeName || item.employee?.fullName || 'Pemohon', 
    waktu: logDateText(item.submittedAt), 
    statusBadge: 'DIAJUKAN',
    catatan: 'Permohonan cuti diajukan.',
  }] : [];

  const overallStatus = String(item.overallStatus || item.status?.statusName || item.status || 'PENDING').toUpperCase();
  const approvalOrder = ['LEADER', 'SPV', 'MANAGER', 'HRD']; // [UBAH] + HRD
  const pendingStep = approvalOrder.find((role) => {
    const step = logs.find((log) => String(log.approverRole || '').toUpperCase() === role);
    return step && String(step.action || '').toUpperCase() !== 'APPROVED';
  });
  const approvalProgressStatus = overallStatus === 'CANCELLED' ? 'Batal Cuti' : overallStatus === 'APPROVED'
    ? 'Cuti sudah di-ACC'
    : overallStatus === 'REJECTED' ? 'Cuti ditolak'
    : overallStatus === 'RETURNED' ? 'Menunggu revisi pemohon'
    : pendingStep ? `Menunggu persetujuan ${pendingStep === 'SPV' ? 'SPV' : pendingStep === 'MANAGER' ? 'Manager' : pendingStep === 'HRD' ? 'HRD' : 'Leader'}`
    : 'Dalam proses persetujuan';

  return {
    id: item.leaveRequestId || item.id,
    approvalProgressStatus,
    cancellations: item.cancellations || [],
    activeLeaveDates: item.activeLeaveDates,
    approvedAt: item.approvedAt || null,
    originalTotalDays: item.originalTotalDays,
    karyawan: {
      // [BARU] employeeId dari LeaveApprovalResponse.employeeId (backend) --
      // dipakai ApproveLeave.jsx buat mencocokkan Total Sisa Cuti milik
      // karyawan pemohon lewat ID, bukan nama lengkap (aman dari tabrakan
      // nama kembar).
      employeeId: item.employeeId ?? null,
      nama: item.employeeName || item.employee?.fullName || 'Pemohon',
      kode: `CUTI-${item.leaveRequestId || item.id}`,
      jabatan: '-',
    },
    jenisCuti: item.leaveType?.name || item.leaveType || 'Cuti',
    // [UBAH] Sesi Pagi/Siang disisipkan di sini supaya otomatis tampil di
    // popup Detail Cuti (Form.jsx -> "Durasi Cuti") & ListSection.jsx.
    durasi: `${dateText(item.startDate)} - ${dateText(item.endDate)} (${dayText(item.originalTotalDays ?? totalDays)} Hari${sessionSuffix(item)})${item.cancellations?.length ? ` · Batal ${dayText(item.cancellations.reduce((sum, c) => sum + Number(c.days || 0), 0))} hari` : ""}`,
    startDate: item.startDate || null, // [BARU] untuk urutan tanggal cuti di Riwayat Cuti
    endDate: item.endDate || null,
    totalDays,
    session: item.session ?? null,
    keterangan: item.reason || '-',
    pendingWork: item.pendingWork || '-',
    pekerjaanTertunda: item.pendingWork || '-',
    coveredBy: item.coveredBy || '-',
    dicoverOleh: item.coveredBy || '-',
    statusBerkas: statusCode(item.overallStatus || item.status?.statusName || item.status),
    approvalChain: chain,
    approvalSteps: buildApprovalSteps(logs, chain), // [BARU]
    hrdEmployeeId: item.hrdEmployeeId ?? null, // [BARU] prefill dropdown saat edit/ajukan ulang
    submittedAt: item.submittedAt || null, 
    riwayatLog: [
      ...submissionLog,
      ...logs.filter(log => String(log.action).toUpperCase() !== 'PENDING').map(log => ({
        nama: log.approverName || log.approverRole,
        waktu: logDateText(log.actedAt),
        statusBadge: logStatusLabel(log.action),
        catatan: log.note || '-',
      })),
    ],
  };
}

// [BARU MERGED] Dipakai tab "Cuti Karyawan" di halaman Manajemen Karyawan (HR/Super Admin)
// [FIX] Sebelumnya approvalChain di-hardcode '-' semua, sehingga modal
// "Rincian" (FormCuti, dipakai bersama dengan halaman Approval Cuti) selalu
// menampilkan App. Leader/SPV/Manager kosong padahal di halaman Approval
// datanya muncul benar. Disamakan dengan logika mapApproval() supaya kedua
// halaman konsisten memakai sumber data yang sama (assignment & approvalLogs).
export function mapKaryawanLeave(item, employeeLookup = {}) {
  const status = item.status?.statusName || item.status || 'PENDING';
  const hasBeenReviewed = String(status).toUpperCase() !== 'PENDING';
  const totalDays = normalizedLeaveDays(item);
  const logs = Array.isArray(item.approvalLogs) ? item.approvalLogs : [];

  const leaderAssigned = item.leader?.fullName || item.leader?.nama || item.leaderEmployee?.fullName || item.leaderName;
  const spvAssigned = item.spv?.fullName || item.spv?.nama || item.spvEmployee?.fullName || item.spvName;
  const managerAssigned = item.manager?.fullName || item.manager?.nama || item.managerEmployee?.fullName || item.managerName;

  const leaderById = employeeLookup[item.leaderEmployeeId] || employeeLookup[item.leaderId];
  const spvById = employeeLookup[item.spvEmployeeId] || employeeLookup[item.spvId];
  const managerById = employeeLookup[item.managerEmployeeId] || employeeLookup[item.managerId];

  const getApproverFromLog = (role) => logs.find(log => String(log.approverRole).toUpperCase() === role)?.approverName;

  const chain = {
    leader: getApproverFromLog('LEADER') || leaderAssigned || leaderById || '-',
    spv: getApproverFromLog('SPV') || spvAssigned || spvById || '-',
    manager: getApproverFromLog('MANAGER') || managerAssigned || managerById || '-',
    // [BARU] Approver HRD (pengajuan baru) -- dari log, atau field hrdName di respons detail.
    hrd: getApproverFromLog('HRD') || item.hrdName || employeeLookup[item.hrdEmployeeId] || '-',
  };

  return {
    id: item.leaveRequestId,
    // [BARU] employeeId disisipkan supaya kolom "Sisa Cuti" di LeaveListHr.jsx
    // bisa di-lookup per-karyawan dari data balance backend asli, bukan lagi
    // pakai satu angka dummy yang sama untuk semua orang.
    employeeId: item.employee?.employeeId,
    cancellations: item.cancellations || [],
    activeLeaveDates: item.activeLeaveDates,
    originalTotalDays: item.originalTotalDays,
    // [BARU] Dipakai utils/leaveBalanceTimeline.js untuk menghitung Sisa Cuti
    // per baris (urut waktu approval). deductsQuota false = jenis cuti yang
    // tidak memotong saldo (mis. sakit).
    approvedAt: item.approvedAt || null,
    // [BARU] Tanggal cuti mentah (bukan teks terformat) -- dipakai
    // LeaveListHr.jsx untuk sortir kolom "Detail Cuti" berdasarkan tanggal.
    startDate: item.startDate || null,
    endDate: item.endDate || null,
    totalDays,
    deductsQuota: item.leaveType?.deductsAnnualQuota !== false,
    // [BARU] Riwayat hasil import ledger: tidak ikut perhitungan saldo (lihat leaveBalanceTimeline.js)
    importedHistory: item.importedHistory === true,
    karyawan: { nama: item.employee?.fullName, kode: item.employee?.nikKaryawan || '-' },
    jenisCuti: item.leaveType?.name || 'Cuti',
    // [UBAH] Sesi Pagi/Siang disisipkan di sini juga, supaya konsisten
    // dengan mapApproval() saat popup Detail Cuti dibuka dari halaman
    // Manajemen Karyawan (tab "Cuti Karyawan").
    durasi: `${dateText(item.startDate)} - ${dateText(item.endDate)} (${dayText(item.originalTotalDays ?? totalDays)} Hari${sessionSuffix(item)})${item.cancellations?.length ? ` · Batal ${dayText(item.cancellations.reduce((sum, c) => sum + Number(c.days || 0), 0))} hari` : ""}`,
    session: item.session ?? null,
    statusBerkas: statusCode(status),
    keterangan: item.reason || '-',
    pekerjaanTertunda: item.pendingWork || '-',
    dicoverOleh: item.coveredBy || '-',
    approvalChain: chain,
    approvalSteps: buildApprovalSteps(logs, chain), // [BARU]
    hrdEmployeeId: item.hrdEmployeeId ?? null, // [BARU] prefill dropdown saat edit/ajukan ulang
    riwayatLog: [...(hasBeenReviewed ? [{
      nama: item.reviewedBy?.fullName || 'Sistem',
      waktu: logDateText(item.approvedAt || item.returnedAt),
      statusBadge: logStatusLabel(item.approvedAt ? "APPROVED" : status),
      catatan: item.reviewNote || '-',
    }] : []), ...(item.cancellations || []).map(c => ({ nama: c.actorName, waktu: logDateText(c.cancelledAt), statusBadge: "BATAL CUTI", catatan: cancellationText(c) }))],
  };
}

// [UBAH] Tambah parameter config opsional ({ silent }) di getAllLeaveRequestsForHr,
// getPendingApprovals & getApprovalHistory -- diteruskan ke api.get. Dipakai
// Navbar.jsx/MainLayout.jsx (selalu silent, badge notifikasi) dan
// RiwayatCuti.jsx (silent hanya saat polling background). Lihat services/api.js.
// [BARU MERGED] Mengambil seluruh cuti untuk HR
export async function getAllLeaveRequestsForHr(config = {}) {
  const res = await api.get('/api/cuti', config);
  return Array.isArray(res) ? res.map(mapKaryawanLeave) : [];
}

// [UBAH] Performa: Navbar (lonceng) dan MainLayout (badge sidebar) sama-sama memanggil endpoint ini.
// Panggilan SILENT (polling latar belakang) yang datang dalam 3 detik berbagi satu request/hasil yang sama.
// Panggilan non-silent (halaman Approve Cuti) SELALU mengambil data baru, tidak ikut dibagi.
const PENDING_APPROVALS_SHARE_MS = 3000;
let sharedPendingApprovals = { promise: null, at: 0, token: null };

const fetchPendingApprovals = async (config) => {
  const res = await api.get('/api/cuti/approvals/my-task', config);
  return Array.isArray(res) ? res.map(item => mapApproval(item)) : [];
};

export const getPendingApprovals = async (config = {}) => {
  if (!config.silent) return fetchPendingApprovals(config);

  const token = getStoredToken(); // user berbeda (login ulang) tidak boleh berbagi hasil
  const now = Date.now();
  if (sharedPendingApprovals.promise && sharedPendingApprovals.token === token
      && now - sharedPendingApprovals.at < PENDING_APPROVALS_SHARE_MS) {
    return sharedPendingApprovals.promise;
  }
  const promise = fetchPendingApprovals(config);
  sharedPendingApprovals = { promise, at: now, token };
  promise.catch(() => {
    if (sharedPendingApprovals.promise === promise) {
      sharedPendingApprovals = { promise: null, at: 0, token: null }; // gagal -> jangan dibagi
    }
  });
  return promise;
};

export const getApprovalHistory = async (config = {}) => {
  const res = await api.get('/api/cuti/approvals/history', config);
  return Array.isArray(res) ? res.map(item => mapApproval(item)) : [];
};

export const getApprovalDetail = async (id) => {
  const res = await api.get(`/api/cuti/approvals/${id}`);
  return mapApproval(res);
};
// [UBAH] Setelah aksi (ACC/Revisi/Tolak) hasil bersama 3 detik milik getPendingApprovals() dibuang,
// supaya poll badge berikutnya tidak menerima data lama yang masih memuat pengajuan ini.
export const takeApprovalAction = async (id, action, note) => {
  try {
    return await api.put(`/api/cuti/${id}/${action}`, { note });
  } finally {
    sharedPendingApprovals = { promise: null, at: 0, token: null };
  }
};

export const getPendingCancellationOptions = (id) => api.get(`/api/cuti/${id}/pending-cancellation`);
export const cancelPendingLeave = (id, reason) => api.post(`/api/cuti/${id}/cancel-pending`, { reason });

export const getApprovedCancellationOptions = (id) => api.get(`/api/cuti/${id}/approved-cancellation`, { silent: true });
export const cancelApprovedLeaveDates = (id, dates, reason) => api.post(`/api/cuti/${id}/cancel-approved-dates`, { dates, reason });
