const keyFor = (analystId, date) => `${analystId}:${String(date).slice(0, 10)}`;
const parseJson = (value, fallback) => {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};

export class FakeLedgerDb {
  constructor({ templates = [], schedules = [], rules = {} } = {}) {
    this.templates = new Map(templates.map((template) => [Number(template.id), template]));
    this.schedules = new Map(schedules.map((schedule) => [keyFor(schedule.analyst_id, schedule.work_date), schedule]));
    this.attendance = new Map();
    this.transactions = [];
    this.rules = rules;
    this.nextAttendanceId = 1;
    this.nextTransactionId = 1;
    this.clock = 0;
    this.client = { query: (sql, values) => this.query(sql, values), release: () => {} };
  }

  async connect() { return this.client; }

  async query(sql, values = []) {
    const statement = String(sql).replace(/\s+/g, ' ').trim();
    const normalized = statement.toLowerCase();
    if (/^(begin|commit|rollback)$/.test(normalized)) return { rows: [], rowCount: 0 };
    if (normalized.startsWith('select pg_advisory_xact_lock(')) return { rows: [{}], rowCount: 1 };

    if (normalized.startsWith('select 1 from bank_transactions where idempotency_key like')) {
      const prefix = String(values[0] || '').replace(/%$/, '');
      const duplicate = this.transactions.some((row) => row.idempotency_key?.startsWith(prefix));
      return { rows: duplicate ? [{ '?column?': 1 }] : [], rowCount: duplicate ? 1 : 0 };
    }

    if (normalized.startsWith('select * from attendance where analyst_id=$1')) {
      const row = this.attendance.get(keyFor(values[0], values[1]));
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }

    if (normalized.startsWith('select shift_template_id,shift_snapshot,is_day_off from work_schedules')) {
      const row = this.schedules.get(keyFor(values[0], values[1]));
      return { rows: row ? [{ shift_template_id: row.shift_template_id, shift_snapshot: row.shift_snapshot, is_day_off: row.is_day_off }] : [], rowCount: row ? 1 : 0 };
    }

    if (normalized.startsWith('select id,slug,name,start_time,end_time,breaks from shift_templates')) {
      const template = this.templates.get(Number(values[0]));
      return { rows: template?.active !== false ? [template] : [], rowCount: template?.active !== false && template ? 1 : 0 };
    }

    if (normalized.includes("from app_settings where key='calculation_rules'")) {
      return { rows: [{ value: this.rules }], rowCount: 1 };
    }

    if (normalized.startsWith('insert into work_schedules(')) {
      const [analystId, date, shiftTemplateId, snapshotValue, isDayOff] = values;
      const row = {
        analyst_id: analystId,
        work_date: String(date).slice(0, 10),
        shift_template_id: shiftTemplateId,
        shift_snapshot: parseJson(snapshotValue, null),
        is_day_off: isDayOff,
      };
      this.schedules.set(keyFor(analystId, date), row);
      return { rows: [row], rowCount: 1 };
    }

    if (normalized.startsWith('insert into attendance(')) {
      const [analystId, date, snapshotValue, entryTime, exitTime, breaksValue, status, minutesWorked, dailyBalanceMinutes] = values;
      const key = keyFor(analystId, date);
      const previous = this.attendance.get(key);
      const row = {
        id: previous?.id || `attendance-${this.nextAttendanceId++}`,
        analyst_id: analystId,
        work_date: String(date).slice(0, 10),
        shift_snapshot: parseJson(snapshotValue, null),
        entry_time: entryTime,
        exit_time: exitTime,
        breaks: parseJson(breaksValue, []),
        status,
        minutes_worked: minutesWorked,
        daily_balance_minutes: dailyBalanceMinutes,
        revision: previous ? previous.revision + 1 : 1,
        updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, this.clock++)).toISOString(),
      };
      this.attendance.set(key, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    if (normalized.includes('sum(amount_minutes)') && normalized.includes('source_attendance_id=$2')) {
      const total = this.transactions
        .filter((row) => row.analyst_id === values[0] && row.source_attendance_id === values[1])
        .reduce((sum, row) => sum + row.amount_minutes, 0);
      return { rows: [{ total }], rowCount: 1 };
    }

    if (normalized.includes('sum(amount_minutes)') && normalized.includes('where analyst_id=$1')) {
      const balance = this.transactions
        .filter((row) => row.analyst_id === values[0])
        .reduce((sum, row) => sum + row.amount_minutes, 0);
      return { rows: [{ balance }], rowCount: 1 };
    }

    if (normalized.startsWith('insert into bank_transactions(')) {
      const [analystId, movementType, date, amount, before, after, reason, attendanceId, idempotencyKey, reversalOf] = values;
      if (!Number.isInteger(amount) || amount === 0) throw new Error('CHECK constraint amount_minutes <> 0 failed');
      if (after !== before + amount) throw new Error('CHECK constraint balance_after = balance_before + amount_minutes failed');
      const row = {
        id: this.nextTransactionId++,
        analyst_id: analystId,
        movement_type: movementType,
        occurred_on: String(date).slice(0, 10),
        amount_minutes: amount,
        balance_before: before,
        balance_after: after,
        reason,
        source_attendance_id: attendanceId,
        idempotency_key: idempotencyKey,
        reversal_of: reversalOf,
        created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, this.clock++)).toISOString(),
      };
      this.transactions.push(row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    throw new Error(`FakeLedgerDb received unsupported SQL: ${statement}`);
  }
}
