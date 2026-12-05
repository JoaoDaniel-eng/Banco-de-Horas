import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceResetMovement, appendMovement } from '../server/services/bank-ledger.js';
import { makeAttendanceSaver, makeFakeLedgerDb, shifts, lunch } from './helpers/fake-ledger-db.js';

const DAY = '2026-12-01';
const setup = () => { const db = makeFakeLedgerDb(); return { db, save: makeAttendanceSaver(db) }; };
const day = (save, over) => save({ analystId: 'ana', date: DAY, shift: shifts.e1, breaks: lunch('12:30', '14:00'), entryTime: '08:30', exitTime: '18:00', ...over });
const zero = async (db, analystId, date = '2026-12-02') => appendMovement(db.client, { analystId, ...balanceResetMovement(await db.balance(analystId), date) });

test('contabiliza, corrige e apaga horários sem acumular', async () => {
  const { db, save } = setup();
  assert.equal((await day(save)).balance, 0);
  assert.equal((await day(save, { exitTime: '19:00' })).balance, 60);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 30);
  assert.equal((await day(save, { exitTime: null })).balance, 0);
  assert.equal((await day(save, { entryTime: null, exitTime: null, breaks: [] })).balance, 0);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 30);
  assert.equal(db.rows.every((r, i) => i === 0 || r.balance_before === db.rows[i - 1].balance_after), true);
});

test('ERRO 1: zerar o saldo e salvar o mesmo dia de novo não devolve o saldo', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal(await db.balance('ana'), 0);
  const before = db.rows.length;
  const again = await day(save, { exitTime: '18:30' });
  assert.equal(again.balance, 0);
  assert.equal(db.rows.length, before);
});

test('ERRO 1 (sem a proteção de salvamento idêntico): o livro-razão também não recredita o dia', async () => {
  const { db, client } = (() => { const d = makeFakeLedgerDb(); return { db: d, client: d.client }; })();
  const { recordAttendanceLedger } = await import('../server/services/attendance-ledger.js');
  const { calculateAttendance } = await import('../server/services/calculation.js');
  const calc = calculateAttendance({ entryTime: '08:30', exitTime: '18:30', shift: shifts.e1, breaks: lunch('12:30', '14:00') });
  await recordAttendanceLedger(client, { analystId: 'ana', attendanceId: 'a1', date: DAY, calculated: calc });
  await zero(db, 'ana');
  await recordAttendanceLedger(client, { analystId: 'ana', attendanceId: 'a1', date: DAY, calculated: calc });
  assert.equal(await db.balance('ana'), 0);
});

test('ERRO 2: zerar e corrigir a saída de +30 para +35 resulta em +5', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal((await day(save, { exitTime: '18:35' })).balance, 5);
});

test('ERRO 3: ajuste manual com motivo "Zeragem do saldo…" não vira corte do cálculo', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '19:00' });
  await appendMovement(db.client, { analystId: 'ana', type: 'manual_adjustment', minutes: 30, date: DAY, reason: 'Zeragem do saldo anterior: bônus de 30 min' });
  assert.equal(await db.balance('ana'), 90);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 60);
});

test('zerar e depois apagar a saída de um dia anterior desconta o que o dia valia (comportamento documentado)', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal((await day(save, { exitTime: null })).balance, -30);
});

test('ERRO 8: salvar o mesmo valor várias vezes não cria linhas nem revisões', async () => {
  const { db, save } = setup();
  const first = await day(save, { exitTime: '19:00' });
  const rowsAfterFirst = db.rows.length;
  for (let i = 0; i < 3; i += 1) {
    const again = await day(save, { exitTime: '19:00' });
    assert.equal(again.unchanged, true);
    assert.equal(again.balance, 60);
  }
  assert.equal(db.rows.length, rowsAfterFirst);
  assert.equal(first.revision, 1);
});

test('mudança real (mesmo saldo líquido, decomposição diferente) ainda é registrada', async () => {
  const { db, save } = setup();
  await day(save, { entryTime: '08:30', exitTime: '18:00' });
  const rows = db.rows.length;
  const changed = await day(save, { entryTime: '08:40', exitTime: '18:10' });
  assert.equal(changed.unchanged, false);
  assert.equal(changed.balance, 0);
  assert.ok(db.rows.length > rows);
});

test('dois analistas não se misturam e sem almoço credita o intervalo', async () => {
  const { save } = setup();
  await day(save, { exitTime: '19:00' });
  const bia = await save({ analystId: 'bia', date: DAY, shift: shifts.e1, entryTime: '09:00', exitTime: '18:00', breaks: lunch('12:30', '14:00') });
  assert.equal(bia.balance, -30);
  const semAlmoco = await save({ analystId: 'caio', date: DAY, shift: shifts.e1, entryTime: '08:30', exitTime: '18:00', breaks: [{ key: 'lunch', skipped: true }] });
  assert.equal(semAlmoco.calculated.complete, true);
  assert.equal(semAlmoco.balance, 90);
});
