import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCurrentAttendance } from '../server/services/dashboard-summary.js';
import { createDashboardSummaryHandler } from '../server/routes.js';

const shift = { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
const mark = (entry_time, exit_time) => ({
  status: 'complete', entry_time, exit_time, shift_snapshot: shift,
  breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: false }],
});

test('dashboard calcula extras e atrasos do estado atual após edição da marcação', () => {
  const original = mark('08:30', '18:30');
  const edited = mark('08:40', '18:10');
  const result = summarizeCurrentAttendance([edited, mark('08:30', '18:00')]);
  assert.deepEqual(result, { overtimeMinutes: 10, lateMinutes: 10 });
  assert.notEqual(original.exit_time, edited.exit_time);
});

test('dashboard mostra somente a hora extra atualizada após corrigir +60 para +30', () => {
  const edited = mark('08:30', '18:30');
  assert.deepEqual(summarizeCurrentAttendance([edited]), { overtimeMinutes: 30, lateMinutes: 0 });
});

test('dashboard ignora registros pendentes e tolera JSON serializado', () => {
  const complete = mark('08:30', '18:10');
  const result = summarizeCurrentAttendance([
    { ...complete, status: 'pending' },
    { ...complete, shift_snapshot: JSON.stringify(shift), breaks: JSON.stringify(complete.breaks) },
  ]);
  assert.deepEqual(result, { overtimeMinutes: 10, lateMinutes: 0 });
});

test('dashboard ignora e registra sem dados sensíveis o recálculo inválido de um dia', () => {
  const log = [];
  const result = summarizeCurrentAttendance([
    { ...mark('08:30', '18:30'), exit_time: '25:00' },
    mark('08:30', '18:10'),
  ], {}, (error) => log.push(error.name));
  assert.deepEqual(result, { overtimeMinutes: 10, lateMinutes: 0 });
  assert.deepEqual(log, ['ValidationError']);
});

test('endpoint summary soma o recálculo atual do mês e valida o mês AAAA-MM', async () => {
  const calls = [];
  const database = { query: async (sql, values) => {
    calls.push([sql, values]);
    return sql.includes('FROM attendance') ? { rows: [mark('08:30', '18:30')] } : { rows: [{ value: {} }] };
  } };
  let statusCode = 200;
  let payload;
  const response = { status(code) { statusCode = code; return this; }, json(value) { payload = value; return this; } };
  await createDashboardSummaryHandler(database)({ query: { month: '2026-12' } }, response);
  assert.equal(statusCode, 200);
  assert.deepEqual(payload, { overtimeMinutes: 30, lateMinutes: 0 });
  assert.deepEqual(calls.find(([, values]) => values)?.[1], ['2026-12-01']);
  assert.equal(calls.length, 2);
});

test('endpoint summary rejeita mês malformado sem consultar o banco', async () => {
  let queries = 0;
  const database = { query: async () => { queries += 1; return { rows: [] }; } };
  let statusCode = 200;
  let payload;
  const response = { status(code) { statusCode = code; return this; }, json(value) { payload = value; return this; } };
  await createDashboardSummaryHandler(database)({ query: { month: '2026-13' } }, response);
  assert.equal(statusCode, 400);
  assert.equal(payload.error, 'validation_error');
  assert.equal(queries, 0);
});

test('endpoint summary usa o mês atual de America/Sao_Paulo quando month é omitido', async () => {
  let attendanceArgs;
  const database = { query: async (sql, values) => {
    if (sql.includes('FROM attendance')) attendanceArgs = values;
    return { rows: [] };
  } };
  const response = { json(value) { this.payload = value; return this; } };
  await createDashboardSummaryHandler(database, () => new Date('2026-12-01T02:59:00.000Z'))({ query: {} }, response);
  assert.deepEqual(attendanceArgs, ['2026-11-01']);
  assert.deepEqual(response.payload, { overtimeMinutes: 0, lateMinutes: 0 });
});
