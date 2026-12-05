import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBreakPayload, attendanceDraftFromRecord, fillMissingAttendanceTimes } from '../client/attendance-payload.js';

test('omite horários vazios das pausas para passar a validação HH:mm do servidor', () => {
  const result = attendanceBreakPayload(
    [{ key: 'morning' }, { key: 'lunch' }],
    { morning: { startTime: '', endTime: '', skipped: false }, lunch: { startTime: '12:00', endTime: '13:00', skipped: false } },
  );
  assert.deepEqual(result, [
    { key: 'morning', skipped: false },
    { key: 'lunch', startTime: '12:00', endTime: '13:00', skipped: false },
  ]);
  assert.equal(JSON.stringify(result).includes('"startTime":""'), false);
});

test('predefine o almoço conforme entrada e ignora pausas de café antigas', async () => {
  const { attendanceBreakDrafts, defaultLunchForStart } = await import('../client/attendance-payload.js');
  const plans = [{ key: 'lunch' }];
  assert.deepEqual(defaultLunchForStart('08:30'), { startTime: '12:30', endTime: '14:00' });
  assert.deepEqual(defaultLunchForStart('10:00'), { startTime: '14:00', endTime: '15:30' });
  assert.equal(defaultLunchForStart('12:00'), null);
  assert.deepEqual(attendanceBreakDrafts(plans, [
    { key: 'morning', startTime: '10:00', endTime: '10:15' },
  ], {}, '08:30'), { lunch: { startTime: '12:30', endTime: '14:00', skipped: false } });
  assert.deepEqual(attendanceBreakDrafts([], [], {}, '12:00'), {});
});

test('preserva valores salvos ou rascunhos editados em vez do almoço padrão', async () => {
  const { attendanceBreakDrafts } = await import('../client/attendance-payload.js');
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [{ key: 'lunch', startTime: '13:00:00', endTime: '14:30:00' }], {}, '10:00'), {
    lunch: { startTime: '13:00', endTime: '14:30', skipped: false },
  });
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [], { lunch: { startTime: '', endTime: '' } }, '10:00'), {
    lunch: { startTime: '', endTime: '', skipped: false },
  });
});

test('marcações apagadas continuam vazias após reabrir um registro pendente', () => {
  const row = {
    attendance_id: 'attendance-1',
    shift_template_id: 1,
    entry_time: null,
    exit_time: null,
    breaks: [{ key: 'lunch' }],
    shift_snapshot: { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  };
  assert.deepEqual(attendanceDraftFromRecord(row), {
    shiftTemplateId: '1',
    entryTime: '',
    exitTime: '',
    breaks: { lunch: { startTime: '', endTime: '', skipped: false } },
  });
});

test('uma escala ainda sem marcação mostra os horários previstos como ponto de partida', () => {
  const row = {
    attendance_id: null,
    shift_template_id: 1,
    entry_time: null,
    exit_time: null,
    breaks: [],
    shift_snapshot: { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] },
  };
  assert.deepEqual(attendanceDraftFromRecord(row), {
    shiftTemplateId: '1',
    entryTime: '08:30',
    exitTime: '18:00',
    breaks: { lunch: { startTime: '12:30', endTime: '14:00', skipped: false } },
  });
});

test('selecionar uma escala preenche horários vazios sem substituir marcações informadas', () => {
  assert.deepEqual(fillMissingAttendanceTimes({ entryTime: '', exitTime: '18:10' }, { startTime: '08:30', endTime: '18:00' }), {
    entryTime: '08:30',
    exitTime: '18:10',
  });
});
