# Time Control — plano de implementação

## Abordagem aprovada
Aplicação administrativa de uso exclusivo do gerente. O código será preparado para deploy em Render e banco PostgreSQL Neon; não será substituído por outro provedor. O preview desta sessão é apenas ambiente de desenvolvimento e não equivale a deploy no Render. Nenhuma credencial de serviço foi fornecida, então a conexão externa, geração/restauração real de backup e deploy serão itens pendentes até configuração e teste no ambiente do usuário.

## Arquitetura e fronteiras
- **Frontend:** React + Vite, JavaScript, CSS responsivo, chamadas same-origin `/api`; sem cálculos de saldo como fonte de verdade no cliente.
- **Backend:** Node.js + Express, API REST, validação Zod, sessão em cookie HttpOnly e armazenamento persistente PostgreSQL; login local de gerente por credenciais provisionadas fora do código (`ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`). Rate limit no login, Helmet, mensagens de erro controladas, queries parametrizadas e autorização em todas as rotas administrativas.
- **Dados:** PostgreSQL com `pg`, migrations SQL versionadas e transações. `DATABASE_URL` será DSN do Neon em runtime, nunca incluída no bundle do cliente nem no repositório. Pool fecha conexões ociosas e usa TLS apropriado ao Neon.
- **Render:** `render.yaml` declarará Web Service Node e Cron Job diário de backup. Arquivos de backup serão cifrados e enviados a armazenamento S3-compatível privado; sem bucket/credenciais o job falha explicitamente e grava estado de erro, sem alegar sucesso. Retenção de 30 dias somente quando houver suporte de armazenamento.
- **Persistência financeira:** livro-razão append-only em minutos inteiros; saldo é soma transacional dos lançamentos, serializada por analista. Correções de ponto criam lançamentos compensatórios e novos, nunca editam/excluem silenciosamente movimentações financeiras.
- **Calendário/histórico:** cada atribuição diária armazena cópia JSON imutável das regras aplicáveis; mudanças futuras em modelos não reescrevem dias já atribuídos.

## Regras de cálculo que serão configuráveis
Uma jornada prevista tem duração líquida = intervalo entre entrada/saída previstas menos intervalos previstos. Minutos efetivos são o intervalo entre entrada/saída reais menos intervalos efetivamente registrados. O saldo do dia compara os dois valores: dessa forma atraso, intervalos menores e trabalho após o fim previsto produzem diferença líquida sem contar o mesmo minuto duas vezes. A decomposição informativa será atraso (negativo), economia de intervalo (positivo), extensão após o fim (positivo) e saída antecipada/outros desvios líquidos; o total permanece igual à diferença líquida.

As escalas 1 e 2 têm almoço de 90 minutos predefinido e editável na tela de ponto: Escala 1 (08:30–18:00), almoço 12:30–14:00; Escala 2 (10:00–19:30), almoço 14:00–15:30. Escala 3 (12:00–20:00) não tem almoço. Pausas de café não são registradas nem entram no cálculo. Marcações incompletas permanecem pendentes e não alteram o saldo. As três escalas resultam em 8h líquidas nos horários de referência. Isso não altera artificialmente meta semanal, valor do dia ou distribuição semanal. Meta semanal (42h), valor do dia (7h30), distribuição semanal e composição das regras serão parâmetros editáveis. Os exemplos/testes de cálculo serão apresentados na interface de configurações para ajuste antes do uso operacional. Fuso do produto: America/Sao_Paulo.

## Salvamento automático do ponto
Alterações manuais em entrada, almoço e saída são salvas automaticamente após uma pausa curta e também são enviadas ao sair da tela. A escolha de uma escala, sozinha, salva apenas a escala do dia e não transforma horários previstos em marcações reais. Ao apagar uma marcação já calculada, a gravação pendente cria compensações append-only para retirar o efeito anterior do saldo; nenhum lançamento histórico é apagado. Erros de rede mantêm o rascunho visível e oferecem nova tentativa.

