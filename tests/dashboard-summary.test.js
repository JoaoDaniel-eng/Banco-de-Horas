import test from 'node:test';
import assert from 'node:assert/strict';
import { currentMonthSaoPaulo, overtimeAndLateMinutes, settledForAttendanceRow, summarizeMonthAttendance } from '../server/services/dashboard-summary.js';
import { isUnchangedAttendance, normalizeBreaks } from '../server/services/attendance-balance.js';

const e1 = { id: 1, startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
const dia = (entry, exit) => ({ shift_snapshot: e1, entry_time: entry, exit_time: exit, breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: false }] });

test('ERRO 4: extras e atrasos vêm do estado atual dos pontos, não da soma de lançamentos compensados', () => {
  // ponto corrigido de +60 para +30 de extra: antes o dashboard somava 60 + 30 = 90
  assert.deepEqual(summarizeMonthAttendance([dia('08:30:00', '18:30:00')]), { overtimeMinutes: 30, lateMinutes: 0, skipped: 0 });
});

test('soma vários dias, converte atraso em valor positivo e ignora marcações incompletas', () => {
  const pendente = { ...dia('08:30', null) };
  const resumo = summarizeMonthAttendance([dia('08:30', '19:00'), dia('08:45', '18:00'), pendente]);
  assert.equal(resumo.overtimeMinutes, 60);
  assert.equal(resumo.lateMinutes, 15);
});

test('respeita as regras configuradas e não derruba o resumo por um ponto inválido', () => {
  assert.equal(summarizeMonthAttendance([dia('08:45', '18:00')], { debitLateArrival: false }).lateMinutes, 0);
  const invalido = dia('18:00', '09:00');
  assert.deepEqual(summarizeMonthAttendance([invalido, dia('08:30', '18:20')]), { overtimeMinutes: 20, lateMinutes: 0, skipped: 1 });
});

test('mês atual é calculado no fuso America/Sao_Paulo', () => {
  assert.equal(currentMonthSaoPaulo(new Date('2026-12-01T02:00:00Z')), '2026-11');
  assert.equal(currentMonthSaoPaulo(new Date('2026-12-01T12:00:00Z')), '2026-12');
});

test('comparação de salvamento idêntico aceita HH:MM:SS do banco e ignora a ordem dos intervalos', () => {
  const calculated = { complete: true, minutesWorked: 480, dailyBalanceMinutes: 0 };
  const salvo = { entry_time: '08:30', exit_time: '18:00', shift_snapshot: e1, status: 'complete', minutes_worked: 480, daily_balance_minutes: 0, breaks: [{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: false }] };
  const igual = { snapshot: e1, entryTime: '08:30', exitTime: '18:00', breaks: normalizeBreaks([{ key: 'lunch', startTime: '12:30:00', endTime: '14:00', skipped: false }]), calculated };
  assert.equal(isUnchangedAttendance(salvo, igual), true);
  assert.equal(isUnchangedAttendance(salvo, { ...igual, exitTime: '18:05' }), false);
  assert.equal(isUnchangedAttendance(salvo, { ...igual, calculated: { ...calculated, dailyBalanceMinutes: 5 } }), false, 'regras mudaram: precisa recalcular');
  assert.equal(isUnchangedAttendance(salvo, { ...igual, snapshot: { ...e1, endTime: '17:00' } }), false);
  assert.equal(isUnchangedAttendance(undefined, igual), false);
  assert.deepEqual(normalizeBreaks([{ key: 'lunch', startTime: '12:30', endTime: '14:00', skipped: true }]), [{ key: 'lunch', skipped: true }]);
});

test('zerar o saldo quita as extras do mês: ponto zerado conta 0 e ponto novo conta cheio', () => {
  const zerado = { ...dia('08:30', '18:30'), settled_overtime_minutes: 30, settled_late_minutes: 0 };
  assert.deepEqual(summarizeMonthAttendance([zerado]), { overtimeMinutes: 0, lateMinutes: 0, skipped: 0 });
  const novo = dia('08:30', '19:00');
  assert.equal(summarizeMonthAttendance([zerado, novo]).overtimeMinutes, 60);
});

test('ponto corrigido depois da zeragem conta só a diferença no mês, igual ao banco', () => {
  const corrigido = { ...dia('08:30', '18:35'), settled_overtime_minutes: 30, settled_late_minutes: 0 };
  assert.equal(summarizeMonthAttendance([corrigido]).overtimeMinutes, 5);
  const reduzido = { ...dia('08:30', '18:20'), settled_overtime_minutes: 30, settled_late_minutes: 0 };
  assert.equal(summarizeMonthAttendance([reduzido]).overtimeMinutes, 0, 'o mês não negativiza por ponto quitado');
});

test('atraso quitado na zeragem também zera, e atraso novo conta', () => {
  const zerado = { ...dia('08:45', '18:00'), settled_overtime_minutes: 0, settled_late_minutes: 15 };
  assert.deepEqual(summarizeMonthAttendance([zerado]), { overtimeMinutes: 0, lateMinutes: 0, skipped: 0 });
  assert.equal(summarizeMonthAttendance([dia('08:45', '18:00')]).lateMinutes, 15);
});

test('settledForAttendanceRow devolve as extras/atrasos atuais do ponto e 0 para ponto pendente', () => {
  assert.deepEqual(settledForAttendanceRow(dia('08:45', '18:30')), { overtimeMinutes: 30, lateMinutes: 15 });
  assert.deepEqual(settledForAttendanceRow(dia('08:30', null)), { overtimeMinutes: 0, lateMinutes: 0 });
  assert.deepEqual(overtimeAndLateMinutes({ components: [{ type: 'overtime', minutes: 30 }, { type: 'late', minutes: -15 }] }), { overtimeMinutes: 30, lateMinutes: 15 });
});
