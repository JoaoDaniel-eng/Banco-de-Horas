import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCurrentAttendance } from '../server/services/dashboard-summary.js';

const shift = { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
const mark = (entry_time, exit_time) => ({
  status: 'complete', entry_time, exit_time, shift_snapshot: shift,
  breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: false }],
});

test('dashboard calcula extras e atrasos do estado atual após edição da marcação', () => {
  const original = mark('08:30', '18:30');
  const edited = mark('08:40', '18:10');
  const result = summarizeCurrentAttendance([edited, mark('08:30', '18:00')]);
  assert.deepEqual(result, { overtimeMinutes: 10, lateMinutes: 10 });
  assert.notEqual(original.exit_time, edited.exit_time);
});

test('dashboard ignora registros pendentes e tolera JSON serializado', () => {
  const complete = mark('08:30', '18:10');
  const result = summarizeCurrentAttendance([
    { ...complete, status: 'pending' },
    { ...complete, shift_snapshot: JSON.stringify(shift), breaks: JSON.stringify(complete.breaks) },
  ]);
  assert.deepEqual(result, { overtimeMinutes: 10, lateMinutes: 0 });
});
