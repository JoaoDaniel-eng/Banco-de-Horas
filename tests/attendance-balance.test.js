import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBalanceDelta } from '../server/services/attendance-balance.js';

test('apagar uma marcação completa subtrai a contribuição anterior', () => {
  assert.equal(attendanceBalanceDelta(35, { complete: false, dailyBalanceMinutes: null }), -35);
});

test('recalcular substitui a contribuição anterior pelo novo saldo diário', () => {
  assert.equal(attendanceBalanceDelta(-20, { complete: true, dailyBalanceMinutes: 5 }), 25);
});

test('repetir o mesmo saldo diário não altera o saldo persistido', () => {
  assert.equal(attendanceBalanceDelta(30, { complete: true, dailyBalanceMinutes: 30 }), 0);
});

test('saldo diário pendente contribui com zero', () => {
  assert.equal(attendanceBalanceDelta(0, { complete: false, dailyBalanceMinutes: null }), 0);
});

test('rejeita contribuição anterior ou resultado calculado inválido', () => {
  assert.throws(() => attendanceBalanceDelta(1.5, { complete: false, dailyBalanceMinutes: null }));
  assert.throws(() => attendanceBalanceDelta(0, { complete: true, dailyBalanceMinutes: null }));
});
