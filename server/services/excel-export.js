import ExcelJS from 'exceljs';
import { summarizeMonthAttendance } from './dashboard-summary.js';

// Exportação em Excel do mês: Resumo + uma aba por analista, dia a dia.
//
// Decisões de formato (para imprimir "direitinho" e conferir):
// - Horários de marcação (entrada/almoço/saída) são horas de verdade do
//   Excel (fração do dia, formato hh:mm) e a data é data de verdade.
// - Durações e saldos aparecem como texto no mesmo formato da tela
//   (8h24, +0h30, -0h15). Saldo negativo como hora do Excel mostraria
//   "####" no Excel do Windows, por isso texto na exibição — mas cada
//   duração tem uma coluna auxiliar oculta em minutos (número), e os
//   TOTAIS são fórmulas do Excel sobre essas colunas. Assim ele pode
//   conferir/ajustar os minutos e o total recalcula.
// - Totais batem com a tela: horas trabalhadas somam os valores
//   gravados dos pontos completos (o que o ponto/dashboard mostram) e
//   extras/atrasos usam summarizeMonthAttendance, a mesma conta dos
//   cards (regras das Configurações + o que já foi quitado/zerado).

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MONTH_NAMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function durationLabel(minutes, { signed = false } = {}) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return '—';
  const value = Math.trunc(Number(minutes));
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 60)}h${String(absolute % 60).padStart(2, '0')}`;
}

export function monthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return `${MONTH_NAMES[monthNumber - 1]} de ${year}`;
}

// Nome de aba válido no Excel: até 31 caracteres, sem []:*?/\ e único.
export function sheetNameFor(name, used = new Set()) {
  // Apóstrofo reto vira tipográfico: no nome da aba ele quebraria as
  // referências de área/títulos de impressão ('João Sant'anna'!...).
  let base = String(name || 'Analista').replace(/'/g, '’').replace(/[\[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31).trim() || 'Analista';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tail = ` (${suffix})`;
    candidate = `${base.slice(0, 31 - tail.length).trim()}${tail}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function daysOfMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => {
    const day = index + 1;
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay();
    return { date, day, weekday, weekdayLabel: WEEKDAYS[weekday] };
  });
}

const clock = (value) => (value ? String(value).slice(0, 5) : null);
const lunchOf = (attendance) => (attendance?.breaks || []).find((item) => item.key === 'lunch') || {};

