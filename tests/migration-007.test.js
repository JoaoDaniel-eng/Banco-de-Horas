import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateAttendance } from '../server/services/calculation.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const escalas = [
  { name: 'Primeiro Horário', startTime: '08:36', endTime: '18:00', lunch: ['11:00', '12:00'] },
  { name: 'Escala 2', startTime: '10:06', endTime: '19:30', lunch: ['12:00', '13:00'] },
  { name: 'Escala 3', startTime: '10:36', endTime: '20:00', lunch: ['13:00', '14:00'] },
];

test('migration 007 grava as três escalas reais com almoço de 1h em cascata e dia de 504 min', async () => {
  const sql = await readFile(path.join(root, 'server/db/migrations/007_simplify_shifts_lunch.sql'), 'utf8');
  for (const escala of escalas) {
    assert.match(sql, new RegExp(escala.name.replace('á', 'á')));
    assert.ok(sql.includes(`'${escala.startTime}'`) && sql.includes(`'${escala.endTime}'`), escala.name);
    assert.ok(sql.includes(`"startTime":"${escala.lunch[0]}","endTime":"${escala.lunch[1]}"`), escala.name);
  }
  assert.match(sql, /plannedMinutes":60/);
  assert.match(sql, /'\{dayMinutes\}', '504'/);
  // Histórico preservado: só dias futuros atribuídos são atualizados.
  assert.match(sql, /work_date >= CURRENT_DATE/);
  assert.doesNotMatch(sql, /DELETE|DROP TABLE/i);
});

test('as três escalas dão jornada de 8h24: horário previsto = saldo zero, +30 min de saída = +30', () => {
  for (const escala of escalas) {
    const shift = {
      startTime: escala.startTime, endTime: escala.endTime,
      breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 60, startTime: escala.lunch[0], endTime: escala.lunch[1] }],
    };
    const breaks = [{ key: 'lunch', startTime: escala.lunch[0], endTime: escala.lunch[1] }];
    const previsto = calculateAttendance({ entryTime: escala.startTime, exitTime: escala.endTime, shift, breaks });
    assert.equal(previsto.minutesWorked, 504, escala.name);
    assert.equal(previsto.dailyBalanceMinutes, 0, escala.name);
    const [h, m] = escala.endTime.split(':').map(Number);
    const total = h * 60 + m + 30; const later = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    const extra = calculateAttendance({ entryTime: escala.startTime, exitTime: later, shift, breaks });
    assert.equal(extra.dailyBalanceMinutes, 30, escala.name);
  }
});
