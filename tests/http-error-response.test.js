import test from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../server/services/calculation.js';
import { httpErrorResponse } from '../server/services/http-error-response.js';

test('ValidationError mantém status, código e mensagem específica em HTTP 422', () => {
  assert.deepEqual(httpErrorResponse(new ValidationError('A saída definitiva deve ser posterior à entrada no mesmo dia.')), {
    status: 422,
    body: { error: 'validation_error', message: 'A saída definitiva deve ser posterior à entrada no mesmo dia.' },
  });
});

test('erro sem status HTTP explícito permanece interno e não vaza detalhes', () => {
  assert.deepEqual(httpErrorResponse(new Error('database secret detail')), {
    status: 500,
    body: { error: 'internal_error', message: 'Não foi possível concluir a operação. Verifique os dados e tente novamente.' },
  });
});
