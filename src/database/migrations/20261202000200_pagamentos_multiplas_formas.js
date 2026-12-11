/**
 * Pagamento combinado: preserva o registro único da comanda como total bruto,
 * discriminando as formas em tabela filha. Não altera os dados financeiros
 * históricos nem a assinatura dos relatórios atuais.
 */
export async function up(knex) {
  await knex.schema.createTable('comanda_pagamento_formas', (table) => {
    table.increments('id').primary();
    table.integer('pagamento_id').notNullable()
      .references('id').inTable('comanda_pagamentos').onDelete('RESTRICT');
    table.integer('metodo_pagamento_id').notNullable()
      .references('id').inTable('metodos_pagamento').onDelete('RESTRICT');
    table.decimal('valor', 10, 2).notNullable();
    table.unique(['pagamento_id', 'metodo_pagamento_id']);
    table.index('pagamento_id');
  });
  await knex.raw('ALTER TABLE comanda_pagamento_formas ADD CONSTRAINT chk_comanda_formas_valor CHECK (valor > 0)');

  // Registros antigos permanecem intactos e passam a ter uma única forma.
  await knex.raw(`
    INSERT INTO comanda_pagamento_formas (pagamento_id, metodo_pagamento_id, valor)
    SELECT pg.id, pg.metodo_pagamento_id, pg.valor
    FROM comanda_pagamentos pg
    WHERE NOT EXISTS (
      SELECT 1 FROM comanda_pagamento_formas f WHERE f.pagamento_id = pg.id
    )
  `);

  // Mantém uma única linha por venda: divisão não multiplica faturamento.
  // O campo metodo_pagamento da view não é usado no relatório por método.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION fn_rel_recebimentos_forma_pagamento(filtros json)
    RETURNS TABLE (origem text, atendimento text, forma_pagamento text,
      quantidade_operacoes bigint, valor_operacoes numeric)
    LANGUAGE sql STABLE AS $$
      SELECT
        r.origem::text, r.atendimento::text, r.forma_pagamento::text,
        COUNT(*)::bigint, SUM(r.valor)::numeric
      FROM (
        SELECT 'Marmitaria'::text AS origem,
          (CASE WHEN p.tipo_pedido::text = 'Presencial' THEN 'Presencial'
                WHEN p.metodo_entrega::text = 'Entrega' THEN 'Delivery'
                WHEN p.metodo_entrega::text = 'Retirada' THEN 'Retirada'
                ELSE 'Não informado' END)::text AS atendimento,
          COALESCE(mp.nome, 'Não informado')::text AS forma_pagamento,
          p.valor_total::numeric AS valor,
          p.criado_em::date AS data_referencia
        FROM pedidos p
        LEFT JOIN metodos_pagamento mp ON mp.id = p.metodo_pagamento_id
        WHERE p.deletado_em IS NULL AND p.status::text <> 'Cancelado'

        UNION ALL

        SELECT 'Comandas'::text,
          (CASE WHEN c.mesa_id IS NULL THEN 'Balcão' ELSE 'Mesa' END)::text,
          COALESCE(mp.nome, 'Não informado')::text,
          f.valor::numeric,
          (pg.pago_em AT TIME ZONE 'America/Sao_Paulo')::date
        FROM comanda_pagamento_formas f
        JOIN comanda_pagamentos pg ON pg.id = f.pagamento_id
        JOIN comandas c ON c.id = pg.comanda_id
        LEFT JOIN metodos_pagamento mp ON mp.id = f.metodo_pagamento_id
        WHERE c.status = 'fechada'
      ) r
      WHERE r.data_referencia BETWEEN (filtros->>'data_inicio')::date
                                  AND (filtros->>'data_fim')::date
        AND (COALESCE(filtros->>'origem', 'todos') = 'todos'
          OR r.origem = filtros->>'origem')
      GROUP BY r.origem, r.atendimento, r.forma_pagamento
      ORDER BY r.origem, SUM(r.valor) DESC, r.forma_pagamento, r.atendimento;
    $$
  `);

  // O histórico conserva somente as 9 colunas já acordadas.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION fn_rel_historico_comandas(filtros json)
    RETURNS TABLE (numero integer, data_abertura text, data_fechamento text,
      cliente text, situacao text, itens_ativos bigint, itens_estornados bigint,
      valor_recebido numeric, forma_pagamento text)
    LANGUAGE sql STABLE AS $$
      SELECT c.id::integer,
        TO_CHAR(c.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
        (CASE WHEN c.fechado_em IS NULL THEN NULL ELSE
          TO_CHAR(c.fechado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') END)::text,
        COALESCE(c.nome_cliente, 'Não informado')::text, c.status::text,
        COALESCE(ci.ativos, 0)::bigint, COALESCE(ci.estornados, 0)::bigint,
        (CASE WHEN c.status = 'cancelada' THEN 0 ELSE COALESCE(pg.valor, 0) END)::numeric,
        COALESCE(formas.descricao, 'Não recebido')::text
      FROM comandas c
      LEFT JOIN (
        SELECT comanda_id, COUNT(*) FILTER (WHERE removido_em IS NULL)::bigint AS ativos,
          COUNT(*) FILTER (WHERE removido_em IS NOT NULL)::bigint AS estornados
        FROM comanda_itens GROUP BY comanda_id
      ) ci ON ci.comanda_id = c.id
      LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id
      LEFT JOIN LATERAL (
        SELECT STRING_AGG(COALESCE(mp.nome, 'Não informado'), ' + ' ORDER BY mp.nome) AS descricao
        FROM comanda_pagamento_formas f
        LEFT JOIN metodos_pagamento mp ON mp.id = f.metodo_pagamento_id
        WHERE f.pagamento_id = pg.id
      ) formas ON true
      WHERE (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date
        AND (COALESCE(filtros->>'situacao', 'todos') = 'todos'
          OR c.status = filtros->>'situacao')
        AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'
          OR (filtros->>'atendimento' = 'Mesa' AND c.mesa_id IS NOT NULL)
          OR (filtros->>'atendimento' = 'Balcão' AND c.mesa_id IS NULL))
      ORDER BY c.criado_em DESC, c.id DESC;
    $$
  `);

  await knex.raw(`
    CREATE OR REPLACE FUNCTION fn_rel_comandas_canceladas(filtros json)
    RETURNS TABLE (comanda integer, cancelada_em text, cliente text,
      numero_papel text, valor_original numeric, valor_estornado numeric,
      forma_pagamento text, motivo text, cancelada_por text)
    LANGUAGE sql STABLE AS $$
      SELECT c.id::integer,
        TO_CHAR(c.cancelada_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
        COALESCE(c.nome_cliente, 'Não informado')::text,
        COALESCE(c.numero_papel, '')::text,
        COALESCE(pg.valor, 0)::numeric, COALESCE(e.valor, 0)::numeric,
        COALESCE(formas.descricao, '—')::text,
        COALESCE(c.motivo_cancelamento, '')::text, COALESCE(u.nome, '')::text
      FROM comandas c
      LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id
      LEFT JOIN comanda_estornos e ON e.comanda_id = c.id
      LEFT JOIN usuarios u ON u.id = c.cancelada_por
      LEFT JOIN LATERAL (
        SELECT STRING_AGG(COALESCE(mp.nome, 'Não informado'), ' + ' ORDER BY mp.nome) AS descricao
        FROM comanda_pagamento_formas f
        LEFT JOIN metodos_pagamento mp ON mp.id = f.metodo_pagamento_id
        WHERE f.pagamento_id = pg.id
      ) formas ON true
      WHERE c.status = 'cancelada'
        AND (c.cancelada_em AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date
      ORDER BY c.cancelada_em DESC, c.id DESC;
    $$
  `);

  await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_recebimentos_forma_pagamento' })
    .update({
      descricao: 'Recebimentos agrupados por forma de pagamento. Quando uma comanda usa mais de uma forma, cada parcela é contabilizada no respectivo método, sem duplicar o faturamento.',
      atualizado_em: knex.fn.now()
    });
}

export async function down() {
  throw new Error('Reversão de pagamento dividido exige plano de migração financeira revisado.');
}
