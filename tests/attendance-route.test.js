import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBalanceChange, balanceResetDelta, currentBalance } from '../server/services/bank-balance.js';
import { attendanceBalanceDelta } from '../server/services/attendance-balance.js';

function makeClient(initial = {}) {
  const balances = new Map(Object.entries(initial));
  return {
    balances,
    async query(sql, values = []) {
      if (sql.startsWith('SELECT balance_minutes FROM analysts')) return { rows: [{ balance_minutes: balances.get(values[0]) ?? 0 }] };
      if (sql.startsWith('UPDATE analysts SET balance_minutes')) {
        const next = (balances.get(values[0]) ?? 0) + values[1];
        balances.set(values[0], next);
        return { rows: [{ balance_minutes: next }] };
      }
      throw new Error(`SQL não esperado: ${sql}`);
    },
  };
}

test('saldo persistente é atualizado sem armazenar movimentos', async () => {
  const client = makeClient({ ana: 30 });
  assert.equal(await currentBalance(client, 'ana'), 30);
  assert.equal(await applyBalanceChange(client, 'ana', 10), 40);
  assert.equal(await applyBalanceChange(client, 'ana', -15), 25);
  assert.equal(client.balances.get('ana'), 25);
});

test('zeragem e diferença de ponto preservam o saldo esperado', async () => {
  const client = makeClient({ ana: 30 });
  await applyBalanceChange(client, 'ana', balanceResetDelta(await currentBalance(client, 'ana')));
  assert.equal(await currentBalance(client, 'ana'), 0);
  const delta = attendanceBalanceDelta(30, { complete: true, dailyBalanceMinutes: 35 });
  await applyBalanceChange(client, 'ana', delta);
  assert.equal(await currentBalance(client, 'ana'), 5);
});

test('analistas têm saldos independentes', async () => {
  const client = makeClient();
  await applyBalanceChange(client, 'ana', 60);
  await applyBalanceChange(client, 'bia', -30);
  assert.equal(await currentBalance(client, 'ana'), 60);
  assert.equal(await currentBalance(client, 'bia'), -30);
});
