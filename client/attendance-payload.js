export function defaultLunchForStart(startTime) {
  if (startTime === '08:30') return { startTime: '12:30', endTime: '14:00' };
  if (startTime === '10:00') return { startTime: '14:00', endTime: '15:30' };
  return null;
}

const timeValue = (value) => value ? String(value).slice(0, 5) : '';

export function fillMissingAttendanceTimes(draft = {}, shift = {}) {
  return {
    entryTime: draft.entryTime || shift.startTime || '',
    exitTime: draft.exitTime || shift.endTime || '',
  };
}

export function attendanceDraftForShift(draft = {}, shift = {}) {
  return {
    ...draft,
    shiftTemplateId: String(shift.id ?? draft.shiftTemplateId ?? ''),
    ...fillMissingAttendanceTimes(draft, shift),
  };
}

export function fillPlannedAttendanceTimes(draft = {}, shift = {}) {
  const defaults = defaultLunchForStart(shift.startTime);
  const breaks = Object.fromEntries((shift.breaks || []).map((plan) => {
    const current = draft.breaks?.[plan.key] || {};
    if (plan.key !== 'lunch' || current.skipped) {
      return [plan.key, { startTime: current.startTime || '', endTime: current.endTime || '', skipped: Boolean(current.skipped) }];
    }
    return [plan.key, {
      startTime: current.startTime || defaults?.startTime || '',
      endTime: current.endTime || defaults?.endTime || '',
      skipped: false,
    }];
  }));
  return { ...draft, ...fillMissingAttendanceTimes(draft, shift), breaks };
}

export function attendanceBreakDrafts(plans = [], savedMarks = [], cachedDrafts = {}) {
  return Object.fromEntries(plans.map((plan) => {
    const savedMark = savedMarks.find((item) => item.key === plan.key);
    const saved = savedMark || {};
    const cached = cachedDrafts[plan.key] || {};
    const skipped = Object.prototype.hasOwnProperty.call(cached, 'skipped')
      ? Boolean(cached.skipped)
      : Boolean(saved.skipped);
    const startTime = skipped ? '' : Object.prototype.hasOwnProperty.call(cached, 'startTime')
      ? cached.startTime
      : savedMark ? timeValue(saved.startTime) : '';
    const endTime = skipped ? '' : Object.prototype.hasOwnProperty.call(cached, 'endTime')
      ? cached.endTime
      : savedMark ? timeValue(saved.endTime) : '';
    return [plan.key, { startTime, endTime, skipped }];
  }));
}

export function attendanceDraftFromRecord(row, templates = [], cached = {}) {
  const templateId = cached.shiftTemplateId || row.shift_template_id || row.shift_snapshot?.id || '';
  const selectedTemplate = templates.find((item) => String(item.id) === String(templateId));
  const shift = row.shift_snapshot && String(templateId) === String(row.shift_snapshot.id)
    ? row.shift_snapshot
    : selectedTemplate || row.shift_snapshot;
  return {
    shiftTemplateId: templateId ? String(templateId) : '',
    entryTime: Object.prototype.hasOwnProperty.call(cached, 'entryTime')
      ? cached.entryTime
      : timeValue(row.entry_time),
    exitTime: Object.prototype.hasOwnProperty.call(cached, 'exitTime')
      ? cached.exitTime
      : timeValue(row.exit_time),
    breaks: attendanceBreakDrafts(shift?.breaks || [], row.breaks || [], cached.breaks || {}),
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

export function attendanceSavePayload(row, draft, shift, date) {
  if (!row || !draft?.shiftTemplateId || !shift) return null;
  const savedShiftId = row.shift_snapshot?.id ?? row.shift_template_id ?? null;
  const changedShift = savedShiftId == null || String(savedShiftId) !== String(draft.shiftTemplateId);
  return {
    date,
    analystId: row.analyst_id,
    body: {
      ...(changedShift ? { shiftTemplateId: Number(draft.shiftTemplateId), changeShift: true } : {}),
      entryTime: draft.entryTime || null,
      exitTime: draft.exitTime || null,
      breaks: attendanceBreakPayload(shift.breaks || [], draft.breaks),
    },
  };
}
