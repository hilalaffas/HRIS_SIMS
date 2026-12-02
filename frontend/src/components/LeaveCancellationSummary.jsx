import React from 'react';
import { getLeaveCancellationSummary } from '../utils/leaveCancellation.js';
import './LeaveCancellationSummary.css';

const days = value => Number(value).toLocaleString('id-ID');
const dateLabel = date => new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
const rangeLabel = range => range.start === range.end ? dateLabel(range.start) : `${dateLabel(range.start)} – ${dateLabel(range.end)}`;

export function LeaveCancellationStatus({ item }) {
  return getLeaveCancellationSummary(item).partial ? <span className="leave-cancellation-status">Disetujui - Batal Cuti Sebagian</span> : null;
}

export default function LeaveCancellationSummary({ item, compact = false }) {
  const summary = getLeaveCancellationSummary(item);
  if (!summary.cancellations.length) return null;
  if (compact) return <div className="leave-cancellation-compact">
    <span>Awal {days(summary.originalDays)} hari · <span className="leave-cancellation-red">Batal {days(summary.cancelledDays)} hari</span> · Berlaku {days(summary.remainingDays)} hari</span>
    <span className="leave-cancellation-red">Cuti yang dibatalkan: {rangeLabel({ start: summary.cancelledDates[0], end: summary.cancelledDates.at(-1) })}</span>
  </div>;
  const groups = new Map();
  summary.cancellations.forEach(c => {
    const key = `${c.cancelledAt}|${c.reason || ''}`;
    const group = groups.get(key) || { reason: c.reason, dates: [], refunded: 0 };
    group.dates.push(c.date); group.refunded += Number(c.returnedQuotaDays || 0); groups.set(key, group);
  });
  return <section className="leave-cancellation-summary" aria-label="Ringkasan pembatalan cuti">
    <dl className="leave-cancellation-counts">
      <div><dt>Durasi awal</dt><dd>{days(summary.originalDays)} hari</dd></div>
      <div><dt>Dibatalkan</dt><dd className="leave-cancellation-red">{days(summary.cancelledDays)} hari</dd></div>
      <div><dt>Cuti berlaku</dt><dd className="leave-cancellation-green">{days(summary.remainingDays)} hari</dd></div>
    </dl>
    {summary.ranges.length > 0 && <div><span className="leave-cancellation-label">Rentang cuti tersisa</span>
      <div className="leave-cancellation-dates">{summary.ranges.map(range => <span key={range.start} className="leave-cancellation-date">{rangeLabel(range)}</span>)}</div>
    </div>}
    <div><span className="leave-cancellation-label">Tanggal Cuti yang Dibatalkan</span><div className="leave-cancellation-dates">
      {summary.cancelledDates.map(date => <span key={date} className="leave-cancellation-date is-cancelled">{dateLabel(date)}</span>)}
    </div></div>
    {[...groups].map(([key, group]) => <div className="leave-cancellation-reason" key={key}>
      <span className="leave-cancellation-label">Cuti yang dibatalkan: {group.dates.map(dateLabel).join(', ')}</span>
      {group.reason && <p>{group.reason}</p>}
      {group.refunded > 0 && <p className="leave-cancellation-green">Kuota dikembalikan: {days(group.refunded)} hari</p>}
    </div>)}
  </section>;
}
