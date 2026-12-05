import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAttendance, formatDaysAndHours, formatMinutes } from '../server/services/calculation.js';

const shifts = {
  1: { startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  2: { startTime: '10:00', endTime: '19:30', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  3: { startTime: '12:00', endTime: '20:00', breaks: [] },
};

test('Escala 1: 08:30–18:00 com almoço e café fixo resulta em 7h30 e saldo zero', () => {
  const result = calculateAttendance({ entryTime: '08:30', exitTime: '18:00', shift: shifts[1], breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00' }] });
  assert.equal(result.minutesWorked, 450);
  assert.equal(result.plannedMinutes, 450);
  assert.equal(result.dailyBalanceMinutes, 0);
});

test('Escala 2: atraso e saída posterior de 10 min se compensam sem crédito duplicado', () => {
  const result = calculateAttendance({ entryTime: '10:10', exitTime: '19:40', shift: shifts[2], breaks: [{ key: 'lunch', startTime: '14:00', endTime: '15:30' }] });
  assert.equal(result.dailyBalanceMinutes, 0);
  assert.equal(result.components.reduce((sum, item) => sum + item.minutes, 0), 0);
});

test('almoço reduzido em 5 min soma ao saldo uma única vez', () => {
  const result = calculateAttendance({ entryTime: '10:00', exitTime: '19:30', shift: shifts[2], breaks: [{ key: 'lunch', startTime: '14:00', endTime: '15:25' }] });
  assert.equal(result.dailyBalanceMinutes, 5);
  assert.equal(result.components.reduce((sum, item) => sum + item.minutes, 0), 5);
});

test('Escala 3 desconta o café fixo, sem criar marcação visível', () => {
  const result = calculateAttendance({ entryTime: '12:00', exitTime: '20:00', shift: shifts[3], breaks: [] });
  assert.equal(result.minutesWorked, 450);
  assert.equal(result.plannedMinutes, 450);
  assert.equal(result.dailyBalanceMinutes, 0);
});

test('almoço não informado mantém a marcação pendente e não altera o saldo', () => {
  const result = calculateAttendance({ entryTime: '08:30', exitTime: '18:00', shift: shifts[1], breaks: [] });
  assert.equal(result.complete, false);
  assert.equal(result.dailyBalanceMinutes, null);
});

test('almoço acima do previsto gera débito líquido sem duplicidade', () => {
  const result = calculateAttendance({ entryTime: '08:30', exitTime: '18:00', shift: shifts[1], breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:05' }] });
  assert.equal(result.dailyBalanceMinutes, -5);
  assert.equal(result.components.reduce((sum, item) => sum + item.minutes, 0), -5);
});

test('desativar crédito de intervalo afeta o saldo líquido, não só a classificação', () => {
  const result = calculateAttendance({ entryTime: '10:00', exitTime: '19:30', shift: shifts[2], breaks: [{ key: 'lunch', startTime: '14:00', endTime: '15:25' }], rules: { creditUnusedBreaks: false } });
  assert.equal(result.dailyBalanceMinutes, 0);
});

test('converte 17 horas em 2 dias e 2 horas e preserva saldo negativo', () => {
  assert.equal(formatDaysAndHours(1020), '2 dias e 2 horas');
  assert.equal(formatDaysAndHours(-1020), '-2 dias e 2 horas');
  assert.equal(formatDaysAndHours(1350), '3 dias');
  assert.equal(formatMinutes(-75), '-1h15');
});
