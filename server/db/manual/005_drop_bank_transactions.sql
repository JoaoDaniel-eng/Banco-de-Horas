-- Migration destrutiva. Aplicar somente após todos os serviços terem migrado para analysts.balance_minutes.
DROP TRIGGER IF EXISTS bank_transactions_sync_balance ON bank_transactions;
DROP FUNCTION IF EXISTS sync_bank_transaction_to_balance();
DROP TABLE bank_transactions;
DROP FUNCTION IF EXISTS reject_bank_transaction_mutation();
