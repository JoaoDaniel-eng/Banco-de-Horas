import { calculateAttendance } from './calculation.js';

function asJson(value, fallback) {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function summarizeCurrentAttendance(rows = [], rules = {}, onCalculationError = () => {}) {
  return rows.reduce((summary, row) => {
    if (row.status !== 'complete') return summary;
    try {
      const shift = asJson(row.shift_snapshot, null);
      const breaks = asJson(row.breaks, []);
      if (!shift || !Array.isArray(breaks)) return summary;
      const result = calculateAttendance({ entryTime: row.entry_time, exitTime: row.exit_time, shift, breaks, rules });
      if (!result.complete) return summary;
      for (const item of result.components) {
        if (item.type === 'overtime') summary.overtimeMinutes += item.minutes;
        if (item.type === 'late') summary.lateMinutes += Math.abs(item.minutes);
      }
    } catch (error) {
      onCalculationError(error);
    }
    return summary;
  }, { overtimeMinutes: 0, lateMinutes: 0 });
}
