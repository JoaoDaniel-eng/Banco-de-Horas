import test from 'node:test';
import assert from 'node:assert/strict';
import { processExpiredObjectBatches } from '../scripts/backup-retention.js';

test('falha ao atualizar status de lote expirado não interrompe lotes subsequentes', async () => {
  const deleted = [];
  const marked = [];
  const warnings = [];
  await processExpiredObjectBatches(['a', 'b', 'c', 'd', 'e'], {
    batchSize: 2,
    deleteBatch: async (keys) => { deleted.push([...keys]); },
    markExpired: async (keys) => { marked.push([...keys]); if (keys[0] === 'a') throw new Error('constraint ausente'); },
    warn: (message) => warnings.push(message),
  });
  assert.deepEqual(deleted, [['a', 'b'], ['c', 'd'], ['e']]);
  assert.deepEqual(marked, [['a', 'b'], ['c', 'd'], ['e']]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /constraint ausente/);
});
