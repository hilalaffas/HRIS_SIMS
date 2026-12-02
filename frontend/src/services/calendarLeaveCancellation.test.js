import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api } from './api.js';
import { getTeamLeaveByYear } from './CutiService.js';

test('calendar cells and employee list exclude cancelled dates and keep active ranges', async () => {
  const original = api.get;
  api.get = async () => [
    { leaveRequestId: 1, employee: { fullName: 'Member A' }, status: { statusName: 'APPROVED' }, startDate: '2026-12-07', endDate: '2026-12-11', totalDays: 4, cancellations: [{ date: '2026-12-09', days: 1 }] },
    { leaveRequestId: 2, employee: { fullName: 'Member B' }, status: { statusName: 'CANCELLED' }, startDate: '2026-12-09', endDate: '2026-12-09', totalDays: 0 },
    { leaveRequestId: 3, employee: { fullName: 'Member C' }, status: { statusName: 'APPROVED' }, startDate: '2026-12-09', endDate: '2026-12-09', totalDays: 0, cancellations: [{ date: '2026-12-09', days: 1 }] },
  ];
  try {
    const { byDate, list } = await getTeamLeaveByYear(2026);
    assert.equal(byDate['2026-12-09'], undefined);
    assert.equal(byDate['2026-12-08'][0].nama, 'Member A');
    assert.equal(byDate['2026-12-10'][0].nama, 'Member A');
    assert.deepEqual(list.map(item => [item.startDate, item.endDate]), [
      ['2026-12-07', '2026-12-07'], ['2026-12-08', '2026-12-08'],
      ['2026-12-10', '2026-12-10'], ['2026-12-11', '2026-12-11'],
    ]);
    assert.equal(new Set(list.map(item => item.id)).size, 4);
    assert.equal(byDate['2026-12-08'][0].startDate, byDate['2026-12-08'][0].endDate);
  } finally { api.get = original; }
});

test('cancelled month no longer includes employee in monthly list while next month remains active', async () => {
  const original = api.get;
  api.get = async () => [{ leaveRequestId: 4, employee: { fullName: 'Member D' }, status: 'APPROVED', startDate: '2026-12-31', endDate: '2027-01-02', totalDays: 2, cancellations: [{ date: '2026-12-31', days: 1 }] }];
  try {
    const { byDate, list } = await getTeamLeaveByYear(2026);
    assert.equal(byDate['2026-12-31'], undefined);
    assert.equal(list.filter(item => item.startDate <= '2026-12-31' && item.endDate >= '2026-12-01').length, 0);
    assert.equal(list[0].startDate, '2027-01-01');
  } finally { api.get = original; }
});

test('leave without cancellation retains its original range row', async () => {
  const original = api.get;
  api.get = async () => [{ leaveRequestId: 5, employee: { fullName: 'Member E' }, status: 'APPROVED', startDate: '2026-12-01', endDate: '2026-12-04', totalDays: 4, cancellations: [] }];
  try {
    const { list } = await getTeamLeaveByYear(2026);
    assert.equal(list.length, 1);
    assert.equal(list[0].startDate, '2026-12-01');
    assert.equal(list[0].endDate, '2026-12-04');
  } finally { api.get = original; }
});


test('trimming cancelled dates at the edges retains one consecutive range', async () => {
  const original = api.get;
  try {
    for (const [cancelled, expected] of [
      [['2026-12-10', '2026-12-11'], ['2026-12-07', '2026-12-09']],
      [['2026-12-07', '2026-12-08'], ['2026-12-09', '2026-12-11']],
      [['2026-12-07', '2026-12-11'], ['2026-12-08', '2026-12-10']],
      [['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11'], ['2026-12-09', '2026-12-09']],
    ]) {
      api.get = async () => [{ leaveRequestId: 6, employee: { fullName: 'Member F' }, status: 'APPROVED',
        startDate: '2026-12-07', endDate: '2026-12-11', totalDays: 5 - cancelled.length,
        cancellations: cancelled.map(date => ({ date, days: 1 })) }];
      const { list, byDate } = await getTeamLeaveByYear(2026);
      assert.deepEqual(list.map(item => [item.startDate, item.endDate]), [expected]);
      for (const date of cancelled) assert.equal(byDate[date], undefined);
      assert.equal(Object.keys(byDate).length, 5 - cancelled.length);
    }
  } finally { api.get = original; }
});
