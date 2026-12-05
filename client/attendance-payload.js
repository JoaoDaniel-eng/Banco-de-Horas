export function defaultLunchForStart(startTime) {
  if (startTime === '08:30') return { startTime: '12:30', endTime: '14:00' };
  if (startTime === '10:00') return { startTime: '14:00', endTime: '15:30' };
  return null;
}

const timeValue = (value) => value ? String(value).slice(0, 5) : '';

export function attendanceBreakDrafts(plans = [], savedMarks = [], cachedDrafts = {}, startTime) {
  const defaults = defaultLunchForStart(startTime);
  return Object.fromEntries(plans.map((plan) => {
    const saved = savedMarks.find((item) => item.key === plan.key) || {};
    const cached = cachedDrafts[plan.key] || {};
    const startTimeValue = Object.prototype.hasOwnProperty.call(cached, 'startTime')
      ? cached.startTime
      : timeValue(saved.startTime) || (plan.key === 'lunch' ? defaults?.startTime : '') || '';
    const endTimeValue = Object.prototype.hasOwnProperty.call(cached, 'endTime')
      ? cached.endTime
      : timeValue(saved.endTime) || (plan.key === 'lunch' ? defaults?.endTime : '') || '';
    return [plan.key, { startTime: startTimeValue, endTime: endTimeValue, skipped: false }];
  }));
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
