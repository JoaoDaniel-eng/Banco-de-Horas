import { appendMovement, attendanceContribution } from './bank-ledger.js';

export function attendanceLedgerChanges(previousContributionMinutes, calculated, date) {
  if (!Number.isInteger(previousContributionMinutes)) throw new Error('A contribuição anterior deve ser um número inteiro de minutos.');
  if (!calculated || !Array.isArray(calculated.components)) throw new Error('O resultado do cálculo é inválido.');

  const changes = [];
  if (previousContributionMinutes !== 0) {
    changes.push({
      type: 'reversal',
      minutes: -previousContributionMinutes,
      reason: `Compensação da marcação anterior (${date})`,
    });
  }
  if (calculated.complete) {
    for (const item of calculated.components) {
      if (item.minutes) changes.push({
        type: item.type,
        minutes: item.minutes,
        reason: `${item.label} — registro ${date}`,
      });
    }
  }
  return changes;
}

// Lança no livro-razão a diferença entre o que o ponto já contribuía e o novo cálculo.
export async function recordAttendanceLedger(client, { analystId, attendanceId, date, calculated, idempotencyPrefix }) {
  const previous = await attendanceContribution(client, analystId, attendanceId);
  const changes = attendanceLedgerChanges(previous, calculated, date);
  let index = 0;
  for (const movement of changes) {
    await appendMovement(client, {
      analystId, date, type: movement.type, minutes: movement.minutes, reason: movement.reason, attendanceId,
      idempotencyKey: idempotencyPrefix ? `${idempotencyPrefix}:${index++}` : undefined,
    });
  }
  return changes;
}

const timeOrNull = (value) => (value ? String(value).slice(0, 5) : null);

// Forma canônica dos intervalos: "sem almoço" descarta horários; ordem estável por chave.
export function normalizeBreaks(breaks = []) {
  return [...breaks]
    .map((item) => (item.skipped
      ? { key: item.key, skipped: true }
      : { key: item.key, ...(item.startTime ? { startTime: timeOrNull(item.startTime) } : {}), ...(item.endTime ? { endTime: timeOrNull(item.endTime) } : {}), skipped: false }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

const snapshotKey = (snapshot) => JSON.stringify(snapshot ? { id: snapshot.id ?? null, startTime: snapshot.startTime, endTime: snapshot.endTime, breaks: (snapshot.breaks || []).map((item) => [item.key, item.label, item.plannedMinutes]) } : null);

// Verdadeiro quando salvar de novo não muda nada (mesmas marcações, mesma escala, mesmo resultado calculado).
export function isUnchangedAttendance(existing, { snapshot, entryTime, exitTime, breaks, calculated }) {
  if (!existing) return false;
  return timeOrNull(existing.entry_time) === timeOrNull(entryTime)
    && timeOrNull(existing.exit_time) === timeOrNull(exitTime)
    && snapshotKey(existing.shift_snapshot) === snapshotKey(snapshot)
    && JSON.stringify(normalizeBreaks(existing.breaks || [])) === JSON.stringify(normalizeBreaks(breaks))
    && existing.status === (calculated.complete ? 'complete' : 'pending')
    && (existing.minutes_worked ?? null) === (calculated.minutesWorked ?? null)
    && (existing.daily_balance_minutes ?? null) === (calculated.dailyBalanceMinutes ?? null);
}
