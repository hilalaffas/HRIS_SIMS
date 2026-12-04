import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLeaveHeadcount, resolveRange } from './leaveHeadcount.js';

const leave = { employeeId: 1, statusBerkas: 'DISETUJUI', jenisCuti: 'Cuti tahunan', startDate: '2026-12-01', endDate: '2026-12-04', cancellations: [{ date: '2026-12-01' }] };

test('daily chart excludes cancelled dates and keeps active leave days', () => {
  const result = buildLeaveHeadcount([leave], resolveRange('2026-12-01', '2026-12-04'));
  assert.deepEqual(result.buckets.map(item => item.count), [0, 1, 1, 1]);
  assert.equal(result.total, 1);
});

test('a new approved request overrides an old cancellation without counting an employee twice', () => {
  const old = { ...leave, statusBerkas: 'DIBATALKAN', startDate: '2026-12-04', cancellations: [{ date: '2026-12-04' }] };
  const result = buildLeaveHeadcount([old, leave, leave], resolveRange('2026-12-04', '2026-12-04'));
  assert.equal(result.buckets[0].count, 1);
  assert.equal(result.total, 1);
});

test('fully cancelled days do not enter daily, weekly or monthly totals', () => {
  const cancelled = { ...leave, endDate: leave.startDate };
  for (const end of ['2026-12-01', '2027-01-31', '2027-12-31']) {
    const result = buildLeaveHeadcount([cancelled], resolveRange('2026-12-01', end));
    assert.equal(result.total, 0);
    assert.equal(result.peak.count, 0);
    assert.ok(result.buckets.every(item => item.count === 0));
  }
});

test('cancelled dates do not count in a filtered range even if other dates remain active', () => {
  const result = buildLeaveHeadcount([leave], resolveRange('2026-12-01', '2026-12-01'));
  assert.equal(result.total, 0);
  assert.equal(result.employeeIds.size, 0);
});
