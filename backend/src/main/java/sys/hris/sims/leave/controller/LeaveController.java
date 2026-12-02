package sys.hris.sims.leave.controller;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import sys.hris.sims.activity_logs.service.ActivityLogService;
import sys.hris.sims.common.service.HiddenAccountPolicy;
import sys.hris.sims.employee.entity.Employee;
import sys.hris.sims.employee.repository.EmployeeRepository;
import sys.hris.sims.leave.dto.LeaveActionRequest;
import sys.hris.sims.leave.dto.LeaveActionResultResponse; // [BARU]
import sys.hris.sims.leave.dto.LeaveApprovalResponse;
import sys.hris.sims.leave.dto.LeaveBalanceResponse;
import sys.hris.sims.leave.dto.LeaveCoverageReminderResponse;
import sys.hris.sims.leave.dto.LeaveStepNotificationResponse;
import sys.hris.sims.leave.dto.LeaveSummaryResponse;
import sys.hris.sims.leave.dto.LeaveSubmissionResponse;
import sys.hris.sims.leave.dto.LeaveRecordResponse;
import sys.hris.sims.leave.entity.LeaveRequest;
import sys.hris.sims.leave.service.LeaveService;
import sys.hris.sims.leave.service.LeaveSummaryService;
import sys.hris.sims.user.entity.User;
import sys.hris.sims.user.repository.UserRepository;

@RestController
@RequestMapping("/api/cuti")
@RequiredArgsConstructor
public class LeaveController {

    private final LeaveService cutiService;
    private final LeaveSummaryService leaveSummaryService; // [BARU] ringkasan cuti global
    private final ActivityLogService activityLogService;
    private final UserRepository userRepository;
    private final EmployeeRepository employeeRepository;
    private final HiddenAccountPolicy hiddenAccountPolicy; // [BARU] superadmin & dev tersembunyi

    // [BARU] Karyawan yang dituju adalah akun tersembunyi (dan bukan milik pemanggil) -> "tidak ditemukan".
    private void guardEmployeeAccess(Long employeeId, Authentication authentication) {
        Employee target = employeeRepository.findById(employeeId).orElse(null);
        if (target != null && !hiddenAccountPolicy.canAccess(target, authentication.getName())) {
            throw new RuntimeException("Karyawan tidak ditemukan");
        }
    }

    // helper method ambil userId dari token
    private Long getCurrentUserId(Authentication authentication) {
        User user = userRepository.findByUsername(authentication.getName());
        return user != null ? user.getUserId() : null;
    }

    @GetMapping("/{id}/pending-cancellation")
    public ResponseEntity<LeaveService.PendingCancellationOptions> pendingCancellation(@PathVariable Long id, Authentication authentication) {
        return ResponseEntity.ok(cutiService.pendingCancellationOptions(id, authentication.getName()));
    }

    public record CancelPendingRequest(String reason) {}

    @PostMapping("/{id}/cancel-pending")
    public ResponseEntity<LeaveSubmissionResponse> cancelPending(@PathVariable Long id,
            @RequestBody CancelPendingRequest body, Authentication authentication, HttpServletRequest request) {
        LeaveRequest saved = cutiService.cancelPending(id, authentication.getName(), body.reason());
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "CANCEL_PENDING_LEAVE",
                "leave_requests", id, "Membatalkan seluruh pengajuan cuti; alasan: " + body.reason(), request);
        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    public record CancelApprovedDatesRequest(List<java.time.LocalDate> dates, String reason) {}

    @GetMapping("/{id}/approved-cancellation")
    public ResponseEntity<LeaveService.ApprovedCancellationOptions> approvedCancellation(@PathVariable Long id, Authentication authentication) {
        return ResponseEntity.ok(cutiService.approvedCancellationOptions(id, authentication.getName()));
    }

