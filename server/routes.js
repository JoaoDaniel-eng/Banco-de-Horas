import { Router } from 'express';
import { z } from 'zod';
import { pool } from './db/pool.js';
import { calculateAttendance, formatDaysAndHours } from './services/calculation.js';
import { appendMovement, attendanceContribution, balanceResetMovement, currentBalance, lockAnalyst } from './services/bank-ledger.js';
import { attendanceLedgerChanges } from './services/attendance-ledger.js';
import { resolveAttendanceShift } from './services/attendance-shift.js';
import { summarizeCurrentAttendance } from './services/dashboard-summary.js';

export const api = Router();
const uuid = z.string().uuid();
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeText = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const requireAuth = (req, res, next) => req.session?.admin ? next() : res.status(401).json({ error: 'unauthorized', message: 'Entre com a conta do gerente para continuar.' });
api.use(requireAuth);

const analystId = z.object({ id: uuid });
const checkDate = (value) => { if (!dateText.safeParse(value).success) return false; const [year, month, day] = value.split('-').map(Number); if (year < 1900 || year > 9999) return false; const date = new Date(Date.UTC(year, month - 1, day)); return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day; };
const currentSaoPauloMonth = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(now);
const asJson = (value, fallback) => {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};
const canonicalize = (value) => Array.isArray(value) ? value.map(canonicalize) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])])) : value;
const normalizedTime = (value) => value ? String(value).slice(0, 5) : null;
const normalizedBreaks = (value) => asJson(value, []).map((item) => item.skipped
  ? { key: item.key, skipped: true }
  : { key: item.key, startTime: normalizedTime(item.startTime), endTime: normalizedTime(item.endTime), skipped: false })
  .sort((left, right) => String(left.key).localeCompare(String(right.key)));
const sameAttendanceInputs = (existing, snapshot, entryTime, exitTime, breaks) => Boolean(existing)
  && JSON.stringify(canonicalize(asJson(existing.shift_snapshot, null))) === JSON.stringify(canonicalize(snapshot))
  && normalizedTime(existing.entry_time) === normalizedTime(entryTime)
  && normalizedTime(existing.exit_time) === normalizedTime(exitTime)
  && JSON.stringify(normalizedBreaks(existing.breaks)) === JSON.stringify(normalizedBreaks(breaks));
const initials = (name) => name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
const templateShape = (row) => ({ id: row.id, slug: row.slug, name: row.name, startTime: row.start_time, endTime: row.end_time, breaks: row.breaks, active: row.active });

api.get('/me', (_req, res) => res.json({ username: process.env.ADMIN_USERNAME }));

api.get('/analysts', async (_req, res) => {
  const { rows } = await pool.query(`SELECT a.id,a.name,a.created_at,COALESCE(SUM(t.amount_minutes),0)::int AS balance_minutes
    FROM analysts a LEFT JOIN bank_transactions t ON t.analyst_id=a.id WHERE a.archived_at IS NULL GROUP BY a.id ORDER BY a.created_at`);
  res.json(rows.map((row) => ({ ...row, balanceMinutes: row.balance_minutes, initials: initials(row.name) })));
});

api.post('/analysts', async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'validation_error', message: 'Informe um nome com até 120 caracteres.' });
  const { rows } = await pool.query('INSERT INTO analysts(name) VALUES($1) RETURNING id,name,created_at', [parsed.data.name]);
  res.status(201).json(rows[0]);
});

