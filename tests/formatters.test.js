import test from 'node:test';
import assert from 'node:assert/strict';
import { minutesLabel } from '../client/formatters.js';

test('formata saldo negativo com hífen ASCII', () => {
  assert.equal(minutesLabel(-2220), '-37h00');
  assert.equal(minutesLabel(-45), '-0h45');
});

test('formata saldo positivo e inválido sem alterar a unidade', () => {
  assert.equal(minutesLabel(65), '1h05');
  assert.equal(minutesLabel('inválido'), '—');
});
