export function attendanceLedgerChanges(previousContributionMinutes, calculated, date) {
  if (!Number.isInteger(previousContributionMinutes)) throw new Error('A contribuição anterior deve ser um número inteiro de minutos.');
  if (!calculated || !Array.isArray(calculated.components)) throw new Error('O resultado do cálculo é inválido.');

  const changes = [];
  if (previousContributionMinutes !== 0) {
    changes.push({
      type: 'reversal',
      minutes: -previousContributionMinutes,
      reason: `Compensação da marcação anterior (${date})`,
    });
  }
  if (calculated.complete) {
    for (const item of calculated.components) {
      if (item.minutes) changes.push({
        type: item.type,
        minutes: item.minutes,
        reason: `${item.label} — registro ${date}`,
      });
    }
  }
  return changes;
}
