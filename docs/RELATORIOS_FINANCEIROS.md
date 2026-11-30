# Benedito — Relatórios financeiros integrados

## Escopo

Novos relatórios do catálogo existente `/admin/relatorios`:

1. **Vendas Consolidadas** — valores operacionais por data, origem (Marmitaria/Comandas) e canal (Delivery, Retirada, Presencial, Mesa, Balcão). Agrupa somente pedidos válidos e comandas **fechadas com pagamento registrado**.
2. **Histórico de Comandas** — abertas e fechadas, com atendimento, totais, itens estornados e pagamento quando registrado. O período é pela **data de abertura**.
3. **Recebimentos por Forma de Pagamento** — comparação por origem, canal e método selecionado/registrado, distinguindo valores com confirmação no sistema.

### Conceitos financeiros que NÃO podem ser confundidos

- Pedido da marmitaria: `pedidos.valor_total` representa **venda registrada**. `metodo_pagamento_id` é o método **selecionado**, não prova de pagamento; `valor_recebido = 0` e a situação é **Sem comprovação** (não significa inadimplência).
- Comanda: o recebimento é registrado em `comanda_pagamentos` durante o fechamento transacional. `valor_recebido = pg.valor`; situação **Confirmado**.
- Comanda aberta: o valor dos itens não está em `vw_benedito_movimentacao_vendas`, apenas no Histórico de Comandas. Não representa venda fechada/recebimento.
- Pedidos cancelados ou excluídos logicamente não entram no consolidado.
- O total de vendas **não** deve ser somado novamente ao total recebido: recebido é um subconjunto das vendas.
- Uma mesma venda lançada manualmente em `pedidos` **e** em `comandas` não tem vínculo para detecção de duplicação entre módulos. O operador não deve registrar a mesma venda em ambos.
- Valores de vendas na marmitaria são filtrados pela data de `pedidos.criado_em`. Comandas entram pela data de `comanda_pagamentos.pago_em` no fuso `America/Sao_Paulo`. O Histórico de Comandas usa `comandas.criado_em` no mesmo fuso. Totais entre relatórios com critérios de data diferentes não são necessariamente idênticos.
- As nomenclaturas são gerenciais/operacionais. O módulo não substitui conciliação com adquirentes, Pix ou caixa fiscal.

### Arquitetura

Migration `20261130000400_relatorios_consolidados.js` (NOVA, aditiva):
- `vw_benedito_movimentacao_vendas`: uma linha por pedido elegível ou por comanda fechada com pagamento (chave única de pagamento por comanda).
- Funções `fn_rel_vendas_consolidadas`, `fn_rel_historico_comandas` e `fn_rel_recebimentos_forma_pagamento`, todas com filtros JSON por período.
- Três novas entradas na tabela `catalogo_relatorios`, mantendo entradas/funções anteriores intocadas.
- Não modifica `pedidos`, `comandas`, `comanda_pagamentos` ou migrações históricas.

Protegido pelos controles existentes `relatorios.visualizar` e `relatorios.gerar`; filtros novos são validados no backend. Limite de **366 dias por consulta**, inclusive; datas válidas obrigatórias.

Frontend:
- Modal de filtros propõe o **mês corrente** como padrão só para os novos relatórios e exige período válido.
- Exportação PDF/Excel reconhece as novas colunas de valores em reais.
- Funcionalidades existentes de pesquisa, PDF e impressão preservadas. Botão Excel permanece desabilitado como no legado.

## Como homologar

1. Verifique backup recente do **banco de desenvolvimento** e as credenciais corretas, sem expor senha.
2. Atualize backend **e** frontend para `feat/relatorios-consolidados` (depende da branch `feat/comandas-mvp`). Não aplicar no banco de produção.
3. No backend execute `npm ci`, `npm test`. Em banco existente execute somente `npx knex migrate:latest` após revisão. **Não execute `seed:run` nem `migrate:rollback`**.
4. Reinicie backend/frontend; abra `/admin/relatorios` com usuário autorizado.
5. Gere os três relatórios para mesmo período; teste origem Marmitaria, Comandas, Mesa, Balcão, status de comanda e status de comprovação.
6. Compare manualmente com os valores de pedidos, comandas e pagamentos; valide exclusões e cancelamentos; teste PDF e impressão.
7. Confira que os 11 relatórios anteriores e a dashboard continuam operando.
8. Teste usuário sem `relatorios.gerar` (HTTP 403). O relatório de comandas exibe nomes de clientes; conceda acesso apenas a quem precise.

## Teste automatizado

No CI, `npm test` valida períodos e filtros; `scripts/relatorios.integration.mjs` cria registros *exclusivamente no PostgreSQL efêmero do GitHub Actions* (bloqueia outros ambientes) e verifica:
- Pedido de 100 e 25, cancelado de 70, comanda Mesa de 40 e Balcão de 30 e comanda aberta de 15.
- Vendas consolidadas: 195; confirmado: 70; sem comprovação: 125; **4 operações**.
- Histórico: abertas/fechadas, itens estornados (excluídos do valor) e recebimentos corretos.
- Recebimentos por forma: apenas 70 confirmados, pedidos sem comprovação separados.
- Repetir consulta não cria novo pagamento ou altera valores.
- Filtros de período invertido/opções inválidas retornam HTTP 400.

Não foi executado no PostgreSQL real do usuário. PRs e branches não alteram `main`.
