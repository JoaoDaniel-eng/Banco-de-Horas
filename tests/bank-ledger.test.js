import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceContribution, balanceResetMovement } from '../server/services/bank-ledger.js';

test('saldo positivo é compensado por movimento negativo até zero', () => {
  assert.deepEqual(balanceResetMovement(120, '2026-12-05'), {
    type: 'manual_adjustment',
    minutes: -120,
    date: '2026-12-05',
    reason: 'Zeragem do saldo solicitada pelo gerente.',
  });
});

test('saldo negativo é compensado por movimento positivo até zero', () => {
  assert.equal(balanceResetMovement(-2220, '2026-12-05').minutes, 2220);
});

test('saldo já zerado não cria movimento inválido', () => {
  assert.equal(balanceResetMovement(0, '2026-12-05'), null);
});

test('contribuição do ponto soma todos os lançamentos do dia, sem corte por zeragem nem texto de motivo', async () => {
  let queryText = '';
  let queryValues = [];
  const client = { query: async (sql, values) => { queryText = sql; queryValues = values; return { rows: [{ total: 35 }] }; } };
  assert.equal(await attendanceContribution(client, 'analyst-id', 'attendance-id'), 35);
  assert.deepEqual(queryValues, ['analyst-id', 'attendance-id']);
  assert.match(queryText, /SUM\(amount_minutes\)/);
  assert.match(queryText, /source_attendance_id=\$2/);
  assert.doesNotMatch(queryText, /reason|reset|LIKE/i);
});

test('rejeita saldo fracionário e data malformada', () => {
  assert.throws(() => balanceResetMovement(1.5, '2026-12-05'));
  assert.throws(() => balanceResetMovement(120, '2026/12/05'));
});
