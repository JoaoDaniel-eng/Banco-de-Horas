import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateAttendance } from '../server/services/calculation.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shift = { startTime: '08:36', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: '11:00', endTime: '12:00' }] };
const base = { entryTime: '08:36', exitTime: '18:00', shift, breaks: [{ key: 'lunch', startTime: '11:00', endTime: '12:00' }] };

test('configurações completas voltaram: regras, backups e personalização (sem calendário/relatórios)', async () => {
  const app = await readFile(path.join(root, 'client/app.jsx'), 'utf8');
  const routes = await readFile(path.join(root, 'server/routes.js'), 'utf8');
  for (const label of ['Meta semanal', 'Valor de um dia (minutos; 8h24 = 504)', 'Distribuição semanal em JSON',
    'Creditar intervalos não utilizados/reduzidos', 'Debitar intervalos acima do previsto', 'Debitar atraso na entrada',
    'Creditar entrada antecipada', 'Creditar trabalho após a saída prevista', 'Debitar saída antecipada',
    'Backups', 'Personalização', 'Tema comemorativo', 'Cor de destaque', 'Movimento e decoração']) {
    assert.ok(app.includes(label), `faltando na tela: ${label}`);
  }
  assert.ok(!app.includes('7h30 = 450') && !app.includes('480 min líquidos'));
  assert.ok(routes.includes("api.put('/settings/appearance'"));
  assert.ok(routes.includes("api.get('/backup-runs'"));
  assert.ok(!app.includes("id: 'calendar'") && !app.includes("id: 'reports'"));
});

test('cada checkbox de regra afeta o saldo como no antigo', () => {
  assert.equal(calculateAttendance(base).dailyBalanceMinutes, 0);
  const cases = [
    [{ entryTime: '08:46' }, { debitLateArrival: false }, -10],
    [{ entryTime: '08:26' }, { creditEarlyStart: false }, 10],
    [{ exitTime: '18:30' }, { creditAfterScheduledEnd: false }, 30],
    [{ exitTime: '17:30' }, { debitEarlyDeparture: false }, -30],
    [{ breaks: [{ key: 'lunch', startTime: '11:00', endTime: '12:30' }] }, { debitLongBreaks: false }, -30],
    [{ breaks: [{ key: 'lunch', startTime: '11:00', endTime: '11:30' }] }, { creditUnusedBreaks: false }, 30],
  ];
  for (const [patch, rules, expected] of cases) {
    assert.equal(calculateAttendance({ ...base, ...patch }).dailyBalanceMinutes, expected);
    assert.equal(calculateAttendance({ ...base, ...patch, rules }).dailyBalanceMinutes, 0);
  }
});
