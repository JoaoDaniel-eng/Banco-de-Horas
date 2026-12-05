# Implantação e configuração inicial

## Estado do deploy gratuito
O `render.yaml` define somente um Web Service Docker no plano Free. Não cria um Cron Job, banco Render ou outro recurso pago. O Render Free suspende o serviço após 15 minutos sem requisições, leva cerca de um minuto para inicializar quando acessado novamente, usa filesystem efêmero e não é recomendado pelo Render para produção. A persistência precisa vir de um PostgreSQL externo, como Neon. A criação e o primeiro deploy só devem ser aprovados após revisar o plano do Render e configurar as variáveis necessárias.

## Configuração
Defina no ambiente do servidor: `DATABASE_URL` (DSN do Neon com TLS), `ADMIN_USERNAME` e `ADMIN_PASSWORD_HASH` (bcrypt, custo 12 ou superior), `NODE_ENV=production`, `COOKIE_SECURE=true`, `DATABASE_SSL=true`, `APP_TIMEZONE=America/Sao_Paulo`. O Blueprint gera `SESSION_SECRET`. Gere o hash sem gravar a senha em arquivo com `npm run hash-password`; defina o hash somente como variável de ambiente. Nunca imprima ou registre credenciais.

O login de gerente é local por usuário/senha e validado no backend. Não existe cadastro público ou fluxo de redefinição; a troca da credencial deve ser feita com alteração controlada das variáveis do Render. Cookies são HttpOnly, Secure, SameSite=None para Preview HTTPS, e a API usa token CSRF. Em desenvolvimento HTTP local, `COOKIE_SECURE=false` pode ser usado apenas em ambiente isolado.

## Render e Neon
`render.yaml` aponta para a branch `main` deste repositório e usa Free compute. O Render compila a imagem Docker a partir do `Dockerfile` e verifica `/api/health`. Antes de liberar login, crie/configure o PostgreSQL Neon, defina as variáveis privadas no Render e execute `npm run db:migrate` uma vez contra o banco selecionado. A aplicação não executa migrations destrutivas na inicialização.

O limite gratuito pode incluir cotas de horas de instância, build e tráfego; exceder limites sem forma de pagamento pode suspender serviços ou builds. Consulte o painel do Render. A integração com Neon é tráfego de saída, sujeito a limites/controles de abuso do plano gratuito.

## Backups
O plano Free não oferece Cron Jobs. O script `npm run backup` continua no repositório, mas não é agendado por este Blueprint. Portanto, não há backup diário automático neste modo. Para ativar backup, será necessário configurar um agendador externo compatível, PostgreSQL client (`pg_dump`) de versão adequada, armazenamento S3-compatível privado e segredos em cofre seguro. A geração, envio, retenção, download, descriptografia e restauração precisam ser testados antes de declarar os backups operacionais.

Consulte `docs/backups.md` para o procedimento de restauração. Nunca restaure sobre o banco operacional sem aprovação e janela definida; valide primeiro em uma base temporária.
