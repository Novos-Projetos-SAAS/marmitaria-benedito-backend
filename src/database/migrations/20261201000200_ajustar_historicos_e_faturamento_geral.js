/**
 * Evolução aditiva dos relatórios existentes.
 * O total do pedido já contém marmitas + produtos; não somar itens_pedido
 * novamente. A view consolidada oferece uma linha por operação elegível.
 * Não altera as migrations já aplicadas nem registros financeiros.
 */
export async function up(knex) {
  // A view vw_benedito_movimentacao_vendas é criada pela migration anterior.
  // Mantém a mesma assinatura SQL do relatório legado para compatibilidade.
  await knex.raw("CREATE OR REPLACE FUNCTION fn_rel_faturamento_periodo(filtros json)\nRETURNS TABLE (\n  data_faturamento text,\n  qtd_pedidos bigint,\n  ticket_medio numeric,\n  total_faturado numeric\n)\nLANGUAGE sql STABLE AS $$\n  SELECT\n    TO_CHAR(v.data_referencia, 'DD/MM/YYYY')::text AS data_faturamento,\n    COUNT(*)::bigint AS qtd_pedidos,\n    ROUND(AVG(v.valor_operacao), 2)::numeric AS ticket_medio,\n    COALESCE(SUM(v.valor_operacao), 0)::numeric AS total_faturado\n  FROM vw_benedito_movimentacao_vendas v\n  WHERE\n    (filtros->>'data_inicio' IS NULL\n      OR v.data_referencia >= (filtros->>'data_inicio')::date)\n    AND (filtros->>'data_fim' IS NULL\n      OR v.data_referencia <= (filtros->>'data_fim')::date)\n  GROUP BY v.data_referencia\n  ORDER BY v.data_referencia ASC;\n$$");

  // Alterar as colunas de retorno exige DROP + CREATE no PostgreSQL.
  // A operação é transacional; não remove dados de comandas.
  await knex.raw('DROP FUNCTION IF EXISTS fn_rel_historico_comandas(json)');
  await knex.raw("CREATE FUNCTION fn_rel_historico_comandas(filtros json)\nRETURNS TABLE (\n  numero integer,\n  data_abertura text,\n  data_fechamento text,\n  cliente text,\n  situacao text,\n  itens_ativos bigint,\n  itens_estornados bigint,\n  valor_recebido numeric,\n  forma_pagamento text\n)\nLANGUAGE sql STABLE AS $$\n  SELECT\n    c.id::integer AS numero,\n    TO_CHAR(c.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,\n    CASE WHEN c.fechado_em IS NULL THEN NULL\n      ELSE TO_CHAR(c.fechado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')\n    END::text,\n    COALESCE(c.nome_cliente, 'Não informado')::text,\n    c.status::text,\n    COALESCE(ci.ativos, 0)::bigint,\n    COALESCE(ci.estornados, 0)::bigint,\n    COALESCE(pg.valor, 0)::numeric,\n    CASE WHEN pg.id IS NULL THEN 'Não recebido'\n      ELSE COALESCE(mp.nome, 'Não informado')\n    END::text\n  FROM comandas c\n  LEFT JOIN (\n    SELECT\n      comanda_id,\n      COUNT(*) FILTER (WHERE removido_em IS NULL)::bigint AS ativos,\n      COUNT(*) FILTER (WHERE removido_em IS NOT NULL)::bigint AS estornados\n    FROM comanda_itens\n    GROUP BY comanda_id\n  ) ci ON ci.comanda_id = c.id\n  LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id\n  LEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id\n  WHERE\n    (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date\n      BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date\n    AND (COALESCE(filtros->>'situacao', 'todos') = 'todos'\n      OR c.status = filtros->>'situacao')\n    AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'\n      OR (filtros->>'atendimento' = 'Mesa' AND c.mesa_id IS NOT NULL)\n      OR (filtros->>'atendimento' = 'Balcão' AND c.mesa_id IS NULL))\n  ORDER BY c.criado_em DESC, c.id DESC;\n$$");

  const ajustes = [
  {
    "funcao_db": "fn_rel_historico_comandas",
    "descricao": "Histórico de comandas abertas e fechadas, com cliente, datas, situação, itens ativos e estornados e pagamento registrado.",
    "colunas_config": [
      {
        "chave": "numero",
        "label": "Comanda"
      },
      {
        "chave": "data_abertura",
        "label": "Abertura"
      },
      {
        "chave": "data_fechamento",
        "label": "Fechamento"
      },
      {
        "chave": "cliente",
        "label": "Cliente"
      },
      {
        "chave": "situacao",
        "label": "Situação"
      },
      {
        "chave": "itens_ativos",
        "label": "Itens ativos",
        "totalizar": true
      },
      {
        "chave": "itens_estornados",
        "label": "Itens estornados",
        "totalizar": true
      },
      {
        "chave": "valor_recebido",
        "label": "Recebido (R$)",
        "totalizar": true
      },
      {
        "chave": "forma_pagamento",
        "label": "Forma de pagamento"
      }
    ]
  },
  {
    "funcao_db": "fn_rel_vendas_consolidadas",
    "nome": "Historia de vendas geral",
    "descricao": "Histórico geral das vendas do Benedito, por período, origem e atendimento. Inclui pedidos de marmitas e produtos e comandas fechadas, sem somar os mesmos itens duas vezes."
  },
  {
    "funcao_db": "fn_rel_historico_vendas",
    "nome": "Histórico de Marmitas",
    "descricao": "Histórico dos pedidos da marmitaria, incluindo marmitas e produtos adicionados aos pedidos. Não inclui comandas."
  },
  {
    "funcao_db": "fn_rel_faturamento_periodo",
    "descricao": "Faturamento diário total do Benedito: marmitas, marmitas especiais e produtos dos pedidos, mais comandas fechadas de mesas e balcão. Exclui pedidos cancelados e comandas abertas, sem dupla contagem.",
    "colunas_config": [
      {
        "chave": "data_faturamento",
        "label": "Data"
      },
      {
        "chave": "qtd_pedidos",
        "label": "Vendas",
        "totalizar": true
      },
      {
        "chave": "ticket_medio",
        "label": "Ticket médio (R$)"
      },
      {
        "chave": "total_faturado",
        "label": "Faturamento total (R$)",
        "totalizar": true
      }
    ],
    "filtros_config": [
      {
        "nome": "data_inicio",
        "tipo": "date",
        "label": "Data inicial",
        "obrigatorio": true
      },
      {
        "nome": "data_fim",
        "tipo": "date",
        "label": "Data final",
        "obrigatorio": true
      }
    ]
  }
];
  for (const ajuste of ajustes) {
    const { funcao_db, ...campos } = ajuste;
    const atualizacao = { atualizado_em: knex.fn.now() };
    for (const [chave, valor] of Object.entries(campos)) {
      atualizacao[chave] = chave.endsWith('_config') ? JSON.stringify(valor) : valor;
    }
    const atualizadas = await knex('catalogo_relatorios')
      .where({ funcao_db })
      .update(atualizacao);
    // Em banco novo, relatórios legados são cadastrados somente nos seeds.
    // O seed 16 aplica os ajustes finais após essa etapa.
    if (!atualizadas && !['fn_rel_faturamento_periodo', 'fn_rel_historico_vendas'].includes(funcao_db)) {
      throw new Error('Relatório integrado ausente no catálogo: ' + funcao_db);
    }
  }
}

export async function down() {
  // Reversão automática reintroduziria critérios financeiros anteriores.
  throw new Error('Reversão de relatório financeiro exige migration corretiva revisada.');
}