api.patch('/analysts/:id', async (req, res) => {
  const path = analystId.safeParse(req.params);
  const body = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
  if (!path.success || !body.success) return res.status(400).json({ error: 'validation_error', message: 'Analista ou nome inválido.' });
  const { rows } = await pool.query('UPDATE analysts SET name=$2 WHERE id=$1 AND archived_at IS NULL RETURNING id,name,created_at', [path.data.id, body.data.name]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  res.json(rows[0]);
});

api.delete('/analysts/:id', async (req, res) => {
  const path = analystId.safeParse(req.params);
  if (!path.success) return res.status(400).json({ error: 'validation_error', message: 'Identificador inválido.' });
  const { rows } = await pool.query('UPDATE analysts SET archived_at=now() WHERE id=$1 AND archived_at IS NULL RETURNING id', [path.data.id]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  res.status(204).end();
});

api.get('/analysts/:id/profile', async (req, res) => {
  const path = analystId.safeParse(req.params);
  if (!path.success) return res.status(400).json({ error: 'validation_error', message: 'Identificador inválido.' });
  const { rows } = await pool.query(`SELECT a.id,a.name,a.created_at,a.archived_at,COALESCE(SUM(t.amount_minutes),0)::int AS balance_minutes,
    COALESCE(SUM(t.amount_minutes) FILTER (WHERE t.amount_minutes>0),0)::int AS positive_minutes,
    COALESCE(SUM(t.amount_minutes) FILTER (WHERE t.amount_minutes<0),0)::int AS negative_minutes
    FROM analysts a LEFT JOIN bank_transactions t ON t.analyst_id=a.id WHERE a.id=$1 GROUP BY a.id`, [path.data.id]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  const [ledger, attendance] = await Promise.all([
    pool.query('SELECT id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,created_at FROM bank_transactions WHERE analyst_id=$1 ORDER BY created_at DESC LIMIT 100', [path.data.id]),
    pool.query('SELECT work_date,status,entry_time,exit_time,minutes_worked,daily_balance_minutes,updated_at FROM attendance WHERE analyst_id=$1 ORDER BY work_date DESC LIMIT 100', [path.data.id]),
  ]);
  res.json({ ...rows[0], balanceMinutes: rows[0].balance_minutes, positiveMinutes: rows[0].positive_minutes, negativeMinutes: rows[0].negative_minutes, ledger: ledger.rows, attendance: attendance.rows });
});

api.get('/shifts', async (_req, res) => {
  const { rows } = await pool.query('SELECT id,slug,name,start_time,end_time,breaks,active FROM shift_templates ORDER BY id');
  res.json(rows.map(templateShape));
});

api.patch('/shifts/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  const body = z.object({ name: z.string().trim().min(1).max(80), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), breaks: z.array(z.object({ key: z.string().min(1).max(24), label: z.string().min(1).max(60), plannedMinutes: z.number().int().min(0).max(240) })).max(4) }).safeParse(req.body);
  if (!id.success || !body.success || body.data.endTime <= body.data.startTime || new Set(body.data.breaks.map((item) => item.key)).size !== body.data.breaks.length) return res.status(400).json({ error: 'validation_error', message: 'Revise horários e intervalos da escala.' });
  const { rows } = await pool.query('UPDATE shift_templates SET name=$2,start_time=$3,end_time=$4,breaks=$5::jsonb,updated_at=now() WHERE id=$1 RETURNING id,slug,name,start_time,end_time,breaks,active', [id.data, body.data.name, body.data.startTime, body.data.endTime, JSON.stringify(body.data.breaks)]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Escala não encontrada.' });
  res.json(templateShape(rows[0]));
});

api.get('/schedule', async (req, res) => {
  const month = z.string().regex(/^\d{4}-\d{2}$/).safeParse(req.query.month);
  if (!month.success) return res.status(400).json({ error: 'validation_error', message: 'Informe mês no formato AAAA-MM.' });
  const from = `${month.data}-01`;
  const { rows } = await pool.query(`SELECT s.analyst_id,s.work_date,s.shift_template_id,s.shift_snapshot,s.is_day_off
    FROM work_schedules s JOIN analysts a ON a.id=s.analyst_id WHERE a.archived_at IS NULL AND s.work_date >= $1::date AND s.work_date < ($1::date + interval '1 month') ORDER BY s.work_date,a.created_at`, [from]);
  const analysts = await pool.query('SELECT id,name FROM analysts WHERE archived_at IS NULL ORDER BY created_at');
  res.json({ analysts: analysts.rows, assignments: rows });
});

api.put('/schedule', async (req, res) => {
  const body = z.object({ analystId: uuid, date: dateText, shiftTemplateId: z.number().int().positive().nullable(), isDayOff: z.boolean() }).safeParse(req.body);
  if (!body.success || !checkDate(body.data.date) || (body.data.isDayOff && body.data.shiftTemplateId !== null) || (!body.data.isDayOff && body.data.shiftTemplateId === null)) return res.status(400).json({ error: 'validation_error', message: 'Selecione uma escala ou marque folga para uma única pessoa e data.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let snapshot = null;
    if (!body.data.isDayOff) {
      const selected = await client.query('SELECT id,slug,name,start_time,end_time,breaks FROM shift_templates WHERE id=$1 AND active=true', [body.data.shiftTemplateId]);
      if (!selected.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Escala não encontrada.' }); }
      const row = selected.rows[0];
      snapshot = { id: row.id, slug: row.slug, name: row.name, startTime: row.start_time, endTime: row.end_time, breaks: row.breaks };
    }
    const saved = await client.query(`INSERT INTO work_schedules(analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off)
      VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT(analyst_id,work_date) DO UPDATE SET shift_template_id=EXCLUDED.shift_template_id,shift_snapshot=EXCLUDED.shift_snapshot,is_day_off=EXCLUDED.is_day_off
      RETURNING analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off`, [body.data.analystId, body.data.date, body.data.shiftTemplateId, snapshot ? JSON.stringify(snapshot) : null, body.data.isDayOff]);
    await client.query('COMMIT');
    res.json(saved.rows[0]);
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
});

api.get('/attendance', async (req, res) => {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(req.query.date);
  if (!date.success || !checkDate(date.data)) return res.status(400).json({ error: 'validation_error', message: 'Informe uma data válida.' });
  const { rows } = await pool.query(`SELECT a.id AS analyst_id,a.name,COALESCE((at.shift_snapshot->>'id')::int,s.shift_template_id) AS shift_template_id,COALESCE(at.shift_snapshot,s.shift_snapshot) AS shift_snapshot,s.is_day_off,at.id AS attendance_id,at.entry_time,at.exit_time,at.breaks,at.status,at.minutes_worked,at.daily_balance_minutes
    FROM analysts a LEFT JOIN work_schedules s ON s.analyst_id=a.id AND s.work_date=$1::date LEFT JOIN attendance at ON at.analyst_id=a.id AND at.work_date=$1::date
    WHERE a.archived_at IS NULL ORDER BY a.created_at`, [date.data]);
  res.json(rows);
});

const attendanceBody = z.object({ shiftTemplateId: z.number().int().positive().optional(), changeShift: z.boolean().optional(), entryTime: timeText, exitTime: timeText, breaks: z.array(z.object({ key: z.string().min(1).max(24), startTime: timeText.optional(), endTime: timeText.optional(), skipped: z.boolean().optional() })).max(4) });

export function createAttendancePutHandler(database = pool) {
  return async (req, res) => {
  const path = z.object({ analystId: uuid, date: dateText }).safeParse(req.params);
  const body = attendanceBody.safeParse(req.body);
  const idempotency = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !checkDate(path.data.date) || !body.success || !idempotency.success || (body.data.changeShift && body.data.shiftTemplateId === undefined)) return res.status(400).json({ error: 'validation_error', message: 'Dados do ponto inválidos ou chave da operação ausente.' });
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data.analystId);
    const duplicate = await client.query('SELECT 1 FROM bank_transactions WHERE idempotency_key LIKE $1 LIMIT 1', [`${idempotency.data}:%`]);
    if (duplicate.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const existing = await client.query('SELECT * FROM attendance WHERE analyst_id=$1 AND work_date=$2::date FOR UPDATE', [path.data.analystId, path.data.date]);
    const schedule = await client.query('SELECT shift_template_id,shift_snapshot,is_day_off FROM work_schedules WHERE analyst_id=$1 AND work_date=$2::date FOR UPDATE', [path.data.analystId, path.data.date]);
    const assigned = schedule.rows[0] || {};
    const oldSnapshot = existing.rows[0]?.shift_snapshot || null;
    const currentShiftId = oldSnapshot?.id ?? assigned.shift_template_id ?? assigned.shift_snapshot?.id ?? null;
    const explicitlyChanged = Boolean(body.data.changeShift) || (body.data.shiftTemplateId !== undefined && (currentShiftId === null || String(body.data.shiftTemplateId) !== String(currentShiftId)));
    if (assigned.is_day_off && !explicitlyChanged) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'day_off', message: 'Esta data está marcada como folga. Troque a escala explicitamente antes de registrar o ponto.' });
    }
    let selectedTemplate = null;
    if (explicitlyChanged) {
      if (body.data.shiftTemplateId === undefined) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'validation_error', message: 'Selecione explicitamente uma escala para trocar o snapshot.' });
      }
      const selected = await client.query('SELECT id,slug,name,start_time,end_time,breaks FROM shift_templates WHERE id=$1 AND active=true', [body.data.shiftTemplateId]);
      if (!selected.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Escala não encontrada ou inativa.' }); }
      const row = selected.rows[0];
      selectedTemplate = { id: row.id, slug: row.slug, name: row.name, startTime: row.start_time, endTime: row.end_time, breaks: row.breaks };
    }
    const resolution = resolveAttendanceShift({
      attendanceSnapshot: oldSnapshot,
      scheduleSnapshot: assigned.shift_snapshot || null,
      scheduleShiftTemplateId: assigned.shift_template_id ?? null,
      scheduleIsDayOff: Boolean(assigned.is_day_off),
      requestedShiftTemplateId: explicitlyChanged ? body.data.shiftTemplateId : null,
      changeShift: explicitlyChanged,
      selectedTemplateSnapshot: selectedTemplate,
    });
    if (resolution.conflict) {
      await client.query('ROLLBACK');
      const dayOff = resolution.conflict === 'day_off';
      return res.status(dayOff ? 409 : 409).json({ error: resolution.conflict, message: dayOff ? 'Esta data está marcada como folga. Troque a escala explicitamente antes de registrar o ponto.' : 'Selecione uma escala para esta pessoa e data.' });
    }
    const snapshot = resolution.snapshot;
    const selectedTemplateId = resolution.shiftTemplateId;
    const savedBreaks = body.data.breaks.map((item) => item.skipped
      ? { key: item.key, skipped: true }
      : { key: item.key, startTime: item.startTime ?? null, endTime: item.endTime ?? null, skipped: false });
    const rulesQuery = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
    const rules = rulesQuery.rows[0]?.value || {};
    const calculated = calculateAttendance({ entryTime: body.data.entryTime, exitTime: body.data.exitTime, shift: snapshot, breaks: savedBreaks, rules });
    const current = existing.rows[0];
    if (current?.status === 'complete' && calculated.complete && sameAttendanceInputs(current, snapshot, body.data.entryTime, body.data.exitTime, savedBreaks)) {
      const balance = await currentBalance(client, path.data.analystId);
      await client.query('COMMIT');
      return res.json({ ...current, shift_template_id: selectedTemplateId, shiftChanged: false, calculation: calculated, balanceMinutes: balance });
    }
    if (resolution.changed) {
      await client.query(`INSERT INTO work_schedules(analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off)
        VALUES($1,$2::date,$3,$4::jsonb,false) ON CONFLICT(analyst_id,work_date) DO UPDATE
        SET shift_template_id=EXCLUDED.shift_template_id,shift_snapshot=EXCLUDED.shift_snapshot,is_day_off=false`,
      [path.data.analystId, path.data.date, selectedTemplateId, JSON.stringify(snapshot)]);
    }
    const saved = await client.query(`INSERT INTO attendance(analyst_id,work_date,shift_snapshot,entry_time,exit_time,breaks,status,minutes_worked,daily_balance_minutes,revision)
      VALUES($1,$2::date,$3::jsonb,$4,$5,$6::jsonb,$7,$8,$9,1)
      ON CONFLICT(analyst_id,work_date) DO UPDATE SET shift_snapshot=EXCLUDED.shift_snapshot,entry_time=EXCLUDED.entry_time,exit_time=EXCLUDED.exit_time,breaks=EXCLUDED.breaks,status=EXCLUDED.status,minutes_worked=EXCLUDED.minutes_worked,daily_balance_minutes=EXCLUDED.daily_balance_minutes,revision=attendance.revision+1,updated_at=now()
      RETURNING id,analyst_id,work_date,shift_snapshot,entry_time,exit_time,breaks,status,minutes_worked,daily_balance_minutes,revision,updated_at`,
    [path.data.analystId, path.data.date, JSON.stringify(snapshot), body.data.entryTime, body.data.exitTime, JSON.stringify(savedBreaks), calculated.complete ? 'complete' : 'pending', calculated.minutesWorked, calculated.dailyBalanceMinutes]);
    const attendanceId = saved.rows[0].id;
    const priorContribution = await attendanceContribution(client, path.data.analystId, attendanceId);
    const changes = attendanceLedgerChanges(priorContribution, calculated, path.data.date);
    let index = 0;
    for (const movement of changes) {
      await appendMovement(client, { analystId: path.data.analystId, date: path.data.date, type: movement.type, minutes: movement.minutes, reason: movement.reason, attendanceId, idempotencyKey: `${idempotency.data}:${index++}` });
    }
    const balance = await currentBalance(client, path.data.analystId);
    await client.query('COMMIT');
    res.json({ ...saved.rows[0], shift_template_id: selectedTemplateId, shiftChanged: resolution.changed, calculation: calculated, balanceMinutes: balance });
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  };
}

