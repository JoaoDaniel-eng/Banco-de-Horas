import { calculateAttendance } from './calculation.js';

// Horas extras e atrasos do mês calculados do estado ATUAL de cada ponto completo.
export function summarizeMonthAttendance(rows, rules = {}) {
  let overtimeMinutes = 0;
  let lateMinutes = 0;
  let skipped = 0;
  for (const row of rows) {
    try {
      const result = calculateAttendance({
        entryTime: row.entry_time ? String(row.entry_time).slice(0, 5) : null,
        exitTime: row.exit_time ? String(row.exit_time).slice(0, 5) : null,
        shift: row.shift_snapshot,
        breaks: row.breaks || [],
        rules,
      });
      if (!result.complete) continue;
      for (const item of result.components) {
        if (item.type === 'overtime') overtimeMinutes += item.minutes;
        if (item.type === 'late') lateMinutes += Math.abs(item.minutes);
      }
    } catch { skipped += 1; }
  }
  return { overtimeMinutes, lateMinutes, skipped };
}

export function currentMonthSaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}
