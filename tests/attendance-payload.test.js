import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBreakDrafts, attendanceBreakPayload, attendanceDraftFromRecord, defaultLunchForStart, draftAfterShiftChange, scheduledDraft } from '../client/attendance-payload.js';
import { calculateAttendance } from '../server/services/calculation.js';

const e1 = { id: 1, name: 'Primeiro Horário', startTime: '08:36', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '11:00', endTime: '12:00' }] };
const novoDia = { attendance_id: null, shift_template_id: 1, entry_time: null, exit_time: null, breaks: [], shift_snapshot: e1 };
const calc = (draft) => calculateAttendance({ shift: e1, entryTime: draft.entryTime || null, exitTime: draft.exitTime || null, breaks: attendanceBreakPayload(e1.breaks, draft.breaks) });

test('omite horários vazios das pausas para passar a validação HH:mm do servidor', () => {
  const result = attendanceBreakPayload([{ key: 'morning' }, { key: 'lunch' }], { morning: { startTime: '', endTime: '', skipped: false }, lunch: { startTime: '12:00', endTime: '13:00', skipped: false } });
  assert.deepEqual(result, [{ key: 'morning', skipped: false }, { key: 'lunch', startTime: '12:00', endTime: '13:00', skipped: false }]);
  assert.equal(JSON.stringify(result).includes('"startTime":""'), false);
});

test('dia sem ponto salvo abre com entrada, saída e almoço previstos já preenchidos para salvar sozinho', () => {
  assert.deepEqual(attendanceDraftFromRecord(novoDia, [e1]), {
    shiftTemplateId: '1', entryTime: '08:36', exitTime: '18:00',
    breaks: { lunch: { startTime: '11:00', endTime: '12:00', skipped: false } }, scheduledFill: true,
  });
});

test('escolher a escala num dia sem ponto preenche os horários previstos, que continuam editáveis', () => {
  const draft = draftAfterShiftChange({}, e1, { hasSavedMark: false });
  assert.deepEqual([draft.shiftTemplateId, draft.entryTime, draft.exitTime, draft.scheduledFill], ['1', '08:36', '18:00', true]);
  assert.equal(calc(draft).complete, true);
  assert.equal(calc(draft).dailyBalanceMinutes, 0);
  const editado = { ...draft, entryTime: '08:51', scheduledFill: false };
  assert.equal(calc(editado).dailyBalanceMinutes, -15);
});

test('trocar de escala antes de salvar substitui os horários previstos pelos da nova escala', () => {
  const e3 = { id: 3, name: 'Escala 3', startTime: '10:36', endTime: '20:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '13:00', endTime: '14:00' }] };
  const trocado = draftAfterShiftChange(draftAfterShiftChange({}, e1), e3);
  assert.deepEqual([trocado.shiftTemplateId, trocado.entryTime, trocado.exitTime], ['3', '10:36', '20:00']);
  assert.deepEqual(trocado.breaks.lunch, { startTime: '13:00', endTime: '14:00', skipped: false });
});

test('trocar de escala com ponto salvo preenche entrada, saída e almoço previstos da nova escala', () => {
  const salvo = { shiftTemplateId: '1', entryTime: '08:36', exitTime: '', breaks: { lunch: { startTime: '11:00', endTime: '12:00', skipped: false } } };
  const e2 = { id: 2, name: 'Escala 2', startTime: '10:06', endTime: '19:30', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '12:00', endTime: '13:00' }] };
  const draft = draftAfterShiftChange(salvo, e2);
  assert.deepEqual([draft.shiftTemplateId, draft.entryTime, draft.exitTime, draft.scheduledFill], ['2', '10:06', '19:30', true]);
  assert.deepEqual(draft.breaks.lunch, { startTime: '12:00', endTime: '13:00', skipped: false });
});

test('rascunho já digitado (cache) não é sobrescrito pelos horários previstos ao reabrir o dia', () => {
  const cache = { shiftTemplateId: '1', entryTime: '09:00', exitTime: '', breaks: { lunch: { startTime: '', endTime: '', skipped: false } } };
  const draft = attendanceDraftFromRecord(novoDia, [e1], cache);
  assert.deepEqual([draft.entryTime, draft.exitTime, draft.scheduledFill], ['09:00', '', undefined]);
});