## Estrutura do projeto
- `client/`: aplicação React, navegação, páginas, formulários, tema e componentes de tabela/gráficos.
- `server/`: Express, rotas REST, middleware de sessão/autorização/validação, serviços de domínio, cálculos e relatórios.
- `server/db/`: pool PostgreSQL, repositórios parametrizados e migrations.
- `server/services/`: cálculo de ponto, livro-razão, dashboard, exportações e histórico de backup.
- `scripts/`: migração, criação local de hash, backup/restore documentados e verificações finitas.
- `tests/`: testes automatizados das regras em minutos, transições de banco e API.
- Raiz: `render.yaml`, `.env.example`, documentação de desenvolvimento/implantação/restauração, `plan.md` e `TODO.md`.

## Identidade visual
### Direções consideradas
- Interface de instrumentação industrial, com verde medido e cartões de estado: 0,07.
- Arquivo administrativo monocromático com linhas densas: 0,04.
- **Painel de cronometragem editorial**, grafite, branco e azul-petróleo discreto: escolhido; mantém o foco em precisão temporal sem imitar uma planilha nem usar temas de SaaS genérico.

### Design
- **Movimento:** interfaces de controle contemporâneas, com hierarquia editorial e números legíveis de painel operacional.
- **Princípios:** leitura rápida; alta densidade apenas na tabela de ponto; transparência entre previsão, marcação e saldo; acessibilidade antes de decoração.
- **Cores:** grafite `#20272B` ancora navegação; papel frio `#F4F6F5` dá contraste confortável; branco `#FFFFFF` separa superfícies; petróleo `#146C70` marca ações e estado ativo; âmbar `#A65B13` sinaliza atenção; vermelho `#B23A48` indica débito/erro. Modo escuro inverterá superfícies mantendo o mesmo destaque e contraste.
- **Layout:** shell com navegação lateral recolhível e cabeçalho contextual; dashboard com faixa curta de indicadores e área de equipe; tela de ponto prioriza tabela larga em desktop e cartões editáveis em telas estreitas.
- **Elementos assinatura:** totais em horas com unidade explícita; faixa fina que separa previsto de efetivo; pequenos marcadores de estado que não dependem só de cor.
- **Interação:** salvamento automático com estado visível (aguardando, salvando, salvo ou erro); foco visível; confirmação apenas para exclusão/desconto; datas e pendências sempre evidentes; respeitar `prefers-reduced-motion`.
- **Animação:** transições funcionais de 140–200 ms, sem movimento ambiente contínuo por padrão; decoração comemorativa sempre opcional e de baixa intensidade.
- **Tipografia:** Inter, conforme solicitação; escala consistente, algarismos tabulares para horários e saldos, texto sem caixa alta forçada.
- **Essência:** painel diário de ponto e banco de horas para o gerente, com rastreabilidade por minuto; preciso, sóbrio e prático.
- **Voz:** títulos orientados à tarefa e verbos claros. Exemplos: “Revise as marcações de hoje.” / “Este registro está incompleto e ainda não alterou o saldo.”
- **Wordmark:** “Time Control” acompanhado de um monograma geométrico de dois segmentos de relógio, sem sugerir um logotipo ou arquivo de marca existente.
- **Cor de marca:** azul-petróleo `#146C70`.

Os temas Padrão, Natal, Halloween, Páscoa, Ano-Novo, Dia dos Namorados e Independência do Brasil serão configuração independente do claro/escuro. Só haverá neve/decorações se ativadas pelo gerente. A referência visual “Banco De Horas” não estava presente entre os arquivos recebidos.

## Restrições e pendências externas
Não há credenciais Neon/Render, bucket privado, nomes dos quatro analistas ou imagem de referência no material efetivamente recebido. Não criar registros de pessoas fictícias. O gerente fará o cadastro inicial dos quatro analistas. O deploy, OAuth não solicitado, execução real de backup, restauração real, entrega do logo de referência e testes de reconexão com serviço publicado permanecem não verificados até a configuração externa.