api.put('/attendance/:analystId/:date', createAttendancePutHandler());

export function createDashboardSummaryHandler(database = pool, now = () => new Date()) {
  return async (req, res) => {
    const requestedMonth = req.query.month === undefined ? currentSaoPauloMonth(now()) : req.query.month;
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).safeParse(requestedMonth);
    if (!month.success) return res.status(400).json({ error: 'validation_error', message: 'Informe mês no formato AAAA-MM.' });
    const from = `${month.data}-01`;
    const [records, settings] = await Promise.all([
      database.query(`SELECT shift_snapshot,entry_time,exit_time,breaks,status FROM attendance WHERE work_date >= $1::date AND work_date < ($1::date + interval '1 month') AND status='complete'`, [from]),
      database.query("SELECT value FROM app_settings WHERE key='calculation_rules'"),
    ]);
    return res.json(summarizeCurrentAttendance(records.rows, settings.rows[0]?.value || {}, (error) => {
      console.error('Dashboard attendance calculation failed:', error?.name || 'Error');
    }));
  };
}

api.get('/dashboard/summary', createDashboardSummaryHandler());

api.get('/bank', async (req, res) => {
  const analyst = uuid.safeParse(req.query.analystId);
  if (!analyst.success) return res.status(400).json({ error: 'validation_error', message: 'Selecione um analista.' });
  const { rows } = await pool.query(`SELECT a.id AS analyst_id,a.name,COALESCE(SUM(t.amount_minutes),0)::int AS balance_minutes,
    COALESCE(SUM(t.amount_minutes) FILTER (WHERE t.amount_minutes>0),0)::int AS credits_minutes,
    COALESCE(SUM(t.amount_minutes) FILTER (WHERE t.amount_minutes<0),0)::int AS debits_minutes
    FROM analysts a LEFT JOIN bank_transactions t ON t.analyst_id=a.id WHERE a.id=$1 GROUP BY a.id`, [analyst.data]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  const [history, dayConfig] = await Promise.all([
    pool.query('SELECT id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,created_at FROM bank_transactions WHERE analyst_id=$1 ORDER BY created_at DESC LIMIT 200', [analyst.data]),
    pool.query("SELECT value->>'dayMinutes' AS day_minutes FROM app_settings WHERE key='calculation_rules'"),
  ]);
  const dayMinutes = Number(dayConfig.rows[0]?.day_minutes || 450);
  res.json({ ...rows[0], balanceMinutes: rows[0].balance_minutes, balanceFormatted: formatDaysAndHours(rows[0].balance_minutes, dayMinutes), dayMinutes, creditsMinutes: rows[0].credits_minutes, debitsMinutes: rows[0].debits_minutes, history: history.rows });
});

api.post('/bank/:analystId/reset', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const body = z.object({ date: dateText }).safeParse(req.body);
  const key = uuid.safeParse(req.get('Idempotency-Key'));
  if (!path.success || !body.success || !checkDate(body.data.date) || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Identificador, data e chave da operação são necessários para zerar o saldo.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const analyst = await client.query('SELECT id FROM analysts WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [path.data]);
    if (!analyst.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Analista ativo não encontrado.' }); }
    const duplicate = await client.query('SELECT id,analyst_id,movement_type,occurred_on,amount_minutes,balance_after,reason FROM bank_transactions WHERE idempotency_key=$1', [key.data]);
    if (duplicate.rows.length) {
      const prior = duplicate.rows[0];
      if (prior.analyst_id !== path.data || prior.movement_type !== 'manual_adjustment' || prior.reason !== 'Zeragem do saldo solicitada pelo gerente.' || String(prior.occurred_on).slice(0, 10) !== body.data.date) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'idempotency_conflict', message: 'Esta chave já foi usada em outra operação.' }); }
      await client.query('COMMIT');
      return res.json({ duplicate: true, movement: prior, balanceMinutes: prior.balance_after });
    }
    const balance = await currentBalance(client, path.data);
    const movement = balanceResetMovement(balance, body.data.date);
    if (!movement) { await client.query('COMMIT'); return res.json({ noop: true, balanceMinutes: 0 }); }
    const saved = await appendMovement(client, { analystId: path.data, ...movement, idempotencyKey: key.data });
    await client.query('COMMIT');
    res.status(201).json({ movement: saved, previousBalanceMinutes: balance, balanceMinutes: saved.balance_after });
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
});

