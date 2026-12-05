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
Selecione a escala e digite as marcações reais; cada alteração é salva automaticamente após uma breve pausa. A escala mostra horários planejados apenas como sugestões, sem registrá-los como ponto. Use “Usar horários previstos” para confirmá-los explicitamente. “Sem almoço” limpa e desativa os campos do intervalo e, com entrada e saída, o dia pode ser concluído e gerar o crédito previsto para o intervalo não utilizado. O cálculo desconta também 30 minutos fixos de café por dia, sem mostrar uma marcação de café na tela; assim, uma jornada de 08:30–18:00 com 1h30 de almoço contabiliza 7h30 trabalhadas. O saldo calculado é atualizado no banco de horas sem botão de confirmação. Se apagar um horário, a marcação fica pendente e o lançamento anterior é compensado no livro-razão; o histórico financeiro é mantido para auditoria. A escala, por si só, não é gravada como marcação real.

Na tela Banco de horas, o gerente pode zerar o saldo do analista selecionado após confirmação. A ação não apaga nem altera marcações de ponto; ela acrescenta uma compensação rastreável ao histórico financeiro. Ao corrigir ou apagar qualquer ponto, inclusive um dia anterior à zeragem, o sistema substitui a contribuição histórica total daquele dia pela nova contribuição. Exemplo: um dia de +30 min, zerado e depois apagado ajusta o saldo para −30 min; um dia de +60 min, zerado e depois corrigido para +65 min acrescenta somente +5 min ao saldo. Essa regra é intencional: saldo atual é a soma dos dias corrigidos e dos ajustes, não um corte imutável por data de zeragem. Todos os movimentos e compensações continuam imutáveis e append-only.

## Render Free + Neon
O `render.yaml` define somente um Web Service Docker no plano Free; não cria Cron Job nem serviços pagos. O Render Free suspende o serviço após 15 minutos sem tráfego, pode levar cerca de um minuto para reativar e não é recomendado pelo Render para produção. O filesystem é efêmero, portanto PostgreSQL/Neon externo é obrigatório para dados persistentes. Configure `DATABASE_URL` TLS, `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH` como variáveis secretas do serviço. O Render gera `SESSION_SECRET`. Execute `npm run db:migrate` de forma controlada contra o Neon antes do primeiro login e após adicionar migrations. A migration `002_lunch_defaults.sql` configura as três escalas atuais e remove pausas de café. A migration `003_backup_expired_status.sql` permite registrar backups expirados; migrations existentes não são reescritas.

O plano gratuito não agenda backups pelo Render. `npm run backup` permanece disponível para configuração futura, mas só pode ser considerado funcional após configurar execução agendada externa, armazenamento S3 privado e testar geração e restauração.

## Restauração
Consultar `docs/backups.md`. Nunca restaurar sobre o banco operacional sem aprovação e janela definida. Recomendado restaurar primeiro para uma base Neon temporária e validar esquema e contagens.
Gere a chave de criptografia do backup com `openssl rand -base64 32`; guarde-a como `BACKUP_ENCRYPTION_KEY` apenas nos secrets do Render e em cofre seguro offline. A perda dessa chave torna os dumps criptografados irrecuperáveis.
