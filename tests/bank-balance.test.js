import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBalanceChange, balanceResetDelta, currentBalance, leaveDayDelta } from '../server/services/bank-balance.js';

function fakeClient(initialBalance = 0) {
  let balance = initialBalance;
  const queries = [];
  return {
    queries,
    query: async (sql, values) => {
      queries.push({ sql, values });
      if (sql.startsWith('SELECT balance_minutes')) return { rows: [{ balance_minutes: balance }] };
      if (sql.startsWith('UPDATE analysts SET balance_minutes')) { balance += values[1]; return { rows: [{ balance_minutes: balance }] }; }
      throw new Error(`unexpected SQL: ${sql}`);
    },
  };
}

test('saldo atual vem de analysts.balance_minutes', async () => {
  const client = fakeClient(120);
  assert.equal(await currentBalance(client, 'analyst-id'), 120);
  assert.match(client.queries[0].sql, /SELECT balance_minutes FROM analysts/);
  assert.doesNotMatch(client.queries[0].sql, /bank_transactions/);
});

test('zeragem positiva ou negativa retorna delta para saldo zero', () => {
  assert.equal(balanceResetDelta(120), -120);
  assert.equal(balanceResetDelta(-2220), 2220);
  assert.equal(balanceResetDelta(0), 0);
  assert.throws(() => balanceResetDelta(1.5));
});

test('aplica somente delta e não grava histórico ou motivo', async () => {
  const client = fakeClient(75);
  assert.equal(await applyBalanceChange(client, 'analyst-id', -25), 50);
  assert.match(client.queries[0].sql, /UPDATE analysts SET balance_minutes=balance_minutes\+\$2/);
  assert.deepEqual(client.queries[0].values, ['analyst-id', -25]);
  assert.doesNotMatch(client.queries[0].sql, /bank_transactions|reason|history/i);
});

test('compensa um dia de folga somente quando o saldo supera um dia configurado', () => {
  assert.equal(leaveDayDelta(451, 450), -450);
  assert.equal(leaveDayDelta(450, 450), null);
  assert.equal(leaveDayDelta(449, 450), null);
  assert.equal(leaveDayDelta(0, 450), null);
  assert.equal(leaveDayDelta(-120, 450), null);
  assert.equal(leaveDayDelta(961, 480), -480);
  assert.throws(() => leaveDayDelta(961, 0));
  assert.throws(() => leaveDayDelta(961, 450.5));
  assert.throws(() => leaveDayDelta(1.5, 450));
});