api.post('/bank/:analystId/adjustments', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const body = z.object({ minutes: z.number().int().min(-100000).max(100000).refine((value) => value !== 0), date: dateText, reason: z.string().trim().min(3).max(1000) }).safeParse(req.body);
  const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !body.success || !checkDate(body.data.date) || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Ajuste inválido. Informe minutos inteiros, data, justificativa e chave da operação.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const duplicate = await client.query('SELECT id,amount_minutes,balance_after FROM bank_transactions WHERE idempotency_key=$1', [key.data]);
    if (duplicate.rows.length) { await client.query('COMMIT'); return res.json({ duplicate: true, movement: duplicate.rows[0] }); }
    const result = await appendMovement(client, { analystId: path.data, type: 'manual_adjustment', minutes: body.data.minutes, date: body.data.date, reason: body.data.reason, idempotencyKey: key.data });
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
});

api.post('/bank/:analystId/deduct-days', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const body = z.object({ days: z.number().int().min(1).max(30), date: dateText, reason: z.string().trim().min(3).max(1000) }).safeParse(req.body);
  const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !body.success || !checkDate(body.data.date) || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Informe quantidade, data, motivo e chave da operação.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const prior = await client.query('SELECT 1 FROM bank_transactions WHERE idempotency_key LIKE $1 LIMIT 1', [`${key.data}:%`]);
    if (prior.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const { rows: config } = await client.query("SELECT (value->>'dayMinutes')::int AS day_minutes FROM app_settings WHERE key='calculation_rules'");
    const dayMinutes = config[0]?.day_minutes || 450;
    const movements = [];
    for (let i = 0; i < body.data.days; i += 1) {
      movements.push(await appendMovement(client, { analystId: path.data, type: 'day_deduction', minutes: -dayMinutes, date: body.data.date, reason: body.data.reason, idempotencyKey: `${key.data}:${i}` }));
    }
    await client.query('COMMIT');
    res.status(201).json({ movements, balanceMinutes: movements.at(-1).balance_after });
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
});

