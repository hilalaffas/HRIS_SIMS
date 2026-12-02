import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cancelApprovedLeaveDates } from '../../../../services/CutiService';
import ApprovedCancellationCalendar from './ApprovedCancellationCalendar';
import '../../approve/components/Form.css';
import './PendingLeaveCancellationModal.css';
import './ApprovedLeaveCancellationModal.css';

export default function ApprovedLeaveCancellationModal({ id, options, onClose, onSaved }) {
  const [selected, setSelected] = useState([]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const dates = options.dates || [];
  const cancelledDays = selected.length * Number(options.dayValue);
  const remaining = Math.max(0, Number(options.remainingDays) - cancelledDays);
  useEffect(() => {
    const keydown = event => { if (event.key === 'Escape' && !lock.current) onClose(); };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [onClose]);
  const submit = async () => {
    if (lock.current) return;
    if (!selected.length) { setError('Pilih minimal satu tanggal cuti.'); return; }
    if (!reason.trim()) { setError('Alasan pembatalan cuti wajib diisi.'); return; }
    lock.current = true; setSaving(true); setError('');
    try {
      if (!saved) { await cancelApprovedLeaveDates(id, selected, reason.trim()); setSaved(true); }
      await onSaved();
      onClose();
    } catch (err) { setError(err.message || 'Gagal membatalkan cuti.'); }
    finally { lock.current = false; setSaving(false); }
  };
  return <div className="form-cuti__overlay" onMouseDown={() => { if (!lock.current) onClose(); }}>
    <section className="form-cuti__modal pending-cancel" role="dialog" aria-modal="true" aria-labelledby="approved-cancel-title"
      onMouseDown={event => event.stopPropagation()} aria-busy={saving}>
      <header className="form-cuti__header"><div>
        <h2 className="form-cuti__title" id="approved-cancel-title">Konfirmasi Pembatalan Cuti</h2>
        <p className="form-cuti__subtitle">Pilih sebagian atau seluruh tanggal cuti yang masih tersedia.</p>
      </div><button type="button" className="form-cuti__close" disabled={saving} onClick={onClose} aria-label="Tutup konfirmasi"><X /></button></header>
      <div className="form-cuti__body">
        <ApprovedCancellationCalendar dates={dates} selected={selected} onChange={setSelected} disabled={saving || saved} />
        <div className="pending-cancel-summary" aria-live="polite">
          <span>Cuti yang dibatalkan</span><strong>{cancelledDays.toLocaleString('id-ID')} hari</strong>
          <span>Cuti yang masih berlaku</span><strong>{remaining.toLocaleString('id-ID')} hari</strong>
          <span>Kuota dikembalikan</span><strong>{options.deductsQuota ? cancelledDays.toLocaleString('id-ID') : '0'} hari</strong>
        </div>
        {Number(options.dayValue) === 0.5 && <p className="pending-cancel-note">Pembatalan mencakup sesi cuti setengah hari yang diajukan (0,5 hari).</p>}
        {!options.deductsQuota && <p className="pending-cancel-note">Jenis cuti ini tidak memotong kuota tahunan.</p>}
        <label className="pending-cancel-reason" htmlFor="approved-cancel-reason">Alasan Pembatalan *
          <textarea id="approved-cancel-reason" value={reason} onChange={event => setReason(event.target.value)} rows={3} maxLength={500}
            required disabled={saving || saved} placeholder="Tuliskan alasan pembatalan cuti" />
          <small>{reason.length}/500 karakter</small>
        </label>
        <p className="pending-cancel-warning">{selected.length > 0 && remaining === 0
          ? 'Seluruh hari pengajuan dibatalkan. Status menjadi Batal Cuti.'
          : 'Hanya tanggal terpilih yang dibatalkan. Hari cuti lainnya tetap berlaku.'}</p>
        {saved && error && <p className="pending-cancel-note">Pembatalan sudah tersimpan. Coba muat ulang detail.</p>}
        {error && <p role="alert" className="pending-cancel-warning">{error}</p>}
      </div>
      <footer className="form-cuti__footer">
        <button type="button" className="form-cuti__close-btn" onClick={onClose} disabled={saving}>Kembali</button>
        <button type="button" className="form-cuti__edit-btn" onClick={submit} disabled={saving || !selected.length}>
          {saving ? 'Memproses…' : saved ? 'Muat Ulang Detail' : 'Ya, Batalkan Cuti Terpilih'}</button>
      </footer>
    </section>
  </div>;
}
