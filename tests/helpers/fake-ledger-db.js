import { calculateAttendance } from '../../server/services/calculation.js';
import { currentBalance } from '../../server/services/bank-ledger.js';
import { isUnchangedAttendance, normalizeBreaks, recordAttendanceLedger } from '../../server/services/attendance-ledger.js';

// Banco em memória que responde às consultas SQL do livro-razão (bank-ledger.js) respeitando os CHECKs da tabela.
export function makeFakeLedgerDb() {
  const rows = [];
  const keys = new Set();
  let clock = 0;
  let id = 0;
  const client = {
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT COALESCE(SUM(amount_minutes),0)::int AS balance')) {
        return { rows: [{ balance: rows.filter((r) => r.analyst_id === p[0]).reduce((sum, r) => sum + r.amount_minutes, 0) }] };
      }
      if (s.startsWith('SELECT COALESCE(SUM(amount_minutes),0)::int AS total FROM bank_transactions WHERE analyst_id=$1 AND source_attendance_id=$2')) {
        return { rows: [{ total: rows.filter((r) => r.analyst_id === p[0] && r.source_attendance_id === p[1]).reduce((sum, r) => sum + r.amount_minutes, 0) }] };
      }
      if (s.startsWith('INSERT INTO bank_transactions')) {
        const [analyst_id, movement_type, occurred_on, amount_minutes, balance_before, balance_after, reason, source_attendance_id, idempotency_key] = p;
        if (amount_minutes === 0) throw new Error('CHECK amount_minutes<>0');
        if (balance_after !== balance_before + amount_minutes) throw new Error('CHECK balance_after');
        if (idempotency_key) { if (keys.has(idempotency_key)) throw new Error('UNIQUE idempotency_key'); keys.add(idempotency_key); }
        const row = { id: ++id, analyst_id, movement_type, occurred_on, amount_minutes, balance_before, balance_after, reason, source_attendance_id, created_at: ++clock };
        rows.push(row);
        return { rows: [row] };
      }
      throw new Error(`SQL não simulado: ${s.slice(0, 80)}`);
    },
  };
  return { rows, client, balance: (analystId) => currentBalance(client, analystId) };
}

// Mesma composição da rota PUT /attendance: calcula, ignora salvamento idêntico, grava o ponto e lança a diferença.
export function makeAttendanceSaver(db) {
  const attendance = new Map();
  return async function save({ analystId, date, shift, entryTime, exitTime, breaks, rules = {}, idempotencyPrefix }) {
    const calculated = calculateAttendance({ entryTime, exitTime, shift, breaks, rules });
    const key = `${analystId}:${date}`;
    const existing = attendance.get(key);
    const normalized = normalizeBreaks(breaks);
    if (isUnchangedAttendance(existing, { snapshot: shift, entryTime, exitTime, breaks: normalized, calculated })) {
      return { unchanged: true, calculated, balance: await db.balance(analystId) };
    }
    const row = {
      id: existing?.id || `att-${attendance.size + 1}`, shift_snapshot: shift, entry_time: entryTime, exit_time: exitTime, breaks: normalized,
      status: calculated.complete ? 'complete' : 'pending', minutes_worked: calculated.minutesWorked, daily_balance_minutes: calculated.dailyBalanceMinutes,
      revision: (existing?.revision || 0) + 1,
    };
    attendance.set(key, row);
    const changes = await recordAttendanceLedger(db.client, { analystId, attendanceId: row.id, date, calculated, idempotencyPrefix });
    return { unchanged: false, calculated, changes, balance: await db.balance(analystId), revision: row.revision };
  };
}

export const shifts = {
  e1: { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  e2: { id: 2, startTime: '10:00', endTime: '19:30', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  e3: { id: 3, startTime: '12:00', endTime: '20:00', breaks: [] },
};
export const lunch = (startTime, endTime) => [{ key: 'lunch', startTime, endTime, skipped: false }];