api.get('/reports', async (req, res) => {
  const query = z.object({ analystId: uuid.nullish(), from: dateText.nullish(), to: dateText.nullish(), type: z.string().max(32).nullish() }).safeParse(req.query);
  if (!query.success || (query.data.from && !checkDate(query.data.from)) || (query.data.to && !checkDate(query.data.to))) return res.status(400).json({ error: 'validation_error', message: 'Filtros de relatório inválidos.' });
  const conditions = [];
  const values = [];
  const add = (condition, value) => { values.push(value); conditions.push(condition.replace('?', `$${values.length}`)); };
  if (query.data.analystId) add('t.analyst_id=?', query.data.analystId);
  if (query.data.from) add('t.occurred_on>=?::date', query.data.from);
  if (query.data.to) add('t.occurred_on<=?::date', query.data.to);
  if (query.data.type) add('t.movement_type=?', query.data.type);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(`SELECT t.id,t.analyst_id,a.name AS analyst_name,t.movement_type,t.occurred_on,t.amount_minutes,t.balance_before,t.balance_after,t.reason,t.created_at
    FROM bank_transactions t JOIN analysts a ON a.id=t.analyst_id ${where} ORDER BY t.occurred_on DESC,t.created_at DESC LIMIT 5000`, values);
  res.json({ items: rows, total: rows.length });
});

