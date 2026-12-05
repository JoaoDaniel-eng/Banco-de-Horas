import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDaysAndHours } from '../client/formatters.js';
import { dashboardChartEntries, neutralizeSpreadsheetText } from '../client/dashboard-utils.js';

test('formata saldo em dias e horas com unidade secundária e sinal negativo', () => {
  assert.equal(formatDaysAndHours(570), '1 dia e 2 horas');
  assert.equal(formatDaysAndHours(-570), '-1 dia e 2 horas');
  assert.equal(formatDaysAndHours(90), '1 hora e 30 min');
  assert.equal(formatDaysAndHours(0), '0 horas');
});

test('gráfico usa id do analista como chave e desambigua nomes homônimos', () => {
  const result = dashboardChartEntries([
    { id: 'a12345', name: 'João Silva', balanceMinutes: 60 },
    { id: 'b98765', name: 'João Ramos', balanceMinutes: -30 },
    { id: 'c22222', name: 'Maria Costa', balanceMinutes: 0 },
  ]);
  assert.deepEqual(result.map(({ id, name }) => ({ id, name })), [
    { id: 'a12345', name: 'João Silva' },
    { id: 'b98765', name: 'João Ramos' },
    { id: 'c22222', name: 'Maria' },
  ]);
});

test('exportação neutraliza texto iniciado por caracteres de fórmula sem alterar números', () => {
  for (const prefix of ['=', '+', '-', '@']) assert.equal(neutralizeSpreadsheetText(`${prefix}1+2`), `'${prefix}1+2`);
  assert.equal(neutralizeSpreadsheetText(-120), -120);
  assert.equal(neutralizeSpreadsheetText('João'), 'João');
});