// Monta os dados da exportação a partir das linhas do banco.
// analysts: [{id,name,balance_minutes}] · schedules/attendance: linhas do mês
// com analyst_id e work_date 'AAAA-MM-DD'.
export function buildExportData({ month, analysts = [], schedules = [], attendance = [], rules = {} }) {
  const days = daysOfMonth(month);
  const scheduleByKey = new Map(schedules.map((row) => [`${row.analyst_id}:${String(row.work_date).slice(0, 10)}`, row]));
  const attendanceByKey = new Map(attendance.map((row) => [`${row.analyst_id}:${String(row.work_date).slice(0, 10)}`, row]));

  const analystData = analysts.map((analyst) => {
    const completeRows = [];
    const dayRows = days.map(({ date, weekdayLabel }) => {
      const schedule = scheduleByKey.get(`${analyst.id}:${date}`);
      const record = attendanceByKey.get(`${analyst.id}:${date}`);
      if (schedule?.is_day_off) {
        // Folga é só marcação: sem horário, sem saldo, igual à tela.
        return { date, weekdayLabel, shiftName: 'Folga', entry: null, lunchStart: null, lunchEnd: null, exit: null, workedMinutes: null, balanceMinutes: null, status: 'Folga' };
      }
      if (!record) {
        return {
          date, weekdayLabel,
          shiftName: schedule?.shift_snapshot?.name || '—',
          entry: null, lunchStart: null, lunchEnd: null, exit: null,
          workedMinutes: null, balanceMinutes: null, status: 'Sem registro',
        };
      }
      const lunch = lunchOf(record);
      const complete = record.status === 'complete';
      if (complete) completeRows.push(record);
      return {
        date, weekdayLabel,
        shiftName: record.shift_snapshot?.name || schedule?.shift_snapshot?.name || '—',
        entry: clock(record.entry_time),
        lunchStart: clock(lunch.startTime),
        lunchEnd: clock(lunch.endTime),
        exit: clock(record.exit_time),
        workedMinutes: complete && record.minutes_worked != null ? Number(record.minutes_worked) : null,
        balanceMinutes: complete && record.daily_balance_minutes != null ? Number(record.daily_balance_minutes) : null,
        status: complete ? 'Completo' : 'Pendente',
      };
    });
    const { overtimeMinutes, lateMinutes } = summarizeMonthAttendance(completeRows, rules);
    const totals = {
      workedDays: dayRows.filter((row) => row.status === 'Completo').length,
      daysOff: dayRows.filter((row) => row.status === 'Folga').length,
      pendingDays: dayRows.filter((row) => row.status === 'Pendente').length,
      workedMinutes: dayRows.reduce((sum, row) => sum + (row.workedMinutes || 0), 0),
      overtimeMinutes,
      lateMinutes,
    };
    const shiftNames = [...new Set(dayRows.map((row) => row.shiftName).filter((name) => name && name !== '—' && name !== 'Folga'))];
    return {
      id: analyst.id,
      name: analyst.name,
      balanceMinutes: Number(analyst.balance_minutes ?? analyst.balanceMinutes ?? 0),
      shiftNames,
      days: dayRows,
      totals,
    };
  });

  const teamTotals = analystData.reduce((acc, analyst) => ({
    workedDays: acc.workedDays + analyst.totals.workedDays,
    daysOff: acc.daysOff + analyst.totals.daysOff,
    pendingDays: acc.pendingDays + analyst.totals.pendingDays,
    workedMinutes: acc.workedMinutes + analyst.totals.workedMinutes,
    overtimeMinutes: acc.overtimeMinutes + analyst.totals.overtimeMinutes,
    lateMinutes: acc.lateMinutes + analyst.totals.lateMinutes,
    balanceMinutes: acc.balanceMinutes + analyst.balanceMinutes,
  }), { workedDays: 0, daysOff: 0, pendingDays: 0, workedMinutes: 0, overtimeMinutes: 0, lateMinutes: 0, balanceMinutes: 0 });

  return { month, monthLabel: monthLabel(month), analysts: analystData, teamTotals };
}

// ---------- Formatação ----------
const COLORS = {
  title: 'FF14532D',
  header: 'FF166534',
  headerText: 'FFFFFFFF',
  band: 'FFF0F7F2',
  total: 'FFDCFCE7',
  border: 'FFD6E4DA',
  muted: 'FF64748B',
  dayOff: 'FFEFF6FF',
  pending: 'FFFFFBEB',
  noRecord: 'FFF8FAFC',
  negative: 'FFB91C1C',
};
const thinBorder = { style: 'thin', color: { argb: COLORS.border } };
const cellBorder = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };

function styleTitleRow(sheet, rowNumber, columns, text, subtitle) {
  sheet.mergeCells(rowNumber, 1, rowNumber, columns);
  const title = sheet.getCell(rowNumber, 1);
  title.value = text;
  title.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.title } };
  title.alignment = { vertical: 'middle' };
  sheet.getRow(rowNumber).height = 28;
  if (subtitle) {
    sheet.mergeCells(rowNumber + 1, 1, rowNumber + 1, columns);
    const sub = sheet.getCell(rowNumber + 1, 1);
    sub.value = subtitle;
    sub.font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
    sub.alignment = { vertical: 'middle' };
    sheet.getRow(rowNumber + 1).height = 18;
  }
}

function styleHeaderRow(sheet, rowNumber, columns) {
  const row = sheet.getRow(rowNumber);
  row.height = 30;
  for (let col = 1; col <= columns; col += 1) {
    const cell = row.getCell(col);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.headerText } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.header } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = cellBorder;
  }
}

