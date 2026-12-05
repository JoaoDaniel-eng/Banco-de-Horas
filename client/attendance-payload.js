export function defaultLunchForStart(startTime) {
  if (startTime === '08:30') return { startTime: '12:30', endTime: '14:00' };
  if (startTime === '10:00') return { startTime: '14:00', endTime: '15:30' };
  return null;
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
  const shift = templates.find((item) => String(item.id) === String(templateId)) || row.shift_snapshot;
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

// Ao escolher/trocar a escala: dia sem ponto salvo recebe os horários previstos da nova escala;
// dia com ponto salvo ou rascunho digitado mantém o que já está lá.
export function draftAfterShiftChange(previous = {}, shift, { hasSavedMark = false, savedBreaks = [] } = {}) {
  const base = { ...previous, shiftTemplateId: String(shift.id) };
  if (hasSavedMark) return { ...base, breaks: attendanceBreakDrafts(shift.breaks || [], savedBreaks, previous.breaks || {}) };
  return { ...base, ...scheduledDraft(shift), scheduledFill: true };
}

// Horários previstos pela escala (entrada, saída e almoço padrão).
export function scheduledDraft(shift = {}) {
  const lunch = defaultLunchForStart(shift.startTime);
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