    @PostMapping("/{id}/cancel-approved-dates")
    public ResponseEntity<LeaveSubmissionResponse> cancelApprovedDates(@PathVariable Long id,
            @RequestBody CancelApprovedDatesRequest body, Authentication authentication, HttpServletRequest request) {
        LeaveRequest saved = cutiService.cancelApprovedDates(id, authentication.getName(), body.dates(), body.reason());
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "CANCEL_APPROVED_LEAVE_DATES",
                "leave_requests", id, "Membatalkan cuti disetujui: " + body.dates() + "; alasan: " + body.reason(), request);
        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    @PostMapping("/{id}/cancel-today")
    public ResponseEntity<LeaveSubmissionResponse> cancelToday(@PathVariable Long id, Authentication authentication, HttpServletRequest request) {
        LeaveRequest saved = cutiService.cancelToday(id,authentication.getName());
        activityLogService.log(authentication.getName(),getCurrentUserId(authentication),"CANCEL_LEAVE_TODAY","leave_requests",id,
                "Membatalkan cuti hari ini",request);
        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    // GET riwayat cuti milik user yang sedang login
    @GetMapping("/me")
    public ResponseEntity<List<LeaveRecordResponse>> getMyCutiHistory(Authentication authentication, HttpServletRequest httpRequest) {

        Employee employee = employeeRepository.findFirstByUser_Username(authentication.getName())
                .orElseThrow(() -> new RuntimeException("Data karyawan tidak ditemukan untuk user ini"));

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_MY_CUTI", "leave_requests", employee.getEmployeeId(), "Melihat riwayat cuti sendiri", httpRequest);

        return ResponseEntity.ok(cutiService.getCutiByKaryawan(employee.getEmployeeId()).stream().map(cutiService::toRecordResponse).toList());
    }

    // [BARU] GET progres approval per-tahap milik user yang sedang login --
    // dipakai lonceng notifikasi (Navbar.jsx) supaya karyawan tahu begitu SALAH
    // SATU approver (Leader/SPV/Manager) sudah ACC, walau berkas belum final.
    // Tidak dicatat ke activity log (endpoint ini di-poll otomatis tiap 30 detik
    // oleh Navbar.jsx, jadi akan membanjiri activity log kalau ikut dicatat).
    @GetMapping("/me/approval-updates")
    public ResponseEntity<List<LeaveStepNotificationResponse>> getMyApprovalStepUpdates(Authentication authentication) {
        return ResponseEntity.ok(cutiService.getMyApprovalStepUpdates(authentication.getName()));
    }

    // [BARU] GET reminder "Dicover Oleh" milik user yang sedang login --
    // dipakai form Ajukan Cuti (ApplyCuti.jsx) untuk menampilkan warning
    // kalau user ini sudah dicantumkan sebagai cover pada pengajuan cuti
    // rekan lain yang masih berjalan (PENDING/APPROVED). Tidak dicatat ke
    // activity log karena ikut di-poll bersamaan dengan load() form (bukan
    // aksi eksplisit user).
    @GetMapping("/me/covering")
    public ResponseEntity<List<LeaveCoverageReminderResponse>> getMyCoverageReminders(Authentication authentication) {
        return ResponseEntity.ok(cutiService.getMyCoverageReminders(authentication.getName()));
    }

    // GET semua cuti
    @GetMapping
    public ResponseEntity<List<LeaveRecordResponse>> getAllCuti(Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_ALL_CUTI", "leave_requests", null, "Melihat semua data cuti", httpRequest);

        return ResponseEntity.ok(cutiService.getAllCuti().stream().map(cutiService::toRecordResponse).toList());
    }

    // GET cuti by ID
    @GetMapping("/{id}")
    public ResponseEntity<LeaveRecordResponse> getCutiById(@PathVariable Long id, Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_CUTI", "leave_requests", id, "Melihat detail cuti id: " + id, httpRequest);
        LeaveRequest found = cutiService.getCutiById(id);
        if (!hiddenAccountPolicy.canAccess(found.getEmployee(), authentication.getName())) { // [BARU]
            throw new RuntimeException("Cuti tidak ditemukan");
        }
        return ResponseEntity.ok(cutiService.toRecordResponse(found));
    }

    // GET detail cuti untuk pemohon sendiri, LENGKAP dengan info approver
    @GetMapping("/{id}/detail")
    public ResponseEntity<LeaveApprovalResponse> getCutiDetail(@PathVariable Long id, Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_CUTI_DETAIL", "leave_requests", id, "Melihat detail cuti (lengkap approver) id: " + id, httpRequest);
        
        // Disesuaikan agar memanggil getMyLeaveDetail sesuai dengan LeaveService terbaru
        return ResponseEntity.ok(cutiService.getMyLeaveDetail(id, authentication.getName()));
    }

    // GET cuti by karyawan
    @GetMapping("/karyawan/{idKaryawan}")
    public ResponseEntity<List<LeaveRecordResponse>> getCutiByKaryawan(@PathVariable Long idKaryawan, Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_CUTI_BY_KARYAWAN", "leave_requests", idKaryawan, "Melihat data cuti karyawan id: " + idKaryawan, httpRequest);
        
        guardEmployeeAccess(idKaryawan, authentication); // [BARU]
        return ResponseEntity.ok(cutiService.getCutiByKaryawan(idKaryawan).stream().map(cutiService::toRecordResponse).toList());
    }

    // GET total sisa cuti tahunan user yang sedang login
    @GetMapping("/balance/me")
    public ResponseEntity<LeaveBalanceResponse> getMyLeaveBalance(Authentication authentication) {
        return ResponseEntity.ok(cutiService.getMyLeaveBalance(authentication.getName()));
    }

    // [BARU] GET sisa cuti tahunan karyawan TERTENTU, dipakai HR/Admin di
    // form Manajemen Data Pegawai (ModalDetailKaryawan.jsx)
    @GetMapping("/balance/{employeeId}")
    public ResponseEntity<LeaveBalanceResponse> getLeaveBalanceByEmployeeId(@PathVariable Long employeeId, Authentication authentication) {
        guardEmployeeAccess(employeeId, authentication); // [BARU]
        return ResponseEntity.ok(cutiService.getLeaveBalanceByEmployeeId(employeeId));
    }

    // [BARU] GET Total sisa cuti (Tahunan + Lama) SEMUA karyawan sekaligus
    // dalam satu request, dipakai tabel Direktori Karyawan
    // (TableKaryawan.jsx) supaya kolom SISA CUTI tidak perlu N request
    // terpisah per baris.
    @GetMapping("/balance/all")
    public ResponseEntity<List<LeaveBalanceResponse>> getAllLeaveBalances() {
        return ResponseEntity.ok(cutiService.getAllLeaveBalances());
    }

    // [BARU] GET ringkasan cuti global SEMUA karyawan sejak tanggal masuk sampai hari ini
    // (tabel "Ringkasan Cuti" di halaman Karyawan). Dibatasi ADMIN_ROLES di SecurityConfig.
    @GetMapping("/summary/all")
    public ResponseEntity<List<LeaveSummaryResponse>> getAllLeaveSummaries() {
        return ResponseEntity.ok(leaveSummaryService.getAllSummaries());
    }

    // GET cuti yang perlu diproses oleh role atasan yang sedang login
    @GetMapping("/approvals/my-task")
    public ResponseEntity<List<LeaveApprovalResponse>> getMyApprovalTasks(Authentication authentication) {
        return ResponseEntity.ok(cutiService.getApprovalTasks(authentication.getName()));
    }

    // GET riwayat/list cuti yang terkait dengan role atasan yang sedang login
    @GetMapping("/approvals/history")
    public ResponseEntity<List<LeaveApprovalResponse>> getMyApprovalHistory(
            Authentication authentication,
            @RequestParam(required = false) String status) {
        return ResponseEntity.ok(cutiService.getApprovalHistory(authentication.getName(), status));
    }

    // GET detail berkas cuti untuk approver (Leader/SPV/Manager)
    @GetMapping("/approvals/{id}")
    public ResponseEntity<LeaveApprovalResponse> getApprovalDetailById(
            @PathVariable Long id, Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "GET_APPROVAL_DETAIL", "leave_requests", id, "Melihat detail approval cuti id: " + id, httpRequest);
        
        // Disesuaikan agar memanggil getApprovalDetail sesuai dengan LeaveService terbaru
        return ResponseEntity.ok(cutiService.getApprovalDetail(id, authentication.getName()));
    }

