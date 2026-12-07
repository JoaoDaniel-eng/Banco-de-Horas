import test from 'node:test';
import assert from 'node:assert/strict';
import { claimRequestKey } from '../server/services/request-deduplication.js';

test('chave idempotente é uma reserva temporária sem dados financeiros', async () => {
  const statements = [];
  const client = {
    async query(sql, values) {
      statements.push({ sql, values });
      if (sql.startsWith('INSERT INTO request_deduplication')) return { rows: [{ idempotency_key: values[0] }] };
      return { rows: [] };
    },
  };
  assert.equal(await claimRequestKey(client, 'request-key'), true);
  assert.match(statements[0].sql, /DELETE FROM request_deduplication WHERE expires_at <= now\(\)/);
  assert.match(statements[1].sql, /ON CONFLICT\(idempotency_key\) DO NOTHING/);
  assert.doesNotMatch(statements[1].sql, /balance|amount|reason|analyst|response/i);
  assert.deepEqual(statements[1].values, ['request-key']);
});

test('repetição da mesma chave é recusada', async () => {
  const client = { query: async (sql) => sql.startsWith('INSERT INTO request_deduplication') ? { rows: [] } : { rows: [] } };
  assert.equal(await claimRequestKey(client, 'already-used'), false);
});
