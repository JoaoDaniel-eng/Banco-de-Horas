import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWeeklyDistribution } from '../client/settings-utils.js';

test('aceita objeto ou texto JSON de distribuição semanal', () => {
  assert.deepEqual(parseWeeklyDistribution('{"seg":480}'), { seg: 480 });
  assert.deepEqual(parseWeeklyDistribution({ seg: 480 }), { seg: 480 });
  assert.deepEqual(parseWeeklyDistribution(''), {});
});

test('JSON malformado ou tipo inválido usa mensagem estável em português', () => {
  for (const value of ['{', '[]', 'null', '"texto"']) {
    assert.throws(() => parseWeeklyDistribution(value), (error) => error.code === 'invalid_weekly_distribution' && error.message === 'A distribuição semanal deve ser JSON válido (ex.: {"seg": 480}).');
  }
});
