export function cancellationText(item) {
  const date = new Date(`${item.date}T00:00:00`).toLocaleDateString('id-ID', { day:'numeric', month:'long', year:'numeric' });
  const time = new Date(item.cancelledAt).toLocaleString('id-ID', {day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  return `Batal Cuti — Tanggal cuti: ${date} · Dibatalkan oleh: ${item.actorName} · Waktu pembatalan: ${time} WIB${item.reason ? ` · Alasan: ${item.reason}` : ''}${Number(item.returnedQuotaDays || 0) > 0 ? ` · Kuota dikembalikan: ${Number(item.returnedQuotaDays).toLocaleString('id-ID')} hari` : ''}`;
}
export function attachLeaveCancellations(rows, leaves = []) {
  const notes = new Map();
  const activeApproved = leaves.filter(leave => {
    const status = String(leave.statusBerkas || leave.overallStatus || leave.status?.statusName || leave.status || '').toUpperCase();
    // HR report entries omit status; their nonzero leave days are approved.
    return ['APPROVED', 'DISETUJUI', 'DISETUJUI (ACC)'].includes(status)
      || (!status && leave.leaveTypeName && Number(leave.totalDays) > 0);
  });
  leaves.flatMap(l => l.cancellations || []).forEach(c => {
    const date = new Date(`${c.date}T00:00:00`).toLocaleDateString('id-ID', { day:'numeric', month:'long', year:'numeric' });
    notes.set(c.date, [...(notes.get(c.date) || []), `Batal Cuti — ${date}`]);
  });
  return rows.map(row => {
    const coveredByActiveLeave = ['cuti', 'leave'].includes(row.tone) || activeApproved.some(leave => {
      const raw = leave.rawDetail || leave;
      return row.date >= String(raw.startDate || '').slice(0, 10)
        && row.date <= String(raw.endDate || '').slice(0, 10)
        && Number(leave.totalDays ?? 1) > 0
        && !(leave.cancellations || []).some(c => c.date === row.date);
    });
    // A historical cancellation belongs to its own request, not a later active
    // approved request on the same date. Keep that history out of today's status.
    if (coveredByActiveLeave) return row;
    const text = notes.get(row.date)?.join(' · ');
    return text ? { ...row, leaveCancelled: true, note:[row.note,text].filter(Boolean).join(' · '), noteDetail:[row.noteDetail,text].filter(Boolean).join(' · ') } : row;
  });
}

// Cancellation dates remain in the original range, but no longer block cover duties.
export function hasActiveLeaveOverlap(leave, start, end) {
  const from = String(leave.startDate || '').slice(0, 10);
  const to = String(leave.endDate || '').slice(0, 10);
  if (!from || !to || !start || !end) return false;
  const cancelled = new Set((leave.cancellations || []).map(item => typeof item === 'string' ? item : item.date));
  for (const day = new Date(`${from > start ? from : start}T00:00:00`);
    Number.isFinite(+day) && day <= new Date(`${to < end ? to : end}T00:00:00`); day.setDate(day.getDate() + 1)) {
    const key = `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
    if (!cancelled.has(key)) return true;
  }
  return false;
}

export function getLeaveCancellationSummary(item = {}) {
  const raw = item.rawDetail || item;
  const cancellations = item.cancellations || raw.cancellations || [];
  const cancelledDays = cancellations.reduce((sum, c) => sum + Number(c.days || 0), 0);
  const remainingDays = Number(item.totalDays ?? raw.totalDays ?? 0);
  const originalDays = Number(item.originalTotalDays ?? raw.originalTotalDays ?? remainingDays + cancelledDays);
  const status = String(item.statusBerkas || item.statusCode || item.status || '').toUpperCase();
  const approved = ['DISETUJUI', 'DISETUJUI (ACC)', 'APPROVED'].includes(status);
  const start = String(item.startDate || raw.startDate || '').slice(0, 10);
  const end = String(item.endDate || raw.endDate || '').slice(0, 10);
  const cancelledDates = [...new Set(cancellations.map(c => c.date))].sort();
  const ranges = [];
  const nextDay = (key, offset) => {
    const day = new Date(`${key}T12:00:00`);
    day.setDate(day.getDate() + offset);
    return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
  };
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && remainingDays > 0) {
    let cursor = start;
    for (const date of cancelledDates.filter(date => date >= start && date <= end)) {
      if (cursor < date) ranges.push({ start: cursor, end: nextDay(date, -1) });
      cursor = nextDay(date, 1);
    }
    if (cursor <= end) ranges.push({ start: cursor, end });
  }
  // Trim only the edges: non-working days inside a range remain readable.
  const activeDates = item.activeLeaveDates ?? raw.activeLeaveDates;
  const displayRanges = Array.isArray(activeDates) ? ranges.flatMap(range => {
    const dates = activeDates.filter(date => date >= range.start && date <= range.end).sort();
    return dates.length ? [{ start: dates[0], end: dates.at(-1) }] : [];
  }) : ranges;
  return { cancellations, cancelledDates, cancelledDays, remainingDays, originalDays, ranges: displayRanges,
    partial: approved && cancelledDays > 0 && remainingDays > 0,
    refundedDays: cancellations.reduce((sum, c) => sum + Number(c.returnedQuotaDays || 0), 0) };
}

export function fullyCancelledLeaveLabel(item = {}) {
  const raw = item.rawDetail || item;
  const logs = item.approvalLogs || raw.approvalLogs || item.approvalSteps || [];
  const wasApproved = Boolean(item.approvedAt || raw.approvedAt)
    || (logs.length > 0 && logs.every(log => String(log.action || '').toUpperCase() === 'APPROVED'))
    || (item.cancellations || raw.cancellations || []).some(c => Number(c.returnedQuotaDays) > 0);
  return wasApproved ? 'Disetujui - Batal Cuti Keseluruhan' : 'Batal Cuti';
}
