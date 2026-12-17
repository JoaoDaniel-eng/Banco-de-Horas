import { Router } from 'express';
import { z } from 'zod';
import { pool } from './db/pool.js';
import { calculateAttendance, formatDaysAndHours } from './services/calculation.js';
import { applyBalanceChange, balanceResetDelta, currentBalance, leaveDayDelta, lockAnalyst } from './services/bank-balance.js';
import { isUnchangedAttendance, normalizeBreaks, recordAttendanceBalance } from './services/attendance-balance.js';
import { claimRequestKey } from './services/request-deduplication.js';
import { consumeUnsettledOvertime, currentMonthSaoPaulo, settledForAttendanceRow, summarizeMonthAttendance } from './services/dashboard-summary.js';
import { appVersion } from './services/version.js';
import { appearanceSchema, normalizeAppearance } from './services/appearance.js';
import { markDayOff } from './services/day-off.js';
import { buildExportData, buildWorkbookBuffer } from './services/excel-export.js';

export const api = Router();
const uuid = z.string().uuid();
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeText = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const requireAuth = (req, res, next) => req.session?.admin ? next() : res.status(401).json({ error: 'unauthorized', message: 'Entre com a conta do gerente para continuar.' });
api.use(requireAuth);

const analystId = z.object({ id: uuid });
const rollbackQuietly = (client) => client.query('ROLLBACK').catch(() => {});
const checkDate = (value) => { if (!dateText.safeParse(value).success) return false; const [year, month, day] = value.split('-').map(Number); if (year < 1900 || year > 9999) return false; const date = new Date(Date.UTC(year, month - 1, day)); return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day; };
const initials = (name) => name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
const templateShape = (row) => ({ id: row.id, slug: row.slug, name: row.name, startTime: row.start_time, endTime: row.end_time, breaks: row.breaks, active: row.active });

api.get('/me', (_req, res) => res.json({ username: process.env.ADMIN_USERNAME }));

// Versão da implantação atual. O app consulta de tempos em tempos; quando muda,
// mostra o aviso de atualização no topo e o clique recarrega a página (F5).
api.get('/version', (_req, res) => res.json({ version: appVersion() }));

