import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { buildExportData, buildWorkbookBuffer, durationLabel, sheetNameFor } from '../server/services/excel-export.js';

const shift = {
  id: 1, slug: 'primeiro-horario', name: 'Primeiro Horário', startTime: '08:36', endTime: '18:00',
  breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '11:00', endTime: '12:00' }],
};
const lunch = [{ key: 'lunch', startTime: '11:00', endTime: '12:00' }];

function fixture() {
  return buildExportData({
    month: '2026-12',
    rules: {},
    analysts: [
      { id: 'joao', name: 'João Sant’anna', balance_minutes: 221 },
      { id: 'daniel', name: 'Daniel / Teste: [A]', balance_minutes: -15 },
      { id: 'resumo', name: 'Resumo', balance_minutes: 0 },
    ],
    schedules: [
      { analyst_id: 'joao', work_date: '2026-12-03', shift_snapshot: null, is_day_off: true },
      { analyst_id: 'joao', work_date: '2026-12-05', shift_snapshot: shift, is_day_off: false },
    ],
    attendance: [
      // Extra de 30, 10 já quitados no banco -> extras do mês = 20.
      { analyst_id: 'joao', work_date: '2026-12-01', shift_snapshot: shift, entry_time: '08:36:00', exit_time: '18:30:00', breaks: lunch, status: 'complete', minutes_worked: 534, daily_balance_minutes: 30, settled_overtime_minutes: 10, settled_late_minutes: 0 },
      // Atraso de 15 na entrada.
      { analyst_id: 'joao', work_date: '2026-12-02', shift_snapshot: shift, entry_time: '08:51:00', exit_time: '18:00:00', breaks: lunch, status: 'complete', minutes_worked: 489, daily_balance_minutes: -15, settled_overtime_minutes: 0, settled_late_minutes: 0 },
      // Ponto legado em dia de folga: não conta, igual à tela.
      { analyst_id: 'joao', work_date: '2026-12-03', shift_snapshot: shift, entry_time: '08:36:00', exit_time: '18:00:00', breaks: lunch, status: 'complete', minutes_worked: 504, daily_balance_minutes: 0, settled_overtime_minutes: 0, settled_late_minutes: 0 },
      // Pendente: só entrada.
      { analyst_id: 'joao', work_date: '2026-12-04', shift_snapshot: shift, entry_time: '08:36:00', exit_time: null, breaks: [], status: 'pending', minutes_worked: null, daily_balance_minutes: null, settled_overtime_minutes: 0, settled_late_minutes: 0 },
      { analyst_id: 'daniel', work_date: '2026-12-01', shift_snapshot: shift, entry_time: '08:36:00', exit_time: '18:00:00', breaks: lunch, status: 'complete', minutes_worked: 504, daily_balance_minutes: 0, settled_overtime_minutes: 0, settled_late_minutes: 0 },
    ],
  });
}

test('dados da exportação: totais batem com ponto, folga, pendente e extras quitadas', () => {
  const data = fixture();
  const joao = data.analysts[0];
  assert.equal(joao.days.length, 31);
  assert.equal(joao.days[0].status, 'Completo');
  assert.equal(joao.days[2].status, 'Folga');
  assert.equal(joao.days[2].workedMinutes, null);
  assert.equal(joao.days[3].status, 'Pendente');
  assert.equal(joao.days[4].status, 'Sem registro');
  assert.equal(joao.days[4].shiftName, 'Primeiro Horário');
  assert.equal(joao.days[5].status, 'Sem registro');
  assert.deepEqual(joao.totals, {
    workedDays: 2, daysOff: 1, pendingDays: 1,
    workedMinutes: 1023, overtimeMinutes: 20, lateMinutes: 15,
  });
  assert.equal(data.teamTotals.workedMinutes, 1527);
  assert.equal(data.teamTotals.balanceMinutes, 206);
  assert.equal(durationLabel(504), '8h24');
  assert.equal(durationLabel(30, { signed: true }), '+0h30');
  assert.equal(durationLabel(-15, { signed: true }), '-0h15');
});

