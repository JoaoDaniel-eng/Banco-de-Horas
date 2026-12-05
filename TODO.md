# Time Control — resultados e critérios

## Correções deste lote (2026-12-05)
- [x] Item 1: registrar “Sem almoço” como intervalo ignorado e permitir crédito do período previsto.
- [x] Item 2: mostrar horários previstos como sugestão e preencher somente por ação explícita.
- [x] Item 3: preservar snapshot histórico, exigir troca explícita de escala e respeitar folgas.
- [x] Item 4: corrigir marcação pela diferença histórica no ledger append-only, inclusive após zeragem.
- [x] Item 5: devolver erros de cálculo como HTTP 422 e manter mensagem útil na linha.
- [x] Item 6: recalcular extras e atrasos do mês a partir do estado atual da tabela attendance.
- [x] Item 13: aceitar status de backup expired e continuar a poda após falha de atualização de um lote.
- [ ] Itens 7–12 (segurança): não alterados a pedido do gerente.
- [x] Itens 14–18: validar distribuição JSON, formatar saldo, rotular campos reservados, imprimir, desambiguar gráficos, proteger exportação Excel e atualizar documentação.
- [ ] A migration 003 foi verificada por teste estático de idempotência; não foi executada contra o Neon operacional.

## Base de aplicação, autenticação e instalação — em andamento
- [ ] Criar frontend completo em React e backend Node.js/Express com API REST, arquitetura modular e interface responsiva.
- [ ] Criar `Time Control` (duas palavras), documentação de instalação, `.env.example` sem credenciais reais e excluir `.env` do Git.
- [ ] Preparar conexão PostgreSQL/Neon por variável de ambiente, migrations e implantação Render de frontend/backend; não incluir Cloudflare, D1, Workers ou Pages.
- [ ] Criar login exclusivo do gerente com usuário e senha, senha em hash seguro, autenticação validada no backend, sessão segura, cookies HttpOnly/Secure/SameSite, proteção a tentativas abusivas, botão sair e sem cadastro público.
- [ ] Criar mecanismo seguro de configuração inicial de credenciais; manter credenciais fora do código.
- [ ] Implementar modo claro/escuro, persistir preferência, menu lateral fixo expansível com ícones e nomes, persistir expansão, animação suave e destaque de seção.

## Analistas — pendente
- [ ] Comportar inicialmente quatro analistas, com cadastro contendo somente nome; permitir adicionar, editar nome, excluir com confirmação sem apagar histórico financeiro e consultar perfil individual.
- [ ] No perfil, mostrar saldo atual, horas positivas/negativas, dias acumulados, histórico de movimentações e histórico de registros de ponto.
- [ ] Não criar login para analistas nem inserir nomes fictícios como se fossem dados reais.

## Escalas e calendário — pendente
- [ ] Criar três modelos atribuíveis a qualquer analista, não vinculados permanentemente a funcionários e editáveis nas configurações.
- [x] Escala 1: entrada 08h30, saída 18h00; almoço predefinido 12h30–14h00 (1h30), sem cafés.
- [x] Escala 2: entrada 10h00, saída 19h30; almoço predefinido 14h00–15h30 (1h30), sem cafés.
- [x] Escala 3: entrada 12h00, saída 20h00; sem almoço e sem cafés.
- [ ] Intervalos sem horários rígidos; gerente registra saídas e retornos reais.
- [ ] Criar calendário mensal interativo para visualizar os quatro analistas, navegar meses, consultar escala diária, alterar individualmente escala por dia, identificar folga/sem expediente, diferenciar escalas e consultar horários previstos.
- [ ] Ao clicar em um dia, abrir janela para selecionar/alterar a escala daquele analista; não permitir seleção de vários dias.
- [ ] Preservar cópia das regras atribuídas em cada dia; alterações futuras não podem modificar registros históricos.

## Controle de ponto e cálculos — pendente
- [ ] Criar uma tela de controle de ponto com tabela única dos quatro analistas, edição direta e seleção de data; permitir registro, correção, consulta de registros anteriores, visualização de pendências e salvamento posterior da saída real.
- [x] Colunas: analista, escala, entrada, saída/retorno do almoço, saída definitiva, total trabalhado e saldo diário.
- [x] Horários em HH:MM; almoço predefinido nas escalas 1 e 2 e desabilitado na escala 3; autosave após breve pausa e cálculo no backend.
- [x] Ao limpar uma marcação calculada, salvar o estado pendente, compensar a contribuição anterior no banco e manter campos apagados vazios ao reabrir.
- [x] Mostrar o estado do autosave e permitir nova tentativa em caso de falha de rede.
- [ ] Centralizar os cálculos no backend; usar minutos inteiros e fuso America/Sao_Paulo.
- [x] Registrar somente o almoço nas escalas 1 e 2; a diferença entre 90 minutos previstos e duração realizada integra o cálculo do saldo. Pausas de café removidas das escalas e da tela.
- [ ] Descontar minutos de atraso após entrada prevista; gerar crédito pelo tempo efetivamente trabalhado após 18h00/19h30/20h00 conforme escala.
- [ ] Não contar o mesmo período duas vezes, nem gerar crédito duplicado por intervalo reduzido somado ao trabalho após o fim previsto.
- [ ] Separar previsto, efetivo, tempo trabalhado, tempo de intervalo, créditos e débitos.
- [ ] Deixar configuráveis meta semanal inicialmente 42h, dia bancário 7h30, distribuição semanal e regras de créditos/débitos; não presumir distribuição não informada nem criar crédito/débito artificial para reconciliar divergências.
- [ ] Apresentar testes com exemplos reais e permitir ajuste dos parâmetros antes de considerar regra definitiva.

