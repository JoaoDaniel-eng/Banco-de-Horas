# Implantação e configuração inicial

## Estado atual
O código está preparado para Render Web Service e Render Cron Job, com Neon como PostgreSQL. A implantação externa requer contas/projetos e credenciais que ainda não foram fornecidos; o Preview Manus não representa um serviço Render. Configure e valide primeiro em recursos de teste, não com dados reais.

## Configuração
Defina no ambiente do servidor: `DATABASE_URL` (DSN privada do Neon com TLS), `SESSION_SECRET` (32+ bytes aleatórios), `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (bcrypt, custo 12 ou superior), `NODE_ENV=production`, `COOKIE_SECURE=true`, `DATABASE_SSL=true`, `APP_TIMEZONE=America/Sao_Paulo`. Hash: `npm run hash-password` em terminal local controlado; forneça a senha no prompt e armazene o resultado somente no secret manager do Render. Nunca imprima ou registre credenciais.

O login de gerente é local por usuário/senha e é validado no backend. Não existe cadastro público ou fluxo de redefinição; a troca da credencial deve ser feita com alteração controlada das variáveis do Render. Cookies são HttpOnly, Secure, SameSite=None para suportar Preview HTTPS embutido, e a API usa token CSRF de sessão. Em desenvolvimento HTTP local, `COOKIE_SECURE=false` pode ser usado apenas em ambiente isolado.

## Render
`render.yaml` contém blueprint com serviços Node. Confirme custos/plano, variáveis, health check e cron na conta Render antes de aplicar. O serviço de web usa Node 22+; adicione uma etapa controlada `npm run db:migrate` após revisar a migration e antes de abrir tráfego. A aplicação não executa migrations destrutivas na inicialização.

O Cron executa `npm run backup`; precisa de PostgreSQL client `pg_dump` de versão compatível com o servidor Neon e armazenamento S3-compatível privado. A configuração de credenciais, teste de upload, política de retenção e restauração não estão verificados nesta sessão. Logs não devem conter URLs, senhas, cookies ou parâmetros sensíveis.
O `render.yaml` usa containers Node 22; o Dockerfile instala o cliente PostgreSQL necessário para `pg_dump`, compila a aplicação e remove dependências de desenvolvimento. Configure também `BACKUP_ENCRYPTION_KEY` como base64 de 32 bytes nos serviços Web e Cron (mesmo cofre/valor controlado). A perda da chave impede descriptografar as cópias.
