-- Alinha as escalas padrão ao fluxo de ponto confirmado pelo gerente.
-- A escala 1 passa a iniciar às 08:30; cafés deixam de compor o cálculo.
UPDATE shift_templates
SET start_time='08:30', end_time='18:00',
    breaks='[{"key":"lunch","label":"Almoço","plannedMinutes":90}]'::jsonb,
    updated_at=now()
WHERE slug='escala-1';

UPDATE shift_templates
SET breaks='[{"key":"lunch","label":"Almoço","plannedMinutes":90}]'::jsonb,
    updated_at=now()
WHERE slug='escala-2';

UPDATE shift_templates
SET breaks='[]'::jsonb,
    updated_at=now()
WHERE slug='escala-3';
