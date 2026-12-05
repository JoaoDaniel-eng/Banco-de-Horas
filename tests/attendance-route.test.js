import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAttendancePutHandler } from '../server/routes.js';
import { appendMovement, balanceResetMovement, currentBalance } from '../server/services/bank-ledger.js';
import { FakeLedgerDb } from './helpers/fake-ledger-db.js';

const date = '2026-12-05';
const analystA = '11111111-1111-4111-8111-111111111111';
const analystB = '22222222-2222-4222-8222-222222222222';
const shift = { id: 1, slug: 'scale-1', name: 'Escala 1', startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
const template = { id: 1, slug: shift.slug, name: shift.name, start_time: shift.startTime, end_time: shift.endTime, breaks: shift.breaks, active: true };

function makeDb(analysts = [analystA]) {
  return new FakeLedgerDb({
    templates: [template],
    schedules: analysts.map((analystId) => ({ analyst_id: analystId, work_date: date, shift_template_id: 1, shift_snapshot: shift, is_day_off: false })),
  });
}

async function save(handler, analystId, values) {
  let statusCode = 200;
  let payload;
  const response = {
    status(code) { statusCode = code; return this; },
    json(value) { payload = value; return this; },
  };
  await handler({
    params: { analystId, date },
    body: { entryTime: '08:30', exitTime: '18:00', breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00' }], ...values },
    get(name) { return name.toLowerCase() === 'idempotency-key' ? randomUUID() : undefined; },
  }, response);
  return { statusCode, payload };
}

async function reset(db, analystId) {
  const balance = await currentBalance(db.client, analystId);
  const movement = balanceResetMovement(balance, date);
  if (movement) await appendMovement(db.client, { analystId, ...movement, idempotencyKey: randomUUID() });
}

async function manualAdjustment(db, analystId, minutes, reason) {
  const before = await currentBalance(db.client, analystId);
  await appendMovement(db.client, { analystId, type: 'manual_adjustment', minutes, date, reason, idempotencyKey: randomUUID() });
  assert.equal(await currentBalance(db.client, analystId), before + minutes);
}

test('dia +30, zerar e re-salvar igual mantém saldo zero sem nova linha', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  assert.equal((await save(handler, analystA, { exitTime: '18:30' })).payload.balanceMinutes, 30);
  await reset(db, analystA);
  const linesBefore = db.transactions.length;
  const result = await save(handler, analystA, { exitTime: '18:30' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.balanceMinutes, 0);
  assert.equal(db.transactions.length, linesBefore);
});

test('dia +30, zerar e corrigir saída para 18:35 deixa saldo +5', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  await save(handler, analystA, { exitTime: '18:30' });
  await reset(db, analystA);
  const result = await save(handler, analystA, { exitTime: '18:35' });
  assert.equal(result.payload.balanceMinutes, 5);
});

test('motivo livre parecido com zeragem não afeta a diferença histórica de um ponto', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  await save(handler, analystA, { exitTime: '19:00' });
  await manualAdjustment(db, analystA, 30, 'Zeragem do saldo anterior: bônus de 30 min');
  const result = await save(handler, analystA, { exitTime: '18:30' });
  assert.equal(result.payload.balanceMinutes, 60);
});

test('apagar a saída de um dia +30 anterior à zeragem leva o saldo a -30', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  await save(handler, analystA, { exitTime: '18:30' });
  await reset(db, analystA);
  const result = await save(handler, analystA, { exitTime: null });
  assert.equal(result.payload.status, 'pending');
  assert.equal(result.payload.balanceMinutes, -30);
});

test('contribuições de Ana e Bia permanecem independentes', async () => {
  const db = makeDb([analystA, analystB]);
  const handler = createAttendancePutHandler(db);
  const ana = await save(handler, analystA, { exitTime: '19:00' });
  const bia = await save(handler, analystB, { entryTime: '09:00' });
  assert.equal(ana.payload.balanceMinutes, 60);
  assert.equal(bia.payload.balanceMinutes, -30);
  assert.equal(await currentBalance(db.client, analystA), 60);
  assert.equal(await currentBalance(db.client, analystB), -30);
});

test('três salvamentos completos idênticos não gravam linhas, revisão nem updated_at', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  const first = await save(handler, analystA, { exitTime: '19:00' });
  const linesAfterFirst = db.transactions.length;
  const rowBefore = db.attendance.get(`${analystA}:${date}`);
  for (let index = 0; index < 3; index += 1) {
    const repeat = await save(handler, analystA, { exitTime: '19:00' });
    assert.equal(repeat.statusCode, 200);
    assert.equal(repeat.payload.revision, rowBefore.revision);
    assert.equal(repeat.payload.updated_at, rowBefore.updated_at);
  }
  assert.equal(first.payload.revision, 1);
  assert.equal(db.transactions.length, linesAfterFirst);
});

test('entradas diferentes são registradas mesmo quando mantêm o mesmo saldo líquido', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  await save(handler, analystA, { entryTime: '08:30', exitTime: '18:00' });
  const firstRow = db.attendance.get(`${analystA}:${date}`);
  const linesBefore = db.transactions.length;
  const revised = await save(handler, analystA, { entryTime: '08:40', exitTime: '18:10' });
  const revisedRow = db.attendance.get(`${analystA}:${date}`);
  assert.equal(revised.payload.balanceMinutes, 0);
  assert.equal(revisedRow.revision, firstRow.revision + 1);
  assert.ok(db.transactions.length > linesBefore);
  assert.equal(db.transactions.slice(linesBefore).reduce((sum, row) => sum + row.amount_minutes, 0), 0);
});

test('intervalo skipped com horários fornecidos salva sem horários e conclui o dia com +90', async () => {
  const db = makeDb();
  const handler = createAttendancePutHandler(db);
  const result = await save(handler, analystA, {
    breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: true }],
  });
  assert.equal(result.payload.status, 'complete');
  assert.equal(result.payload.daily_balance_minutes, 90);
  assert.deepEqual(db.attendance.get(`${analystA}:${date}`).breaks, [{ key: 'lunch', skipped: true }]);
  assert.equal(result.payload.balanceMinutes, 90);
});

test('fake ledger rejeita zero e divergência de balance_after', async () => {
  const db = makeDb();
  await assert.rejects(() => db.client.query('INSERT INTO bank_transactions(', [analystA, 'manual_adjustment', date, 0, 0, 0, 'inválido', null, randomUUID(), null]), /amount_minutes <> 0/);
  await assert.rejects(() => db.client.query('INSERT INTO bank_transactions(', [analystA, 'manual_adjustment', date, 5, 0, 4, 'inválido', null, randomUUID(), null]), /balance_after = balance_before/);
});
