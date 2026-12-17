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

// Divide um desconto do banco entre as extras ainda não quitadas do analista,
// das mais antigas para as mais novas: a extra mais antiga é a primeira a ser paga.
// `rows` já vem ordenadas por data; cada uma tem { id, overtimeMinutes, settledOvertimeMinutes }.
// Retorna as novas quitações por ponto e quanto do desconto foi absorvido pelas extras.
export function allocateOvertimeConsumption(rows, minutes) {
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return { allocations: [], consumedMinutes: 0 };
  let remaining = minutes;
  const allocations = [];
  for (const row of rows) {
    if (remaining <= 0) break;
    const unsettled = Math.max(0, Number(row.overtimeMinutes || 0) - Number(row.settledOvertimeMinutes || 0));
    if (unsettled <= 0) continue;
    const take = Math.min(unsettled, remaining);
    allocations.push({ id: row.id, settledOvertimeMinutes: Number(row.settledOvertimeMinutes || 0) + take });
    remaining -= take;
  }
  return { allocations, consumedMinutes: minutes - remaining };
}

// Desconto no banco também sai das horas extras do mês: "Retirar minutos",
// "Descontar dia(s)" e "Tirar 1 dia de folga" abatem o mesmo valor das extras
// ainda não quitadas daquele analista (as mais antigas primeiro). Se o desconto
// for maior que as extras restantes, o card zera e o resto só reduz o saldo,
// que já era o comportamento do banco. Adicionar minutos não mexe nas extras.
export async function consumeUnsettledOvertime(client, analystId, minutes, rules = {}) {
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return { consumedMinutes: 0, allocations: [] };
  const { rows } = await client.query(
    `SELECT at.id,at.shift_snapshot,at.entry_time,at.exit_time,at.breaks,at.settled_overtime_minutes
     FROM attendance at LEFT JOIN work_schedules s ON s.analyst_id=at.analyst_id AND s.work_date=at.work_date
     WHERE at.analyst_id=$1 AND at.status='complete' AND COALESCE(s.is_day_off,false)=false
     ORDER BY at.work_date ASC, at.updated_at ASC`,
    [analystId],
  );
  const prepared = rows.map((row) => ({
    id: row.id,
    overtimeMinutes: settledForAttendanceRow(row, rules).overtimeMinutes,
    settledOvertimeMinutes: Number(row.settled_overtime_minutes || 0),
  }));
  const { allocations, consumedMinutes } = allocateOvertimeConsumption(prepared, minutes);
  for (const item of allocations) {
    await client.query('UPDATE attendance SET settled_overtime_minutes=$2 WHERE id=$1', [item.id, item.settledOvertimeMinutes]);
  }
  return { consumedMinutes, allocations };
}

export function currentMonthSaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}
