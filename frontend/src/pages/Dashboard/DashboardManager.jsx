// src/pages/Dashboard/DashboardManager.jsx
import React, { useEffect, useState } from 'react';
import AnnouncementSection from './components/AnnouncementSection';
import CalendarCard from './components/CalendarCard';
import KaryawanCutiPanel from './components/KaryawanCutiPanel';
import DashboardSummaryCard from './components/DashboardSummaryCard'; // [UBAH] menggantikan CutiSummaryCards di Dashboard
import AnnouncementModal from './components/AnnouncementModal';
import { getLeaveBalance } from '../../services/CutiService';
import { addAnnouncement, updateAnnouncement, deleteAnnouncement } from '../../services/announcementService';
import './Dashboard.css';
import { formatSelectedDayLabel, getTodaySelectedDate } from '../../utils/dateUtils'; // [UBAH] + getTodaySelectedDate (tanggal awal kalender = hari ini)

export default function DashboardManager() {
  const [announcementRefreshKey, setAnnouncementRefreshKey] = useState(0);
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getTodaySelectedDate); // [UBAH] sebelumnya hardcode 22 Jun 2026

  // [UBAH] holidaysThisMonth diganti teamLeavesThisMonth -- panel "Hari Libur
  // Bulan Ini" digantikan "Karyawan Cuti Bulan Ini" (highlight libur di
  // kotak kalender sendiri tidak berubah, itu internal CalendarCard).
  const [teamLeavesThisMonth, setTeamLeavesThisMonth] = useState([]);
  // [UBAH] Simpan seluruh objek balance (bukan cuma remainingAnnualLeave)
  // supaya CutiSummaryCards bisa nampilin Total (Tahunan + Sisa Cuti manual).
  const [leaveBalance, setLeaveBalance] = useState(null);
  // [BARU] Dipakai CutiSummaryCards untuk menampilkan skeleton, bukan "0 Hari"
  // yang menyesatkan, selagi fetch pertama berlangsung.
  const [isLoadingBalance, setIsLoadingBalance] = useState(true);

  useEffect(() => {
    let active=true;
    const refreshBalance=() => getLeaveBalance()
      .then(value => { if(active) setLeaveBalance(value); })
      .catch(() => { if(active) setLeaveBalance(null); })
      .finally(() => { if(active) setIsLoadingBalance(false); });
    refreshBalance();
    window.addEventListener('sims:leave-changed',refreshBalance);
    return () => { active=false; window.removeEventListener('sims:leave-changed',refreshBalance); };
  }, []);

  // [BARU] Handler buka modal tambah/ubah berita (dipisah dari JSX agar bersih).
  const handleOpenAddAnnouncement = () => {
    setEditingAnnouncement(null);
    setIsAnnouncementModalOpen(true);
  };
  const handleOpenEditAnnouncement = (item) => {
    setEditingAnnouncement(item);
    setIsAnnouncementModalOpen(true);
  };
  const handleSubmitAnnouncement = async ({ judul, label, isi, publishAt, expiresAt }) => {
    if (editingAnnouncement) {
      await updateAnnouncement(editingAnnouncement.id, { judul, label, isi, publishAt, expiresAt });
    } else {
      await addAnnouncement({ judul, label, isi, publishAt, expiresAt, author: 'Manager' });
    }
    setAnnouncementRefreshKey((key) => key + 1);
  };
  const handleDeleteAnnouncement = async (id) => {
    if (!window.confirm('Yakin ingin menghapus pengumuman ini?')) return;
    await deleteAnnouncement(id);
    setAnnouncementRefreshKey((key) => key + 1);
  };

  return (
    <div className="dashboard">

      <div className="dashboard__announcements">
        <DashboardSummaryCard balance={leaveBalance} isLoadingBalance={isLoadingBalance} />

        {/* [UBAH] Header disamakan dengan DashboardHR (judul + tombol sejajar). */}
        <div className="dashboard__section-header">
          <h2 className="dashboard__section-title">PENGUMUMAN &amp; PORTAL BERITA</h2>
          <button type="button" onClick={handleOpenAddAnnouncement} className="dashboard__action-btn">
            <i className="fa-solid fa-plus"></i> Tambah Berita
          </button>
        </div>
        {/* [UBAH] mode="admin" (sebelumnya "manage" -- tidak dikenali komponen). */}
        <AnnouncementSection
          key={announcementRefreshKey}
          mode="admin"
          onEdit={handleOpenEditAnnouncement}
          onDelete={handleDeleteAnnouncement}
        />
      </div>

      <div className="dashboard__sidebar">
        <h2 className="dashboard__section-title">KALENDER KERJA</h2>
        <CalendarCard
          selectedDate={selectedDate}
          onDateClick={setSelectedDate}
          onTeamLeavesChange={setTeamLeavesThisMonth}
        />
        {/* [UBAH] Satu panel dgn 2 tab: "Bulan Ini" & tanggal yang
            diklik di kalender (bukan 2 panel terpisah) -- lihat tab
            switcher di dalam KaryawanCutiPanel.jsx. */}
        <KaryawanCutiPanel
          monthLeaves={teamLeavesThisMonth}
          dayLeaves={selectedDate.teamLeaveList || []}
          dayLabel={formatSelectedDayLabel(selectedDate)}
        />
      </div>
      <AnnouncementModal isOpen={isAnnouncementModalOpen} onClose={() => { setIsAnnouncementModalOpen(false); setEditingAnnouncement(null); }} onSubmit={handleSubmitAnnouncement} initialData={editingAnnouncement} />
    </div>
  );
}
