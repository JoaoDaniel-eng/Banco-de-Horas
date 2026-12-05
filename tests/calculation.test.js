import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAttendance, formatDaysAndHours, formatMinutes } from '../server/services/calculation.js';

const shifts = {
  1: { startTime: '08:00', endTime: '18:00', breaks: [{ key: 'morning', label: 'Café da manhã', plannedMinutes: 15 }, { key: 'lunch', label: 'Almoço', plannedMinutes: 90 }, { key: 'afternoon', label: 'Café da tarde', plannedMinutes: 15 }] },
  2: { startTime: '10:00', endTime: '19:30', breaks: [{ key: 'morning', label: 'Café da manhã', plannedMinutes: 15 }, { key: 'lunch', label: 'Almoço', plannedMinutes: 90 }, { key: 'afternoon', label: 'Café da tarde', plannedMinutes: 15 }] },
  3: { startTime: '12:00', endTime: '20:00', breaks: [{ key: 'morning', label: 'Café da manhã', plannedMinutes: 15 }, { key: 'afternoon', label: 'Café da tarde', plannedMinutes: 15 }] },
};
const scale2Marks = (morning = ['10:00', '10:15']) => [
  { key: 'morning', startTime: morning[0], endTime: morning[1] },
  { key: 'lunch', startTime: '12:00', endTime: '13:30' },
  { key: 'afternoon', startTime: '15:00', endTime: '15:15' },
];
const scale1Marks = [
  { key: 'morning', startTime: '10:00', endTime: '10:15' },
  { key: 'lunch', startTime: '12:00', endTime: '13:30' },
  { key: 'afternoon', startTime: '15:00', endTime: '15:15' },
];

test('turno 1: 08:00–18:00 com pausas previstas resulta em 8h e saldo zero', () => {
  const result = calculateAttendance({ entryTime: '08:00', exitTime: '18:00', shift: shifts[1], breaks: scale1Marks });
  assert.equal(result.minutesWorked, 480); assert.equal(result.plannedMinutes, 480); assert.equal(result.dailyBalanceMinutes, 0);
});

test('turno 2: atraso de 10 min e saída 10 min depois se compensam sem crédito duplicado', () => {
  const result = calculateAttendance({ entryTime: '10:10', exitTime: '19:40', shift: shifts[2], breaks: [{ key: 'morning', startTime: '10:20', endTime: '10:35' }, ...scale2Marks().slice(1)] });
  assert.equal(result.dailyBalanceMinutes, 0); assert.equal(result.components.reduce((sum, item) => sum + item.minutes, 0), 0);
});

test('intervalo de café reduzido em 5 min soma ao saldo uma única vez', () => {
  const result = calculateAttendance({ entryTime: '10:00', exitTime: '19:30', shift: shifts[2], breaks: scale2Marks(['10:00', '10:10']) });
  assert.equal(result.dailyBalanceMinutes, 5); assert.equal(result.components.reduce((sum, item) => sum + item.minutes, 0), 5);
});

test('turno 3 não contém almoço e pausas de 15 min não alteram saldo', () => {
  const marks = [{ key: 'morning', startTime: '13:00', endTime: '13:15' }, { key: 'afternoon', startTime: '16:00', endTime: '16:15' }];
  const result = calculateAttendance({ entryTime: '12:00', exitTime: '20:00', shift: shifts[3], breaks: marks });
  assert.equal(result.minutesWorked, 450); assert.equal(result.dailyBalanceMinutes, 0);
});

test('intervalos não informados não geram crédito automático e deixam o registro pendente', () => {
  const result = calculateAttendance({ entryTime: '08:00', exitTime: '18:00', shift: shifts[1], breaks: [] });
  assert.equal(result.complete, false); assert.equal(result.dailyBalanceMinutes, null);
});

test('café explicitamente não realizado gera somente 15 minutos de crédito', () => {
  const result = calculateAttendance({ entryTime: '10:00', exitTime: '19:30', shift: shifts[2], breaks: [{ key: 'morning', skipped: true }, ...scale2Marks().slice(1)] });
  assert.equal(result.dailyBalanceMinutes, 15);
});

test('desativar crédito de pausa afeta o saldo líquido, não só a classificação', () => {
  const result = calculateAttendance({ entryTime: '10:00', exitTime: '19:30', shift: shifts[2], breaks: scale2Marks(['10:00', '10:10']), rules: { creditUnusedBreaks: false } });
  assert.equal(result.dailyBalanceMinutes, 0);
});

test('converte 17 horas em 2 dias e 2 horas e preserva negativo', () => {
  assert.equal(formatDaysAndHours(1020), '2 dias e 2 horas'); assert.equal(formatDaysAndHours(-1020), '-2 dias e 2 horas');
  assert.equal(formatDaysAndHours(1350), '3 dias'); assert.equal(formatMinutes(-75), '-1h15');
});
