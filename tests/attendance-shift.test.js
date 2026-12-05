import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAttendanceShift } from '../server/services/attendance-shift.js';

const saved = { id: 1, name: 'Escala original', startTime: '08:30', endTime: '18:00', breaks: [] };
const nextTemplate = { id: 2, name: 'Outra escala', startTime: '10:00', endTime: '19:30', breaks: [] };

test('mantém o snapshot histórico ao editar marcação após mudança do template atual', () => {
  const result = resolveAttendanceShift({
    attendanceSnapshot: saved,
    scheduleSnapshot: nextTemplate,
    scheduleShiftTemplateId: 2,
  });
  assert.equal(result.snapshot, saved);
  assert.equal(result.snapshot.startTime, '08:30');
  assert.equal(result.shiftTemplateId, 1);
  assert.equal(result.changed, false);
});

test('troca snapshot somente quando a escala é explicitamente diferente', () => {
  const result = resolveAttendanceShift({
    attendanceSnapshot: saved,
    requestedShiftTemplateId: 2,
    selectedTemplateSnapshot: nextTemplate,
  });
  assert.equal(result.snapshot, nextTemplate);
  assert.equal(result.changed, true);
});

test('folga exige troca explícita de escala para aceitar marcação', () => {
  assert.deepEqual(resolveAttendanceShift({ scheduleIsDayOff: true }), { conflict: 'day_off' });
  assert.equal(resolveAttendanceShift({ scheduleIsDayOff: true, requestedShiftTemplateId: 2, selectedTemplateSnapshot: nextTemplate }).snapshot, nextTemplate);
});
