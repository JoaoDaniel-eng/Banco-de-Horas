import { applyBalanceChange, currentBalance } from './bank-balance.js';

export function attendanceBalanceDelta(previousContributionMinutes, calculated) {
  if (!Number.isInteger(previousContributionMinutes)) throw new Error('A contribuição anterior deve ser um número inteiro de minutos.');
  if (!calculated || typeof calculated.complete !== 'boolean') throw new Error('O resultado do cálculo é inválido.');
  const nextContributionMinutes = calculated.complete ? calculated.dailyBalanceMinutes : 0;
  if (!Number.isInteger(nextContributionMinutes)) throw new Error('O saldo diário calculado é inválido.');
  return nextContributionMinutes - previousContributionMinutes;
}

// Saldo diário salvo no próprio ponto é a contribuição anterior; aplicar somente a diferença evita reaplicar dias já corrigidos.
export async function recordAttendanceBalance(client, { analystId, previousContributionMinutes, calculated }) {
  const deltaMinutes = attendanceBalanceDelta(previousContributionMinutes, calculated);
  if (deltaMinutes !== 0) await applyBalanceChange(client, analystId, deltaMinutes);
  return { deltaMinutes, balanceMinutes: await currentBalance(client, analystId) };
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