    @GetMapping("/calendar")
    public ResponseEntity<List<LeaveRecordResponse>> getCalendarLeaves(@RequestParam int year) {
        return ResponseEntity.ok(cutiService.getCalendarLeaves(year).stream().map(cutiService::toRecordResponse).toList());
    }

    // POST ajukan cuti baru
    @PostMapping
    public ResponseEntity<LeaveSubmissionResponse> createCuti(@RequestBody LeaveRequest cuti, Authentication authentication, HttpServletRequest httpRequest) {

        // catat activity log
        LeaveRequest saved = cutiService.createCuti(cuti, authentication.getName());
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "CREATE_CUTI", "leave_requests", saved.getLeaveRequestId(), "Mengajukan cuti", httpRequest);

        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    // [BARU MERGED] POST cuti darurat/susulan oleh HR Admin/Super Admin
    @PostMapping("/urgent")
    public ResponseEntity<LeaveSubmissionResponse> createUrgentCuti(@RequestBody LeaveRequest cuti, Authentication authentication, HttpServletRequest httpRequest) {

        LeaveRequest saved = cutiService.createUrgentCuti(cuti, authentication.getName());
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "CREATE_URGENT_CUTI", "leave_requests", saved.getLeaveRequestId(),
                "Menginput cuti susulan (auto-ACC) untuk " + saved.getEmployee().getFullName(), httpRequest);

        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    @PutMapping("/{id}/resubmit")
    public ResponseEntity<LeaveSubmissionResponse> resubmitCuti(
            @PathVariable Long id,
            @RequestBody LeaveRequest cuti,
            Authentication authentication,
            HttpServletRequest httpRequest) {
        LeaveRequest saved = cutiService.resubmitCuti(id, cuti, authentication.getName());
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "RESUBMIT_CUTI", "leave_requests", id, "Memperbaiki dan mengajukan ulang cuti", httpRequest);
        return ResponseEntity.ok(LeaveSubmissionResponse.from(saved));
    }

    // PUT approve cuti
    @PutMapping("/{id}/approve")
    public ResponseEntity<LeaveActionResultResponse> approveCuti( // [UBAH] dulu ResponseEntity<LeaveRequest>
            @PathVariable Long id,
            Authentication authentication,
            @RequestBody(required = false) LeaveActionRequest request,
            HttpServletRequest httpRequest) {
        String note = request == null ? null : request.getNote();

        // catat activity log        
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "APPROVE_CUTI", "leave_requests", id, "Menyetujui cuti id: " + id, httpRequest);

        return ResponseEntity.ok(LeaveActionResultResponse.from(cutiService.approveCuti(id, authentication.getName(), note))); // [UBAH] DTO, bukan entity
    }

    // PUT reject cuti
    @PutMapping("/{id}/reject")
    public ResponseEntity<LeaveActionResultResponse> rejectCuti( // [UBAH] dulu ResponseEntity<LeaveRequest>
            @PathVariable Long id,
            Authentication authentication,
            @RequestBody(required = false) LeaveActionRequest request,
            HttpServletRequest httpRequest) {
        String note = request == null ? null : request.getNote();

        // catat activity log 
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "REJECT_CUTI", "leave_requests", id, "Menolak cuti id: " + id + (note != null ? " | note: " + note : ""), httpRequest);

        return ResponseEntity.ok(LeaveActionResultResponse.from(cutiService.rejectCuti(id, authentication.getName(), note))); // [UBAH] DTO, bukan entity
    }

    // PUT return/revisi cuti
    @PutMapping("/{id}/return")
    public ResponseEntity<LeaveActionResultResponse> returnCuti( // [UBAH] dulu ResponseEntity<LeaveRequest>
            @PathVariable Long id,
            Authentication authentication,
            @RequestBody(required = false) LeaveActionRequest request,
            HttpServletRequest httpRequest) {
        String note = request == null ? null : request.getNote();

        // catat activity log 
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "RETURN_CUTI", "leave_requests", id, "Mengembalikan cuti id: " + id + (note != null ? " | note: " + note : ""), httpRequest);
        
        return ResponseEntity.ok(LeaveActionResultResponse.from(cutiService.returnCuti(id, authentication.getName(), note))); // [UBAH] DTO, bukan entity

    }

    // DELETE cuti
    @DeleteMapping("/{id}")
    public ResponseEntity<String> deleteCuti(@PathVariable Long id, Authentication authentication, HttpServletRequest httpRequest) {
        LeaveRequest target = cutiService.getCutiById(id); // [BARU] akun tersembunyi = "tidak ditemukan"
        if (!hiddenAccountPolicy.canAccess(target.getEmployee(), authentication.getName())) {
            throw new RuntimeException("Cuti tidak ditemukan");
        }
        String ownerName = target.getEmployee().getFullName(); // [BARU] nama pengaju, diambil sebelum data dihapus
        cutiService.deleteCuti(id);

        // catat activity log 
        activityLogService.log(authentication.getName(), getCurrentUserId(authentication), "DELETE_CUTI", "leave_requests", id,"Menghapus cuti " + ownerName, httpRequest); // [UBAH] dulu "Menghapus cuti id: " + id

        return ResponseEntity.ok("Cuti berhasil dihapus");
    }
}
