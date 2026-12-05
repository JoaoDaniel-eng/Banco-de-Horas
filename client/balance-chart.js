export function balanceChartDomain(values = []) {
  const balances = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  const minimum = Math.min(0, ...balances);
  const maximum = Math.max(0, ...balances);
  const lower = minimum < 0 ? Math.floor(minimum * 1.2 * 10) / 10 : 0;
  const upper = maximum > 0 ? Math.ceil(maximum * 1.2 * 10) / 10 : 2;
  return [lower, upper];
}
