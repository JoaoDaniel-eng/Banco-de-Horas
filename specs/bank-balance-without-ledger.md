# Saldo persistente sem livro-razão

## Objetivo e aceitação

Remover a navegação “Histórico” e todas as listagens/exportações de movimentos financeiros; apagar permanentemente `bank_transactions`; preservar o saldo líquido já existente de cada analista; continuar atualizando os saldos de forma transacional quando o ponto, ajustes manuais, descontos ou zeragens mudarem.

## Autoridade e comportamento novo

Após o cutover, `analysts.balance_minutes` será a única autoridade para o saldo atual. `attendance.balance_contribution_minutes` armazena, separadamente do saldo diário visível, a contribuição já aplicada ao saldo global para aquele ponto. Uma edição altera o saldo pela diferença entre a nova contribuição calculada (zero para ponto pendente) e esse valor persistido; isso também desfaz corretamente contribuições legadas inconsistentes, sem criar nem mostrar lançamentos financeiros. Ajustes, descontos e zeragens atualizam o mesmo inteiro na linha do analista dentro da transação já protegida por lock. O motivo de ajustes não será mantido como trilha financeira.

A tabela curta de deduplicação de requisições guardará somente a chave idempotente e sua expiração, sem analista, valor, motivo ou resposta. É infraestrutura para impedir repetição acidental, não histórico de operação; entradas expiradas são removidas durante novas requisições.

## Interface e API

Remover “Histórico”, movimentos recentes do dashboard, histórico do Banco de horas, endpoints que retornam transações e filtros/exports baseados em lançamentos. Manter “Relatórios” como relatório de marcações de ponto (analista, data, horários, situação, minutos trabalhados e saldo diário), com filtros e exportação. O endpoint do Banco de horas retornará somente saldo atual e dados agregados necessários à tela.

## Segurança e transações

Manter autenticação, autorização existente, validação Zod e queries parametrizadas. A atualização do saldo, alteração do registro de ponto e registro da chave idempotente são confirmados ou revertidos juntos. O lock do analista serializa mudanças concorrentes de ponto e saldo; o lock da chave idempotente evita repetição concorrente.

## Migração e cutover

1. Migration 004 adiciona `analysts.balance_minutes` e `attendance.balance_contribution_minutes`, bloqueia escritas no ledger durante o snapshot e preenche ambos com as somas legadas correspondentes. Instala temporariamente um trigger para manter o saldo e a contribuição por ponto sincronizados caso alguma versão antiga ainda insira no ledger. Cria deduplicação mínima com expiração curta.
2. Implantar a versão nova, que lê e grava o campo persistente, sem inserir nem consultar transações. Antes de apagar o ledger, verificar os serviços Render ligados ao mesmo repositório, que ambos executam a versão nova, e reconciliar saldos por analista com a soma original (total líquido atual conhecido: −120 minutos entre 4 analistas com transações). Se algum serviço antigo puder gravar, interromper a remoção.
3. Migration 005 remove o trigger temporário, a função de sincronização e `bank_transactions`, tornando irrecuperável a trilha no banco ativo. Confirmar o estado final da tabela e da aplicação.

## Recuperação e limites

A migration 004 é reversível no sentido de que o ledger ainda existe e o código antigo ainda pode ler a fonte original; alterações novas no saldo após o handoff tornam o retorno ao código antigo inseguro sem reconciliação. A migration 005 é destrutiva e não oferece rollback de dados; só aplicar depois da verificação de deploy e saldo. Backups externos antigos, se houver, podem continuar contendo cópias e têm política/retensão separada.

## Verificação

Testar saldo inicial, ajustes positivos/negativos, zeragem, edição e reedição de ponto, marcação pendente e deduplicação concorrente; confirmar que a nova implementação não contém consultas ou inserts para `bank_transactions`. Rodar testes focados, suíte existente, build, revisão do diff e checagem de migrations antes do push/deploy. Depois do deploy, verificar health check e saldo por analista antes da migration destrutiva.
