package sys.hris.sims.leave.repository;

import java.time.LocalDate;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import sys.hris.sims.leave.entity.LeaveRequest;

@Repository
public interface LeaveRepository extends JpaRepository<LeaveRequest, Long> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from LeaveRequest l where l.leaveRequestId=:id")
    java.util.Optional<LeaveRequest> findForCancellation(@Param("id") Long id);

    @Query("select l.employee.employeeId from LeaveRequest l where l.leaveRequestId=:id")
    java.util.Optional<Long> findOwnerId(@Param("id") Long id);

    List<LeaveRequest> findByEmployee_EmployeeId(Long employeeId);
    List<LeaveRequest> findByStatus_StatusId(Long statusId);
    List<LeaveRequest> findByStatus_StatusNameIgnoreCase(String statusName);
    List<LeaveRequest> findByLeaveType_LeaveTypeId(Long leaveTypeId);

    // [BARU] Performa: semua cuti APPROVED beserta status & jenis cuti dalam SATU query.
    // Dipakai getAllLeaveBalances() supaya saldo semua karyawan tidak lagi memicu
    // satu query riwayat cuti per karyawan (N+1).
    @Query("""
            select l from LeaveRequest l
            join fetch l.status s
            join fetch l.leaveType t
            where upper(s.statusName) = 'APPROVED'
            """)
    List<LeaveRequest> findAllApprovedWithDetails();

    // [BARU] Performa: SEMUA pengajuan cuti beserta pemohon, status, jenis cuti & penyetuju dalam SATU
    // query. Dipakai getAllCuti() (tab "Cuti Karyawan") supaya tidak memicu query per baris.
    @Query("""
            select l from LeaveRequest l
            join fetch l.employee e
            join fetch l.status s
            join fetch l.leaveType t
            left join fetch l.reviewedBy rb
            """)
    List<LeaveRequest> findAllWithDetails();

    // [BARU] Performa kalender Dashboard: hanya cuti PENDING/APPROVED yang beririsan dengan rentang
    // tanggal, langsung disaring di database (sebelumnya SELURUH tabel dimuat lalu disaring di memori).
    @Query("""
            select l from LeaveRequest l
            join fetch l.employee e
            join fetch l.status s
            join fetch l.leaveType t
            left join fetch l.reviewedBy rb
            join fetch e.user eu
            join fetch eu.roleId eur
            left join fetch rb.user rbu
            where l.endDate >= :start and l.startDate <= :end
              and upper(s.statusName) in ('PENDING', 'APPROVED')
            """)
    List<LeaveRequest> findCalendarLeaves(@Param("start") java.time.LocalDate start,
                                          @Param("end") java.time.LocalDate end);

    //Overlap Cuti
    List<LeaveRequest> findByEmployee_EmployeeIdAndStatus_StatusNameIn(Long employeeId, List<String> statusNames);

    // [BARU] Reminder "Dicover Oleh": cari pengajuan cuti ORANG LAIN yang
    // mencantumkan nama karyawan tertentu di kolom coveredBy (dicocokkan
    // case-insensitive karena coveredBy tersimpan sebagai nama bebas, bukan
    // relasi FK -- lihat LeaveRequest.coveredBy & validateCoveredBy()).
    List<LeaveRequest> findByCoveredByIgnoreCaseAndStatus_StatusNameIn(String coveredBy, List<String> statusNames);

    // [BARU] Laporan Absensi (HRD): cuti yang sudah DISETUJUI dan beririsan dengan
    // rentang tanggal, untuk banyak karyawan sekaligus. Dipakai supaya hari cuti
    // tidak terhitung "Alpha" di laporan (data absensi tidak memuat cuti).
    @Query("""
            select l from LeaveRequest l
            join fetch l.status s
            join fetch l.leaveType t
            where l.employee.employeeId in :employeeIds
              and upper(s.statusName) in ('APPROVED','CANCELLED')
              and t.forfeiture = false
              and l.startDate <= :endDate
              and l.endDate >= :startDate
            order by l.startDate asc
            """)
    List<LeaveRequest> findApprovedForReport(@Param("employeeIds") List<Long> employeeIds,
                                             @Param("startDate") LocalDate startDate,
                                             @Param("endDate") LocalDate endDate);

    // [BARU] Cuti yang sudah DISETUJUI dan mencakup satu tanggal untuk satu karyawan.
    // Dipakai LeaveAttendancePolicy supaya karyawan yang sedang cuti tidak bisa absen
    // (cuti PENDING sengaja tidak ikut: baru memblokir setelah disetujui).
    @Query("""
            select l from LeaveRequest l
            join fetch l.status s
            join fetch l.leaveType t
            where l.employee.employeeId = :employeeId
              and upper(s.statusName) = 'APPROVED'
              and t.forfeiture = false
              and l.startDate <= :date
              and l.endDate >= :date
            order by l.startDate asc
            """)
    List<LeaveRequest> findApprovedCovering(@Param("employeeId") Long employeeId,
                                            @Param("date") LocalDate date);

    // [BARU] Cuti PENDING/APPROVED yang beririsan dengan rentang tanggal (bukan catatan hangus & bukan
    // riwayat import). Dipakai LeaveService.recalculateLeaveDaysForHolidayChange() saat hari libur
    // ditambah/diubah/dihapus supaya total hari cuti ikut kalender.
    @Query("""
            select l from LeaveRequest l
            join fetch l.employee e
            join fetch l.status s
            join fetch l.leaveType t
            where l.endDate >= :start and l.startDate <= :end
              and upper(s.statusName) in ('PENDING', 'APPROVED')
              and t.forfeiture = false
              and l.importedHistory = false
            """)
    List<LeaveRequest> findRecalculableBetween(@Param("start") LocalDate start,
                                               @Param("end") LocalDate end);

    // [BARU] Riwayat cuti HASIL IMPORT satu karyawan (is_imported_history = true), lengkap dengan jenis cuti.
    // Dipakai panel /devAccess untuk mengoreksi baris import yang salah (DevImportedLeaveService).
    @Query("""
            select l from LeaveRequest l
            join fetch l.leaveType t
            where l.employee.employeeId = :employeeId
              and l.importedHistory = true
            """)
    List<LeaveRequest> findImportedHistoryByEmployee(@Param("employeeId") Long employeeId);
}
