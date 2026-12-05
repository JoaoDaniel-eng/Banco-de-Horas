import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('migration 003 remove a constraint anterior condicionalmente e aceita expired', async () => {
  const sql = await readFile(path.join(root, 'server/db/migrations/003_backup_expired_status.sql'), 'utf8');
  assert.match(sql, /DROP CONSTRAINT IF EXISTS backup_runs_status_check/i);
  assert.match(sql, /ADD CONSTRAINT backup_runs_status_check/i);
  assert.match(sql, /'running'\s*,\s*'succeeded'\s*,\s*'failed'\s*,\s*'expired'/i);
});
