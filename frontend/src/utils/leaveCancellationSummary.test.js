import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLeaveCancellationSummary } from './leaveCancellation.js';
import { buildLeaveProgressSteps } from './approvalProgress.js';

const cancelled = { date: '2026-12-09', days: 1, returnedQuotaDays: 1, reason: 'Masuk kerja' };
const leave = { statusBerkas: 'DISETUJUI', startDate: '2026-12-07', endDate: '2026-12-11', totalDays: 4, originalTotalDays: 5, cancellations: [cancelled] };

test('one cancelled day in the middle keeps original duration and splits active ranges', () => {
  const summary = getLeaveCancellationSummary(leave);
  assert.equal(summary.partial, true);
  assert.equal(summary.originalDays, 5);
  assert.equal(summary.remainingDays, 4);
  assert.equal(summary.cancelledDays, 1);
  assert.equal(summary.refundedDays, 1);
  assert.deepEqual(summary.ranges, [{ start: '2026-12-07', end: '2026-12-08' }, { start: '2026-12-10', end: '2026-12-11' }]);
});

test('self-history records use raw dates and infer original days for older data', () => {
  const summary = getLeaveCancellationSummary({ status: 'Disetujui (ACC)', totalDays: 4, cancellations: [cancelled], rawDetail: { startDate: leave.startDate, endDate: leave.endDate } });
  assert.equal(summary.partial, true);
  assert.equal(summary.originalDays, 5);
  assert.deepEqual(summary.ranges, getLeaveCancellationSummary(leave).ranges);
});

test('full and half-day cancellations do not claim to be partially cancelled', () => {
  const full = getLeaveCancellationSummary({ ...leave, statusBerkas: 'DIBATALKAN', totalDays: 0 });
  assert.equal(full.partial, false);
  assert.deepEqual(full.ranges, []);
  const half = getLeaveCancellationSummary({ statusBerkas: 'DIBATALKAN', totalDays: 0, cancellations: [{ ...cancelled, days: 0.5, returnedQuotaDays: 0.5 }] });
  assert.equal(half.originalDays, 0.5);
  assert.equal(half.partial, false);
});

test('partial cancellation keeps completed approval steps approved', () => {
  const steps = buildLeaveProgressSteps({ ...leave, approvalSteps: ['LEADER', 'SPV', 'MANAGER'].map(role => ({ role, action: 'APPROVED' })) });
  assert.deepEqual(steps.map(step => step.state), ['done', 'done', 'done']);
});

test('remaining ranges trim non-working edges but retain holidays in the middle', () => {
  const item = { statusBerkas: 'DISETUJUI', startDate: '2026-12-09', endDate: '2026-12-15', totalDays: 3,
    activeLeaveDates: ['2026-12-09', '2026-12-10', '2026-12-11'],
    cancellations: [{ date: '2026-12-14', days: 1 }, { date: '2026-12-15', days: 1 }] };
  assert.deepEqual(getLeaveCancellationSummary(item).ranges, [{ start: '2026-12-09', end: '2026-12-11' }]);
  assert.deepEqual(getLeaveCancellationSummary({ ...item, startDate: '2026-12-12', endDate: '2026-12-18',
    activeLeaveDates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'],
    cancellations: [{ date: '2026-12-18', days: 1 }] }).ranges, [{ start: '2026-12-14', end: '2026-12-17' }]);
  assert.deepEqual(getLeaveCancellationSummary({ ...item, activeLeaveDates: ['2026-12-09', '2026-12-11', '2026-12-14'],
    cancellations: [{ date: '2026-12-15', days: 1 }] }).ranges, [{ start: '2026-12-09', end: '2026-12-14' }]);
});