function setupPrint(sheet, { titleRows, footerText }) {
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9; // A4
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.horizontalCentered = true;
  sheet.pageSetup.printTitlesRow = titleRows;
  sheet.pageMargins = { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 };
  sheet.oddFooter = { center: { text: footerText, size: 9, font: 'Calibri' }, right: { text: 'Página &P de &N', size: 9, font: 'Calibri' } };
}

// Fórmula que mostra minutos (coluna auxiliar) como 8h24 / +0h30 / -0h15.
const durationFormula = (range, signed) => (signed
  ? `IF(${range}=0,"0h00",IF(${range}>0,"+"&TEXT(${range}/1440,"[h]""h""mm"),"-"&TEXT(ABS(${range})/1440,"[h]""h""mm")))`
  : `TEXT(${range}/1440,"[h]""h""mm")`);

function setDurationCell(cell, minutes, { signed = false } = {}) {
  cell.value = durationLabel(minutes, { signed });
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  if (signed && Number(minutes) < 0) cell.font = { name: 'Calibri', size: 10, color: { argb: COLORS.negative } };
}

const timeFraction = (value) => {
  if (!value) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return (hours * 60 + minutes) / 1440;
};

export async function buildWorkbookBuffer(data, { generatedAt = new Date() } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Time Control';
  workbook.title = `Banco de horas — ${data.monthLabel}`;
  workbook.created = generatedAt;
  const generatedLabel = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(generatedAt);
  const footerText = `Time Control · ${data.monthLabel} · gerado em ${generatedLabel}`;

  // ----- Aba Resumo -----
  const summary = workbook.addWorksheet('Resumo');
  const summaryHeaders = ['Analista', 'Dias trabalhados', 'Folgas', 'Horas trabalhadas no mês', 'Extras do mês', 'Atrasos do mês', 'Saldo atual do banco'];
  const summaryWidths = [30, 15, 10, 19, 14, 14, 18];
  summaryWidths.forEach((width, index) => { summary.getColumn(index + 1).width = width; });
  // Colunas auxiliares ocultas em minutos (I..L) para os totais por fórmula.
  ['trabalhadas_min', 'extras_min', 'atrasos_min', 'saldo_atual_min'].forEach((label, index) => {
    const column = summary.getColumn(9 + index);
    column.width = 2;
    column.hidden = true;
    summary.getCell(3, 9 + index).value = label;
  });
  styleTitleRow(summary, 1, summaryHeaders.length, `Banco de horas — ${data.monthLabel}`, `Resumo da equipe · gerado em ${generatedLabel} · extras/atrasos já descontam o que foi zerado/descontado no banco`);
  summaryHeaders.forEach((header, index) => { summary.getCell(3, index + 1).value = header; });
  styleHeaderRow(summary, 3, summaryHeaders.length);

  let rowNumber = 4;
  for (const analyst of data.analysts) {
    const row = summary.getRow(rowNumber);
    row.height = 20;
    row.getCell(1).value = analyst.name;
    row.getCell(1).font = { name: 'Calibri', size: 11, bold: true };
    row.getCell(2).value = analyst.totals.workedDays;
    row.getCell(3).value = analyst.totals.daysOff;
    setDurationCell(row.getCell(4), analyst.totals.workedMinutes);
    setDurationCell(row.getCell(5), analyst.totals.overtimeMinutes);
    setDurationCell(row.getCell(6), analyst.totals.lateMinutes);
    setDurationCell(row.getCell(7), analyst.balanceMinutes, { signed: true });
    const helpers = [analyst.totals.workedMinutes, analyst.totals.overtimeMinutes, analyst.totals.lateMinutes, analyst.balanceMinutes];
    helpers.forEach((minutes, index) => { row.getCell(9 + index).value = minutes; });
    for (let col = 1; col <= summaryHeaders.length; col += 1) {
      const cell = row.getCell(col);
      cell.border = cellBorder;
      cell.alignment = { horizontal: col === 1 ? 'left' : 'center', vertical: 'middle' };
      if (!cell.font?.name) cell.font = { name: 'Calibri', size: 11 };
      if (rowNumber % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.band } };
    }
    rowNumber += 1;
  }
  const firstDataRow = 4;
  const lastDataRow = rowNumber - 1;
  const totalRow = summary.getRow(rowNumber);
  totalRow.height = 22;
  totalRow.getCell(1).value = 'Total da equipe';
  if (data.analysts.length) {
    totalRow.getCell(2).value = { formula: `SUM(B${firstDataRow}:B${lastDataRow})` };
    totalRow.getCell(3).value = { formula: `SUM(C${firstDataRow}:C${lastDataRow})` };
    totalRow.getCell(4).value = { formula: durationFormula(`SUM(I${firstDataRow}:I${lastDataRow})`, false) };
    totalRow.getCell(5).value = { formula: durationFormula(`SUM(J${firstDataRow}:J${lastDataRow})`, false) };
    totalRow.getCell(6).value = { formula: durationFormula(`SUM(K${firstDataRow}:K${lastDataRow})`, false) };
    totalRow.getCell(7).value = { formula: durationFormula(`SUM(L${firstDataRow}:L${lastDataRow})`, true) };
  }
  for (let col = 1; col <= summaryHeaders.length; col += 1) {
    const cell = totalRow.getCell(col);
    cell.font = { name: 'Calibri', size: 11, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.total } };
    cell.border = cellBorder;
    cell.alignment = { horizontal: col === 1 ? 'left' : 'center', vertical: 'middle' };
  }
  if (!data.analysts.length) {
    summary.mergeCells(4, 1, 4, summaryHeaders.length);
    summary.getCell(4, 1).value = 'Nenhum analista ativo neste mês.';
    summary.getCell(4, 1).font = { name: 'Calibri', size: 11, italic: true, color: { argb: COLORS.muted } };
  }
  summary.views = [{ state: 'frozen', ySplit: 3 }];
  if (data.analysts.length) summary.autoFilter = { from: { row: 3, column: 1 }, to: { row: lastDataRow, column: summaryHeaders.length } };
  summary.pageSetup.printArea = `A1:G${rowNumber}`;
  setupPrint(summary, { titleRows: '1:3', footerText });

  // ----- Uma aba por analista -----
  const usedNames = new Set(['resumo']);
  for (const analyst of data.analysts) {
    const sheet = workbook.addWorksheet(sheetNameFor(analyst.name, usedNames));
    const headers = ['Data', 'Dia da semana', 'Escala', 'Entrada', 'Almoço · saída', 'Almoço · retorno', 'Saída', 'Horas trabalhadas', 'Saldo do dia', 'Situação'];
    const widths = [13, 17, 20, 11, 14, 15, 11, 16, 13, 14];
    widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
    // Auxiliar oculta: K = trabalhadas (min), para o total por fórmula.
    sheet.getColumn(11).width = 2;
    sheet.getColumn(11).hidden = true;
    sheet.getCell(5, 11).value = 'trabalhadas_min';

    styleTitleRow(sheet, 1, headers.length, analyst.name, `Banco de horas · ${data.monthLabel} · gerado em ${generatedLabel}`);
    const info = [
      ['Escala(s) no mês', analyst.shiftNames.length ? analyst.shiftNames.join(', ') : '—'],
      ['Saldo atual do banco', durationLabel(analyst.balanceMinutes, { signed: true })],
      ['Extras do mês', durationLabel(analyst.totals.overtimeMinutes)],
      ['Atrasos do mês', durationLabel(analyst.totals.lateMinutes)],
    ];
    // Info em pares rótulo/valor mesclados nas linhas 3 e 4, sem cortar texto.
    const infoCells = [[3, 1, 3, info[0]], [3, 6, 8, info[1]], [4, 1, 3, info[2]], [4, 6, 8, info[3]]];
    for (const [row, col, valueCol, [label, value]] of infoCells) {
      sheet.mergeCells(row, col, row, valueCol - 1);
      sheet.mergeCells(row, valueCol, row, valueCol + 1);
      const labelCell = sheet.getCell(row, col);
      labelCell.value = `${label}:`;
      labelCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.muted } };
      labelCell.alignment = { horizontal: 'left', vertical: 'middle' };
      const valueCell = sheet.getCell(row, valueCol);
      valueCell.value = value;
      valueCell.font = { name: 'Calibri', size: 11, bold: true };
      if (label.startsWith('Saldo atual') && analyst.balanceMinutes < 0) valueCell.font = { ...valueCell.font, color: { argb: COLORS.negative } };
    }
    sheet.getRow(3).height = 18;
    sheet.getRow(4).height = 18;

    headers.forEach((header, index) => { sheet.getCell(5, index + 1).value = header; });
    styleHeaderRow(sheet, 5, headers.length);

    let dayRow = 6;
    for (const day of analyst.days) {
      const row = sheet.getRow(dayRow);
      row.height = 17;
      const [year, monthNumber, dayNumber] = day.date.split('-').map(Number);
      const dateCell = row.getCell(1);
      dateCell.value = new Date(Date.UTC(year, monthNumber - 1, dayNumber));
      dateCell.numFmt = 'dd/mm/yyyy';
      row.getCell(2).value = day.weekdayLabel;
      row.getCell(3).value = day.shiftName;
      const times = [day.entry, day.lunchStart, day.lunchEnd, day.exit];
      times.forEach((time, index) => {
        const cell = row.getCell(4 + index);
        cell.value = timeFraction(time);
        cell.numFmt = 'hh:mm';
        if (!time) cell.value = '—';
      });
      setDurationCell(row.getCell(8), day.workedMinutes);
      setDurationCell(row.getCell(9), day.balanceMinutes, { signed: true });
      row.getCell(10).value = day.status;
      row.getCell(11).value = day.workedMinutes;
      const statusFill = day.status === 'Folga' ? COLORS.dayOff
        : day.status === 'Pendente' ? COLORS.pending
          : day.status === 'Sem registro' ? COLORS.noRecord : null;
      for (let col = 1; col <= headers.length; col += 1) {
        const cell = row.getCell(col);
        cell.border = cellBorder;
        cell.font = cell.font?.name ? cell.font : { name: 'Calibri', size: 10 };
        if (col !== 8 && col !== 9) cell.alignment = { horizontal: col === 2 || col === 3 ? 'left' : 'center', vertical: 'middle' };
        if (statusFill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusFill } };
        else if (dayRow % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.band } };
        if (day.status === 'Sem registro' && col !== 1 && col !== 2) cell.font = { name: 'Calibri', size: 10, color: { argb: COLORS.muted } };
      }
      dayRow += 1;
    }
    const firstDayRow = 6;
    const lastDayRow = dayRow - 1;
    const totalsRow = sheet.getRow(dayRow);
    totalsRow.height = 22;
    sheet.mergeCells(dayRow, 1, dayRow, 7);
    totalsRow.getCell(1).value = `Totais do mês · ${analyst.totals.workedDays} dia(s) trabalhado(s) · ${analyst.totals.daysOff} folga(s) · ${analyst.totals.pendingDays} pendente(s)`;
    totalsRow.getCell(8).value = { formula: durationFormula(`SUM(K${firstDayRow}:K${lastDayRow})`, false) };
    totalsRow.getCell(9).value = '';
    totalsRow.getCell(10).value = '';
    for (let col = 1; col <= headers.length; col += 1) {
      const cell = totalsRow.getCell(col);
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.total } };
      cell.border = cellBorder;
      cell.alignment = { horizontal: col === 1 ? 'left' : 'center', vertical: 'middle' };
    }
    sheet.views = [{ state: 'frozen', ySplit: 5 }];
    sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: lastDayRow, column: headers.length } };
    sheet.pageSetup.printArea = `A1:J${dayRow}`;
    setupPrint(sheet, { titleRows: '1:5', footerText: `${footerText} · ${analyst.name}` });
  }

  return workbook.xlsx.writeBuffer();
}
