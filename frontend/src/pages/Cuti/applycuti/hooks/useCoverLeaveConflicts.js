import { hasActiveLeaveOverlap } from '../../../../utils/leaveCancellation.js';
// pages/Cuti/applycuti/hooks/useCoverLeaveConflicts.js
// [BARU] Cek apakah karyawan yang dipilih sebagai "Dicover Oleh" juga punya
// cuti (PENDING/APPROVED) yang beririsan dengan tanggal pengajuan. Hasilnya
// HANYA untuk peringatan -- tidak pernah memblokir pengajuan. Memakai endpoint
// kalender yang sudah ada (GET /api/cuti/calendar?year=), tanpa perubahan backend.
import { useEffect, useState } from 'react';
import { getCalendarLeaves } from '../../../../services/CutiService';

const toDay = (value) => String(value || '').split('T')[0];

const useCoverLeaveConflicts = ({ enabled, coverEmployeeId, startDate, endDate }) => {
  const [result, setResult] = useState({ key: '', conflicts: [] });
  const requestKey = `${enabled}:${coverEmployeeId}:${startDate}:${endDate}`;

  useEffect(() => {
    const start = toDay(startDate);
    const end = toDay(endDate || startDate);
    if (!enabled || !coverEmployeeId || !start || !end) {
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const firstYear = Number(start.slice(0, 4));
        const lastYear = Number(end.slice(0, 4));
        const years = [];
        for (let year = firstYear; year <= lastYear; year += 1) years.push(year);
        const responses = await Promise.all(years.map((year) => getCalendarLeaves(year)));
        const found = responses
          .flatMap((records) => records || [])
          .filter((record) => String(record?.employee?.employeeId ?? '') === String(coverEmployeeId))
          .filter((record) => hasActiveLeaveOverlap(record, start, end))
          .map((record) => ({
            id: record.leaveRequestId,
            leaveType: record.leaveType?.name || 'Cuti',
            status: record.status?.statusName || '',
            startDate: toDay(record.startDate),
            endDate: toDay(record.endDate),
          }));
        if (!cancelled) setResult({ key: requestKey, conflicts: found });
      } catch {
        // Peringatan bersifat opsional: gagal memuat = tidak menampilkan apa pun.
        if (!cancelled) setResult({ key: requestKey, conflicts: [] });
      }
    })();

    return () => { cancelled = true; };
  }, [enabled, coverEmployeeId, startDate, endDate, requestKey]);

  return enabled && result.key === requestKey ? result.conflicts : [];
};

export default useCoverLeaveConflicts;
