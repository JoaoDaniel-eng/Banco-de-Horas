export function parseWeeklyDistribution(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Formato inválido');
    return parsed;
  } catch {
    const error = new Error('A distribuição semanal deve ser JSON válido (ex.: {"seg": 480}).');
    error.code = 'invalid_weekly_distribution';
    throw error;
  }
}
