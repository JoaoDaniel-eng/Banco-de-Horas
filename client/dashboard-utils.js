export function dashboardChartEntries(analysts = []) {
  const firstNames = analysts.map((analyst) => String(analyst.name || '').trim().split(/\s+/)[0] || '—');
  const counts = new Map();
  for (const name of firstNames) counts.set(name, (counts.get(name) || 0) + 1);
  const labels = analysts.map((analyst, index) => counts.get(firstNames[index]) > 1 ? String(analyst.name || '').trim() : firstNames[index]);
  const labelCounts = new Map();
  for (const label of labels) labelCounts.set(label, (labelCounts.get(label) || 0) + 1);
  return analysts.map((analyst, index) => ({
    id: analyst.id,
    name: labelCounts.get(labels[index]) > 1 ? `${labels[index]} · ${String(analyst.id).slice(0, 4)}` : labels[index],
    saldo: Number(analyst.balanceMinutes || 0) / 60,
  }));
}

export function neutralizeSpreadsheetText(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}
