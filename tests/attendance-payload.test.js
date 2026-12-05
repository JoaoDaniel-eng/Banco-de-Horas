import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceDraftForShift,
  attendanceBreakDrafts,
  attendanceBreakPayload,
  attendanceDraftFromRecord,
  attendanceSavePayload,
  defaultLunchForStart,
  fillPlannedAttendanceTimes,
} from '../client/attendance-payload.js';

const shift = { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };

test('omite horários vazios das pausas e preserva a marcação skipped no payload', () => {
  const result = attendanceBreakPayload(
    [{ key: 'morning' }, { key: 'lunch' }],
    { morning: { startTime: '', endTime: '', skipped: false }, lunch: { startTime: '', endTime: '', skipped: true } },
  );
  assert.deepEqual(result, [
    { key: 'morning', skipped: false },
    { key: 'lunch', skipped: true },
  ]);
  assert.equal(JSON.stringify(result).includes('"startTime":""'), false);
});

test('hidrata skipped salvo e mantém horários limpos para almoço ignorado', () => {
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [
    { key: 'lunch', startTime: '12:30:00', endTime: '14:00:00', skipped: true },
  ]), { lunch: { startTime: '', endTime: '', skipped: true } });
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [], {
    lunch: { startTime: '12:00', endTime: '13:00', skipped: true },
  }), { lunch: { startTime: '', endTime: '', skipped: true } });
});

test('sugestões de almoço dependem do início da escala, mas não viram rascunho automaticamente', () => {
  assert.deepEqual(defaultLunchForStart('08:30'), { startTime: '12:30', endTime: '14:00' });
  assert.deepEqual(defaultLunchForStart('10:00'), { startTime: '14:00', endTime: '15:30' });
  assert.equal(defaultLunchForStart('12:00'), null);
  assert.deepEqual(attendanceBreakDrafts(shift.breaks), { lunch: { startTime: '', endTime: '', skipped: false } });
});

test('selecionar uma escala preenche entrada e saída vazias sem sobrescrever horários digitados', () => {
  assert.deepEqual(attendanceDraftForShift({ entryTime: '', exitTime: '' }, shift), {
    entryTime: '08:30',
    exitTime: '18:00',
    shiftTemplateId: '1',
  });
  assert.deepEqual(attendanceDraftForShift({ entryTime: '08:42', exitTime: '18:10' }, shift), {
    entryTime: '08:42',
    exitTime: '18:10',
    shiftTemplateId: '1',
  });
});

test('preencher horários previstos exige chamada explícita e não substitui marcações já informadas', () => {
  assert.deepEqual(fillPlannedAttendanceTimes({ entryTime: '', exitTime: '18:10', breaks: { lunch: { startTime: '', endTime: '', skipped: false } } }, shift), {
    entryTime: '08:30',
    exitTime: '18:10',
    breaks: { lunch: { startTime: '12:30', endTime: '14:00', skipped: false } },
  });
});

test('preencher horários previstos respeita a escolha explícita sem almoço', () => {
  assert.deepEqual(fillPlannedAttendanceTimes({ entryTime: '', exitTime: '', breaks: { lunch: { skipped: true } } }, shift), {
    entryTime: '08:30',
    exitTime: '18:00',
    breaks: { lunch: { startTime: '', endTime: '', skipped: true } },
  });
});

test('registro pendente reabre com campos vazios e preserva skipped', () => {
  const row = {
    attendance_id: 'attendance-1',
    shift_template_id: 1,
    entry_time: null,
    exit_time: null,
    breaks: [{ key: 'lunch', skipped: true }],
    shift_snapshot: shift,
  };
  assert.deepEqual(attendanceDraftFromRecord(row), {
    shiftTemplateId: '1',
    entryTime: '',
    exitTime: '',
    breaks: { lunch: { startTime: '', endTime: '', skipped: true } },
  });
});

test('escala atribuída sem marcação não converte horários planejados em ponto real', () => {
  const row = {
    attendance_id: null,
    shift_template_id: 1,
    entry_time: null,
    exit_time: null,
    breaks: [],
    shift_snapshot: shift,
  };
  assert.deepEqual(attendanceDraftFromRecord(row), {
    shiftTemplateId: '1',
    entryTime: '',
    exitTime: '',
    breaks: { lunch: { startTime: '', endTime: '', skipped: false } },
  });
});

test('agenda sem attendance preserva a cópia da escala atribuída quando o modelo muda', () => {
  const assignedSnapshot = { ...shift, startTime: '08:30', endTime: '18:00' };
  const changedTemplate = { ...shift, startTime: '09:00', endTime: '18:30' };
  const row = { attendance_id: null, shift_template_id: 1, entry_time: null, exit_time: null, breaks: [], shift_snapshot: assignedSnapshot };
  const result = attendanceDraftFromRecord(row, [changedTemplate]);
  assert.equal(result.entryTime, '');
  assert.equal(result.exitTime, '');
  assert.equal(result.shiftTemplateId, '1');
  assert.equal(assignedSnapshot.startTime, '08:30');
});

test('payload não reenvia a escala original nem substitui o snapshot histórico', () => {
  const row = { analyst_id: 'analyst-1', attendance_id: 'attendance-1', shift_template_id: 1, shift_snapshot: shift };
  const draft = { shiftTemplateId: '1', entryTime: '08:30', exitTime: '18:00', breaks: { lunch: { startTime: '12:30', endTime: '14:00' } } };
  assert.deepEqual(attendanceSavePayload(row, draft, shift, '2026-12-05'), {
    date: '2026-12-05', analystId: 'analyst-1',
    body: { entryTime: '08:30', exitTime: '18:00', breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: false }] },
  });
});

test('payload inclui a escala quando o gerente escolhe outra explicitamente', () => {
  const nextShift = { id: 2, startTime: '10:00', endTime: '19:30', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
  const result = attendanceSavePayload({ analyst_id: 'analyst-1', attendance_id: 'attendance-1', shift_snapshot: shift }, { shiftTemplateId: '2', entryTime: '', exitTime: '', breaks: {} }, nextShift, '2026-12-05');
  assert.equal(result.body.shiftTemplateId, 2);
  assert.equal(result.body.changeShift, true);
});
