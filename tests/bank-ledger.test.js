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

test('contribuição do ponto usa uma consulta SUM sem corte por zeragem ou texto do motivo', async () => {
  let queryText = '';
  let queryValues = [];
  const client = { query: async (sql, values) => {
    queryText = sql;
    queryValues = values;
    return { rows: [{ total: '60' }] };
  } };
  assert.equal(await attendanceContribution(client, 'analyst-id', 'attendance-id'), 60);
  assert.deepEqual(queryValues, ['analyst-id', 'attendance-id']);
  assert.match(queryText, /COALESCE\(SUM\(amount_minutes\),0\)::int AS total/);
  assert.doesNotMatch(queryText, /MAX\(reset\.created_at\)/);
  assert.doesNotMatch(queryText, /reason LIKE 'Zeragem do saldo%'/);
  assert.match(queryText, /source_attendance_id=\$2/);
});

test('contribuição total do ponto inclui compensações anteriores mesmo após zeragem', async () => {
  const client = { query: async () => ({ rows: [{ total: 60 }] }) };
  const priorContribution = await attendanceContribution(client, 'analyst-id', 'attendance-id');
  const reset = balanceResetMovement(60, '2026-12-05');
  const newAttendanceContribution = 65;
  assert.equal(priorContribution, 60);
  assert.equal(reset.minutes, -60);
  assert.equal(60 + reset.minutes - priorContribution + newAttendanceContribution, 5);
});

test('rejeita saldo fracionário e data malformada', () => {
  assert.throws(() => balanceResetMovement(1.5, '2026-12-05'));
  assert.throws(() => balanceResetMovement(120, '2026/12/05'));
});
