import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasActiveLeaveOverlap, cancellationText } from './leaveCancellation.js';
import { getNotificationAction } from '../config/notificationRoutes.js';
import { buildLeaveBalanceTimeline } from './leaveBalanceTimeline.js';
const cancellation = { date: '2026-12-08', days: 1, returnedQuotaDays: 0, cancelledAt: '2026-12-01T10:00:00', actorName: 'Member' };

test('cancelled dates do not block cover duties; remaining dates still do', () => {
  const leave = { startDate: '2026-12-07', endDate: '2026-12-09', cancellations: [cancellation] };
  assert.equal(hasActiveLeaveOverlap(leave, '2026-12-08', '2026-12-08'), false);
  assert.equal(hasActiveLeaveOverlap(leave, '2026-12-08', '2026-12-09'), true);
  assert.equal(hasActiveLeaveOverlap({ ...leave, cancellations: [cancellation.date] }, '2026-12-08', '2026-12-08'), false);
  assert.equal(hasActiveLeaveOverlap(leave, '2026-12-10', '2026-12-11'), false);
});

test('pending cancellation does not invent a quota refund in logs or balance history', () => {
  assert.doesNotMatch(cancellationText(cancellation), /Kuota dikembalikan/);
  const cancelledPending = { id: 1, employeeId: 1, statusBerkas: 'DIBATALKAN', totalDays: 0, originalTotalDays: 1, deductsQuota: true, cancellations: [cancellation] };
  assert.deepEqual(buildLeaveBalanceTimeline([cancelledPending], { 1: 12 }), { 1: 12 });
  const laterApproved = { ...cancelledPending, statusBerkas: 'DISETUJUI', approvedAt: '2026-12-02T10:00:00', totalDays: 2, originalTotalDays: 3 };
  const other = { id: 2, employeeId: 1, statusBerkas: 'DISETUJUI', approvedAt: '2026-12-01T09:00:00', totalDays: 1, deductsQuota: true };
  assert.deepEqual(buildLeaveBalanceTimeline([laterApproved, other], { 1: 9 }), { 1: 9, 2: 11 });
  const next = { ...other, id: 3, approvedAt: '2026-12-02T10:00:00', totalDays: 2 };
  assert.deepEqual(buildLeaveBalanceTimeline([cancelledPending, other, next], { 1: 9 }), { 1: 11, 2: 11, 3: 9 });
});

test('cancellation reason is shown in history and notification opens assigned approval detail', () => {
  assert.match(cancellationText({ ...cancellation, reason: 'Rencana berubah' }), /Alasan: Rencana berubah/);
  assert.equal(getNotificationAction({ type: 'leave-cancelled' }).mode, 'approval');
});
