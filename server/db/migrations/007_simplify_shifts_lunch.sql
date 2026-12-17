-- Simplificação do Time Control: escalas reais confirmadas pelo gerente
-- (foto da produção em 2026-12-17), com almoço sempre de 1h em cascata:
-- Primeiro Horário almoça 11:00–12:00, a Escala 2 entra no almoço quando o
-- primeiro volta (12:00–13:00) e a Escala 3 segue a mesma lógica
-- (13:00–14:00; antes ela não tinha almoço). As três jornadas dão 8h24
-- (504 min), então o valor de um dia de folga passa de 450 para 504.
-- Nada de histórico é apagado: pontos e dias passados mantêm a cópia da
-- escala da época; só os modelos e os dias futuros já atribuídos mudam.

INSERT INTO shift_templates (slug, name, start_time, end_time, breaks) VALUES
('escala-1', 'Primeiro Horário', '08:36', '18:00',
 '[{"key":"lunch","label":"Almoço","plannedMinutes":60,"startTime":"11:00","endTime":"12:00"}]'::jsonb),
('escala-2', 'Escala 2', '10:06', '19:30',
 '[{"key":"lunch","label":"Almoço","plannedMinutes":60,"startTime":"12:00","endTime":"13:00"}]'::jsonb),
('escala-3', 'Escala 3', '10:36', '20:00',
 '[{"key":"lunch","label":"Almoço","plannedMinutes":60,"startTime":"13:00","endTime":"14:00"}]'::jsonb)
ON CONFLICT (slug) DO UPDATE
SET name = EXCLUDED.name,
    start_time = EXCLUDED.start_time,
    end_time = EXCLUDED.end_time,
    breaks = EXCLUDED.breaks,
    active = true,
    updated_at = now();

-- Dias futuros já atribuídos passam a usar o modelo novo da mesma escala.
-- Dias passados e pontos gravados não são tocados.
UPDATE work_schedules s
SET shift_snapshot = jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'name', t.name,
      'startTime', t.start_time, 'endTime', t.end_time, 'breaks', t.breaks)
FROM shift_templates t
WHERE s.shift_template_id = t.id
  AND s.is_day_off = false
  AND s.work_date >= CURRENT_DATE;

-- Valor de um dia (folga/desconto) = jornada das três escalas: 8h24.
UPDATE app_settings
SET value = jsonb_set(value, '{dayMinutes}', '504'::jsonb),
    updated_at = now()
WHERE key = 'calculation_rules';

INSERT INTO app_settings (key, value) VALUES
('calculation_rules',
 '{"weeklyTargetMinutes":2520,"dayMinutes":504,"weeklyDistribution":{},"creditUnusedBreaks":true,"debitLongBreaks":true,"debitLateArrival":true,"creditEarlyStart":true,"creditAfterScheduledEnd":true,"debitEarlyDeparture":true,"calculationMode":"net_actual_vs_scheduled"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Temas comemorativos/decoração saíram da interface: volta ao visual padrão,
-- mantendo modo claro/escuro e cor de destaque já escolhidos.
UPDATE app_settings
SET value = value || '{"theme":"default","snow":false,"decorationIntensity":0,"animations":true}'::jsonb,
    updated_at = now()
WHERE key = 'appearance';
