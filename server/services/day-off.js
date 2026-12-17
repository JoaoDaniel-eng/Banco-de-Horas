import { applyBalanceChange, currentBalance } from './bank-balance.js';

// Marca o dia como folga (só marcação, sem desconto no banco: o desconto
// continua sendo a operação "Tirar 1 dia de folga" do Banco de horas).
// Se já havia ponto lançado naquele dia, ele é removido e a contribuição
// dele no banco é compensada pela diferença — igual a apagar a marcação —
// para não sobrar saldo/extras fantasmas de um dia de folga. Rodar de novo
// no mesmo dia é idempotente: sem ponto, nada muda no saldo.
// Pressupõe transação aberta e analista travado pelo chamador.
export async function markDayOff(client, { analystId, date }) {
  const removed = await client.query(
    'DELETE FROM attendance WHERE analyst_id=$1 AND work_date=$2::date RETURNING balance_contribution_minutes',
    [analystId, date],
  );
  const removedContributionMinutes = Number(removed.rows[0]?.balance_contribution_minutes || 0);
  if (removedContributionMinutes !== 0) {
    await applyBalanceChange(client, analystId, -removedContributionMinutes);
  }
  const saved = await client.query(
    `INSERT INTO work_schedules(analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off)
     VALUES($1,$2::date,NULL,NULL,true)
     ON CONFLICT(analyst_id,work_date) DO UPDATE
       SET shift_template_id=NULL,shift_snapshot=NULL,is_day_off=true
     RETURNING analyst_id,work_date,shift_template_id,shift_snapshot,is_day_off`,
    [analystId, date],
  );
  return {
    ...saved.rows[0],
    removedAttendance: removed.rows.length > 0,
    removedContributionMinutes,
    balanceMinutes: await currentBalance(client, analystId),
  };
}
