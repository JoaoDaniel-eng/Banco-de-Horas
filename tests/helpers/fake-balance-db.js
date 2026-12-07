import { calculateAttendance } from '../../server/services/calculation.js';
import { currentBalance } from '../../server/services/bank-balance.js';
import { isUnchangedAttendance, normalizeBreaks, recordAttendanceBalance } from '../../server/services/attendance-balance.js';

// Banco em memória que simula somente o saldo corrente; nenhuma linha de auditoria é criada.
export function makeFakeBalanceDb() {
  const balances = new Map();
  const client = {
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT balance_minutes FROM analysts WHERE id=$1')) {
        return { rows: [{ balance_minutes: balances.get(p[0]) ?? 0 }] };
      }
      if (s.startsWith('UPDATE analysts SET balance_minutes=balance_minutes+$2 WHERE id=$1 RETURNING balance_minutes')) {
        const balance_minutes = (balances.get(p[0]) ?? 0) + p[1];
        balances.set(p[0], balance_minutes);
        return { rows: [{ balance_minutes }] };
      }
      throw new Error(`SQL não simulado: ${s.slice(0, 80)}`);
    },
  };
  return { client, balances, balance: (analystId) => currentBalance(client, analystId) };
}

// Mesma regra da rota PUT /attendance: aplica a diferença da contribuição persistida.
export function makeAttendanceSaver(db) {
  const attendance = new Map();
  return async function save({ analystId, date, shift, entryTime, exitTime, breaks, rules = {}, legacyContributionMinutes }) {
    const calculated = calculateAttendance({ entryTime, exitTime, shift, breaks, rules });
    const key = `${analystId}:${date}`;
    const normalized = normalizeBreaks(breaks);
    let existing = attendance.get(key);
    if (!existing && legacyContributionMinutes !== undefined) {
      existing = { id: `att-${attendance.size + 1}`, shift_snapshot: shift, entry_time: entryTime, exit_time: exitTime, breaks: normalized, status: 'pending', minutes_worked: 0, daily_balance_minutes: 0, balance_contribution_minutes: legacyContributionMinutes, revision: 1 };
      attendance.set(key, existing);
      db.balances.set(analystId, legacyContributionMinutes);
    }
    const nextContributionMinutes = calculated.complete ? calculated.dailyBalanceMinutes : 0;
    if (isUnchangedAttendance(existing, { snapshot: shift, entryTime, exitTime, breaks: normalized, calculated })
      && Number(existing?.balance_contribution_minutes || 0) === nextContributionMinutes) {
      return { unchanged: true, calculated, balance: await db.balance(analystId) };
    }
    const previousContributionMinutes = Number(existing?.balance_contribution_minutes || 0);
    const row = {
      id: existing?.id || `att-${attendance.size + 1}`, shift_snapshot: shift, entry_time: entryTime, exit_time: exitTime, breaks: normalized,
      status: calculated.complete ? 'complete' : 'pending', minutes_worked: calculated.minutesWorked, daily_balance_minutes: calculated.dailyBalanceMinutes,
      balance_contribution_minutes: nextContributionMinutes,
      revision: (existing?.revision || 0) + 1,
    };
    attendance.set(key, row);
    const change = await recordAttendanceBalance(db.client, { analystId, previousContributionMinutes, calculated });
    return { unchanged: false, calculated, deltaMinutes: change.deltaMinutes, balance: change.balanceMinutes, revision: row.revision };
  };
}

export const shifts = {
  e1: { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  e2: { id: 2, startTime: '10:00', endTime: '19:30', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  e3: { id: 3, startTime: '12:00', endTime: '20:00', breaks: [] },
};
export const lunch = (startTime, endTime) => [{ key: 'lunch', startTime, endTime, skipped: false }];
