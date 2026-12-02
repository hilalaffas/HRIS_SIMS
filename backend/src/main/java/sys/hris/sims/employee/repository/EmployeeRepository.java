package sys.hris.sims.employee.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import sys.hris.sims.employee.entity.Employee;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import sys.hris.sims.user.entity.User;

@Repository
public interface EmployeeRepository extends JpaRepository<Employee, Long> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from Employee e where e.employeeId=:id")
    Optional<Employee> findForLeaveUpdate(@Param("id") Long id);

    @Query("select e.employeeId from Employee e where e.user.username=:username")
    Optional<Long> findEmployeeIdForUsername(@Param("username") String username);

    List<Employee> findByUser_UserId(Long userId);
    Optional<Employee> findFirstByUser_Username(String username);
    List<Employee> findByIsActive(Boolean isActive); 
    List<Employee> findByFullNameContainingIgnoreCase(String nama);
    Optional<Employee> findFirstByUserOrderByEmployeeIdAsc(User user);

    // [BARU] Performa: ambil semua karyawan BESERTA user, role, divisi, dan relasi
    // kontak darurat dalam SATU query (sebelumnya findAll() memicu query tambahan
    // per karyawan / per user -- N+1). Dipakai daftar karyawan & saldo cuti massal.
    @Query("""
            select distinct e from Employee e
            join fetch e.user u
            left join fetch u.roleId r
            left join fetch e.divisi d
            left join fetch e.emergencyContactRelationship rel
            """)
    List<Employee> findAllWithRelations();

    // [BARU] Karyawan milik akun tersembunyi (superadmin / dev), user & role ikut dimuat -- 1 query.
    @Query("""
            select e from Employee e
            join fetch e.user u
            left join fetch u.roleId r
            where upper(r.roleName) in :roleNames or lower(u.username) in :usernames
            """)
    List<Employee> findHiddenEmployees(@Param("roleNames") Collection<String> roleNames,
                                       @Param("usernames") Collection<String> usernames);

    // [BARU] Cek NIK bentrok -- dipakai alat dev (edit NIK manual & import karyawan)
    boolean existsByNikKaryawanAndEmployeeIdNot(String nikKaryawan, Long employeeId);
    boolean existsByNikKaryawan(String nikKaryawan);

    // [BARU] Laporan Absensi (HRD): karyawan AKTIF beserta divisinya, terurut
    // divisi lalu nama. Dua query terpisah (semua divisi / satu divisi) -- bukan
    // satu query dengan ":divisiId is null" karena parameter null bertipe Long
    // sering gagal di PostgreSQL ("could not determine data type").
    @Query("""
            select e from Employee e
            left join fetch e.divisi d
            where e.isActive = true
            order by d.namaDivisi asc, e.fullName asc
            """)
    List<Employee> findActiveForReport();

    @Query("""
            select e from Employee e
            left join fetch e.divisi d
            where e.isActive = true and d.id = :divisiId
            order by e.fullName asc
            """)
    List<Employee> findActiveForReportByDivisi(@Param("divisiId") Long divisiId);

    // [BARU] Karyawan AKTIF dengan role tertentu (huruf besar), lintas divisi -- dipakai daftar approver HRD.
    @Query("""
            select e from Employee e
            join fetch e.user u
            join fetch u.roleId r
            left join fetch e.divisi d
            where e.isActive = true and upper(r.roleName) in :roleNames
            order by e.fullName asc
            """)
    List<Employee> findActiveByRoleNamesUpper(@Param("roleNames") Collection<String> roleNames);

    // [BARU] Sama seperti di atas tetapi disaring di database ke SATU role dan SATU divisi -- dipakai daftar
    // approver Leader/SPV (satu divisi) supaya tidak memuat Leader/SPV semua divisi lalu menyaring di memori.
    @Query("""
            select e from Employee e
            join fetch e.user u
            join fetch u.roleId r
            join fetch e.divisi d
            where e.isActive = true and upper(r.roleName) = :roleName and d.id = :divisiId
            order by e.fullName asc
            """)
    List<Employee> findActiveByRoleNameUpperAndDivisiId(@Param("roleName") String roleName, @Param("divisiId") Long divisiId);
}