api.get('/settings', async (_req, res) => {
  const { rows } = await pool.query('SELECT key,value,updated_at FROM app_settings ORDER BY key');
  res.json(Object.fromEntries(rows.map((row) => [row.key, row.value])));
});

api.put('/settings/calculation_rules', async (req, res) => {
  const body = z.object({ weeklyTargetMinutes: z.number().int().min(0).max(10080), dayMinutes: z.number().int().min(1).max(1440), weeklyDistribution: z.record(z.string(), z.number().int().min(0).max(1440)), creditUnusedBreaks: z.boolean(), debitLongBreaks: z.boolean(), debitLateArrival: z.boolean(), creditEarlyStart: z.boolean(), creditAfterScheduledEnd: z.boolean(), debitEarlyDeparture: z.boolean(), calculationMode: z.literal('net_actual_vs_scheduled') }).safeParse(req.body);
  if (!body.success || Object.values(body.data?.weeklyDistribution || {}).reduce((sum, mins) => sum + mins, 0) > body.data?.weeklyTargetMinutes) return res.status(400).json({ error: 'validation_error', message: 'Revise os parâmetros; a distribuição semanal não pode exceder a meta semanal.' });
  const { rows } = await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('calculation_rules',$1::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now() RETURNING value", [JSON.stringify(body.data)]);
  res.json(rows[0].value);
});

api.put('/settings/appearance', async (req, res) => {
  const body = z.object({ colorMode: z.enum(['light','dark']), theme: z.enum(['default','christmas','halloween','easter','new-year','valentines','brazil-independence']), animations: z.boolean(), decorationIntensity: z.number().int().min(0).max(100), snow: z.boolean(), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'validation_error', message: 'Preferências de aparência inválidas.' });
  const { rows } = await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('appearance',$1::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now() RETURNING value", [JSON.stringify(body.data)]);
  res.json(rows[0].value);
});


api.get('/backup-runs', async (_req, res) => {
  const { rows } = await pool.query('SELECT id,started_at,finished_at,status,object_key,checksum_sha256,size_bytes,message FROM backup_runs ORDER BY started_at DESC LIMIT 100');
  res.json({ items: rows });
});
