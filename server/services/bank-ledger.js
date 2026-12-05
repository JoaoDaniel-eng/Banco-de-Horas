export async function lockAnalyst(client, analystId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [analystId]);
}

export function balanceResetMovement(balanceMinutes, date) {
  if (!Number.isInteger(balanceMinutes)) throw new Error('O saldo deve ser um número inteiro de minutos.');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A data do ajuste é inválida.');
  if (balanceMinutes === 0) return null;
  return {
    type: 'manual_adjustment',
    minutes: -balanceMinutes,
    date,
    reason: 'Zeragem do saldo solicitada pelo gerente.',
  };
}

export async function attendanceContributionSinceLastReset(client, analystId, attendanceId) {
  const { rows } = await client.query(
    `SELECT source.movement_type,source.amount_minutes
     FROM bank_transactions source
     WHERE source.analyst_id=$1 AND source.source_attendance_id=$2
       AND source.created_at > COALESCE(
         (SELECT MAX(reset.created_at) FROM bank_transactions reset
          WHERE reset.analyst_id=$1 AND reset.movement_type='manual_adjustment'
            AND reset.reason LIKE 'Zeragem do saldo%'),
         '-infinity'::timestamptz
       )
     ORDER BY source.created_at ASC,source.id ASC`,
    [analystId, attendanceId],
  );
  let contributionMinutes = 0;
  for (const row of rows) {
    const amount = Number(row.amount_minutes);
    if (row.movement_type !== 'reversal') {
      contributionMinutes += amount;
      continue;
    }
    if (contributionMinutes && Math.sign(amount) !== Math.sign(contributionMinutes)) {
      contributionMinutes += Math.sign(amount) * Math.min(Math.abs(amount), Math.abs(contributionMinutes));
    }
  }
  return contributionMinutes;
}

export async function currentBalance(client, analystId) {
  const { rows } = await client.query('SELECT COALESCE(SUM(amount_minutes),0)::int AS balance FROM bank_transactions WHERE analyst_id=$1', [analystId]);
  return rows[0].balance;
}

export async function appendMovement(client, movement) {
  const before = await currentBalance(client, movement.analystId);
  const after = before + movement.minutes;
  const { rows } = await client.query(
    `INSERT INTO bank_transactions(analyst_id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,source_attendance_id,idempotency_key,reversal_of,created_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp()) RETURNING id,analyst_id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,created_at`,
    [movement.analystId, movement.type, movement.date, movement.minutes, before, after, movement.reason, movement.attendanceId || null, movement.idempotencyKey || null, movement.reversalOf || null],
  );
  return rows[0];
}
