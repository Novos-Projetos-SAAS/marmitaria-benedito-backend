# Castro Pires — operação presencial com comanda de papel

## Mudanças desta etapa

1. **Comanda física:** ao abrir, o operador pode informar um número da comanda de papel, independente do ID interno. Dois papéis com o mesmo número não podem estar associados a comandas abertas simultaneamente. A numeração é preservada após fechamento ou cancelamento para auditoria. O campo é opcional, permitindo migração gradual da operação.
2. **Produtos:** o frontend substitui o select grande por busca local por nome, com resultados limitados e seleção explícita. Preço é sempre lido pela API ao lançar; valores digitados no navegador não definem o preço.
3. **Buffet/peso:** no lugar do lançamento avulso da interface, o operador informa a descrição e o peso em kg (até 3 decimais, como `1,589`). O servidor busca o preço/kg cadastrado por responsável autorizado, converte peso em gramas e preço em centavos e calcula o subtotal arredondando meio centavo para cima. O item guarda peso, preço/kg e total do momento do lançamento; alterações futuras no preço não reprecificam consumos históricos. O endpoint legado de lançamento avulso é mantido para compatibilidade.
4. **Preço/kg:** uma configuração única para o estabelecimento, sem preço padrão fictício. O administrador ou usuário com `comandas.configurar_preco_kg` define antes do primeiro lançamento por peso.
5. **Mesas:** edição de nome, capacidade e descrição; desativação lógica apenas de mesas sem comandas abertas. A mesa desativada deixa de aparecer na listagem, mas registros históricos continuam referenciando a mesma mesa.
6. **Cancelamento:** aberto ou fechado. Uma comanda paga exige confirmação explícita de que a devolução integral **já foi realizada fora do sistema**. O backend registra motivo, usuário, data e, se paga, valor devolvido em `comanda_estornos`. Não chama adquirente de cartão nem Pix; portanto, não é reembolso automático. A operação é transacional e idempotente. Comandas canceladas não entram em `vw_benedito_movimentacao_vendas`, `fn_rel_faturamento_periodo` ou relatórios de vendas. Aparecem em **Comandas Canceladas**, com original e valor devolvido.

## Permissões novas

- `mesas.editar`: atualizar mesa.
- `mesas.desativar`: desativar mesa livre.
- `comandas.configurar_preco_kg`: modificar preço por kg.
- `comandas.cancelar`: cancelar comanda, incluindo confirmação de devolução para as já pagas.

As permissões são cadastradas automaticamente pela nova migration em banco com usuários existentes e pelo seed **aditivo 18** no bootstrap novo. Não reexecutar todos os seeds em banco existente.

## Segurança e migração

- Nova migration: `20261202000100_operacao_peso_estornos.js`. Não altera migrations históricas.
- `comanda_operacoes` registra assinatura, chave de idempotência e resposta também nas novas operações.
- Validação no backend da situação, permissões, preço/kg, peso, motivo e confirmação de devolução. Não é permitido cancelar duas vezes, editar consumo após fechar/cancelar ou desativar mesa ocupada.
- **Não executar migrations em produção sem backup, plano de rollback e homologação prévia.**
- Não mesclar automaticamente antes de avaliar os PRs predecessores: backend PR #4 e frontend PR #5, ambos com cartões de mesas.

## Homologação recomendada

1. Criar papel `P-101`, tentar abrir duplicado e conferir bloqueio; fechar e testar reuso de numeração.
2. Cadastrar preço/kg `79,90`, lançar `1,589 kg` e verificar **R$ 126,96**; mudar preço e verificar que o item anterior mantém seu valor.
3. Buscar produtos com acentos e nomes parcialmente digitados, adicionar e conferir preço do cadastro.
4. Editar mesa livre, tentar desativar mesa ocupada (deve bloquear), desativar livre e conferir sumiço sem excluir histórico.
5. Cancelar comanda aberta; conferir liberação da mesa e ausência de pagamento.
6. Fechar uma comanda e consultar seus itens/pagamento; tentar cancelar sem confirmação de devolução (deve bloquear). **Realizar devolução externa antes**, marcar confirmação, cancelar e conferir relatório **Comandas Canceladas** e exclusão do faturamento.
7. Testar usuário sem permissões de preço, edição de mesas e cancelamento; verificar HTTP 403.
8. Confirmar regressão do site público, delivery, pedidos, comandas e relatórios.

