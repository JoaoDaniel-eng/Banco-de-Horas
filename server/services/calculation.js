export function toMinutes(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new ValidationError('Horário inválido. Use HH:MM.');
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function formatMinutes(value) {
  const sign = value < 0 ? '-' : '';
  const absolute = Math.abs(Math.trunc(value));
  return `${sign}${Math.floor(absolute / 60)}h${String(absolute % 60).padStart(2, '0')}`;
}

export function formatDaysAndHours(value, dayMinutes = 450) {
  if (!Number.isInteger(value) || !Number.isInteger(dayMinutes) || dayMinutes <= 0) throw new Error('Saldo e valor do dia devem ser minutos inteiros válidos.');
  const sign = value < 0 ? '-' : '';
  const absolute = Math.abs(value);
  const days = Math.floor(absolute / dayMinutes);
  const remainder = absolute % dayMinutes;
  const hours = Math.floor(remainder / 60);
  const minutes = remainder % 60;
  const parts = [];
  if (days) parts.push(`${days} ${days === 1 ? 'dia' : 'dias'}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? 'hora' : 'horas'}`);
  if (minutes) parts.push(`${minutes} min`);
  return sign + (parts.join(' e ') || '0 horas');
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 422;
    this.code = 'validation_error';
  }
}

export function calculateAttendance({ entryTime, exitTime, shift, breaks, rules = {} }) {
  if (!shift || !Array.isArray(shift.breaks) || !Array.isArray(breaks)) throw new ValidationError('Escala e intervalos são necessários para calcular o ponto.');
  const coffeeBreakMinutes = rules.coffeeBreakMinutes ?? 30;
  if (!Number.isInteger(coffeeBreakMinutes) || coffeeBreakMinutes < 0 || coffeeBreakMinutes > 240) throw new ValidationError('A pausa fixa de café deve estar entre 0 e 240 minutos.');
  const start = toMinutes(shift.startTime);
  const end = toMinutes(shift.endTime);
  if (end <= start) throw new ValidationError('Escalas noturnas não estão configuradas.');
  const plannedBreaks = shift.breaks;
  const supplied = new Map(breaks.map((item) => [item.key, item]));
  if (supplied.size !== breaks.length) throw new ValidationError('Há intervalos duplicados no registro.');
  for (const item of breaks) if (!plannedBreaks.some((planned) => planned.key === item.key)) throw new ValidationError('Intervalo não previsto na escala.');
  const missing = plannedBreaks.filter((item) => {
    const mark = supplied.get(item.key);
    return !mark || (!mark.skipped && (!mark.startTime || !mark.endTime));
  }).map((item) => item.label);
  if (!entryTime || !exitTime || missing.length) {
    return { complete: false, missing: [...(!entryTime ? ['entrada'] : []), ...(!exitTime ? ['saída definitiva'] : []), ...missing], minutesWorked: null, dailyBalanceMinutes: null, components: [] };
  }
  const entry = toMinutes(entryTime);
  const exit = toMinutes(exitTime);
  if (exit <= entry) throw new ValidationError('A saída definitiva deve ser posterior à entrada no mesmo dia.');
  const actualIntervals = [];
  let breakSavings = 0;
  let breakOverrun = 0;
  for (const planned of plannedBreaks) {
    const mark = supplied.get(planned.key);
    let duration = 0;
    if (!mark.skipped) {
      const out = toMinutes(mark.startTime);
      const back = toMinutes(mark.endTime);
      if (back <= out) throw new ValidationError(`${planned.label}: retorno deve ser posterior à saída.`);
      if (out < entry || back > exit) throw new ValidationError(`${planned.label}: horário fora da jornada marcada.`);
      actualIntervals.push([out, back]);
      duration = back - out;
    }
    breakSavings += Math.max(0, planned.plannedMinutes - duration);
    breakOverrun += Math.max(0, duration - planned.plannedMinutes);
  }
  actualIntervals.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < actualIntervals.length; i += 1) {
    if (actualIntervals[i][0] < actualIntervals[i - 1][1]) throw new ValidationError('Os intervalos não podem se sobrepor.');
  }
  const intervalMinutes = actualIntervals.reduce((sum, [out, back]) => sum + back - out, 0);
  const minutesWorked = exit - entry - intervalMinutes - coffeeBreakMinutes;
  const plannedMinutes = end - start - plannedBreaks.reduce((sum, item) => sum + item.plannedMinutes, 0) - coffeeBreakMinutes;
  if (plannedMinutes < 0 || minutesWorked < 0) throw new ValidationError('A duração efetiva ou prevista não pode ser negativa.');
  const late = Math.max(0, entry - start);
  const earlyStart = Math.max(0, start - entry);
  const overtime = Math.max(0, exit - end);
  const earlyDeparture = Math.max(0, end - exit);
  const components = [];
  const add = (type, minutes, label) => { if (minutes) components.push({ type, minutes, label }); };
  if (rules.debitLateArrival !== false) add('late', -late, 'Atraso na entrada');
  if (rules.creditEarlyStart !== false) add('early_start', earlyStart, 'Entrada antecipada');
  if (rules.creditAfterScheduledEnd !== false) add('overtime', overtime, 'Trabalho após o fim previsto');
  if (rules.debitEarlyDeparture !== false) add('early_departure', -earlyDeparture, 'Saída antes do fim previsto');
  if (rules.creditUnusedBreaks !== false) add('break_credit', breakSavings, 'Intervalos não utilizados/reduzidos');
  if (rules.debitLongBreaks !== false) add('break_debit', -breakOverrun, 'Intervalos acima do previsto');
  let dailyBalanceMinutes = minutesWorked - plannedMinutes;
  if (rules.debitLateArrival === false) dailyBalanceMinutes += late;
  if (rules.creditEarlyStart === false) dailyBalanceMinutes -= earlyStart;
  if (rules.creditAfterScheduledEnd === false) dailyBalanceMinutes -= overtime;
  if (rules.debitEarlyDeparture === false) dailyBalanceMinutes += earlyDeparture;
  if (rules.creditUnusedBreaks === false) dailyBalanceMinutes -= breakSavings;
  if (rules.debitLongBreaks === false) dailyBalanceMinutes += breakOverrun;
  const represented = components.reduce((sum, item) => sum + item.minutes, 0);
  add('daily_balance', dailyBalanceMinutes - represented, 'Diferença líquida não classificada');
  if (components.reduce((sum, item) => sum + item.minutes, 0) !== dailyBalanceMinutes) throw new Error('Inconsistência interna ao decompor o saldo diário.');
  return { complete: true, missing: [], minutesWorked, intervalMinutes, plannedMinutes, dailyBalanceMinutes, components };
}
