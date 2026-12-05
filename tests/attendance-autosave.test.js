import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttendanceAutosaver } from '../client/attendance-autosave.js';

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

test('salva apenas o rascunho mais recente após o debounce', async () => {
  const calls = [];
  const saver = createAttendanceAutosaver({ delayMs: 15, save: async (_key, payload) => calls.push(payload.value) });
  saver.schedule('2026-12-05:analyst-1', { value: 'entrada' });
  saver.schedule('2026-12-05:analyst-1', { value: 'saída' });
  await wait(30);
  assert.deepEqual(calls, ['saída']);
});

test('serializa alterações enquanto uma gravação está em andamento', async () => {
  const calls = [];
  const releases = [];
  const saver = createAttendanceAutosaver({
    delayMs: 1000,
    save: async (_key, payload) => {
      calls.push(payload.value);
      await new Promise((resolve) => releases.push(resolve));
    },
  });
  const key = '2026-12-05:analyst-1';
  saver.schedule(key, { value: 'primeiro' });
  saver.flush(key);
  await wait();
  saver.schedule(key, { value: 'mais recente' });
  saver.flush(key);
  assert.deepEqual(calls, ['primeiro']);
  releases.shift()();
  await wait();
  assert.deepEqual(calls, ['primeiro', 'mais recente']);
  releases.shift()();
  await wait();
});

test('expõe falha e permite tentar novamente o último rascunho', async () => {
  const calls = [];
  const states = [];
  const saver = createAttendanceAutosaver({
    delayMs: 1000,
    save: async (_key, payload) => {
      calls.push(payload.value);
      if (calls.length === 1) throw new Error('offline');
    },
    onState: (_key, state) => states.push(state),
  });
  const key = '2026-12-05:analyst-1';
  saver.schedule(key, { value: 'rascunho' });
  saver.flush(key);
  await wait();
  saver.retry(key);
  await wait();
  assert.deepEqual(calls, ['rascunho', 'rascunho']);
  assert.ok(states.includes('error'));
  assert.equal(states.at(-1), 'saved');
});
