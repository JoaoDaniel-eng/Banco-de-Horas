-- Permite identificar execuções cujo objeto foi removido pela política de retenção.
ALTER TABLE backup_runs DROP CONSTRAINT IF EXISTS backup_runs_status_check;
ALTER TABLE backup_runs
  ADD CONSTRAINT backup_runs_status_check
  CHECK (status IN ('running','succeeded','failed','expired'));
