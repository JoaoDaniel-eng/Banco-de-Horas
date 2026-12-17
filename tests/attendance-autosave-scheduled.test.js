import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBreakPayload, attendanceDraftFromRecord, draftAfterShiftChange, scheduledRowsToAutoSave, shouldAutoSaveScheduled } from '../client/attendance-payload.js';
import { createAttendanceAutosaver } from '../client/attendance-autosave.js';
import { makeAttendanceSaver, makeFakeBalanceDb } from './helpers/fake-balance-db.js';

const e1 = { id: 1, name: 'Primeiro Horário', startTime: '08:36', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '11:00', endTime: '12:00' }] };
const HOJE = '2026-12-17';
const saveDraft = (save, draft, date = HOJE) => save({
  analystId: 'ana', date, shift: e1,
  entryTime: draft.entryTime || null, exitTime: draft.exitTime || null,
  breaks: attendanceBreakPayload(e1.breaks, draft.breaks),
});

test('escolher a escala salva os previstos e o saldo do dia entra no banco', async () => {
  const db = makeFakeBalanceDb(); const save = makeAttendanceSaver(db);
  const draft = draftAfterShiftChange({}, e1);
  const gravado = await saveDraft(save, draft);
  assert.equal(gravado.calculated.complete, true);
  assert.equal(gravado.calculated.minutesWorked, 504);
  assert.equal(gravado.balance, 0);
});

test('editar horário depois dos previstos ajusta o banco só pela diferença, sem duplicar', async () => {
  const db = makeFakeBalanceDb(); const save = makeAttendanceSaver(db);
  await saveDraft(save, draftAfterShiftChange({}, e1));
  const editado = { ...draftAfterShiftChange({}, e1), exitTime: '18:30' };
  assert.equal((await saveDraft(save, editado)).balance, 30);
  const deNovo = await saveDraft(save, editado);
  assert.equal(deNovo.unchanged, true);
  assert.equal(deNovo.balance, 30);
  assert.equal((await saveDraft(save, { ...editado, exitTime: '18:10' })).balance, 10);
});

test('apagar horário depois dos previstos compensa o efeito no banco', async () => {
  const db = makeFakeBalanceDb(); const save = makeAttendanceSaver(db);
  const draft = { ...draftAfterShiftChange({}, e1), exitTime: '19:00' };
  assert.equal((await saveDraft(save, draft)).balance, 60);
  assert.equal((await saveDraft(save, { ...draft, exitTime: '' })).balance, 0);
  assert.equal((await saveDraft(save, { ...draft, entryTime: '', exitTime: '', breaks: { lunch: { startTime: '', endTime: '', skipped: false } } })).balance, 0);
});

test('abrir o ponto de dia com escala atribuída salva os previstos sem confirmar', async () => {
  const row = { analyst_id: 'ana', attendance_id: null, is_day_off: false, shift_template_id: 1, entry_time: null, exit_time: null, breaks: [], shift_snapshot: e1 };
  const drafts = { ana: attendanceDraftFromRecord(row, [e1]) };
  assert.deepEqual(scheduledRowsToAutoSave([row], drafts, {}, HOJE, HOJE).map((item) => item.analyst_id), ['ana']);
  const db = makeFakeBalanceDb(); const save = makeAttendanceSaver(db);
  const gravado = await saveDraft(save, drafts.ana);
  assert.equal(gravado.calculated.complete, true);
  assert.equal(gravado.balance, 0);
});

test('data futura não lança ponto sozinha; hoje e passado salvam', () => {
  assert.equal(shouldAutoSaveScheduled('2026-12-18', HOJE), false);
  assert.equal(shouldAutoSaveScheduled(HOJE, HOJE), true);
  assert.equal(shouldAutoSaveScheduled('2026-12-16', HOJE), true);
  assert.equal(shouldAutoSaveScheduled('', HOJE), false);
  const row = { analyst_id: 'ana', attendance_id: null, is_day_off: false, shift_template_id: 1, shift_snapshot: e1 };
  const drafts = { ana: attendanceDraftFromRecord(row, [e1]) };
  assert.deepEqual(scheduledRowsToAutoSave([row], drafts, {}, '2026-12-18', HOJE), []);
});

test('não autossalva quem já tem ponto, está de folga ou tem rascunho digitado', () => {
  const base = { analyst_id: 'ana', attendance_id: null, is_day_off: false, shift_template_id: 1, shift_snapshot: e1 };
  const drafts = { ana: attendanceDraftFromRecord(base, [e1]) };
  assert.deepEqual(scheduledRowsToAutoSave([{ ...base, attendance_id: 'x' }], drafts, {}, HOJE, HOJE), []);
  assert.deepEqual(scheduledRowsToAutoSave([{ ...base, is_day_off: true }], drafts, {}, HOJE, HOJE), []);
  assert.deepEqual(scheduledRowsToAutoSave([base], drafts, { ana: { entryTime: '09:00' } }, HOJE, HOJE), []);
  assert.deepEqual(scheduledRowsToAutoSave([base], { ana: { scheduledFill: false } }, {}, HOJE, HOJE), []);
});

test('previstos e edição em seguida viram uma gravação só (a mais recente)', async () => {
  const calls = [];
  const saver = createAttendanceAutosaver({ delayMs: 1000, save: async (_key, payload) => calls.push(payload.exitTime) });
  const key = `${HOJE}:ana`;
  saver.schedule(key, { exitTime: '18:00' });
  saver.schedule(key, { exitTime: '18:30' });
  saver.flush(key);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls, ['18:30']);
});
