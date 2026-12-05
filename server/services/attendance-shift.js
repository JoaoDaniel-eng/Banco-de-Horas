export function resolveAttendanceShift({
  attendanceSnapshot = null,
  scheduleSnapshot = null,
  scheduleShiftTemplateId = null,
  scheduleIsDayOff = false,
  requestedShiftTemplateId = null,
  changeShift = false,
  selectedTemplateSnapshot = null,
}) {
  const currentShiftId = attendanceSnapshot?.id ?? scheduleShiftTemplateId ?? scheduleSnapshot?.id ?? null;
  const hasRequestedShift = requestedShiftTemplateId !== null && requestedShiftTemplateId !== undefined;
  const requestedDifferentShift = hasRequestedShift && (currentShiftId === null || String(requestedShiftTemplateId) !== String(currentShiftId));
  const explicitChange = Boolean(changeShift && hasRequestedShift) || requestedDifferentShift;

  if (scheduleIsDayOff && !explicitChange) return { conflict: 'day_off' };
  if (explicitChange) {
    if (!selectedTemplateSnapshot) return { conflict: 'shift_required' };
    return {
      snapshot: selectedTemplateSnapshot,
      shiftTemplateId: selectedTemplateSnapshot.id,
      changed: true,
    };
  }

  const snapshot = attendanceSnapshot || scheduleSnapshot;
  if (!snapshot) return { conflict: scheduleIsDayOff ? 'day_off' : 'schedule_required' };
  return {
    snapshot,
    shiftTemplateId: attendanceSnapshot?.id ?? scheduleShiftTemplateId ?? snapshot.id ?? null,
    changed: false,
  };
}
