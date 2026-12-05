CREATE TABLE IF NOT EXISTS analysts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE IF NOT EXISTS shift_templates (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  start_time char(5) NOT NULL CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time char(5) NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  breaks jsonb NOT NULL CHECK (jsonb_typeof(breaks) = 'array'),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO shift_templates (slug,name,start_time,end_time,breaks) VALUES
('escala-1','Escala 1','08:00','18:00','[{"key":"morning","label":"Café da manhã","plannedMinutes":15},{"key":"lunch","label":"Almoço","plannedMinutes":90},{"key":"afternoon","label":"Café da tarde","plannedMinutes":15}]'::jsonb),
('escala-2','Escala 2','10:00','19:30','[{"key":"morning","label":"Café da manhã","plannedMinutes":15},{"key":"lunch","label":"Almoço","plannedMinutes":90},{"key":"afternoon","label":"Café da tarde","plannedMinutes":15}]'::jsonb),
('escala-3','Escala 3','12:00','20:00','[{"key":"morning","label":"Café da manhã","plannedMinutes":15},{"key":"afternoon","label":"Café da tarde","plannedMinutes":15}]'::jsonb)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS work_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analyst_id uuid NOT NULL REFERENCES analysts(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  shift_template_id integer REFERENCES shift_templates(id) ON DELETE RESTRICT,
  shift_snapshot jsonb,
  is_day_off boolean NOT NULL DEFAULT false,
  UNIQUE (analyst_id, work_date),
  CHECK ((is_day_off AND shift_snapshot IS NULL) OR (NOT is_day_off AND shift_snapshot IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analyst_id uuid NOT NULL REFERENCES analysts(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  shift_snapshot jsonb NOT NULL,
  entry_time char(5) CHECK (entry_time IS NULL OR entry_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  exit_time char(5) CHECK (exit_time IS NULL OR exit_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  breaks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(breaks) = 'array'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete')),
  minutes_worked integer CHECK (minutes_worked IS NULL OR minutes_worked >= 0),
  daily_balance_minutes integer,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (analyst_id, work_date)
);

CREATE TABLE IF NOT EXISTS bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analyst_id uuid NOT NULL REFERENCES analysts(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN ('late','early_start','overtime','early_departure','break_credit','break_debit','daily_balance','attendance_correction','day_deduction','manual_adjustment','reversal')),
  occurred_on date NOT NULL,
  amount_minutes integer NOT NULL CHECK (amount_minutes <> 0),
  balance_before integer NOT NULL,
  balance_after integer NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  source_attendance_id uuid REFERENCES attendance(id) ON DELETE RESTRICT,
  idempotency_key text UNIQUE,
  reversal_of uuid REFERENCES bank_transactions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (balance_after = balance_before + amount_minutes)
);
CREATE INDEX IF NOT EXISTS bank_transactions_analyst_date_idx ON bank_transactions(analyst_id,occurred_on DESC,created_at DESC);
CREATE INDEX IF NOT EXISTS bank_transactions_created_idx ON bank_transactions(created_at DESC);

CREATE OR REPLACE FUNCTION reject_bank_transaction_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'bank_transactions are immutable; append a compensating transaction'; END;
$$;
DROP TRIGGER IF EXISTS bank_transactions_immutable ON bank_transactions;
CREATE TRIGGER bank_transactions_immutable BEFORE UPDATE OR DELETE ON bank_transactions
FOR EACH ROW EXECUTE FUNCTION reject_bank_transaction_mutation();

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_settings(key,value) VALUES
('calculation_rules','{"weeklyTargetMinutes":2520,"dayMinutes":450,"weeklyDistribution":{},"creditUnusedBreaks":true,"debitLongBreaks":true,"debitLateArrival":true,"creditEarlyStart":true,"creditAfterScheduledEnd":true,"debitEarlyDeparture":true,"calculationMode":"net_actual_vs_scheduled"}'::jsonb),
('appearance','{"colorMode":"light","theme":"default","animations":true,"decorationIntensity":20,"snow":false,"accentColor":"#146C70"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS backup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('running','succeeded','failed')),
  object_key text,
  checksum_sha256 text,
  size_bytes bigint,
  message text
);
