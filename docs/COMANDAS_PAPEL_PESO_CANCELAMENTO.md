# Benedito — operação presencial com comanda de papel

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
