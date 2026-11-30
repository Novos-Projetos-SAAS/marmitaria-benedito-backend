# Benedito — MVP de Comandas

## Funcionalidades
- Abertura e consulta de comandas com número próprio.
- Lançamento de produto disponível (preço fixado pelo servidor) ou avulso (permissão específica).
- Estorno lógico e auditável dos itens.
- Fechamento com pagamento único e transação; comanda fechada é imutável.
- Autenticação por cookie, RBAC e cabeçalho Idempotency-Key em todas as operações de escrita.
- Não altera pedidos nem relatórios atuais.

## Instalação no ambiente local do Benedito
1. Faça backup do banco antes de atualizar.
2. Atualize o código para a branch feat/comandas-mvp (ou integre o PR).
3. No backend execute npm ci, npm test e npm run setup:local.
4. Inicie backend e frontend com npm run dev em cada repositório.
5. Faça login no painel e abra /admin/comandas.
6. Não execute comandos destrutivos, reset de migrations ou seeds antigos.

## Rotas (todas autenticadas)
- GET /comandas?status=aberta|fechada — até 100 recentes
- GET /comandas/:id — detalhe e total
- POST /comandas — JSON nome_cliente, referencia (opcionais)
- POST /comandas/:id/itens/produto — JSON produto_id, quantidade
- POST /comandas/:id/itens/avulso — JSON descricao, quantidade, preco_unitario
- DELETE /comandas/:id/itens/:itemId — estorno
- POST /comandas/:id/fechar — JSON metodo_pagamento_id

As operações de escrita exigem cabeçalho Idempotency-Key único (16-128 caracteres, formato alfanumérico/underscore/hífen). Reutilizar a mesma chave somente ao repetir a mesma requisição após falha de rede. A interface usa UUID.

## Homologação
1. Abrir comanda, confirmar status e referência.
2. Lançar produtos, testar cálculo de quantidade x preço do banco.
3. Lançar consumo avulso com permissão e estornar um item.
4. Fechar com método ativo e verificar pagamento persistido.
5. Verificar que não é possível editar comanda fechada (HTTP 409).
6. Reenviar mesma requisição/chave e confirmar ausência de duplicação.
7. Tentar chave reutilizada em operação diferente (HTTP 409).
8. Usuário sem permissão recebe HTTP 403.
9. Conferir que pedidos e relatórios legados não sofreram alterações.

## Fora do escopo desta primeira etapa
Buffet por peso, prato do dia, pagamentos parciais, descontos, cancelamento, impressão e faturamento consolidado. O valor manual não calcula gramas. A consolidação financeira futura deverá considerar comanda_pagamentos sem contar o mesmo recebimento duas vezes.

Não houve execução contra o banco PostgreSQL do usuário nesta sessão.
