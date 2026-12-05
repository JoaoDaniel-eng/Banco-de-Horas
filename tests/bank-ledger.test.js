import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceContributionSinceLastReset, balanceResetMovement } from '../server/services/bank-ledger.js';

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

test('contribuições antigas de ponto são isoladas pelo último reset', async () => {
  let queryText = '';
  let queryValues = [];
  const client = { query: async (sql, values) => {
    queryText = sql;
    queryValues = values;
    return { rows: [
      { movement_type: 'reversal', amount_minutes: -30 },
      { movement_type: 'credit', amount_minutes: 60 },
      { movement_type: 'debit', amount_minutes: -10 },
      { movement_type: 'reversal', amount_minutes: -50 },
      { movement_type: 'debit', amount_minutes: -15 },
    ] };
  } };
  assert.equal(await attendanceContributionSinceLastReset(client, 'analyst-id', 'attendance-id'), -15);
  assert.deepEqual(queryValues, ['analyst-id', 'attendance-id']);
  assert.match(queryText, /MAX\(reset\.created_at\)/);
  assert.match(queryText, /reason LIKE 'Zeragem do saldo%'/);
  assert.match(queryText, /ORDER BY source\.created_at ASC/);
});

test('rejeita saldo fracionário e data malformada', () => {
  assert.throws(() => balanceResetMovement(1.5, '2026-12-05'));
  assert.throws(() => balanceResetMovement(120, '2026/12/05'));
});
