import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const fullDate = value => new Date(`${value}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export default function ApprovedCancellationCalendar({ dates, selected, onChange, disabled = false }) {
  const months = [...new Set(dates.map(date => date.slice(0, 7)))].sort();
  const [viewMonth, setViewMonth] = useState(months[0] || '');
  if (!months.length) return <p className="pending-cancel-note">Tidak ada tanggal cuti yang dapat dibatalkan.</p>;
  const current = months.includes(viewMonth) ? viewMonth : months[0];
  const index = months.indexOf(current);
  const [year, month] = current.split('-').map(Number);
  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const available = new Set(dates);
  const chosen = new Set(selected);
  const title = first.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  return <fieldset className="approved-cancel-calendar" disabled={disabled}>
    <legend>Pilih Tanggal Cuti yang Dibatalkan</legend>
    <div className="approved-cancel-nav">
      <button type="button" disabled={index === 0} onClick={() => setViewMonth(months[index - 1])} aria-label="Bulan tersedia sebelumnya"><ChevronLeft size={18} /></button>
      <strong aria-live="polite">{title}</strong>
      <button type="button" disabled={index === months.length - 1} onClick={() => setViewMonth(months[index + 1])} aria-label="Bulan tersedia berikutnya"><ChevronRight size={18} /></button>
    </div>
    <div className="approved-cancel-grid" role="group" aria-label={`Tanggal cuti ${title}`}>
      {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(day => <span className="approved-cancel-weekday" key={day}>{day}</span>)}
      {Array.from({ length: offset }, (_, i) => <span key={`empty-${i}`} aria-hidden="true" />)}
      {Array.from({ length: days }, (_, i) => {
        const date = `${current}-${String(i + 1).padStart(2, '0')}`;
        return <button type="button" key={date} className={`approved-cancel-day${chosen.has(date) ? ' is-selected' : ''}`}
          disabled={!available.has(date)} aria-label={`${fullDate(date)}${!available.has(date) ? ', tidak dapat dibatalkan' : ''}`}
          aria-pressed={chosen.has(date)} onClick={() => onChange(chosen.has(date) ? selected.filter(item => item !== date) : [...selected, date])}>{i + 1}</button>;
      })}
    </div>
    <div className="approved-cancel-tools">
      <small>Hanya tanggal cuti aktif hari ini dan mendatang yang dapat dipilih.</small>
      <button type="button" onClick={() => onChange(selected.length === dates.length ? [] : [...dates])}>
        {selected.length === dates.length ? 'Hapus semua pilihan' : 'Pilih semua tanggal tersedia'}
      </button>
    </div>
  </fieldset>;
}
