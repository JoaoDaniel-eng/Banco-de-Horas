import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { markDayOff } from '../server/services/day-off.js';
import { attendanceDraftFromRecord, scheduledRowsToAutoSave } from '../client/attendance-payload.js';
import { createAttendanceAutosaver } from '../client/attendance-autosave.js';

// Banco falso mínimo: saldo por analista, ponto do dia e atribuição do dia.
function makeDb({ balance = 0, contribution = null } = {}) {
  const state = { balance, contribution, schedule: null };
  const client = {
    async query(sql, values = []) {
      if (sql.startsWith('DELETE FROM attendance')) {
        if (state.contribution === null) return { rows: [] };
        const removed = state.contribution;
        state.contribution = null;
        return { rows: [{ balance_contribution_minutes: removed }] };
      }
      if (sql.startsWith('UPDATE analysts SET balance_minutes')) {
        state.balance += values[1];
        return { rows: [{ balance_minutes: state.balance }] };
      }
      if (sql.startsWith('SELECT balance_minutes FROM analysts')) {
        return { rows: [{ balance_minutes: state.balance }] };
      }
      if (sql.includes('INSERT INTO work_schedules')) {
        state.schedule = { analyst_id: values[0], work_date: values[1], shift_template_id: null, shift_snapshot: null, is_day_off: true };
        return { rows: [state.schedule] };
      }
      throw new Error(`SQL não esperado: ${sql}`);
    },
  };
  return { state, client };
}

test('marcar folga sem ponto não mexe no saldo', async () => {
  const { state, client } = makeDb({ balance: 221 });
  const saved = await markDayOff(client, { analystId: 'ana', date: '2026-12-17' });
  assert.equal(saved.is_day_off, true);
  assert.equal(saved.removedAttendance, false);
  assert.equal(saved.balanceMinutes, 221);
  assert.equal(state.balance, 221);
});

test('trocar ponto lançado para folga compensa a contribuição no banco', async () => {
  const { state, client } = makeDb({ balance: 251, contribution: 30 });
  const saved = await markDayOff(client, { analystId: 'ana', date: '2026-12-17' });
  assert.equal(saved.removedAttendance, true);
  assert.equal(saved.removedContributionMinutes, 30);
  assert.equal(saved.balanceMinutes, 221);
  // Marcar de novo é idempotente: sem ponto, nada muda.
  const again = await markDayOff(client, { analystId: 'ana', date: '2026-12-17' });
  assert.equal(again.removedAttendance, false);
  assert.equal(again.balanceMinutes, 221);
  assert.equal(state.balance, 221);
});

test('folga com saldo negativo do dia devolve a diferença', async () => {
  const { client } = makeDb({ balance: 200, contribution: -24 });
  const saved = await markDayOff(client, { analystId: 'ana', date: '2026-12-17' });
  assert.equal(saved.balanceMinutes, 224);
});

test('dia de folga não gera rascunho nem autosave de previstos', () => {
  const row = { analyst_id: 'ana', attendance_id: null, is_day_off: true, shift_template_id: null, shift_snapshot: null };
  const draft = attendanceDraftFromRecord(row, [], { entryTime: '08:36', shiftTemplateId: '1' });
  assert.deepEqual(draft, { shiftTemplateId: '', entryTime: '', exitTime: '', breaks: {}, dayOff: true });
  assert.deepEqual(scheduledRowsToAutoSave([row], { ana: draft }, {}, '2026-12-17', '2026-12-17'), []);
});

test('cancelar autosave impede ponto pendente de desfazer a folga', async () => {
  const calls = [];
  const saver = createAttendanceAutosaver({ delayMs: 1000, save: async (_key, payload) => calls.push(payload) });
  saver.schedule('2026-12-17:ana', { exitTime: '18:00' });
  await saver.cancel('2026-12-17:ana');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls, []);
});

test('cancelar espera salvamento em andamento terminar antes da folga', async () => {
  const order = [];
  const saver = createAttendanceAutosaver({
    delayMs: 1,
    save: async () => { await new Promise((resolve) => setTimeout(resolve, 30)); order.push('ponto'); },
  });
  saver.schedule('2026-12-17:ana', { exitTime: '18:00' });
  saver.flush('2026-12-17:ana');
  await saver.cancel('2026-12-17:ana');
  order.push('folga');
  assert.deepEqual(order, ['ponto', 'folga']);
});

test('interface tem opção Folga no ponto e Dashboard mostra folga', async () => {
  const app = await readFile(new URL('../client/app.jsx', import.meta.url), 'utf8');
  assert.match(app, /<option value="off">Folga<\/option>/);
  assert.match(app, /row\.is_day_off \? 'Folga'/);
  assert.match(app, /Folga — sem lançamento no banco/);
});
