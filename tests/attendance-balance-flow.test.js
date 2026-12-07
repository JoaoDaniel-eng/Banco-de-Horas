import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBalanceChange, balanceResetDelta } from '../server/services/bank-balance.js';
import { recordAttendanceBalance } from '../server/services/attendance-balance.js';
import { makeAttendanceSaver, makeFakeBalanceDb, shifts, lunch } from './helpers/fake-balance-db.js';
import { calculateAttendance } from '../server/services/calculation.js';

const DAY = '2026-12-01';
const setup = () => { const db = makeFakeBalanceDb(); return { db, save: makeAttendanceSaver(db) }; };
const day = (save, over) => save({ analystId: 'ana', date: DAY, shift: shifts.e1, breaks: lunch('12:30', '14:00'), entryTime: '08:30', exitTime: '18:00', ...over });
const zero = async (db, analystId) => applyBalanceChange(db.client, analystId, balanceResetDelta(await db.balance(analystId)));

test('contabiliza, corrige e apaga horários sem acumular', async () => {
  const { db, save } = setup();
  assert.equal((await day(save)).balance, 0);
  assert.equal((await day(save, { exitTime: '19:00' })).balance, 60);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 30);
  assert.equal((await day(save, { exitTime: null })).balance, 0);
  assert.equal((await day(save, { entryTime: null, exitTime: null, breaks: [] })).balance, 0);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 30);
  assert.deepEqual([...db.balances.entries()], [['ana', 30]]);
});

test('zerar o saldo e salvar o mesmo dia de novo mantém o saldo zerado', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal(await db.balance('ana'), 0);
  const again = await day(save, { exitTime: '18:30' });
  assert.equal(again.unchanged, true);
  assert.equal(again.balance, 0);
});

test('recalcular a mesma contribuição diária após zeragem não reaplica o saldo', async () => {
  const db = makeFakeBalanceDb();
  const calculated = calculateAttendance({ entryTime: '08:30', exitTime: '18:30', shift: shifts.e1, breaks: lunch('12:30', '14:00') });
  await recordAttendanceBalance(db.client, { analystId: 'ana', previousContributionMinutes: 0, calculated });
  await zero(db, 'ana');
  const repeated = await recordAttendanceBalance(db.client, { analystId: 'ana', previousContributionMinutes: calculated.dailyBalanceMinutes, calculated });
  assert.equal(repeated.deltaMinutes, 0);
  assert.equal(await db.balance('ana'), 0);
});

test('zerar e corrigir a saída de +30 para +35 resulta em +5', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal((await day(save, { exitTime: '18:35' })).balance, 5);
});

test('ajuste manual não altera a contribuição diária anterior', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '19:00' });
  await applyBalanceChange(db.client, 'ana', 30);
  assert.equal(await db.balance('ana'), 90);
  assert.equal((await day(save, { exitTime: '18:30' })).balance, 60);
});

test('zerar e depois apagar a saída desconta a contribuição salva do dia', async () => {
  const { db, save } = setup();
  await day(save, { exitTime: '18:30' });
  await zero(db, 'ana');
  assert.equal((await day(save, { exitTime: null })).balance, -30);
});

test('salvar ponto idêntico não altera saldo nem revisão', async () => {
  const { db, save } = setup();
  const first = await day(save, { exitTime: '19:00' });
  for (let i = 0; i < 3; i += 1) {
    const again = await day(save, { exitTime: '19:00' });
    assert.equal(again.unchanged, true);
    assert.equal(again.balance, 60);
  }
  assert.equal(first.revision, 1);
  assert.equal(Object.hasOwn(db, 'rows'), false);
});

test('mudança real com mesmo saldo líquido salva a marcação sem histórico de alterações financeiras', async () => {
  const { db, save } = setup();
  await day(save, { entryTime: '08:30', exitTime: '18:00' });
  const changed = await day(save, { entryTime: '08:40', exitTime: '18:10' });
  assert.equal(changed.unchanged, false);
  assert.equal(changed.balance, 0);
  assert.equal(await db.balance('ana'), 0);
  assert.equal(db.balances.size, 0);
});

test('saldos de analistas são independentes e o cálculo diário continua correto', async () => {
  const { save } = setup();
  await day(save, { exitTime: '19:00' });
  const bia = await save({ analystId: 'bia', date: DAY, shift: shifts.e1, entryTime: '09:00', exitTime: '18:00', breaks: lunch('12:30', '14:00') });
  assert.equal(bia.balance, -30);
  const semAlmoco = await save({ analystId: 'caio', date: DAY, shift: shifts.e1, entryTime: '08:30', exitTime: '18:00', breaks: [{ key: 'lunch', skipped: true }] });
  assert.equal(semAlmoco.calculated.complete, true);
  assert.equal(semAlmoco.balance, 90);
});

test('corrigir ponto pendente remove a contribuição legada de +120 minutos', async () => {
  const { db, save } = setup();
  const correction = await day(save, { entryTime: '08:30', exitTime: null, breaks: [], legacyContributionMinutes: 120 });
  assert.equal(correction.calculated.complete, false);
  assert.equal(correction.deltaMinutes, -120);
  assert.equal(correction.balance, 0);
});
