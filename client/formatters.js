export function minutesLabel(value) {
  if (!Number.isInteger(Number(value))) return '—';
  const number = Number(value);
  const sign = number < 0 ? '-' : '';
  const absolute = Math.abs(number);
  return `${sign}${Math.floor(absolute / 60)}h${String(absolute % 60).padStart(2, '0')}`;
}
