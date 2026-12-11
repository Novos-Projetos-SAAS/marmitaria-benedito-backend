# Castro Pires — Relatórios integrados

## Entregas

Os relatórios continuam no catálogo de `/admin/relatorios`, com exportação para PDF, impressão, filtros por data e permissões do módulo:

1. **Vendas Consolidadas:** valores de pedidos válidos da marmitaria e comandas fechadas, separados por origem, atendimento e dia. Colunas: data, origem, atendimento, quantidade e total vendido.
2. **Histórico de Comandas:** comandas abertas/fechadas, mesa ou balcão, cliente, itens ativos e estornados, valor dos itens, valor do pagamento registrado, método e datas. Filtro de período pela **data de abertura**.
3. **Recebimentos por Forma de Pagamento:** totais das vendas agrupados por método associado à operação, atendimento e origem. Mostra quantidade de operações e valor total por método. Filtros de período e origem.

Os dois relatórios consolidados usam o método informado no pedido ou registrado no fechamento de uma comanda. **Esses totais representam a movimentação comercial agrupada por método**, não substituem uma conciliação bancária, fiscal ou de operadora.

## Regras de cálculo

- Marmitaria: `pedidos.valor_total`, apenas pedidos não cancelados e não excluídos logicamente, pela data `pedidos.criado_em`.
- Comandas: `comanda_pagamentos.valor`, apenas comandas fechadas, pela data local de `comanda_pagamentos.pago_em` (fuso America/Sao_Paulo). Uma operação por comanda fechada.
- Comandas abertas: aparecem somente no Histórico de Comandas, com itens e valores de consumo; não são somadas em Vendas Consolidadas ou Recebimentos por Forma de Pagamento.
- Os itens estornados não entram no valor da comanda; sua quantidade permanece visível no histórico.
- Pedidos cancelados e excluídos logicamente não entram no consolidado.
- Uma venda inserida manualmente **em ambos os módulos** não pode ser deduplicada sem uma referência cruzada; registrar uma operação comercial em apenas um fluxo.
- Os três relatórios usam critérios de datas explícitos, que podem gerar resultados diferentes para uma comanda aberta em um dia e fechada em outro.
- Cada valor de venda é agregado uma vez por operação, sem somar valores de linhas de itens novamente.

## Evolução segura

- `20261130000400_relatorios_consolidados.js`: migration inicial já versionada.
- `20261201000100_simplificar_relatorios_financeiros.js`: migration corretiva aditiva. Substitui a view, as funções de consolidação por dia e por método e atualiza as configurações dos relatórios existentes. A função do Histórico de Comandas é preservada.
- As migrations históricas não são reescritas para manter a integridade de bancos que já as executaram. Após `migrate:latest`, o comportamento do catálogo corresponde à versão atual.
- O backend valida período (até 366 dias) e filtros disponíveis; as permissões existentes `relatorios.visualizar` e `relatorios.gerar` continuam válidas.
- O frontend preserva os componentes de relatórios; PDF e Excel reconhecem colunas monetárias atuais. O botão Excel continua desabilitado, como no sistema legado.

## Homologação em desenvolvimento

1. Faça backup e confirme que o banco de desenvolvimento pertence à Castro Pires.
2. Atualize frontend e backend para `feat/relatorios-consolidados`.
3. No backend execute `npm ci` e `npm test`; depois de revisar as migrations pendentes, execute **somente** `npx knex migrate:latest`. Não rode seeds antigos ou comandos de rollback.
4. Inicie backend e frontend. Acesse `/admin/relatorios` com usuário autorizado.
5. Gere os três relatórios para o mesmo período e confira os filtros por origem e atendimento.
6. Verifique que a marmitaria e as comandas aparecem separadas, com soma consistente, sem pedidos cancelados ou comandas abertas no consolidado.
7. Confira o relatório por método e o histórico de comandas, incluindo estornos e pagamentos.
8. Teste exportação PDF, impressão, usuário sem permissão, os relatórios antigos e a dashboard.

## Validação automatizada

O CI usa PostgreSQL 16 descartável e testa montagem da estrutura, geração autenticada dos três relatórios, exclusão de cancelados, listagem de comandas abertas, estornos, filtros, distribuição por método e ausência de duplicação. Valores fictícios: pedidos de R$ 100 e R$ 25, comandas fechadas de R$ 40 e R$ 30, total R$ 195 em quatro operações. O teste não utiliza o PostgreSQL do usuário.

A integração na `main` e o deploy permanecem pendentes.

## Revisão dos históricos e do faturamento geral

- **Histórico de Comandas:** apresenta somente Comanda, Abertura, Fechamento, Cliente, Situação, Itens ativos, Itens estornados, Recebido (R$) e Forma de pagamento. Preserva filtro de período, situação e atendimento, mas não retorna colunas extras.
- **Histórico de vendas geral:** novo nome do relatório originalmente cadastrado como Vendas Consolidadas. Mantém agrupamento por data, origem, atendimento, quantidade e total vendido.
- **Histórico de Marmitas:** novo nome do histórico antigo dos pedidos da marmitaria. Os pedidos podem conter marmitas, marmitas especiais e produtos; não inclui comandas.
- **Faturamento por Período:** passa a usar a view consolidada para somar os valores dos pedidos da marmitaria e comandas fechadas. O total do pedido já inclui seus produtos; os subtotais de `itens_pedido` não são somados novamente. O campo de quantidade representa **vendas** (pedidos válidos + comandas fechadas), e o ticket médio é calculado sobre essas operações.
- O filtro específico de status de pedido foi retirado do Faturamento por Período, porque excluiria indevidamente vendas de comandas que não têm os mesmos status. Permanecem filtros por período.
- Pedidos cancelados/excluídos logicamente e comandas ainda abertas ficam fora do faturamento consolidado.
- Data-base: data de criação dos pedidos; data de pagamento das comandas em `America/Sao_Paulo`. Pode divergir da data de abertura da comanda.
- **Bancos existentes:** migration nova `20261201000200_ajustar_historicos_e_faturamento_geral.js` atualiza configurações já cadastradas.
- **Bancos recém-criados:** os relatórios legados só são cadastrados depois das migrations; o seed aditivo `16_ajustar_relatorios_benedito.js` aplica títulos e configurações após o seed histórico do catálogo. Não reexecutar seeds destrutivos em bancos existentes.

Teste de conciliação no CI: dois pedidos válidos (R$ 100 e R$ 25, um com produto lançado em `itens_pedido`), duas comandas fechadas (R$ 40 e R$ 30), cancelado de R$ 70 e comanda aberta de R$ 15. **Faturamento = R$ 195; quatro vendas; ticket médio R$ 48,75.** Somar o produto ao valor do pedido novamente reprovaria esse teste.

A integração continua pendente de homologação no banco e navegador de desenvolvimento do usuário.

## Revisão de texto do catálogo

A migration `20261201000300_ajustar_textos_relatorios.js` atualiza o título **Histórico de vendas geral** e retira o nome próprio do estabelecimento das descrições de Histórico de vendas geral e Faturamento por Período. Em banco recém-inicializado, o seed aditivo `17_ajustar_textos_relatorios.js` reaplica a mesma apresentação após o cadastro legado. Não modificar nem reexecutar seeds históricos em bancos existentes.
