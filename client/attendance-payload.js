// Almoço em cascata das três escalas: o segundo entra quando o primeiro
// volta (meio-dia) e o terceiro segue a mesma lógica. Sempre 1h.
// Serve de reserva para snapshots antigos sem horário de almoço gravado;
// escalas atuais trazem startTime/endTime no próprio intervalo.
export function defaultLunchForStart(startTime) {
  if (startTime === '08:36') return { startTime: '11:00', endTime: '12:00' };
  if (startTime === '10:06') return { startTime: '12:00', endTime: '13:00' };
  if (startTime === '10:36') return { startTime: '13:00', endTime: '14:00' };
  return null;
}

export function plannedLunch(shift = {}) {
  const plan = (shift.breaks || []).find((item) => item.key === 'lunch');
  if (plan?.startTime && plan?.endTime) return { startTime: plan.startTime, endTime: plan.endTime };
  return defaultLunchForStart(shift.startTime);
}

const timeValue = (value) => value ? String(value).slice(0, 5) : '';
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// Rascunho dos intervalos: só o que foi salvo ou digitado. Nada é copiado da escala automaticamente.
export function attendanceBreakDrafts(plans = [], savedMarks = [], cachedDrafts = {}) {
  return Object.fromEntries(plans.map((plan) => {
    const saved = savedMarks.find((item) => item.key === plan.key) || {};
    const cached = cachedDrafts[plan.key] || {};
    return [plan.key, {
      startTime: has(cached, 'startTime') ? cached.startTime : timeValue(saved.startTime),
      endTime: has(cached, 'endTime') ? cached.endTime : timeValue(saved.endTime),
      skipped: has(cached, 'skipped') ? Boolean(cached.skipped) : Boolean(saved.skipped),
    }];
  }));
}

export function attendanceDraftFromRecord(row, templates = [], cached = {}) {
  const templateId = cached.shiftTemplateId || row.shift_template_id || row.shift_snapshot?.id || '';
  // Ponto já gravado usa a cópia histórica da escala daquele dia (inclusive
  // intervalos antigos); dia novo usa o modelo atual da escala.
  const template = templates.find((item) => String(item.id) === String(templateId));
  const shift = row.attendance_id ? (row.shift_snapshot || template) : (template || row.shift_snapshot);
  // Dia ainda sem ponto salvo e sem nada digitado: já vem com os horários previstos (editáveis), marcado como "não salvo".
  if (!row.attendance_id && shift && Object.keys(cached).length === 0) {
    return { shiftTemplateId: templateId ? String(templateId) : '', ...scheduledDraft(shift), scheduledFill: true };
  }
  return {
    shiftTemplateId: templateId ? String(templateId) : '',
    entryTime: has(cached, 'entryTime') ? cached.entryTime : timeValue(row.entry_time),
    exitTime: has(cached, 'exitTime') ? cached.exitTime : timeValue(row.exit_time),
    breaks: attendanceBreakDrafts(shift?.breaks || [], row.breaks || [], cached.breaks || {}),
  };
}

// Toda troca de escala repõe entrada, saída e intervalos previstos da escala escolhida.
export function draftAfterShiftChange(previous = {}, shift) {
  return { ...previous, shiftTemplateId: String(shift.id), ...scheduledDraft(shift), scheduledFill: true };
}

// Horários previstos pela escala (entrada, saída e almoço padrão).
export function scheduledDraft(shift = {}) {
  const lunch = plannedLunch(shift);
  return {
    entryTime: shift.startTime || '',
    exitTime: shift.endTime || '',
    breaks: Object.fromEntries((shift.breaks || []).map((plan) => [plan.key, {
      startTime: plan.key === 'lunch' ? lunch?.startTime || '' : '',
      endTime: plan.key === 'lunch' ? lunch?.endTime || '' : '',
      skipped: false,
    }])),
  };
}

export function attendanceBreakPayload(shiftBreaks = [], draftBreaks = {}) {
  return shiftBreaks.map((plan) => {
    const marked = draftBreaks[plan.key] || {};
    if (marked.skipped) return { key: plan.key, skipped: true };
    return {
      key: plan.key,
      ...(marked.startTime ? { startTime: marked.startTime } : {}),
      ...(marked.endTime ? { endTime: marked.endTime } : {}),
      skipped: false,
    };
  });
}
