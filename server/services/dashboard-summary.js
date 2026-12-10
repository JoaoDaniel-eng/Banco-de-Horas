import { calculateAttendance } from './calculation.js';

// Extras e atrasos de UM ponto completo, a partir do estado atual dele.
export function overtimeAndLateMinutes(result) {
  let overtimeMinutes = 0;
  let lateMinutes = 0;
  for (const item of result.components || []) {
    if (item.type === 'overtime') overtimeMinutes += item.minutes;
    if (item.type === 'late') lateMinutes += Math.abs(item.minutes);
  }
  return { overtimeMinutes, lateMinutes };
}

// Horas extras e atrasos do mês calculados do estado ATUAL de cada ponto completo,
// descontando o que já foi zerado no banco de cada analista.
//
// Quando o saldo de um analista é zerado, as extras/atrasos daquele ponto são
// gravadas como "quitadas" (settled_*) naquele ponto. O dashboard só conta o
// que sobrou depois da zeragem: um ponto de +30 min zerado conta 0; se ele for
// corrigido para +35, conta só os +5 novos, igual ao que entra no banco.
// Sem isso, zerar o saldo deixava o saldo em 0 mas o card do mês continuava
// somando as extras antigas, como se nunca tivessem sido pagas.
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
      const current = overtimeAndLateMinutes(result);
      const settledOvertime = Number(row.settled_overtime_minutes || 0);
      const settledLate = Number(row.settled_late_minutes || 0);
      // Nunca negativar o mês por ponto: o que já foi quitado não volta.
      overtimeMinutes += Math.max(0, current.overtimeMinutes - settledOvertime);
      lateMinutes += Math.max(0, current.lateMinutes - settledLate);
    } catch { skipped += 1; }
  }
  return { overtimeMinutes, lateMinutes, skipped };
}

// Extras/atrasos atuais de um ponto, para gravar como quitados na zeragem.
// Ponto incompleto ou inválido não quita nada (retorna 0/0 e não falha).
export function settledForAttendanceRow(row, rules = {}) {
  try {
    const result = calculateAttendance({
      entryTime: row.entry_time ? String(row.entry_time).slice(0, 5) : null,
      exitTime: row.exit_time ? String(row.exit_time).slice(0, 5) : null,
      shift: row.shift_snapshot,
      breaks: row.breaks || [],
      rules,
    });
    if (!result.complete) return { overtimeMinutes: 0, lateMinutes: 0 };
    return overtimeAndLateMinutes(result);
  } catch {
    return { overtimeMinutes: 0, lateMinutes: 0 };
  }
}

export function currentMonthSaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}
