import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLeaveProgressSteps } from './approvalProgress.js';

const approvalSteps = [
  { role: 'LEADER', name: 'Leader', action: 'APPROVED', actedAt: '2026-11-26 09:59' },
  { role: 'SPV', name: 'SPV', action: 'PENDING' },
  { role: 'MANAGER', name: 'Manager', action: 'PENDING' },
];

test('cancelled request preserves prior approval and stops every remaining stage', () => {
  const steps = buildLeaveProgressSteps({ statusBerkas: 'DIBATALKAN', approvalSteps });
  assert.deepEqual(steps.map(step => step.state), ['done', 'cancelled', 'cancelled']);
  assert.match(steps[0].caption, /Disetujui/);
  assert.equal(steps[1].caption, 'Proses dihentikan');
  assert.equal(steps[2].caption, 'Proses dihentikan');
});

test('pending request retains its active approval stage', () => {
  const steps = buildLeaveProgressSteps({ statusBerkas: 'PROSES', approvalSteps });
  assert.deepEqual(steps.map(step => step.state), ['done', 'current', 'upcoming']);
});
