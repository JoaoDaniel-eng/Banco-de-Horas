import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceChartDomain } from '../client/balance-chart.js';

test('saldo só negativo mantém o zero perto da base em vez de no meio', () => {
  const [minimum, maximum] = balanceChartDomain([-0.5, 0, 0, 0]);
  assert.deepEqual([minimum, maximum], [-0.6, 2]);
  assert.ok(-minimum / (maximum - minimum) < 0.25);
});

test('saldo só positivo começa no zero da base', () => {
  assert.deepEqual(balanceChartDomain([0, 0.5, 0]), [0, 0.6]);
});

test('saldos positivos e negativos usam um domínio linear que inclui os dois sinais', () => {
  assert.deepEqual(balanceChartDomain([-1, 1]), [-1.2, 1.2]);
});
