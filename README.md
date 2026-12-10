# Time Control

Aplicação privada de gerenciamento de ponto e banco de horas para o gerente. O backend e os cálculos de saldo ficam no servidor; o PostgreSQL/Neon é a fonte persistente. Serviço ativo no Render: https://time-control-hdaz.onrender.com. Não mantenha credenciais do Neon ou do gerente no repositório.

## Requisitos
Node.js 22+, npm 10.9.9 e PostgreSQL/Neon. O projeto mantém migrations SQL em `server/db/migrations`.

## Desenvolvimento
1. Copie `.env.example` para `.env` e defina `DATABASE_URL` do Neon ou de um PostgreSQL local, `SESSION_SECRET` com ao menos 32 caracteres, `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH`.
2. Gere o hash sem gravar a senha em arquivo: `npm run hash-password`; defina o hash recebido somente como variável de ambiente.
3. Para PostgreSQL local sem TLS, use `DATABASE_SSL=false` e `COOKIE_SECURE=false`. Não use essas opções no Preview HTTPS ou em produção.
4. Instale dependências: `npm ci`; aplique migrations: `npm run db:migrate`.
5. Inicie preview local: `npm run dev`. Vite roda na porta 3000 e a API Express em 3001. `npm start` roda o build em produção.

Sem Neon/DATABASE_URL o Preview abre a interface de login, mas a API de persistência retorna `503 database_not_configured`; não há contas ou saldos de demonstração. Login é habilitado apenas quando usuário, hash e DB são configurados.

## Controle de ponto e saldo
Ao escolher a escala, entrada, almoço e saída previstos já vêm preenchidos e podem ser alterados. Esses valores aparecem como "Previstos, ainda não salvos" e só são gravados quando o gerente altera qualquer horário ou clica em "Confirmar horários" (nesse momento o dia é gravado exatamente como está na tela). Se limpar os campos, o botão "Usar horários previstos" os preenche de novo. A caixa "Sem almoço" foi removida da interface; o intervalo previsto permanece no cálculo conforme as regras configuradas. Marcações incompletas ficam pendentes e não geram saldo. Escolher a escala, por si só, não grava marcação real.

O saldo atual é calculado no servidor e persistido por analista em `analysts.balance_minutes`. Ao editar ou apagar um horário, o sistema aplica somente a diferença entre a contribuição persistida daquela marcação e o novo cálculo. Essa contribuição interna é distinta do saldo diário visível e também corrige contribuições legadas de pontos pendentes. Marcações idênticas não alteram o saldo. O sistema não mantém histórico financeiro de ajustes, descontos ou alterações de saldo. Os relatórios exibem marcações de ponto, não lançamentos financeiros. Horários inválidos (saída antes da entrada, almoço fora da jornada etc.) são recusados com mensagem específica (HTTP 422) e o rascunho é mantido na tela.

Na tela Banco de horas, o gerente pode adicionar ou retirar minutos inteiros, descontar dias e zerar o saldo atual. Zerar o saldo também zera as horas extras e os atrasos do mês daquele analista: as extras/atrasos já acumuladas ficam marcadas como quitadas naquele ponto, o saldo fica em 0 e só o que for marcado ou corrigido depois volta a contar — e sempre descontado do banco dele, só a diferença (ex.: ponto de +30 min, zerar e corrigir para +35 resulta em +5). Retirar minutos, descontar dia(s) e tirar 1 dia de folga também abatem o mesmo valor das horas extras do mês daquele analista, das mais antigas para as mais novas; se o desconto for maior que as extras restantes, o card zera e o resto só reduz o saldo. A ação “Tirar 1 dia de folga” desconta os minutos definidos como um dia nas configurações e só pode ser usada quando o saldo for maior que um dia, preservando saldo positivo. Ela ajusta o banco; para marcar a data como folga na escala, registre-a também no Calendário. Essas operações atualizam somente o valor de saldo; não guardam justificativa nem criam histórico financeiro. A marcação diária continua sendo usada para aplicar diferenças quando um ponto é corrigido, mesmo após zeragem: ex., ponto de +30 min, zerar e depois apagar a saída desse dia resulta em −30 min.

No Dashboard, "Horas extras" e "Atrasos" do mês são recalculados a partir do estado atual dos pontos completos (`GET /api/dashboard/summary`), e não pela soma de lançamentos, para não contar correções em duplicidade — e descontando o que já foi quitado ao zerar o saldo de cada analista, para o card voltar a 0 na zeragem e só acumular o que vier depois dela.

Aviso de atualização: o app consulta `GET /api/version` a cada minuto e ao voltar para a aba; quando há uma nova implantação, aparece um aviso no topo da tela — clicar nele recarrega a página, como apertar F5. A versão é o commit do Render, quando disponível, ou um resumo dos arquivos do build.

## Render Free + Neon
O `render.yaml` define somente um Web Service Docker no plano Free; não cria Cron Job nem serviços pagos. O Render Free suspende o serviço após 15 minutos sem tráfego, pode levar cerca de um minuto para reativar e não é recomendado pelo Render para produção. O filesystem é efêmero, portanto PostgreSQL/Neon externo é obrigatório para dados persistentes. Configure `DATABASE_URL` TLS, `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH` como variáveis secretas do serviço. O Render gera `SESSION_SECRET`. Execute `npm run db:migrate` de forma controlada contra o Neon antes do primeiro login e após adicionar migrations. A migration `002_lunch_defaults.sql` configura as três escalas atuais e remove pausas de café. A migration `004_persist_bank_balance.sql` copia os saldos líquidos atuais para `analysts.balance_minutes`, migra a contribuição por ponto para `attendance.balance_contribution_minutes` e mantém temporariamente versões antigas compatíveis. Aplique-a antes de publicar o novo código. Faça e valide o deploy da nova aplicação em **todos** os serviços Render ligados a este repositório, confira o saldo individual de cada analista, e somente então aplique manualmente `005_drop_bank_transactions.sql` para apagar permanentemente `bank_transactions`. A migration 005 é destrutiva e não deve ser aplicada antes do cutover completo.

O plano gratuito não agenda backups pelo Render. `npm run backup` permanece disponível para configuração futura, mas só pode ser considerado funcional após configurar execução agendada externa, armazenamento S3 privado e testar geração e restauração.

## Restauração
Consultar `docs/backups.md`. Nunca restaurar sobre o banco operacional sem aprovação e janela definida. Recomendado restaurar primeiro para uma base Neon temporária e validar esquema e contagens.
Gere a chave de criptografia do backup com `openssl rand -base64 32`; guarde-a como `BACKUP_ENCRYPTION_KEY` apenas nos secrets do Render e em cofre seguro offline. A perda dessa chave torna os dumps criptografados irrecuperáveis.
