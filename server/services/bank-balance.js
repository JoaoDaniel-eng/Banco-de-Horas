export async function lockAnalyst(client, analystId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [analystId]);
}

export function balanceResetDelta(balanceMinutes) {
  if (!Number.isInteger(balanceMinutes)) throw new Error('O saldo deve ser um número inteiro de minutos.');
  return balanceMinutes === 0 ? 0 : -balanceMinutes;
}

export function leaveDayDelta(balanceMinutes, dayMinutes) {
  if (!Number.isSafeInteger(balanceMinutes) || !Number.isSafeInteger(dayMinutes) || dayMinutes <= 0) {
    throw new Error('Saldo e duração do dia devem ser minutos inteiros válidos.');
  }
  return balanceMinutes > dayMinutes ? -dayMinutes : null;
}

export async function currentBalance(client, analystId) {
  const { rows } = await client.query('SELECT balance_minutes FROM analysts WHERE id=$1', [analystId]);
  return Number(rows[0]?.balance_minutes ?? 0);
}

// O saldo é o estado atual persistido; mudanças não geram linhas financeiras ou motivos auditáveis.
export async function applyBalanceChange(client, analystId, deltaMinutes) {
  if (!Number.isSafeInteger(deltaMinutes)) throw new Error('A alteração deve ser um número inteiro seguro de minutos.');
  const { rows } = await client.query(
    'UPDATE analysts SET balance_minutes=balance_minutes+$2 WHERE id=$1 RETURNING balance_minutes',
    [analystId, deltaMinutes],
  );
  if (!rows.length) throw new Error('Analista não encontrado ao atualizar o saldo.');
  return Number(rows[0].balance_minutes);
}
