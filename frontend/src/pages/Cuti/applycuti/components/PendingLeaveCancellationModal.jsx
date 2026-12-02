import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cancelPendingLeave, getPendingCancellationOptions } from '../../../../services/CutiService';
import '../../approve/components/Form.css';
import './PendingLeaveCancellationModal.css';

export default function PendingLeaveCancellationModal({ id, onClose, onSaved }) {
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    getPendingCancellationOptions(id).then(data => { if (active) setOptions(data); })
      .catch(err => { if (active) setError(err.message || 'Gagal memuat tanggal cuti.'); });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    const keydown = event => { if (event.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [onClose, saving]);
  const dates = options?.dates || [];
  const submit = async () => {
    if (lock.current || !options) return;
    if (!saved && !reason.trim()) { setError('Alasan pembatalan cuti wajib diisi.'); return; }
    lock.current = true; setSaving(true); setError('');
    try {
      if (!saved) { await cancelPendingLeave(id, reason.trim()); setSaved(true); }
      await onSaved();
      onClose();
    } catch (err) { setError(err.message || 'Gagal membatalkan tanggal cuti.'); }
    finally { lock.current = false; setSaving(false); }
  };
  return <div className="form-cuti__overlay" onMouseDown={() => { if (!saving) onClose(); }}>
    <section className="form-cuti__modal pending-cancel" role="dialog" aria-modal="true" aria-labelledby="pending-cancel-title"
      onMouseDown={event => event.stopPropagation()} aria-busy={saving}>
      <header className="form-cuti__header">
        <div><h2 id="pending-cancel-title" className="form-cuti__title">Konfirmasi Pembatalan Cuti</h2>
          <p className="form-cuti__subtitle">Batalkan seluruh tanggal pada pengajuan cuti ini?</p></div>
        <button type="button" className="form-cuti__close" disabled={saving} onClick={onClose} aria-label="Tutup konfirmasi"><X /></button>
      </header>
      <div className="form-cuti__body">
        {!options && !error && <p role="status">Memuat tanggal cuti…</p>}
        {options && <>
          <p className="pending-cancel-note">Pengajuan masih diproses dan belum memotong kuota. Pembatalan berlaku untuk seluruh pengajuan.</p>
          <div className="pending-cancel-summary">
            <span>Jumlah cuti yang dibatalkan</span><strong>{Number(options.remainingDays || 0).toLocaleString('id-ID')} hari</strong>
            <span>Tanggal cuti</span><span>{dates.map(date => new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })).join(', ') || '—'}</span>
          </div>
          <label className="pending-cancel-reason" htmlFor="pending-cancel-reason">Alasan Pembatalan <span aria-hidden="true">*</span>
            <textarea id="pending-cancel-reason" value={reason} maxLength={500} required disabled={saving || saved}
              onChange={event => setReason(event.target.value)} placeholder="Tuliskan alasan pembatalan cuti" rows={3} />
            <small>{reason.length}/500 karakter</small>
          </label>
          <p className="pending-cancel-warning">Status pengajuan menjadi Dibatalkan dan seluruh proses approval dihentikan.</p>
        </>}
        {saved && error && <p className="pending-cancel-note">Pembatalan sudah tersimpan. Coba muat ulang detail.</p>}
        {error && <p role="alert" className="pending-cancel-warning">{error}</p>}
      </div>
      <footer className="form-cuti__footer">
        <button type="button" className="form-cuti__close-btn" disabled={saving} onClick={onClose}>Kembali</button>
        <button type="button" className="form-cuti__edit-btn" disabled={saving || !options} onClick={submit}>
          {saving ? 'Memproses…' : saved ? 'Muat Ulang Detail' : 'Ya, Batalkan Seluruh Cuti'}</button>
      </footer>
    </section>
  </div>;
}
