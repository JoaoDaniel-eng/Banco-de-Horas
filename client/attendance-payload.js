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

export function attendanceBreakDrafts(plans = [], savedMarks = [], cachedDrafts = {}, startTime) {
  const defaults = defaultLunchForStart(startTime);
  return Object.fromEntries(plans.map((plan) => {
    const savedMark = savedMarks.find((item) => item.key === plan.key);
    const saved = savedMark || {};
    const cached = cachedDrafts[plan.key] || {};
    const startTimeValue = Object.prototype.hasOwnProperty.call(cached, 'startTime')
      ? cached.startTime
      : savedMark
        ? timeValue(saved.startTime)
        : (plan.key === 'lunch' ? defaults?.startTime : '') || '';
    const endTimeValue = Object.prototype.hasOwnProperty.call(cached, 'endTime')
      ? cached.endTime
      : savedMark
        ? timeValue(saved.endTime)
        : (plan.key === 'lunch' ? defaults?.endTime : '') || '';
    return [plan.key, { startTime: startTimeValue, endTime: endTimeValue, skipped: saved.skipped || false }];
  }));
}

export function attendanceDraftFromRecord(row, templates = [], cached = {}) {
  const templateId = cached.shiftTemplateId || row.shift_template_id || row.shift_snapshot?.id || '';
  const shift = templates.find((item) => String(item.id) === String(templateId)) || row.shift_snapshot;
  const hasSavedAttendance = Boolean(row.attendance_id);
  return {
    shiftTemplateId: templateId ? String(templateId) : '',
    entryTime: Object.prototype.hasOwnProperty.call(cached, 'entryTime')
      ? cached.entryTime
      : hasSavedAttendance ? timeValue(row.entry_time) : timeValue(row.entry_time) || shift?.startTime || '',
    exitTime: Object.prototype.hasOwnProperty.call(cached, 'exitTime')
      ? cached.exitTime
      : hasSavedAttendance ? timeValue(row.exit_time) : timeValue(row.exit_time) || shift?.endTime || '',
    breaks: attendanceBreakDrafts(shift?.breaks || [], row.breaks || [], cached.breaks || {}, shift?.startTime),
  };
}

export function attendanceBreakPayload(shiftBreaks = [], draftBreaks = {}) {
  return shiftBreaks.map((plan) => {
    const marked = draftBreaks[plan.key] || {};
    return {
      key: plan.key,
      ...(marked.startTime ? { startTime: marked.startTime } : {}),
      ...(marked.endTime ? { endTime: marked.endTime } : {}),
      skipped: false,
    };
  });
}
