// A chave existe somente para impedir repetição acidental; valores, motivos e respostas não são armazenados.
export async function claimRequestKey(client, key) {
  await client.query('DELETE FROM request_deduplication WHERE expires_at <= now()');
  const { rows } = await client.query(
    `INSERT INTO request_deduplication(idempotency_key, transaction_id, expires_at)
     VALUES($1, txid_current(), now() + interval '7 days')
     ON CONFLICT(idempotency_key) DO NOTHING
     RETURNING idempotency_key`,
    [key],
  );
  return rows.length > 0;
}
