// src/pages/Cuti/applycuti/components/LeaveRequestDialogs.jsx
//
// [BARU] Kumpulan popup pengajuan cuti yang dipakai bersama oleh ApplyCuti.jsx
// dan Pengajuan.jsx: popup error, popup konfirmasi kirim, dan popup detail
// berkas (read-only atau mode edit untuk pengajuan yang dikembalikan).
// Semua datanya berasal dari hook useLeaveApplication.
//
// Contoh pemakaian:
// const leave = useLeaveApplication(user);
// <LeaveRequestDialogs leave={leave} />
import React, { useEffect, useState } from 'react';
import ApprovedLeaveCancellationModal from './ApprovedLeaveCancellationModal';
import { getApprovedCancellationOptions } from '../../../../services/CutiService';
import PendingLeaveCancellationModal from './PendingLeaveCancellationModal';
import NotifModal from './NotifModal';
import LeaveConfirmModal from './LeaveConfirmModal';
import LeaveForm from './LeaveForm';
import FormCuti from '../../approve/components/Form';
import { DropdownPortalContext } from '../../../../components/DropdownPortalContext';

const LeaveRequestDialogs = ({ leave }) => {
  const [cancelling, setCancelling] = useState(null);
  const [approvedResult, setApprovedResult] = useState({ key: '', data: null });
  const detail = leave.selectedDetail;
  const selectedId = detail?.id;
  const approvedKey = detail?.statusBerkas === 'DISETUJUI' && !detail.isApprovalLoading
    ? `${selectedId}:${detail.totalDays}:${detail.cancellations?.length || 0}` : '';
  useEffect(() => {
    if (!approvedKey) return;
    let active = true;
    getApprovedCancellationOptions(selectedId).then(data => {
      if (active) setApprovedResult({ key: approvedKey, data });
    }).catch(() => { if (active) setApprovedResult({ key: approvedKey, data: null }); });
    return () => { active = false; };
  }, [approvedKey, selectedId]);
  const approvedOptions = approvedResult.key === approvedKey ? approvedResult.data : null;
  const canCancel = !leave.isModalEditing && !detail?.isApprovalLoading
    && (detail?.statusBerkas === 'PROSES' || approvedOptions?.dates?.length > 0);
  return (
  <>
    {/* Popup error wajib ditutup lewat tombol "OK" (selalu tampil di tengah layar). */}
    <NotifModal type="error" message={leave.error} onClose={leave.clearError} />

    {/* Popup konfirmasi sebelum pengajuan cuti benar-benar dikirim. */}
    <LeaveConfirmModal
      isOpen={Boolean(leave.pendingSubmission)}
      summary={leave.pendingSubmission?.summary}
      isEditing={Boolean(leave.pendingSubmission?.resubmitId)}
      isSubmitting={leave.isSubmitting}
      onConfirm={leave.handleConfirmSubmit}
      onCancel={leave.handleCancelConfirm}
    />

    {/* Popup detail berkas. Saat isModalEditing aktif, body diganti <LeaveForm>
        yang sama persis dengan form pengajuan (kalender, sesi, approver, validasi). */}
    {cancelling && detail && (cancelling.mode === 'approved'
      ? <ApprovedLeaveCancellationModal key={cancelling.id} id={cancelling.id} options={cancelling.options}
        onClose={() => setCancelling(null)} onSaved={leave.handleLeaveCancellationSaved} />
      : <PendingLeaveCancellationModal key={cancelling.id} id={cancelling.id}
        onClose={() => setCancelling(null)} onSaved={leave.handleLeaveCancellationSaved} />)}
    {detail && !cancelling && (
      <FormCuti
        data={detail}
        onCancelLeave={canCancel ? () => setCancelling({ id: selectedId,
          mode: detail.statusBerkas === 'PROSES' ? 'pending' : 'approved', options: approvedOptions }) : null}
        onClose={leave.handleCloseDetailModal}
        onEdit={leave.selectedDetail.statusBerkas === 'DIKEMBALIKAN' ? leave.handleEditInModal : null}
        editForm={leave.isModalEditing ? (
          // Portal: daftar pilihan dropdown tidak terpotong area scroll popup.
          <DropdownPortalContext.Provider value>
            <LeaveForm {...leave.editFormProps} />
          </DropdownPortalContext.Provider>
        ) : null}
      />
    )}
  </>
  );
};

export default LeaveRequestDialogs;