api.get('/analysts', async (_req, res) => {
  const { rows } = await pool.query('SELECT id,name,created_at,balance_minutes FROM analysts WHERE archived_at IS NULL ORDER BY created_at');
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
  const { rows } = await pool.query('SELECT id,name,created_at,archived_at,balance_minutes FROM analysts WHERE id=$1', [path.data.id]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  const { rows: attendance } = await pool.query('SELECT work_date,status,entry_time,exit_time,minutes_worked,daily_balance_minutes,updated_at FROM attendance WHERE analyst_id=$1 ORDER BY work_date DESC LIMIT 100', [path.data.id]);
  res.json({ ...rows[0], balanceMinutes: rows[0].balance_minutes, attendance });
});

api.get('/shifts', async (_req, res) => {
  const { rows } = await pool.query('SELECT id,slug,name,start_time,end_time,breaks,active FROM shift_templates ORDER BY id');
  res.json(rows.map(templateShape));
});

api.patch('/shifts/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  const body = z.object({ name: z.string().trim().min(1).max(80), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), breaks: z.array(z.object({ key: z.string().min(1).max(24), label: z.string().min(1).max(60), plannedMinutes: z.number().int().min(0).max(240), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional() })).max(4) }).safeParse(req.body);
  const toMin = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const breaks = body.success ? body.data.breaks.map((item) => (item.startTime && item.endTime ? { ...item, plannedMinutes: toMin(item.endTime) - toMin(item.startTime) } : item)) : [];
  const invalidBreak = breaks.some((item) => item.plannedMinutes < 0 || item.plannedMinutes > 240 || (item.startTime && (item.startTime < body.data.startTime || item.endTime > body.data.endTime || item.endTime <= item.startTime)));
  if (!id.success || !body.success || body.data.endTime <= body.data.startTime || invalidBreak || new Set(body.data.breaks.map((item) => item.key)).size !== body.data.breaks.length) return res.status(400).json({ error: 'validation_error', message: 'Revise horários e almoço da escala.' });
  const { rows } = await pool.query('UPDATE shift_templates SET name=$2,start_time=$3,end_time=$4,breaks=$5::jsonb,updated_at=now() WHERE id=$1 RETURNING id,slug,name,start_time,end_time,breaks,active', [id.data, body.data.name, body.data.startTime, body.data.endTime, JSON.stringify(breaks)]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Escala não encontrada.' });
  res.json(templateShape(rows[0]));
});

api.put('/schedule', async (req, res) => {
  const body = z.object({ analystId: uuid, date: dateText, shiftTemplateId: z.number().int().positive().nullable(), isDayOff: z.boolean() }).safeParse(req.body);
  if (!body.success || !checkDate(body.data.date) || (body.data.isDayOff && body.data.shiftTemplateId !== null) || (!body.data.isDayOff && body.data.shiftTemplateId === null)) return res.status(400).json({ error: 'validation_error', message: 'Selecione uma escala ou marque folga para uma única pessoa e data.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, body.data.analystId);
    if (body.data.isDayOff) {
      // Folga pelo controle de ponto: só marcação, sem mexer no saldo além
      // de compensar um ponto que já estivesse lançado naquele dia.
      const saved = await markDayOff(client, { analystId: body.data.analystId, date: body.data.date });
      await client.query('COMMIT');
      return res.json(saved);
    }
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
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.get('/attendance', async (req, res) => {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(req.query.date);
  if (!date.success || !checkDate(date.data)) return res.status(400).json({ error: 'validation_error', message: 'Informe uma data válida.' });
  // Dia de folga não mostra escala nem marcação (mesmo que exista ponto
  // antigo legado naquele dia): aparece só como folga, sem saldo do dia.
  const { rows } = await pool.query(`SELECT a.id AS analyst_id,a.name,CASE WHEN s.is_day_off THEN NULL ELSE COALESCE(s.shift_template_id,(at.shift_snapshot->>'id')::int) END AS shift_template_id,CASE WHEN s.is_day_off THEN NULL ELSE COALESCE(s.shift_snapshot,at.shift_snapshot) END AS shift_snapshot,s.is_day_off,CASE WHEN s.is_day_off THEN NULL ELSE at.id END AS attendance_id,CASE WHEN s.is_day_off THEN NULL ELSE at.entry_time END AS entry_time,CASE WHEN s.is_day_off THEN NULL ELSE at.exit_time END AS exit_time,CASE WHEN s.is_day_off THEN '[]'::jsonb ELSE at.breaks END AS breaks,CASE WHEN s.is_day_off THEN NULL ELSE at.status END AS status,CASE WHEN s.is_day_off THEN NULL ELSE at.minutes_worked END AS minutes_worked,CASE WHEN s.is_day_off THEN NULL ELSE at.daily_balance_minutes END AS daily_balance_minutes
    FROM analysts a LEFT JOIN work_schedules s ON s.analyst_id=a.id AND s.work_date=$1::date LEFT JOIN attendance at ON at.analyst_id=a.id AND at.work_date=$1::date
    WHERE a.archived_at IS NULL ORDER BY a.created_at`, [date.data]);
  res.json(rows);
});

const attendanceBody = z.object({ shiftTemplateId: z.number().int().positive().optional(), entryTime: timeText, exitTime: timeText, breaks: z.array(z.object({ key: z.string().min(1).max(24), startTime: timeText.optional(), endTime: timeText.optional(), skipped: z.boolean().optional() })).max(4) });

api.put('/attendance/:analystId/:date', async (req, res) => {
  const path = z.object({ analystId: uuid, date: dateText }).safeParse(req.params);
  const body = attendanceBody.safeParse(req.body);
  const idempotency = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !checkDate(path.data.date) || !body.success || !idempotency.success) return res.status(400).json({ error: 'validation_error', message: 'Dados do ponto inválidos ou chave da operação ausente.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data.analystId);
    const claimed = await claimRequestKey(client, idempotency.data);
    if (!claimed) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const existing = await client.query('SELECT * FROM attendance WHERE analyst_id=$1 AND work_date=$2::date FOR UPDATE', [path.data.analystId, path.data.date]);
    let snapshot = existing.rows[0]?.shift_snapshot;
    let selectedTemplateId = null;
    // Mesmo modelo de escala de um ponto já gravado: mantém a cópia histórica
    // daquele dia (regras/intervalos da época), sem reescrever o passado com
    // o modelo atual. Só trocar de escala adota o modelo novo.
    const keepsHistoricalSnapshot = Boolean(snapshot && body.data.shiftTemplateId !== undefined && String(body.data.shiftTemplateId) === String(snapshot.id));
    if (keepsHistoricalSnapshot) {
      selectedTemplateId = snapshot.id;
    } else if (body.data.shiftTemplateId !== undefined) {
      const selected = await client.query('SELECT id,slug,name,start_time,end_time,breaks FROM shift_templates WHERE id=$1 AND active=true', [body.data.shiftTemplateId]);
      if (!selected.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Escala não encontrada ou inativa.' }); }
      const row = selected.rows[0];
      snapshot = { id: row.id, slug: row.slug, name: row.name, startTime: row.start_time, endTime: row.end_time, breaks: row.breaks };
      selectedTemplateId = row.id;
      await client.query(`INSERT INTO work_schedules(analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off)
        VALUES($1,$2::date,$3,$4::jsonb,false) ON CONFLICT(analyst_id,work_date) DO UPDATE
        SET shift_template_id=EXCLUDED.shift_template_id,shift_snapshot=EXCLUDED.shift_snapshot,is_day_off=false`,
      [path.data.analystId, path.data.date, selectedTemplateId, JSON.stringify(snapshot)]);
    } else if (!snapshot) {
      const assigned = await client.query('SELECT shift_template_id,shift_snapshot,is_day_off FROM work_schedules WHERE analyst_id=$1 AND work_date=$2::date', [path.data.analystId, path.data.date]);
      if (!assigned.rows.length || assigned.rows[0].is_day_off) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'schedule_required', message: 'Selecione uma escala para esta pessoa e data.' }); }
      snapshot = assigned.rows[0].shift_snapshot;
      selectedTemplateId = assigned.rows[0].shift_template_id;
    } else {
      const assigned = await client.query('SELECT shift_template_id FROM work_schedules WHERE analyst_id=$1 AND work_date=$2::date', [path.data.analystId, path.data.date]);
      selectedTemplateId = assigned.rows[0]?.shift_template_id ?? snapshot.id ?? null;
    }
    const rulesQuery = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
    const rules = rulesQuery.rows[0]?.value || {};
    const calculated = calculateAttendance({ entryTime: body.data.entryTime, exitTime: body.data.exitTime, shift: snapshot, breaks: body.data.breaks, rules });
    const normalizedBreaks = normalizeBreaks(body.data.breaks);
    const previousContributionMinutes = Number(existing.rows[0]?.balance_contribution_minutes || 0);
    const nextContributionMinutes = calculated.complete ? calculated.dailyBalanceMinutes : 0;
    if (isUnchangedAttendance(existing.rows[0], { snapshot, entryTime: body.data.entryTime, exitTime: body.data.exitTime, breaks: normalizedBreaks, calculated })
      && previousContributionMinutes === nextContributionMinutes) {
      const current = existing.rows[0];
      const unchangedBalance = await currentBalance(client, path.data.analystId);
      await client.query('COMMIT');
      return res.json({ id: current.id, analyst_id: current.analyst_id, work_date: current.work_date, shift_snapshot: current.shift_snapshot, entry_time: current.entry_time, exit_time: current.exit_time, breaks: current.breaks, status: current.status, minutes_worked: current.minutes_worked, daily_balance_minutes: current.daily_balance_minutes, revision: current.revision, updated_at: current.updated_at, shift_template_id: selectedTemplateId, calculation: calculated, balanceMinutes: unchangedBalance, unchanged: true });
    }
    const saved = await client.query(`INSERT INTO attendance(analyst_id,work_date,shift_snapshot,entry_time,exit_time,breaks,status,minutes_worked,daily_balance_minutes,balance_contribution_minutes,revision)
      VALUES($1,$2::date,$3::jsonb,$4,$5,$6::jsonb,$7,$8,$9,$10,1)
      ON CONFLICT(analyst_id,work_date) DO UPDATE SET entry_time=EXCLUDED.entry_time,exit_time=EXCLUDED.exit_time,breaks=EXCLUDED.breaks,status=EXCLUDED.status,minutes_worked=EXCLUDED.minutes_worked,daily_balance_minutes=EXCLUDED.daily_balance_minutes,balance_contribution_minutes=EXCLUDED.balance_contribution_minutes,revision=attendance.revision+1,updated_at=now()
      RETURNING id,analyst_id,work_date,shift_snapshot,entry_time,exit_time,breaks,status,minutes_worked,daily_balance_minutes,balance_contribution_minutes,revision,updated_at`,
    [path.data.analystId, path.data.date, JSON.stringify(snapshot), body.data.entryTime, body.data.exitTime, JSON.stringify(normalizedBreaks), calculated.complete ? 'complete' : 'pending', calculated.minutesWorked, calculated.dailyBalanceMinutes, nextContributionMinutes]);
    await recordAttendanceBalance(client, { analystId: path.data.analystId, previousContributionMinutes, calculated });
    const balance = await currentBalance(client, path.data.analystId);
    await client.query('COMMIT');
    res.json({ ...saved.rows[0], shift_template_id: selectedTemplateId, calculation: calculated, balanceMinutes: balance });
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.get('/bank', async (req, res) => {
  const analyst = uuid.safeParse(req.query.analystId);
  if (!analyst.success) return res.status(400).json({ error: 'validation_error', message: 'Selecione um analista.' });
  const { rows } = await pool.query('SELECT id AS analyst_id,name,balance_minutes FROM analysts WHERE id=$1', [analyst.data]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'Analista não encontrado.' });
  const { rows: dayConfig } = await pool.query("SELECT value->>'dayMinutes' AS day_minutes FROM app_settings WHERE key='calculation_rules'");
  const dayMinutes = Number(dayConfig[0]?.day_minutes || 504);
  res.json({ ...rows[0], balanceMinutes: rows[0].balance_minutes, balanceFormatted: formatDaysAndHours(rows[0].balance_minutes, dayMinutes), dayMinutes });
});

api.post('/bank/:analystId/reset', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const key = uuid.safeParse(req.get('Idempotency-Key'));
  if (!path.success || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Identificador e chave da operação são necessários para zerar o saldo.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const analyst = await client.query('SELECT id FROM analysts WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [path.data]);
    if (!analyst.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Analista ativo não encontrado.' }); }
    if (!await claimRequestKey(client, key.data)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    // Zerar o saldo quita também as extras/atrasos do mês deste analista:
    // grava em cada ponto completo o quanto ele tinha de extra/atraso agora,
    // para o dashboard descontar isso e voltar a 0. Só o que for marcado ou
    // corrigido depois da zeragem volta a contar (só a diferença, igual ao
    // banco). Vale mesmo quando o saldo já estava em 0: é assim que se limpa
    // o card do mês sem mexer nas marcações.
    const rulesQuery = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
    const rules = rulesQuery.rows[0]?.value || {};
    const attendance = await client.query(
      'SELECT id,shift_snapshot,entry_time,exit_time,breaks FROM attendance WHERE analyst_id=$1 AND status=$2',
      [path.data, 'complete'],
    );
    let settledRows = 0;
    for (const row of attendance.rows) {
      const settled = settledForAttendanceRow(row, rules);
      await client.query(
        'UPDATE attendance SET settled_overtime_minutes=$2, settled_late_minutes=$3 WHERE id=$1',
        [row.id, settled.overtimeMinutes, settled.lateMinutes],
      );
      settledRows += 1;
    }
    await client.query('UPDATE analysts SET bank_reset_at=now() WHERE id=$1', [path.data]);
    const balance = await currentBalance(client, path.data);
    const delta = balanceResetDelta(balance);
    const balanceMinutes = delta === 0 ? balance : await applyBalanceChange(client, path.data, delta);
    await client.query('COMMIT');
    res.status(201).json({ noop: delta === 0, balanceMinutes, settledAttendanceRows: settledRows });
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.post('/bank/:analystId/adjustments', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const body = z.object({ minutes: z.number().int().min(-100000).max(100000).refine((value) => value !== 0) }).safeParse(req.body);
  const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !body.success || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Ajuste inválido. Informe minutos inteiros e chave da operação.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const analyst = await client.query('SELECT id FROM analysts WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [path.data]);
    if (!analyst.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Analista ativo não encontrado.' }); }
    if (!await claimRequestKey(client, key.data)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const balanceMinutes = await applyBalanceChange(client, path.data, body.data.minutes);
    let overtimeDeductedMinutes = 0;
    if (body.data.minutes < 0) {
      const rulesQuery = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
      ({ consumedMinutes: overtimeDeductedMinutes } = await consumeUnsettledOvertime(client, path.data, -body.data.minutes, rulesQuery.rows[0]?.value || {}));
    }
    await client.query('COMMIT');
    res.status(201).json({ balanceMinutes, overtimeDeductedMinutes });
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.post('/bank/:analystId/deduct-days', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const body = z.object({ days: z.number().int().min(1).max(30) }).safeParse(req.body);
  const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !body.success || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Informe a quantidade e a chave da operação.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const analyst = await client.query('SELECT id FROM analysts WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [path.data]);
    if (!analyst.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Analista ativo não encontrado.' }); }
    if (!await claimRequestKey(client, key.data)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const { rows: config } = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
    const dayMinutes = Number(config[0]?.value?.dayMinutes || 504);
    const balanceMinutes = await applyBalanceChange(client, path.data, -dayMinutes * body.data.days);
    const { consumedMinutes: overtimeDeductedMinutes } = await consumeUnsettledOvertime(client, path.data, dayMinutes * body.data.days, config[0]?.value || {});
    await client.query('COMMIT');
    res.status(201).json({ balanceMinutes, overtimeDeductedMinutes });
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.post('/bank/:analystId/leave-day', async (req, res) => {
  const path = uuid.safeParse(req.params.analystId);
  const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
  if (!path.success || !key.success) return res.status(400).json({ error: 'validation_error', message: 'Identificador e chave da operação são necessários para registrar a folga.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockAnalyst(client, path.data);
    const analyst = await client.query('SELECT id FROM analysts WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [path.data]);
    if (!analyst.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'not_found', message: 'Analista ativo não encontrado.' }); }
    if (!await claimRequestKey(client, key.data)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'duplicate_operation', message: 'Esta operação já foi processada.' }); }
    const { rows: config } = await client.query("SELECT value FROM app_settings WHERE key='calculation_rules'");
    const dayMinutes = Number(config[0]?.value?.dayMinutes || 504);
    const balance = await currentBalance(client, path.data);
    const delta = leaveDayDelta(balance, dayMinutes);
    if (delta === null) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'insufficient_balance', message: `O saldo precisa ser maior que ${dayMinutes} minutos para compensar um dia de folga.` });
    }
    const balanceMinutes = await applyBalanceChange(client, path.data, delta);
    const { consumedMinutes: overtimeDeductedMinutes } = await consumeUnsettledOvertime(client, path.data, dayMinutes, config[0]?.value || {});
    await client.query('COMMIT');
    res.status(201).json({ balanceMinutes, deductedMinutes: dayMinutes, overtimeDeductedMinutes });
  } catch (error) { await rollbackQuietly(client); throw error; } finally { client.release(); }
});

api.get('/dashboard/summary', async (req, res) => {
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).safeParse(req.query.month ?? currentMonthSaoPaulo());
  const analyst = req.query.analystId === undefined ? { success: true, data: null } : uuid.safeParse(req.query.analystId);
  if (!month.success || !analyst.success) return res.status(400).json({ error: 'validation_error', message: 'Informe mês no formato AAAA-MM.' });
  const [attendance, settings] = await Promise.all([
    pool.query(`SELECT at.analyst_id,at.shift_snapshot,at.entry_time,at.exit_time,at.breaks,at.settled_overtime_minutes,at.settled_late_minutes FROM attendance at LEFT JOIN work_schedules s ON s.analyst_id=at.analyst_id AND s.work_date=at.work_date WHERE at.status='complete' AND COALESCE(s.is_day_off,false)=false AND at.work_date >= ($1 || '-01')::date AND at.work_date < (($1 || '-01')::date + interval '1 month') AND ($2::uuid IS NULL OR at.analyst_id=$2::uuid)`, [month.data, analyst.data]),
    pool.query("SELECT value FROM app_settings WHERE key='calculation_rules'"),
  ]);
  const summary = summarizeMonthAttendance(attendance.rows, settings.rows[0]?.value || {});
  res.json({ month: month.data, overtimeMinutes: summary.overtimeMinutes, lateMinutes: summary.lateMinutes });
});

// Exportação em Excel do mês: Resumo + uma aba por analista, dia a dia.
// Geração no servidor com exceljs (já era dependência dos relatórios
// antigos), para os totais usarem exatamente as mesmas regras da tela e
// a biblioteca não pesar no bundle do cliente. Rota autenticada como o
// restante da API (api.use(requireAuth) acima).
api.get('/export/excel', async (req, res) => {
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).safeParse(req.query.month ?? currentMonthSaoPaulo());
  if (!month.success) return res.status(400).json({ error: 'validation_error', message: 'Informe o mês no formato AAAA-MM.' });
  const range = `work_date >= ($1 || '-01')::date AND work_date < (($1 || '-01')::date + interval '1 month')`;
  const [analysts, schedules, attendance, settings] = await Promise.all([
    // Ativos + quem tem registro/escala no mês (arquivado depois não some do relatório).
    pool.query(`SELECT id,name,balance_minutes FROM analysts a
      WHERE a.archived_at IS NULL
        OR EXISTS (SELECT 1 FROM attendance at WHERE at.analyst_id=a.id AND at.${range})
        OR EXISTS (SELECT 1 FROM work_schedules s WHERE s.analyst_id=a.id AND s.${range})
      ORDER BY a.created_at`, [month.data]),
    pool.query(`SELECT analyst_id,to_char(work_date,'YYYY-MM-DD') AS work_date,shift_snapshot,is_day_off FROM work_schedules WHERE ${range}`, [month.data]),
    pool.query(`SELECT analyst_id,to_char(work_date,'YYYY-MM-DD') AS work_date,shift_snapshot,entry_time,exit_time,breaks,status,minutes_worked,daily_balance_minutes,settled_overtime_minutes,settled_late_minutes FROM attendance WHERE ${range}`, [month.data]),
    pool.query("SELECT value FROM app_settings WHERE key='calculation_rules'"),
  ]);
  const data = buildExportData({
    month: month.data,
    analysts: analysts.rows,
    schedules: schedules.rows,
    attendance: attendance.rows,
    rules: settings.rows[0]?.value || {},
  });
  const buffer = await buildWorkbookBuffer(data);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="time-control-${month.data}.xlsx"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(Buffer.from(buffer));
});

api.get('/settings', async (_req, res) => {
  const { rows } = await pool.query('SELECT key,value,updated_at FROM app_settings ORDER BY key');
  // Appearance antiga (sem os campos de foto) volta completa com os padrões.
  res.json(Object.fromEntries(rows.map((row) => [row.key, row.key === 'appearance' ? normalizeAppearance(row.value) : row.value])));
});

api.put('/settings/calculation_rules', async (req, res) => {
  const body = z.object({ weeklyTargetMinutes: z.number().int().min(0).max(10080), dayMinutes: z.number().int().min(1).max(1440), weeklyDistribution: z.record(z.string(), z.number().int().min(0).max(1440)), creditUnusedBreaks: z.boolean(), debitLongBreaks: z.boolean(), debitLateArrival: z.boolean(), creditEarlyStart: z.boolean(), creditAfterScheduledEnd: z.boolean(), debitEarlyDeparture: z.boolean(), calculationMode: z.literal('net_actual_vs_scheduled') }).safeParse(req.body);
  if (!body.success || Object.values(body.data?.weeklyDistribution || {}).reduce((sum, mins) => sum + mins, 0) > body.data?.weeklyTargetMinutes) return res.status(400).json({ error: 'validation_error', message: 'Revise os parâmetros; a distribuição semanal não pode exceder a meta semanal.' });
  const { rows } = await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('calculation_rules',$1::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now() RETURNING value", [JSON.stringify(body.data)]);
  res.json(rows[0].value);
});

api.put('/settings/appearance', async (req, res) => {
  const body = appearanceSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'validation_error', message: 'Preferências de aparência inválidas.' });
  const { rows } = await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('appearance',$1::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now() RETURNING value", [JSON.stringify(body.data)]);
  res.json(rows[0].value);
});


api.get('/backup-runs', async (_req, res) => {
  const { rows } = await pool.query('SELECT id,started_at,finished_at,status,object_key,checksum_sha256,size_bytes,message FROM backup_runs ORDER BY started_at DESC LIMIT 100');
  res.json({ items: rows });
});