O CI usa PostgreSQL 16 temporário e dados fictícios. Nenhum banco real foi alterado.

## Pagamentos combinados (dinheiro + Pix, cartão etc.)

A comanda aceita de **1 a 10 formas de pagamento no mesmo fechamento**. Exemplo: R$ 30,00 em dinheiro + R$ 20,00 em Pix, total R$ 50,00.

- Endpoint `POST /comandas/:id/fechar` recebe `{ "pagamentos": [ { "metodo_pagamento_id": 1, "valor": "30.00" }, { "metodo_pagamento_id": 2, "valor": "20.00" } ] }`, além do contrato antigo com apenas `metodo_pagamento_id`.
- O backend valida valores positivos em centavos, métodos ativos, métodos distintos, máximo 10, soma exata, status da comanda e idempotência. Uma soma incompleta ou excedente não fecha a comanda.
- `comanda_pagamentos` continua contendo **um registro do total da comanda**, para preservar o contrato de vendas/relatórios e evitar multiplicação de receita.
- `comanda_pagamento_formas` detalha as parcelas em relação 1:N, com métodos e valores, na **mesma transação**. A migration `20261202000200_pagamentos_multiplas_formas.js` cria a tabela, converte pagamentos antigos em uma parcela e substitui funções SQL específicas de recebimentos/histórico/canceladas.
- `Vendas Consolidadas` e `Faturamento por Período` contam **uma única venda** por comanda, independentemente da quantidade de formas utilizadas.
- `Recebimentos por Forma de Pagamento` soma **os valores individuais** em cada método, sem duplicar o valor total. Histórico de Comandas mantém nove colunas e identifica os métodos combinados; o modal apresenta o valor de cada forma.
- O cancelamento de uma comanda fechada continua exigindo que a devolução integral já tenha sido efetuada **fora do sistema** antes do registro. O sistema não estorna Pix ou cartões automaticamente.
- O frontend usa `SweetAlert2` já existente, em vez de `window.confirm` para estorno de itens, desativação de mesa, cancelamento e fechamento, preservando `react-hot-toast` para feedback não bloqueante.

**Homologação necessária:** pagamento só em dinheiro, só Pix, combinado, método repetido, valor inválido, soma divergente, tentativa de duplo fechamento, reenvio idempotente, consulta pós-fechamento, cancelamento e relatório financeiro por método. Testes automatizados usam valores fictícios no PostgreSQL 16 do CI.

## Histórico completo de comandas com paginação

O endpoint `GET /comandas` mantém o formato `{ status: 'success', data: [...] }`, incluindo o metadado adicional `pagination`.

- Filtros: `status=aberta|fechada|cancelada` ou sem status para **Todas**.
- Parâmetros: `page` (inteiro positivo, padrão 1) e `per_page` (20, 50 ou 100; padrão 20).
- Resposta: `pagination: { page, per_page, total, total_pages }`. Resultados ordenados por ID decrescente, garantindo navegação estável sem registros repetidos entre páginas de uma consulta estática.
- A consulta filtra no banco e faz `COUNT` apenas do filtro selecionado. Não existe teto de 100 registros no histórico: o usuário pode percorrer todas as páginas ou saltar à última. Caso o número de páginas diminua, a API ajusta o número solicitado para a última página disponível.
- Na tela, trocar o filtro de situação ou quantidade por página retorna à primeira página. Os botões de navegação não recarregam as mesas; atualizações operacionais continuam recarregando comandas e mesas.
- Um `GET /comandas` antigo sem parâmetros permanece válido e retorna os primeiros 20 registros mais recentes, além do total e da paginação. Consumidores que precisam de mais registros devem navegar pelas páginas.

A integração em PostgreSQL efêmero insere 125 comandas adicionais, percorre todas as páginas, verifica ausência de duplicação e testa parâmetros inválidos.