test('"Usar horários previstos" preenche entrada, saída e almoço padrão para salvar de novo', () => {
  assert.deepEqual(scheduledDraft(e1), { entryTime: '08:36', exitTime: '18:00', breaks: { lunch: { startTime: '11:00', endTime: '12:00', skipped: false } } });
  assert.equal(calc(scheduledDraft(e1)).dailyBalanceMinutes, 0);
  assert.deepEqual(scheduledDraft({ startTime: '10:36', endTime: '20:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60 }] }), { entryTime: '10:36', exitTime: '20:00', breaks: { lunch: { startTime: '13:00', endTime: '14:00', skipped: false } } });
});

test('almoço padrão por entrada continua disponível para a dica visual', () => {
  assert.deepEqual(defaultLunchForStart('08:36'), { startTime: '11:00', endTime: '12:00' });
  assert.deepEqual(defaultLunchForStart('10:06'), { startTime: '12:00', endTime: '13:00' });
  assert.deepEqual(defaultLunchForStart('10:36'), { startTime: '13:00', endTime: '14:00' });
  assert.equal(defaultLunchForStart('12:00'), null);
});

test('ERRO 7: "Sem almoço" envia skipped:true sem horários e fecha o dia com crédito do intervalo', () => {
  const draft = { entryTime: '08:36', exitTime: '18:00', breaks: { lunch: { startTime: '11:00', endTime: '12:00', skipped: true } } };
  assert.deepEqual(attendanceBreakPayload(e1.breaks, draft.breaks), [{ key: 'lunch', skipped: true }]);
  const result = calc(draft);
  assert.equal(result.complete, true);
  assert.equal(result.dailyBalanceMinutes, 60);
});

test('ERRO 7: o "Sem almoço" salvo volta marcado ao reabrir o dia e o rascunho em cache prevalece', () => {
  const salvo = { ...novoDia, attendance_id: 'x', entry_time: '08:36', exit_time: '18:00', breaks: [{ key: 'lunch', skipped: true }] };
  assert.equal(attendanceDraftFromRecord(salvo, [e1]).breaks.lunch.skipped, true);
  assert.equal(attendanceBreakDrafts(e1.breaks, [{ key: 'lunch', skipped: true }], { lunch: { skipped: false, startTime: '11:00', endTime: '12:00' } }).lunch.skipped, false);
});

test('preserva valores salvos ou rascunhos editados', () => {
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [{ key: 'lunch', startTime: '13:00:00', endTime: '14:30:00' }], {}), { lunch: { startTime: '13:00', endTime: '14:30', skipped: false } });
  assert.deepEqual(attendanceBreakDrafts([{ key: 'lunch' }], [], { lunch: { startTime: '', endTime: '' } }), { lunch: { startTime: '', endTime: '', skipped: false } });
});

test('marcações apagadas continuam vazias após reabrir um registro pendente', () => {
  const row = { attendance_id: 'attendance-1', shift_template_id: 1, entry_time: null, exit_time: null, breaks: [{ key: 'lunch' }], shift_snapshot: e1 };
  assert.deepEqual(attendanceDraftFromRecord(row), { shiftTemplateId: '1', entryTime: '', exitTime: '', breaks: { lunch: { startTime: '', endTime: '', skipped: false } } });
});

test('reabrir um dia salvo mostra exatamente os horários gravados', () => {
  const row = { ...novoDia, attendance_id: 'x', entry_time: '08:36', exit_time: '19:00', breaks: [{ key: 'lunch', startTime: '11:00', endTime: '12:00', skipped: false }] };
  const draft = attendanceDraftFromRecord(row, [e1]);
  assert.deepEqual([draft.entryTime, draft.exitTime, draft.breaks.lunch.startTime, draft.breaks.lunch.endTime], ['08:36', '19:00', '11:00', '12:00']);
});

test('ponto antigo da Escala 3 (sem almoço) reabre com a cópia histórica, sem exigir almoço novo', () => {
  const antiga = { id: 3, name: 'Escala 3', startTime: '10:36', endTime: '20:00', breaks: [] };
  const nova = { id: 3, name: 'Escala 3', startTime: '10:36', endTime: '20:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '13:00', endTime: '14:00' }] };
  const row = { attendance_id: 'x', shift_template_id: 3, entry_time: '10:36', exit_time: '20:00', breaks: [], shift_snapshot: antiga };
  const draft = attendanceDraftFromRecord(row, [nova]);
  assert.deepEqual(draft.breaks, {});
  assert.deepEqual([draft.entryTime, draft.exitTime], ['10:36', '20:00']);
});
