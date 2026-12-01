/**
 * Correção incremental dos relatórios de vendas e formas de pagamento.
 * Não modifica registros de pedidos, comandas ou pagamentos, nem a migration anterior.
 * Mantém a função histórica de comandas intacta.
 * Valores por método são totais de operações com o método associado.
 */
export async function up(knex) {
  // Os objetos dependentes são recriados dentro da transação da migration.
  await knex.raw('DROP FUNCTION IF EXISTS fn_rel_vendas_consolidadas(json)');
  await knex.raw('DROP FUNCTION IF EXISTS fn_rel_recebimentos_forma_pagamento(json)');
  await knex.raw('DROP VIEW IF EXISTS vw_benedito_movimentacao_vendas');
  await knex.raw("\nCREATE VIEW vw_benedito_movimentacao_vendas AS\nSELECT\n  p.id::integer AS operacao_id,\n  p.criado_em::date AS data_referencia,\n  'Marmitaria'::text AS origem,\n  (CASE\n    WHEN p.tipo_pedido::text = 'Presencial' THEN 'Presencial'\n    WHEN p.metodo_entrega::text = 'Entrega' THEN 'Delivery'\n    WHEN p.metodo_entrega::text = 'Retirada' THEN 'Retirada'\n    ELSE 'Não informado'\n  END)::text AS atendimento,\n  COALESCE(mp.nome, 'Não informado')::text AS metodo_pagamento,\n  p.valor_total::numeric AS valor_operacao\nFROM pedidos p\nLEFT JOIN metodos_pagamento mp ON mp.id = p.metodo_pagamento_id\nWHERE p.deletado_em IS NULL AND p.status::text <> 'Cancelado'\nUNION ALL\nSELECT\n  c.id::integer AS operacao_id,\n  (pg.pago_em AT TIME ZONE 'America/Sao_Paulo')::date AS data_referencia,\n  'Comandas'::text AS origem,\n  (CASE WHEN c.mesa_id IS NULL THEN 'Balcão' ELSE 'Mesa' END)::text AS atendimento,\n  COALESCE(mp.nome, 'Não informado')::text AS metodo_pagamento,\n  pg.valor::numeric AS valor_operacao\nFROM comanda_pagamentos pg\nJOIN comandas c ON c.id = pg.comanda_id\nLEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id\nWHERE c.status = 'fechada'\n");
  await knex.raw("\nCREATE FUNCTION fn_rel_vendas_consolidadas(filtros json)\nRETURNS TABLE (data_referencia text, origem text, atendimento text,\n               quantidade_vendas bigint, valor_vendas numeric)\nLANGUAGE sql STABLE AS $$\nSELECT\n  TO_CHAR(v.data_referencia, 'DD/MM/YYYY')::text,\n  v.origem::text, v.atendimento::text,\n  COUNT(*)::bigint,\n  COALESCE(SUM(v.valor_operacao), 0)::numeric\nFROM vw_benedito_movimentacao_vendas v\nWHERE v.data_referencia BETWEEN (filtros->>'data_inicio')::date\n                            AND (filtros->>'data_fim')::date\n  AND (COALESCE(filtros->>'origem', 'todos') = 'todos'\n       OR v.origem = filtros->>'origem')\n  AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'\n       OR v.atendimento = filtros->>'atendimento')\nGROUP BY v.data_referencia, v.origem, v.atendimento\nORDER BY v.data_referencia DESC, v.origem, v.atendimento;\n$$\n");
  await knex.raw("\nCREATE FUNCTION fn_rel_recebimentos_forma_pagamento(filtros json)\nRETURNS TABLE (origem text, atendimento text, forma_pagamento text,\n               quantidade_operacoes bigint, valor_operacoes numeric)\nLANGUAGE sql STABLE AS $$\nSELECT\n  v.origem::text,\n  v.atendimento::text,\n  v.metodo_pagamento::text,\n  COUNT(*)::bigint,\n  COALESCE(SUM(v.valor_operacao), 0)::numeric\nFROM vw_benedito_movimentacao_vendas v\nWHERE v.data_referencia BETWEEN (filtros->>'data_inicio')::date\n                            AND (filtros->>'data_fim')::date\n  AND (COALESCE(filtros->>'origem', 'todos') = 'todos'\n       OR v.origem = filtros->>'origem')\nGROUP BY v.origem, v.atendimento, v.metodo_pagamento\nORDER BY v.origem, SUM(v.valor_operacao) DESC, v.metodo_pagamento, v.atendimento;\n$$\n");
  await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_vendas_consolidadas' })
    .update({
      descricao: "Vendas da marmitaria e comandas fechadas, separadas por origem, atendimento e período.",
      colunas_config: JSON.stringify([{"chave":"data_referencia","label":"Data"},{"chave":"origem","label":"Origem"},{"chave":"atendimento","label":"Atendimento"},{"chave":"quantidade_vendas","label":"Vendas","totalizar":true},{"chave":"valor_vendas","label":"Total vendido (R$)","totalizar":true}]),
      atualizado_em: knex.fn.now()
    });
  await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_recebimentos_forma_pagamento' })
    .update({
      descricao: "Valores das vendas agrupados pela forma de pagamento informada nos pedidos ou registrada nas comandas, por origem e período.",
      filtros_config: JSON.stringify([{"nome":"data_inicio","tipo":"date","label":"Data inicial","obrigatorio":true},{"nome":"data_fim","tipo":"date","label":"Data final","obrigatorio":true},{"nome":"origem","tipo":"select","label":"Origem","opcoes":["todos","Marmitaria","Comandas"]}]),
      colunas_config: JSON.stringify([{"chave":"origem","label":"Origem"},{"chave":"atendimento","label":"Atendimento"},{"chave":"forma_pagamento","label":"Forma de pagamento"},{"chave":"quantidade_operacoes","label":"Operações","totalizar":true},{"chave":"valor_operacoes","label":"Total por forma de pagamento (R$)","totalizar":true}]),
      atualizado_em: knex.fn.now()
    });
}

export async function down() {
  // Não restaurar automaticamente regras financeiras substituídas.
  throw new Error('Rollback financeiro bloqueado: utilize uma migration corretiva revisada.');
}
