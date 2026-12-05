export function minutesLabel(value) {
  if (!Number.isInteger(Number(value))) return '—';
  const number = Number(value);
  const sign = number < 0 ? '-' : '';
  const absolute = Math.abs(number);
  return `${sign}${Math.floor(absolute / 60)}h${String(absolute % 60).padStart(2, '0')}`;
}

export function formatDaysAndHours(value, dayMinutes = 450) {
  if (!Number.isInteger(Number(value)) || !Number.isInteger(Number(dayMinutes)) || Number(dayMinutes) <= 0) return '—';
  const minutes = Number(value);
  const daySize = Number(dayMinutes);
  const sign = minutes < 0 ? '-' : '';
  const absolute = Math.abs(minutes);
  const days = Math.floor(absolute / daySize);
  const remainder = absolute % daySize;
  const hours = Math.floor(remainder / 60);
  const restMinutes = remainder % 60;
  const parts = [];
  if (days) parts.push(`${days} ${days === 1 ? 'dia' : 'dias'}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? 'hora' : 'horas'}`);
  if (restMinutes) parts.push(`${restMinutes} min`);
  return sign + (parts.join(' e ') || '0 horas');
}
