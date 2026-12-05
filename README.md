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
Ao escolher a escala, entrada, almoço e saída previstos já vêm preenchidos e podem ser alterados. Esses valores aparecem como "Previstos, ainda não salvos" e só são gravados quando o gerente altera qualquer horário ou clica em "Confirmar horários" (nesse momento o dia é gravado exatamente como está na tela). Se limpar os campos, o botão "Usar horários previstos" os preenche de novo. Quem não almoçou marca "Sem almoço" (o intervalo previsto vira crédito). Marcações incompletas ficam pendentes e não geram saldo. Escolher a escala, por si só, não grava marcação real.

O saldo é calculado no servidor. Ao editar ou apagar um horário, o sistema lança no livro-razão apenas a diferença: compensa tudo o que aquele dia já contribuía (somando todos os lançamentos ligados ao ponto) e lança o novo resultado. Salvar exatamente os mesmos valores não cria lançamento algum. O histórico é mantido para auditoria. Horários inválidos (saída antes da entrada, almoço fora da jornada etc.) são recusados com mensagem específica (HTTP 422) e o rascunho é mantido na tela.

Na tela Banco de horas, o gerente pode zerar o saldo do analista selecionado após confirmação. A zeragem acrescenta uma compensação rastreável ao histórico e não altera as marcações de ponto. **Atenção:** como o saldo é a soma dos dias e dos ajustes, corrigir ou apagar o ponto de um dia anterior à zeragem ajusta o saldo pelo que aquele dia valia (ex.: dia de +30 min, zerar, apagar a saída do dia → saldo −30 min). Para não afetar o saldo, não edite dias anteriores à zeragem.

No Dashboard, "Horas extras" e "Atrasos" do mês são recalculados a partir do estado atual dos pontos completos (`GET /api/dashboard/summary`), e não pela soma de lançamentos, para não contar correções em duplicidade.

## Render Free + Neon
O `render.yaml` define somente um Web Service Docker no plano Free; não cria Cron Job nem serviços pagos. O Render Free suspende o serviço após 15 minutos sem tráfego, pode levar cerca de um minuto para reativar e não é recomendado pelo Render para produção. O filesystem é efêmero, portanto PostgreSQL/Neon externo é obrigatório para dados persistentes. Configure `DATABASE_URL` TLS, `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH` como variáveis secretas do serviço. O Render gera `SESSION_SECRET`. Execute `npm run db:migrate` de forma controlada contra o Neon antes do primeiro login e após adicionar migrations. A migration `002_lunch_defaults.sql` configura as três escalas atuais e remove pausas de café.

O plano gratuito não agenda backups pelo Render. `npm run backup` permanece disponível para configuração futura, mas só pode ser considerado funcional após configurar execução agendada externa, armazenamento S3 privado e testar geração e restauração.

## Restauração
Consultar `docs/backups.md`. Nunca restaurar sobre o banco operacional sem aprovação e janela definida. Recomendado restaurar primeiro para uma base Neon temporária e validar esquema e contagens.
Gere a chave de criptografia do backup com `openssl rand -base64 32`; guarde-a como `BACKUP_ENCRYPTION_KEY` apenas nos secrets do Render e em cofre seguro offline. A perda dessa chave torna os dumps criptografados irrecuperáveis.
