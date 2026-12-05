export async function lockAnalyst(client, analystId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [analystId]);
}

export async function currentBalance(client, analystId) {
  const { rows } = await client.query('SELECT COALESCE(SUM(amount_minutes),0)::int AS balance FROM bank_transactions WHERE analyst_id=$1', [analystId]);
  return rows[0].balance;
}

export async function appendMovement(client, movement) {
  const before = await currentBalance(client, movement.analystId);
  const after = before + movement.minutes;
  const { rows } = await client.query(
    `INSERT INTO bank_transactions(analyst_id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,source_attendance_id,idempotency_key,reversal_of)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,analyst_id,movement_type,occurred_on,amount_minutes,balance_before,balance_after,reason,created_at`,
    [movement.analystId, movement.type, movement.date, movement.minutes, before, after, movement.reason, movement.attendanceId || null, movement.idempotencyKey || null, movement.reversalOf || null],
  );
  return rows[0];
}