test('nome de aba válido, curto e único', () => {
  const used = new Set(['resumo']);
  assert.equal(sheetNameFor('Resumo', used), 'Resumo (2)');
  assert.equal(sheetNameFor('Daniel / Teste: [A]', used), 'Daniel Teste A');
  assert.equal(sheetNameFor("João Sant'anna", used), 'João Sant’anna');
  assert.ok(sheetNameFor('Nome Muito Comprido De Analista Para Aba', used).length <= 31);
});

test('arquivo .xlsx: abas, valores, fórmulas de total e impressão', async () => {
  const buffer = await buildWorkbookBuffer(fixture(), { generatedAt: new Date('2026-12-17T15:30:00Z') });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Resumo', 'João Sant’anna', 'Daniel Teste A', 'Resumo (2)']);

  const summary = workbook.getWorksheet('Resumo');
  assert.equal(summary.getCell('A4').value, 'João Sant’anna');
  assert.equal(summary.getCell('D4').value, '17h03');
  assert.equal(summary.getCell('E4').value, '0h20');
  assert.equal(summary.getCell('F4').value, '0h15');
  // Sem saldo do mês: a última coluna é o saldo atual do banco.
  assert.equal(summary.getCell('G3').value, 'Saldo atual do banco');
  assert.equal(summary.getCell('G4').value, '+3h41');
  assert.equal(summary.getCell('G5').value, '-0h15');
  assert.equal(summary.getCell('H3').value, null);
  // Total da equipe por fórmula sobre as colunas auxiliares em minutos.
  assert.match(summary.getCell('D7').value.formula, /SUM\(I4:I6\)/);
  assert.match(summary.getCell('G7').value.formula, /SUM\(L4:L6\)/);
  assert.equal(summary.pageSetup.printArea, 'A1:G7');
  assert.equal(summary.getColumn(9).hidden, true);
  assert.equal(summary.views[0].state, 'frozen');
  assert.equal(summary.views[0].ySplit, 3);
  assert.equal(summary.pageSetup.orientation, 'landscape');
  assert.equal(summary.pageSetup.fitToWidth, 1);

  const joao = workbook.getWorksheet('João Sant’anna');
  assert.equal(joao.getCell('J6').value, 'Completo');
  assert.equal(joao.getCell('H6').value, '8h54');
  assert.equal(joao.getCell('I6').value, '+0h30');
  assert.equal(joao.getCell('J8').value, 'Folga');
  assert.equal(joao.getCell('J9').value, 'Pendente');
  assert.equal(joao.getCell('J10').value, 'Sem registro');
  assert.equal(joao.getCell('D6').numFmt, 'hh:mm');
  const entryValue = joao.getCell('D6').value;
  const entryMinutes = entryValue instanceof Date ? entryValue.getUTCHours() * 60 + entryValue.getUTCMinutes() : entryValue * 1440;
  assert.ok(Math.abs(entryMinutes - (8 * 60 + 36)) < 1);
  assert.equal(joao.getCell('A6').numFmt, 'dd/mm/yyyy');
  const totalsRow = 6 + 31;
  assert.match(joao.getCell(`H${totalsRow}`).value.formula, /SUM\(K6:K36\)/);
  // Total do mês só de horas trabalhadas; saldo do dia não soma no rodapé.
  assert.equal(joao.getCell(`I${totalsRow}`).value, '');
  assert.equal(joao.getColumn(11).hidden, true);
  assert.equal(joao.views[0].ySplit, 5);
  assert.ok(joao.autoFilter);
  assert.equal(joao.pageSetup.orientation, 'landscape');
  assert.equal(joao.pageSetup.printTitlesRow, '1:5');
});

test('rota autenticada e botão Exportar Excel na interface', async () => {
  const routes = await readFile(new URL('../server/routes.js', import.meta.url), 'utf8');
  const app = await readFile(new URL('../client/app.jsx', import.meta.url), 'utf8');
  assert.match(routes, /api\.get\('\/export\/excel'/);
  assert.match(routes, /time-control-\$\{month\.data\}\.xlsx/);
  assert.match(app, /Exportar Excel/);
  assert.match(app, /type="month"/);
  assert.match(app, /\/api\/export\/excel\?month=/);
});
