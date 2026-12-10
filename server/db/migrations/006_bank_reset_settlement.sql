-- Zeragem do saldo também quita as horas extras / atrasos do mês daquele analista.
-- Antes, o dashboard recalculava extras/atrasos só a partir do ponto, então zerar
-- o saldo deixava o saldo em 0 mas o card "Horas extras no mês" continuava com o
-- valor antigo. Agora cada ponto guarda o quanto já foi quitado (settled_*) e o
-- dashboard só conta o que sobrou depois da zeragem. Pontos novos (settled = 0)
-- contam integralmente; ponto corrigido depois da zeragem conta só a diferença.
-- Aditiva e segura para rodar antes do deploy do código novo: o código antigo
-- ignora as colunas novas.
ALTER TABLE analysts
  ADD COLUMN IF NOT EXISTS bank_reset_at timestamptz;
ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS settled_overtime_minutes integer NOT NULL DEFAULT 0 CHECK (settled_overtime_minutes >= 0),
  ADD COLUMN IF NOT EXISTS settled_late_minutes integer NOT NULL DEFAULT 0 CHECK (settled_late_minutes >= 0);