## Banco de horas e histórico financeiro — pendente
- [ ] Administrar créditos e débitos individuais; apresentar saldo no formato principal “2 dias e 2 horas” e secundário “17 horas”.
- [ ] Um dia equivale sempre a 7h30; exemplos: 7h30=1 dia, 15h=2 dias, 22h30=3 dias, 17h=2 dias e 2 horas; representar saldos negativos corretamente sem arredondamento indevido.
- [ ] Registrar horas extras, atrasos, intervalos não utilizados/reduzidos, descontos de dias e ajustes manuais.
- [ ] Botão “Descontar dia”: pedir confirmação, permitir motivo, descontar exatamente 7h30 por dia, registrar data, atualizar saldo, confirmar operação e permitir mais de um dia mediante confirmação.
- [ ] Ajustes manuais permitem adicionar/retirar horas e exigem justificativa; toda movimentação atualiza o saldo automaticamente.
- [ ] Histórico financeiro registra tipo, analista, data, horário, minutos, saldo anterior, saldo atualizado e motivo.
- [ ] Movimentações não podem ser alteradas silenciosamente; correção gera movimento compensatório.

## Dashboard e relatórios — pendente
- [ ] Dashboard após login, com total de analistas, analistas trabalhando, saldo positivo/negativo da equipe, horas extras e atrasos no mês.
- [ ] Gráficos: comparação do banco entre quatro analistas, evolução mensal de saldos, créditos/débitos e extras por analista, sem excesso de gráficos.
- [ ] Situação da equipe mostra analista, escala, entrada, situação e saldo; estados: aguardando entrada, trabalhando, café, almoço, finalizado, registro pendente.
- [ ] Ocorrências recentes: atrasos, horas extras, intervalos reduzidos, descontos de dias e ajustes manuais; indicadores clicáveis abrem detalhes.
- [ ] Dados reais calculados do banco, sem dados fictícios ou resultados inventados.
- [ ] Relatórios filtráveis combinados por analista, período inicial/final, dia, semana, mês e tipo de movimentação.
- [ ] Relatórios de horas trabalhadas, extras, atrasos, intervalos não utilizados, créditos, débitos, descontos de dias, saldo individual, saldo geral e histórico de movimentações.
- [ ] Exportar Excel (.xlsx), PDF e impressão respeitando filtros; documentos incluem nome Time Control, analista, período, data de geração, informações organizadas, totais e saldos.

## Personalização e configurações — pendente
- [ ] Interface profissional, minimalista, grafite/preto/cinza/branco, fonte Inter, ícones modernos, bordas/sombras discretas, animações suaves e responsividade.
- [ ] Área independente do modo claro/escuro para temas Padrão, Natal, Halloween, Páscoa, Ano-Novo, Dia dos Namorados e Independência do Brasil.
- [ ] Natal pode ter luzes/enfeites/neve; permitir ativar/desativar animações, controlar intensidade decorativa, ativar/desativar neve e escolher cores de destaque; preservar legibilidade.
- [ ] Usar a imagem enviada “Banco De Horas” como referência visual/elemento da identidade na tela de login ou área institucional discreta, quando o arquivo for recebido.

## Backups e operação externa — pendente
- [ ] Backup automático diário com PostgreSQL/Neon e Render Cron Jobs, usando ferramenta lógica apropriada como `pg_dump`.
- [ ] Preservar esquema e dados; registrar histórico, data/hora/resultado; permitir consultar backups disponíveis; documentar restauração e proteger cópias contra acesso público.
- [ ] Usar armazenamento durável privado, nunca presumir que disco temporário do Render é persistente; aproveitar recuperação/histórico nativo Neon respeitando plano.
- [ ] Retenção inicial de 30 dias se o armazenamento configurado permitir; consultar status em configurações.
- [ ] Não afirmar funcionamento de backup antes de testar geração e restauração efetivas.

## Segurança, integridade, testes e entrega — pendente
- [ ] Validar dados no backend, proteger rotas administrativas, parametrizar SQL, mitigar injeção SQL e XSS, proteger autenticação/sessões, tratar erros e manter logs sem segredos.
- [ ] Persistir registros após reinicializações/implantações.
- [ ] Prevenir registros/movimentações duplicados, créditos/débitos duplicados e corrupção por concorrência; transações PostgreSQL em operações financeiras; fonte de verdade consistente.
- [ ] UX rápida: poucos cliques, tabelas organizadas, edição intuitiva, confirmações importantes, feedback após salvar, erros claros, loading e adaptação a desktop/tablet/celular; otimizar controle de ponto para computador.
- [ ] Testar cadastro dos quatro analistas, nomes, escalas, calendário, marcações, atrasos, horas extras, intervalos, desconto de dia, ajustes, conversão, negativos, relatórios, Excel, PDF, backup, restauração, login/logout, responsividade, persistência e reconexão após reinício do Render.
- [ ] Criar testes automatizados de cálculo com horários reais e verificar ausência de períodos contados duas vezes.
- [ ] Entregar frontend, backend, PostgreSQL, migrations SQL, configuração Render, Neon, autenticação, backup, relatórios, testes, documentação de instalação/implantação.
- [ ] Não deixar botões sem função, não simular funcionalidades principais e não esconder erros com dados inventados; ambiguidades ficam configuráveis e documentadas.
- [ ] Desenvolver em cinco etapas e testar cada uma antes de avançar: (1) estrutura/frontend/backend/login/banco/analistas; (2) escalas/calendário/ponto/persistência; (3) cálculos/banco/créditos/débitos/desconto/histórico; (4) dashboard/relatórios/exportações/personalização; (5) backup/segurança/testes/documentação/implantação.
