import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewVersionAvailable } from '../client/version-check.js';
import { appVersion } from '../server/services/version.js';

test('aviso de atualização só aparece quando a versão do servidor mudou', () => {
  assert.equal(isNewVersionAvailable('abc123', 'abc123'), false);
  assert.equal(isNewVersionAvailable('abc123', 'def456'), true);
  assert.equal(isNewVersionAvailable('', 'def456'), false);
  assert.equal(isNewVersionAvailable('abc123', ''), false);
  assert.equal(isNewVersionAvailable(null, 'def456'), false);
});

test('versão da implantação é uma string estável e não vazia', () => {
  const version = appVersion();
  assert.equal(typeof version, 'string');
  assert.ok(version.length > 0);
  assert.equal(appVersion(), version);
});
