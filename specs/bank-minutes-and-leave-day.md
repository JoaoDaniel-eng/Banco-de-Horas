# Ajustes do banco em minutos e compensação de folga

## Objetivo

Permitir que o gerente adicione ou retire minutos inteiros no saldo do analista e ofereça uma ação específica para compensar um dia de folga usando o banco de horas.

## Regra funcional

- Os ajustes manuais informam minutos inteiros, validados no cliente e no servidor.
- O valor de um dia é o `dayMinutes` configurado em `app_settings.calculation_rules` (fallback atual: 450 minutos).
- A ação “Tirar 1 dia de folga” só pode ser concluída quando o saldo atual for **maior que** um dia configurado. Ela desconta exatamente `dayMinutes`, preservando um saldo positivo remanescente.
- A ação altera somente o saldo acumulado. O gerente deve registrar a data como folga também no Calendário, se quiser que a escala daquele dia fique marcada.

## Implementação e segurança

A rota nova exige a autenticação já aplicada ao grupo `/api`, UUID de analista, chave de idempotência e validação do analista ativo. Usa transação, lock advisory do analista, leitura do saldo e atualização atômica em `analysts.balance_minutes`. A regra do limite é repetida no servidor; controles da interface não são autoridade. Ajustes existentes continuam parametrizados e não criam histórico financeiro.

## Aceitação

1. A tela oferece adicionar/remover minutos inteiros.
2. “Tirar 1 dia de folga” informa o valor do dia e só fica habilitado com saldo estritamente superior a esse valor.
3. A rota recusa com HTTP 409 qualquer saldo igual ou inferior ao limite e desconta exatamente o valor diário quando elegível.
4. Testes cobrem limites, uso de `dayMinutes` configurado, independência de transação e validação de minutos.
5. Testes focados, suíte geral, build Vite, sintaxe JS e `git diff --check` são executados antes de publicar.
