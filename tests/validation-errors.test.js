import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAttendance } from '../server/services/calculation.js';
import { ValidationError } from '../server/services/errors.js';

const shift = { startTime: '08:30', endTime: '18:00', breaks: [{ key: 'lunch', label: 'Almoço', plannedMinutes: 90 }] };
const lunch = (startTime, endTime) => [{ key: 'lunch', startTime, endTime }];
const falha = (input) => { try { calculateAttendance({ shift, ...input }); } catch (error) { return error; } return null; };

test('ERRO 9: entradas inválidas lançam ValidationError (HTTP 422) com a mensagem específica', () => {
  const casos = [
    [{ entryTime: '18:00', exitTime: '09:00', breaks: lunch('12:30', '14:00') }, 'A saída definitiva deve ser posterior à entrada no mesmo dia.'],
    [{ entryTime: '09:00', exitTime: '18:00', breaks: lunch('08:00', '09:30') }, 'Almoço: horário fora da jornada marcada.'],
    [{ entryTime: '08:30', exitTime: '18:00', breaks: lunch('14:00', '12:30') }, 'Almoço: retorno deve ser posterior à saída.'],
    [{ entryTime: '08:30', exitTime: '18:00', breaks: [...lunch('12:30', '14:00'), ...lunch('12:30', '14:00')] }, 'Há intervalos duplicados no registro.'],
    [{ entryTime: '08:30', exitTime: '18:00', breaks: [{ key: 'cafe', startTime: '10:00', endTime: '10:15' }] }, 'Intervalo não previsto na escala.'],
  ];
  for (const [input, message] of casos) {
    const error = falha(input);
    assert.ok(error instanceof ValidationError, message);
    assert.equal(error.status, 422);
    assert.equal(error.code, 'validation_error');
    assert.equal(error.message, message);
  }
});

test('falha de configuração interna não vira erro de validação do usuário', () => {
  assert.throws(() => calculateAttendance({ shift: null, entryTime: '08:30', exitTime: '18:00', breaks: [] }), (error) => !(error instanceof ValidationError));
});

test('dados válidos continuam calculando normalmente', () => {
  assert.equal(falha({ entryTime: '08:30', exitTime: '18:00', breaks: lunch('12:30', '14:00') }), null);
});
