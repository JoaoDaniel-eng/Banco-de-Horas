# Time Control

Aplicação privada de gerenciamento de ponto e banco de horas para o gerente. O backend e os cálculos de saldo ficam no servidor; o PostgreSQL/Neon é a fonte persistente. Esta cópia ainda não está conectada a um banco nem implantada no Render.

## Requisitos
Node.js 22+, npm 10.9.9 e PostgreSQL/Neon. O projeto mantém migrations SQL em `server/db/migrations`.

## Desenvolvimento
1. Copie `.env.example` para `.env` e defina `DATABASE_URL` do Neon ou de um PostgreSQL local, `SESSION_SECRET` com ao menos 32 caracteres, `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH`.
2. Gere o hash sem gravar a senha em arquivo: `npm run hash-password`; defina o hash recebido somente como variável de ambiente.
3. Para PostgreSQL local sem TLS, use `DATABASE_SSL=false` e `COOKIE_SECURE=false`. Não use essas opções no Preview HTTPS ou em produção.
4. Instale dependências: `npm ci`; aplique migrations: `npm run db:migrate`.
5. Inicie preview local: `npm run dev`. Vite roda na porta 3000 e a API Express em 3001. `npm start` roda o build em produção.

Sem Neon/DATABASE_URL o Preview abre a interface de login, mas a API de persistência retorna `503 database_not_configured`; não há contas ou saldos de demonstração. Login é habilitado apenas quando usuário, hash e DB são configurados.

## Render + Neon
Use o Blueprint `render.yaml`, configure as mesmas variáveis secretas no Web Service e no Cron Job; `DATABASE_URL` deve ser a string TLS do Neon. O Render executa `npm ci && npm run build`, `npm start` e verifica `/api/health`. Antes de disponibilizar o serviço, execute `npm run db:migrate` uma vez contra o Neon selecionado. Rotacione `SESSION_SECRET` apenas conforme plano de invalidação de sessões.

O Cron está programado para 06:15 UTC (03:15 em São Paulo; confirmar timezone/limites do plano Render) e exige `pg_dump` compatível disponível no ambiente, mais bucket S3-compatível privado com lifecycle/retention. O job deve falhar claramente se esses requisitos faltarem. Nenhum backup deve ser considerado funcional até validar arquivo, upload privado, download e restauração em banco isolado.

## Restauração
Consultar `docs/backups.md`. Nunca restaurar sobre o banco operacional sem aprovação e janela definida. Recomendado restaurar primeiro para uma base Neon temporária e validar esquema e contagens.
Gere a chave de criptografia do backup com `openssl rand -base64 32`; guarde-a como `BACKUP_ENCRYPTION_KEY` apenas nos secrets do Render e em cofre seguro offline. A perda dessa chave torna os dumps criptografados irrecuperáveis.
