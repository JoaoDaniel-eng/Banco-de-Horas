import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceBreakPayload } from '../client/attendance-payload.js';

test('omite horários vazios das pausas para passar a validação HH:mm do servidor', () => {
  const result = attendanceBreakPayload(
    [{ key: 'morning' }, { key: 'lunch' }],
    { morning: { startTime: '', endTime: '', skipped: false }, lunch: { startTime: '12:00', endTime: '13:00', skipped: false } },
  );
  assert.deepEqual(result, [
    { key: 'morning', skipped: false },
    { key: 'lunch', startTime: '12:00', endTime: '13:00', skipped: false },
  ]);
  assert.equal(JSON.stringify(result).includes('"startTime":""'), false);
});
