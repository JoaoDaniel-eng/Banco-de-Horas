import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceLedgerChanges } from '../server/services/attendance-ledger.js';

test('apagar uma marcação completa compensa toda a contribuição anterior no banco', () => {
  const pending = { complete: false, components: [] };
  const changes = attendanceLedgerChanges(35, pending, '2026-12-05');
  assert.deepEqual(changes, [{
    type: 'reversal',
    minutes: -35,
    reason: 'Compensação da marcação anterior (2026-12-05)',
  }]);
  assert.equal(35 + changes.reduce((sum, item) => sum + item.minutes, 0), 0);
});

test('recalcular substitui o saldo anterior pelo novo, sem reverter toda a trilha repetidamente', () => {
  const revised = {
    complete: true,
    components: [
      { type: 'late', minutes: -10, label: 'Atraso na entrada' },
      { type: 'overtime', minutes: 15, label: 'Trabalho após o fim previsto' },
    ],
  };
  const changes = attendanceLedgerChanges(-20, revised, '2026-12-05');
  assert.deepEqual(changes.map(({ type, minutes }) => [type, minutes]), [
    ['reversal', 20],
    ['late', -10],
    ['overtime', 15],
  ]);
  assert.equal(-20 + changes.reduce((sum, item) => sum + item.minutes, 0), 5);
});

test('saldo anterior zero não cria movimento de compensação', () => {
  assert.deepEqual(attendanceLedgerChanges(0, { complete: false, components: [] }, '2026-12-05'), []);
});

test('rejeita contribuição anterior não inteira', () => {
  assert.throws(() => attendanceLedgerChanges(1.5, { complete: false, components: [] }, '2026-12-05'));
});
