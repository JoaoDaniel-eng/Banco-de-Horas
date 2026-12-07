-- Transição aditiva: mantém versões antigas compatíveis até o novo app assumir todos os writes.
LOCK TABLE bank_transactions IN ACCESS EXCLUSIVE MODE;

ALTER TABLE analysts
  ADD COLUMN IF NOT EXISTS balance_minutes integer NOT NULL DEFAULT 0;
ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS balance_contribution_minutes integer NOT NULL DEFAULT 0;

UPDATE analysts AS a
SET balance_minutes = COALESCE((
  SELECT SUM(t.amount_minutes)
  FROM bank_transactions AS t
  WHERE t.analyst_id = a.id
), 0)::integer;

UPDATE attendance AS a
SET balance_contribution_minutes = COALESCE((
  SELECT SUM(t.amount_minutes)
  FROM bank_transactions AS t
  WHERE t.source_attendance_id = a.id
), 0)::integer;

-- Somente UUID de idempotência e expiração; nenhum valor, motivo, ator ou resultado é armazenado.
CREATE TABLE IF NOT EXISTS request_deduplication (
  idempotency_key text PRIMARY KEY,
  transaction_id bigint NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS request_deduplication_expiry_idx ON request_deduplication(expires_at);

CREATE OR REPLACE FUNCTION sync_bank_transaction_to_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request_key text;
  claimed_transaction bigint;
BEGIN
  IF NEW.idempotency_key IS NOT NULL THEN
    request_key := split_part(NEW.idempotency_key, ':', 1);
    DELETE FROM request_deduplication WHERE expires_at <= now();
    INSERT INTO request_deduplication(idempotency_key, transaction_id, expires_at)
      VALUES(request_key, txid_current(), now() + interval '7 days')
      ON CONFLICT(idempotency_key) DO NOTHING;
    IF NOT FOUND THEN
      SELECT transaction_id INTO claimed_transaction
      FROM request_deduplication WHERE idempotency_key = request_key;
      IF claimed_transaction IS DISTINCT FROM txid_current() THEN
        RAISE EXCEPTION 'idempotency key already claimed';
      END IF;
    END IF;
  END IF;

  UPDATE analysts
  SET balance_minutes = balance_minutes + NEW.amount_minutes
  WHERE id = NEW.analyst_id;
  IF NEW.source_attendance_id IS NOT NULL THEN
    UPDATE attendance
    SET balance_contribution_minutes = COALESCE((
      SELECT SUM(amount_minutes)::integer
      FROM bank_transactions
      WHERE source_attendance_id = NEW.source_attendance_id
    ), 0)
    WHERE id = NEW.source_attendance_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS bank_transactions_sync_balance ON bank_transactions;
CREATE TRIGGER bank_transactions_sync_balance
AFTER INSERT ON bank_transactions
FOR EACH ROW EXECUTE FUNCTION sync_bank_transaction_to_balance();
