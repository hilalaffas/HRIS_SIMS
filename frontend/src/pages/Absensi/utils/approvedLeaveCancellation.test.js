import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachApprovedLeave } from './approvedLeave.js';
import { resolveNoteMeta } from './attendanceNote.js';

const cancellation = { date: '2026-12-02', days: 1 };
const leave = { status: 'Disetujui (ACC)', cancellations: [cancellation], rawDetail: { startDate: '2026-12-01', endDate: '2026-12-03', jenisCuti: 'Cuti tahunan' } };

test('partially cancelled leave does not overwrite attendance and remaining dates stay CUTI', () => {
  const rows = attachApprovedLeave([
    { date: '2026-12-01', tone: 'alpha', status: 'TANPA KETERANGAN' },
    { date: '2026-12-02', tone: 'hadir', status: 'HADIR TEPAT WAKTU', checkIn: '08:00', note: 'Bekerja Normal' },
    { date: '2026-12-03', tone: 'belum', status: 'BELUM ABSEN' },
  ], [leave]);
  assert.equal(rows[0].status, 'CUTI');
  assert.equal(rows[1].status, 'HADIR TEPAT WAKTU');
  assert.equal(rows[1].checkIn, '08:00');
  assert.equal(rows[1].leaveCancelled, true);
  assert.match(rows[1].noteDetail, /Batal Cuti/);
  assert.equal(rows[2].status, 'CUTI');
  assert.equal(resolveNoteMeta(rows[1]).notices.at(-1).label, 'BATAL CUTI');
});

test('fully cancelled pending or approved leave shows cancellation without labelling the date CUTI', () => {
  const rows = attachApprovedLeave([{ date: '2026-12-02', tone: 'belum', status: 'BELUM ABSEN', note: 'Menunggu Absen Masuk' }], [{ ...leave, status: 'Batal Cuti' }]);
  assert.equal(rows[0].status, 'BELUM ABSEN');
  assert.equal(rows[0].leaveCancelled, true);
  assert.match(rows[0].note, /Batal Cuti/);
});

test('older cancelled request does not label a date covered by a newer approved request as cancelled', () => {
  const old = { status: 'Batal Cuti', totalDays: 0, cancellations: [{ date: '2026-12-04', days: 1 }],
    rawDetail: { startDate: '2026-12-04', endDate: '2026-12-04' } };
  const current = { status: 'Disetujui (ACC)', totalDays: 3, cancellations: [{ date: '2026-12-01', days: 1 }],
    rawDetail: { startDate: '2026-12-01', endDate: '2026-12-04', jenisCuti: 'Cuti tahunan' } };
  const result = attachApprovedLeave([
    { date: '2026-12-01', tone: 'hadir', status: 'HADIR TEPAT WAKTU' },
    { date: '2026-12-04', tone: 'belum', status: 'BELUM ABSEN' },
  ], [old, current]);
  assert.equal(result[0].leaveCancelled, true);
  assert.equal(result[1].status, 'CUTI');
  assert.equal(result[1].leaveCancelled, undefined);
  assert.doesNotMatch(result[1].noteDetail, /Batal Cuti/);
  assert.equal(resolveNoteMeta(result[1]).notices.some(notice => notice.label === 'BATAL CUTI'), false);
  assert.equal(old.cancellations.length, 1);
});

test('a pending replacement does not hide historical cancellation', () => {
  const old = { ...leave, status: 'Batal Cuti' };
  const pending = { ...leave, status: 'Dalam Proses', cancellations: [] };
  const [row] = attachApprovedLeave([{ date: '2026-12-02', tone: 'belum', status: 'BELUM ABSEN' }], [old, pending]);
  assert.equal(row.leaveCancelled, true);
  assert.equal(row.status, 'BELUM ABSEN');
});
