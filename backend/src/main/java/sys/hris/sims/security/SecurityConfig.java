package sys.hris.sims.security;

import java.util.List;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import sys.hris.sims.monitoring.filter.RequestMonitoringFilter; // [BARU]

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;
    private final RateLimitFilter rateLimitFilter; // [BARU]
    private final RequestMonitoringFilter requestMonitoringFilter; // [BARU] ukur durasi/status tiap request (panel Monitoring dev)

    // [BARU] Dua handler ini membuat 401 (sesi habis) dan 403 (role tidak
    // cukup) balas JSON yang jelas & bisa dibedakan frontend -- lihat
    // RestAuthenticationEntryPoint.java & RestAccessDeniedHandler.java untuk
    // penjelasan lengkap kenapa keduanya otomatis terpisah dengan benar.
    private final RestAuthenticationEntryPoint restAuthenticationEntryPoint;
    private final RestAccessDeniedHandler restAccessDeniedHandler;

    private static final String[] ADMIN_ROLES = {
            "ADMIN",
            "HRD_ADMIN",
            "SUPER_ADMIN",
            "DEV"
    };

    // Akses pengelolaan berita juga tersedia untuk SPV dan Manager.
    private static final String[] NEWS_MANAGEMENT_ROLES = {
            "ADMIN", "HRD_ADMIN", "SUPER_ADMIN", "DEV", "SPV", "MANAGER"
    };

    // [UBAH] + HRD_KARYAWAN: approver pengajuan baru adalah HRD (HRD_ADMIN & HRD_KARYAWAN).
    // LEADER/SPV/MANAGER dipertahankan HANYA agar pengajuan lama yang masih PENDING bisa selesai;
    // siapa yang boleh memutuskan tetap dicek per pengajuan di service (harus ditugaskan sebagai approver).
    private static final String[] APPROVER_ROLES = {
            "LEADER",
            "SPV",
            "MANAGER",
            "HRD_ADMIN",
            "HRD_KARYAWAN",
            "SUPER_ADMIN",
            "DEV"
    };

    // [BARU] Role HRD -- dipakai persetujuan Sakit & Izin.
    private static final String[] HRD_ROLES = {"HRD_ADMIN", "HRD_KARYAWAN"};

    public SecurityConfig(JwtAuthFilter jwtAuthFilter,
                           RateLimitFilter rateLimitFilter,
                           RequestMonitoringFilter requestMonitoringFilter, // [BARU]
                           RestAuthenticationEntryPoint restAuthenticationEntryPoint,
                           RestAccessDeniedHandler restAccessDeniedHandler) {
        this.jwtAuthFilter = jwtAuthFilter;
        this.rateLimitFilter = rateLimitFilter;
        this.requestMonitoringFilter = requestMonitoringFilter; // [BARU]
        this.restAuthenticationEntryPoint = restAuthenticationEntryPoint;
        this.restAccessDeniedHandler = restAccessDeniedHandler;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    // [UBAH] Origin CORS bisa diatur lewat env CORS_ALLOWED_ORIGINS (pisahkan dengan koma).
    // Production: isi HANYA domain frontend resmi, contoh
    //   CORS_ALLOWED_ORIGINS=https://sims-gamma-three.vercel.app,https://sims.perusahaan.co.id
    // Kosong = perilaku lama (termasuk preview *.vercel.app & ngrok) supaya dev tidak putus.
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${cors.allowed-origin-patterns:}") String allowedOriginPatterns) {

        CorsConfiguration configuration = new CorsConfiguration();

        List<String> originPatterns = allowedOriginPatterns.isBlank()
                ? List.of("http://localhost:5173",
                          "https://sims-gamma-three.vercel.app",
                          "https://*.vercel.app",
                          "https://*.ngrok-free.dev")
                : List.of(allowedOriginPatterns.split("\\s*,\\s*"));
        configuration.setAllowedOriginPatterns(originPatterns);

        configuration.setAllowedMethods(List.of(
                "GET",
                "POST",
                "PUT",
                "DELETE",
                "OPTIONS"
        ));

        // [UBAH] Whitelist header (sebelumnya "*"): frontend hanya mengirim tiga header ini.
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept"));
        configuration.setExposedHeaders(List.of("Retry-After")); // [BARU] supaya frontend bisa membaca sisa waktu tunggu
        configuration.setAllowCredentials(true);
        // [BARU] Performa: browser menyimpan hasil preflight 1 jam -> mengurangi request OPTIONS.
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source =
                new UrlBasedCorsConfigurationSource();

        source.registerCorsConfiguration("/**", configuration);

        return source;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {

        return http
                .cors(cors -> {})
                .csrf(csrf -> csrf.disable())

                // [BARU] Header keamanan respons API.
                .headers(headers -> headers
                        .frameOptions(frame -> frame.deny())
                        .contentTypeOptions(Customizer.withDefaults())
                        .httpStrictTransportSecurity(hsts -> hsts
                                .includeSubDomains(true)
                                .maxAgeInSeconds(31536000))
                        .referrerPolicy(referrer -> referrer
                                .policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
                        .contentSecurityPolicy(csp -> csp
                                .policyDirectives("frame-ancestors 'none'")))

                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))

                // [BARU] Tanpa ini, Spring Security pakai handler default-nya
                // sendiri yang membalas 403 polos (tanpa body JSON yang jelas)
                // untuk KEDUA kasus "belum/tidak login" maupun "role kurang".
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(restAuthenticationEntryPoint)
                        .accessDeniedHandler(restAccessDeniedHandler))

                .authorizeHttpRequests(auth -> auth

                        // ==========================
                        // AUTH
                        // ==========================
                        .requestMatchers("/test", "/api/auth/login").permitAll()
                        .requestMatchers("/api/auth/register").hasAnyRole(ADMIN_ROLES)

                        // [BARU] Sliding session -- WAJIB authenticated() (bukan permitAll),
                        // supaya cuma token yang MASIH VALID yang bisa memperpanjang diri.
                        // Ditulis eksplisit di sini (walau sebenarnya sudah ke-cover oleh
                        // .anyRequest().authenticated() di baris paling bawah) supaya niatnya
                        // jelas kebaca & konsisten dengan gaya penulisan rule lain di file ini.
                        .requestMatchers(HttpMethod.POST, "/api/auth/refresh").authenticated()
                        .requestMatchers("/api/roles").hasAnyRole(ADMIN_ROLES)
                        .requestMatchers("/api/emergency-contact-relationships").hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // PASSWORD RESET
                        // ==========================
                        .requestMatchers(HttpMethod.POST,
                                "/api/password-reset/forgot-password")
                        .permitAll()

                        .requestMatchers(HttpMethod.GET,
                                "/api/password-reset/pending")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/password-reset/*/approve")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // USER
                        // ==========================
                        .requestMatchers(HttpMethod.GET, "/api/users")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.PUT, "/api/users/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.DELETE, "/api/users/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // EMPLOYEE
                        // ==========================
                        // PENTING: aturan /me ini harus di atas "GET /api/karyawan/**"
                        // di bawah, karena Spring Security mencocokkan berurutan dari
                        // atas — aturan pertama yang cocok yang dipakai. Kalau ini
                        // ditaruh di bawah, /me akan ikut ke-block hasAnyRole(ADMIN_ROLES).
                        .requestMatchers(HttpMethod.GET, "/api/karyawan/me")
                        .authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/karyawan/approvers")
                        .authenticated()
                        // [BARU] Daftar approver HRD untuk form Cuti, Lembur, dan Koreksi Terlambat.
                        .requestMatchers(HttpMethod.GET, "/api/karyawan/hrd-approvers")
                        .authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/karyawan/cover-options")
                        .authenticated()
                        

                        .requestMatchers(HttpMethod.GET, "/api/karyawan/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.POST, "/api/karyawan")
                        .hasAnyRole(ADMIN_ROLES)

                        // PENTING: sama seperti GET /me, ini juga harus di atas
                        // "PUT /api/karyawan/**" di bawah supaya tidak ke-block ADMIN_ROLES.
                        .requestMatchers(HttpMethod.PUT, "/api/karyawan/me")
                        .authenticated()

                        .requestMatchers(HttpMethod.PUT, "/api/karyawan/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.DELETE, "/api/karyawan/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // DIVISI
                        // ==========================
                        .requestMatchers(HttpMethod.GET, "/api/divisi/**")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST, "/api/divisi")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.PUT, "/api/divisi/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.DELETE, "/api/divisi/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // SHIFT & JADWAL KERJA (Data Divisi)
                        // ==========================
                        .requestMatchers(HttpMethod.GET, "/api/shift")
                        .authenticated()

                        .requestMatchers(HttpMethod.PUT, "/api/shift/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.GET, "/api/jadwal/me")
                        .authenticated()

                        .requestMatchers(HttpMethod.GET, "/api/jadwal")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.POST, "/api/jadwal/publish")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.POST, "/api/jadwal/reset")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // ALAT DEV (reset data izin/sakit dari panel /devAccess)
                        // ==========================
                        // [BARU] SUPER_ADMIN saja di sini; pembatasan ke akun dev
                        // dilakukan lagi di DevToolsController (DevAccessService).
                        .requestMatchers("/api/dev/**")
                        .hasAnyRole("SUPER_ADMIN", "DEV")

                        // ==========================
                        // FEATURE FLAG (saklar fitur global, dikelola dari panel /devAccess)
                        // ==========================
                        // [BARU] GET: semua user login (dibaca frontend tiap sesi).
                        // PUT: SUPER_ADMIN saja di sini; pembatasan ke akun dev
                        // dilakukan lagi di FeatureFlagController (DevAccessService).
                        .requestMatchers(HttpMethod.GET, "/api/feature-flags")
                        .authenticated()

                        .requestMatchers(HttpMethod.PUT, "/api/feature-flags/**")
                        .hasAnyRole("SUPER_ADMIN", "DEV")

                        // ==========================
                        // LEAVE
                        // ==========================
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/balance/me")
                        .authenticated()

                        // [BARU] Total sisa cuti (Tahunan + Lama) SEMUA karyawan
                        // sekaligus -- dipakai approver (Leader/SPV/Manager) di
                        // halaman ApproveLeave untuk nampilin sisa cuti PEMOHON
                        // per baris (bukan sisa cuti approver yang login), juga
                        // dipakai HR di Direktori Karyawan (TableKaryawan.jsx).
                        // HARUS ditaruh SEBELUM "/api/cuti/balance/*" di bawah,
                        // karena "all" tetap satu segmen path dan otomatis ikut
                        // cocok ke wildcard itu -- kalau tidak, request ini akan
                        // ke-block jadi ADMIN_ROLES-only dan Leader/SPV/Manager
                        // dapat 403 saat memuat halaman ApproveLeave.
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/balance/all")
                        .hasAnyRole(APPROVER_ROLES)

                        // [BARU] Ringkasan cuti global semua karyawan (tabel "Ringkasan Cuti"):
                        // data seluruh karyawan -> ADMIN_ROLES saja. HARUS sebelum catch-all
                        // "/api/cuti/**" di bawah.
                        // [BARU] + tab Histori Cuti (tabel & export format ledger).
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/summary/all",
                                "/api/cuti/ledger",
                                "/api/cuti/ledger/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // [BARU] Sisa cuti tahunan karyawan LAIN (dipakai form
                        // Manajemen Data Pegawai) -- dibatasi ADMIN_ROLES saja,
                        // ditaruh SEBELUM catch-all "/api/cuti/**" di bawah
                        // supaya tidak ikut kebuka untuk LEADER/SPV/MANAGER.
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/balance/*")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/me")
                        .authenticated()

                        // [BARU] Notifikasi progres approval per-tahap (lonceng Navbar.jsx) --
                        // HARUS authenticated() biasa (BUKAN APPROVER_ROLES), karena yang
                        // mengakses endpoint ini justru KARYAWAN pemohon cuti, bukan
                        // approver-nya. Ditaruh SEBELUM catch-all "/api/cuti/**" di bawah
                        // (yang membatasi hanya ADMIN/LEADER/SPV/MANAGER) supaya role
                        // Member/karyawan biasa tidak ikut ke-block 403.
                        .requestMatchers(HttpMethod.GET, "/api/cuti/*/pending-cancellation").authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/cuti/*/approved-cancellation").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/cuti/*/cancel-approved-dates").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/cuti/*/cancel-pending").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/cuti/*/cancel-today").authenticated()
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/me/approval-updates")
                        .authenticated()

                        // [BARU/FIX] Reminder "Dicover Oleh" (CoverageReminderBanner.jsx) --
                        // sama seperti /api/cuti/me/approval-updates di atas, ini juga
                        // diakses oleh KARYAWAN biasa (bukan cuma approver), jadi HARUS
                        // authenticated() biasa dan ditaruh SEBELUM catch-all
                        // "/api/cuti/**" di bawah (yang membatasi hanya ADMIN/LEADER/
                        // SPV/MANAGER) supaya role Member/karyawan tidak ke-block 403
                        // saat memuat form Ajukan Cuti.
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/me/covering")
                        .authenticated()

                        // Detail berkas milik pemohon harus dapat dibuka oleh role MEMBER/KARYAWAN.
                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/*/detail")
                        .authenticated()

                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/approvals/**")
                        .hasAnyRole(APPROVER_ROLES)

                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/calendar")
                        .authenticated()

                        .requestMatchers(HttpMethod.GET,
                                "/api/cuti/**")
                        .hasAnyRole(
                                "ADMIN",
                                "HRD_ADMIN",
                                "HRD_KARYAWAN", // [BARU] approver HRD
                                "SUPER_ADMIN",
                                "DEV",
                                "LEADER",
                                "SPV",
                                "MANAGER")

                        // [BARU] Cuti darurat/susulan yang diinput HR/Super Admin atas nama
                        // karyawan lain (auto-ACC) — HARUS ditaruh SEBELUM aturan
                        // "POST /api/cuti" di bawah supaya tidak ketiban .authenticated()
                        // yang lebih longgar (walau path-nya beda, urutan tetap dijaga
                        // biar konsisten dengan pola di file ini).
                        .requestMatchers(HttpMethod.POST,
                                "/api/cuti/urgent")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.POST,
                                "/api/cuti")
                        .authenticated()

                        .requestMatchers(HttpMethod.PUT,
                                "/api/cuti/*/approve")
                        .hasAnyRole(APPROVER_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/cuti/*/reject")
                        .hasAnyRole(APPROVER_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/cuti/*/return")
                        .hasAnyRole(APPROVER_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/cuti/*/resubmit")
                        .authenticated()
                        .requestMatchers(HttpMethod.DELETE,
                                "/api/cuti/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // ABSENSI (Attendance)
                        // ==========================
                        // [BARU] Karyawan biasa hanya boleh lihat & kirim
                        // absensi MILIKNYA SENDIRI ("/me"). Ditaruh SEBELUM
                        // catch-all "/api/absensi" (tanpa /me) di bawah,
                        // yang dibatasi ADMIN_ROLES untuk rekap semua
                        // karyawan (dipakai HR, pola sama seperti
                        // "GET /api/cuti/balance/all").
                        .requestMatchers(HttpMethod.GET, "/api/absensi/me")
                        .authenticated()

                        // [BARU] Status cuti hari ini (kunci tombol absen).
                        .requestMatchers(HttpMethod.GET, "/api/absensi/me/leave-today")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST, "/api/absensi/me")
                        .authenticated()

                        // [BARU] Pengajuan Izin / Sakit & upload surat dokter susulan
                        // (kepemilikan data dicek di AttendanceService).
                        .requestMatchers(HttpMethod.POST, "/api/absensi/me/izin")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST, "/api/absensi/*/document")
                        .authenticated()

                        // [BARU] Nama lokasi dari koordinat (popup absen Dashboard).
                        .requestMatchers(HttpMethod.GET, "/api/absensi/location-name")
                        .authenticated()

                        // [BARU] Laporan Absensi -- hanya HRD_ADMIN & SUPER_ADMIN (lebih ketat
                        // dari ADMIN_ROLES, tidak termasuk role "ADMIN" generik).
                        .requestMatchers(HttpMethod.POST, "/api/absensi/laporan/*/revisions")
                        .hasAnyRole("HRD_ADMIN", "SUPER_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/absensi/laporan")
                        .hasAnyRole("HRD_ADMIN", "SUPER_ADMIN", "DEV")

                        // [BARU] Karyawan sakit & izin hari ini (Dashboard semua role) -- cukup login.
                        .requestMatchers(HttpMethod.GET, "/api/absensi/today-absence")
                        .authenticated()

                        // [BARU] Ringkasan absensi hari ini (Dashboard) -- HRD_ADMIN & SUPER_ADMIN saja.
                        .requestMatchers(HttpMethod.GET, "/api/absensi/today-summary")
                        .hasAnyRole("HRD_ADMIN", "SUPER_ADMIN")

                        .requestMatchers(HttpMethod.GET, "/api/absensi")
                        .hasAnyRole(ADMIN_ROLES)

                        // [UBAH] Persetujuan Sakit & Izin -- HANYA HRD: HRD_ADMIN & HRD_KARYAWAN (halaman
                        // "Persetujuan Sakit & Izin" di menu HRD). Sebelumnya Leader/SPV/Manager.
                        // Pemilik pengajuan tidak boleh memprosesnya sendiri (dicek di AttendanceService).
                        .requestMatchers(HttpMethod.GET, "/api/absensi/approvals/sakit")
                        .hasAnyRole(HRD_ROLES)

                        .requestMatchers(HttpMethod.PUT, "/api/absensi/*/document-review")
                        .hasRole("HRD_ADMIN")

                        .requestMatchers(HttpMethod.PUT, "/api/absensi/*/approval")
                        .hasAnyRole(HRD_ROLES)

                        // [BARU] Koreksi keterlambatan absensi. Pengajuan & riwayat milik sendiri
                        // terbuka untuk semua user login; daftar & keputusan persetujuan hanya
                        // untuk approver (kepemilikan tahap dicek lagi di AttendanceCorrectionService).
                        // Path-nya 3 segmen, jadi TIDAK tertangkap rule "/api/absensi/*/approval" di atas.
                        .requestMatchers(HttpMethod.POST, "/api/absensi/corrections/me")
                        .authenticated()

                        .requestMatchers(HttpMethod.GET, "/api/absensi/corrections/me")
                        .authenticated()

                        // Koreksi mengikuti hierarki Leader/SPV/Manager. HRD tetap dapat memproses
                        // pengajuan rekan HRD dan tahap HRD yang sudah ditugaskan sebelumnya.
                        .requestMatchers(HttpMethod.GET, "/api/absensi/corrections/approvers")
                        .authenticated()

                        .requestMatchers(HttpMethod.GET, "/api/absensi/corrections/approvals")
                        .hasAnyRole("LEADER", "SPV", "MANAGER", "HRD_ADMIN", "HRD_KARYAWAN", "SUPER_ADMIN", "DEV")

                        .requestMatchers(HttpMethod.PUT, "/api/absensi/corrections/*/approval")
                        .hasAnyRole("LEADER", "SPV", "MANAGER", "HRD_ADMIN", "HRD_KARYAWAN")

                        // ==========================
                        // PENGAJUAN LEMBUR (Overtime)
                        // ==========================
                        // [BARU] Jendela pengajuan lembur hari libur (untuk form pengajuan).
                        .requestMatchers(HttpMethod.GET, "/api/lembur/holiday-window")
                        .authenticated()

                        // [BARU] Karyawan hanya lihat & kirim lembur MILIKNYA ("/me").
                        .requestMatchers(HttpMethod.GET, "/api/lembur/me")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST, "/api/lembur/me")
                        .authenticated()

                        // [BARU] Tambah Lembur saat check-out (setelah 17:00): jendela jam + kirim.
                        .requestMatchers(HttpMethod.GET, "/api/lembur/me/extension-window")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST, "/api/lembur/me/extension")
                        .authenticated()

                        // [UBAH] Persetujuan Lembur -- Leader, SPV, Manager, SuperAdmin.
                        // Cakupan per divisi dicek di OvertimeService.
                        // [UBAH] + HRD_ADMIN & HRD_KARYAWAN (approver pengajuan baru). LEADER/SPV/MANAGER
                        // dipertahankan untuk pengajuan lama yang masih PENDING.
                        .requestMatchers(HttpMethod.GET, "/api/lembur/approvals")
                        .hasAnyRole("LEADER", "SPV", "MANAGER", "HRD_ADMIN", "HRD_KARYAWAN", "SUPER_ADMIN", "DEV")

                        .requestMatchers(HttpMethod.PUT, "/api/lembur/*/approval")
                        .hasAnyRole("LEADER", "SPV", "MANAGER", "HRD_ADMIN", "HRD_KARYAWAN", "SUPER_ADMIN", "DEV")

                        // [BARU] Pemohon melengkapi nama approver (Leader/SPV/Manager) untuk
                        // pengajuannya sendiri. Kepemilikan dicek di OvertimeService.updateApprovers().
                        .requestMatchers(HttpMethod.PUT, "/api/lembur/*/approvers")
                        .authenticated()

                        // ==========================
                        // LEAVE TYPE
                        // ==========================
                        .requestMatchers(HttpMethod.GET,
                                "/api/jenis-cuti/**")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST,
                                "/api/jenis-cuti")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/jenis-cuti/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.DELETE,
                                "/api/jenis-cuti/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // LEAVE STATUS
                        // ==========================
                        .requestMatchers(HttpMethod.GET,
                                "/api/status-cuti/**")
                        .authenticated()

                        .requestMatchers(HttpMethod.POST,
                                "/api/status-cuti")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.PUT,
                                "/api/status-cuti/**")
                        .hasAnyRole(ADMIN_ROLES)

                        .requestMatchers(HttpMethod.DELETE,
                                "/api/status-cuti/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // ACTIVITY LOG
                        // ==========================
                        .requestMatchers("/api/admin/**")
                        .hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // Holiday
                        // ==========================
                        .requestMatchers(HttpMethod.GET, "/api/holidays/**").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/holidays").hasAnyRole(ADMIN_ROLES)
                        .requestMatchers(HttpMethod.PUT, "/api/holidays/**").hasAnyRole(ADMIN_ROLES)
                        .requestMatchers(HttpMethod.DELETE, "/api/holidays/**").hasAnyRole(ADMIN_ROLES)

                        // ==========================
                        // News
                        // ==========================
                        // [BARU] Dua rule spesifik ini WAJIB di atas rule
                        // wildcard /api/news/** di bawah -- Spring Security
                        // mengevaluasi requestMatchers berurutan dari atas
                        // ke bawah, match PERTAMA yang dipakai. Tanpa ini,
                        // /api/news/all & /api/news/upload-image akan
                        // ketiban rule GET wildcard "authenticated()" (semua
                        // role login bisa akses), padahal keduanya harus
                        // khusus admin: /all berisi berita terjadwal/sudah
                        // berakhir yang belum semestinya dilihat karyawan
                        // biasa, dan /upload-image cuma dipakai form buat
                        // pengumuman.
                        .requestMatchers(HttpMethod.GET, "/api/news/all").hasAnyRole(NEWS_MANAGEMENT_ROLES)
                        .requestMatchers(HttpMethod.POST, "/api/news/upload-image").hasAnyRole(NEWS_MANAGEMENT_ROLES)
                        .requestMatchers(HttpMethod.GET, "/api/news/**").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/news").hasAnyRole(NEWS_MANAGEMENT_ROLES)
                        .requestMatchers(HttpMethod.PUT, "/api/news/**").hasAnyRole(NEWS_MANAGEMENT_ROLES)
                        .requestMatchers(HttpMethod.DELETE, "/api/news/**").hasAnyRole(NEWS_MANAGEMENT_ROLES)

                        // ==========================
                        // SWAGGER
                        // ==========================
                        .requestMatchers(
                                "/swagger-ui/**",
                                "/v3/api-docs/**")
                        .permitAll()

                        // ==========================
                        // UPLOADS (Akses File Foto)
                        // ==========================
                        .requestMatchers("/uploads/**").permitAll()

                        .anyRequest().authenticated()

                )

                // [BARU] Rate limit dipasang SEBELUM JWT filter.
                .addFilterBefore(rateLimitFilter,
                        UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthFilter,
                        UsernamePasswordAuthenticationFilter.class)
                // [BARU] Paling awal (sebelum rate limit) supaya 401/403/429 ikut terukur.
                .addFilterBefore(requestMonitoringFilter, RateLimitFilter.class)

                .build();
    }
}
