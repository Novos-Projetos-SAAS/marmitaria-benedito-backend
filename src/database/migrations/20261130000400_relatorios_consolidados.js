/**
 * Relatórios aditivos: preservam funções e dados históricos.
 * Toda linha da view equivale a exatamente um pedido elegível ou
 * a uma comanda FECHADA com UM pagamento (comanda_pagamentos.comanda_id UNIQUE).
 * Pedidos possuem método informado, não prova de recebimento.
 */
export async function up(knex) {
  await knex.raw(`CREATE VIEW vw_benedito_movimentacao_vendas AS
SELECT
  p.id::integer AS operacao_id,
  p.criado_em::date AS data_referencia,
  'Marmitaria'::text AS origem,
  (CASE
    WHEN p.tipo_pedido::text = 'Presencial' THEN 'Presencial'
    WHEN p.metodo_entrega::text = 'Entrega' THEN 'Delivery'
    WHEN p.metodo_entrega::text = 'Retirada' THEN 'Retirada'
    ELSE 'Não informado'
  END)::text AS atendimento,
  COALESCE(mp.nome, 'Não informado')::text AS metodo_pagamento,
  'Sem comprovação'::text AS situacao_recebimento,
  p.valor_total::numeric AS valor_operacao,
  0::numeric AS valor_recebido
FROM pedidos p
LEFT JOIN metodos_pagamento mp ON mp.id = p.metodo_pagamento_id
WHERE p.deletado_em IS NULL AND p.status::text <> 'Cancelado'

UNION ALL

SELECT
  c.id::integer AS operacao_id,
  (pg.pago_em AT TIME ZONE 'America/Sao_Paulo')::date AS data_referencia,
  'Comandas'::text AS origem,
  (CASE WHEN c.mesa_id IS NULL THEN 'Balcão' ELSE 'Mesa' END)::text AS atendimento,
  COALESCE(mp.nome, 'Não informado')::text AS metodo_pagamento,
  'Confirmado'::text AS situacao_recebimento,
  pg.valor::numeric AS valor_operacao,
  pg.valor::numeric AS valor_recebido
FROM comanda_pagamentos pg
JOIN comandas c ON c.id = pg.comanda_id
LEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id
WHERE c.status = 'fechada';`);

  await knex.raw(`CREATE FUNCTION fn_rel_vendas_consolidadas(filtros json)
RETURNS TABLE (
  data_referencia text, origem text, atendimento text,
  quantidade_vendas bigint, valor_vendas numeric,
  valor_recebido numeric, valor_sem_confirmacao numeric
)
LANGUAGE sql STABLE AS $$
  SELECT
    TO_CHAR(v.data_referencia, 'DD/MM/YYYY')::text AS data_referencia,
    v.origem::text,
    v.atendimento::text,
    COUNT(*)::bigint AS quantidade_vendas,
    COALESCE(SUM(v.valor_operacao), 0)::numeric AS valor_vendas,
    COALESCE(SUM(v.valor_recebido), 0)::numeric AS valor_recebido,
    COALESCE(SUM(v.valor_operacao - v.valor_recebido), 0)::numeric AS valor_sem_confirmacao
  FROM vw_benedito_movimentacao_vendas v
  WHERE
    v.data_referencia BETWEEN (filtros->>'data_inicio')::date
                          AND (filtros->>'data_fim')::date
    AND (COALESCE(filtros->>'origem', 'todos') = 'todos'
         OR v.origem = filtros->>'origem')
    AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'
         OR v.atendimento = filtros->>'atendimento')
  GROUP BY v.data_referencia, v.origem, v.atendimento
  ORDER BY v.data_referencia DESC, v.origem, v.atendimento;
$$;`);

  await knex.raw(`CREATE FUNCTION fn_rel_historico_comandas(filtros json)
RETURNS TABLE (
  numero integer, data_abertura text, data_fechamento text,
  cliente text, atendimento text, referencia text, situacao text,
  itens_ativos bigint, itens_estornados bigint,
  valor_comanda numeric, valor_recebido numeric, forma_pagamento text
)
LANGUAGE sql STABLE AS $$
  SELECT
    c.id::integer AS numero,
    TO_CHAR(c.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
    (CASE WHEN c.fechado_em IS NULL THEN NULL
      ELSE TO_CHAR(c.fechado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    END)::text,
    COALESCE(c.nome_cliente, 'Não informado')::text,
    (CASE WHEN c.mesa_id IS NULL THEN 'Balcão'
      ELSE 'Mesa: ' || COALESCE(m.nome, '#' || c.mesa_id::text)
    END)::text,
    COALESCE(c.referencia, '')::text,
    c.status::text,
    COALESCE(ci.ativos, 0)::bigint,
    COALESCE(ci.estornados, 0)::bigint,
    COALESCE(ci.total, 0)::numeric,
    COALESCE(pg.valor, 0)::numeric,
    (CASE WHEN pg.id IS NULL THEN 'Não recebido'
      ELSE COALESCE(mp.nome, 'Não informado')
    END)::text
  FROM comandas c
  LEFT JOIN mesas m ON m.id = c.mesa_id
  LEFT JOIN (
    SELECT
      comanda_id,
      COUNT(*) FILTER (WHERE removido_em IS NULL)::bigint AS ativos,
      COUNT(*) FILTER (WHERE removido_em IS NOT NULL)::bigint AS estornados,
      COALESCE(SUM(subtotal) FILTER (WHERE removido_em IS NULL), 0)::numeric AS total
    FROM comanda_itens
    GROUP BY comanda_id
  ) ci ON ci.comanda_id = c.id
  LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id
  LEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id
  WHERE
    (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date
       BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date
    AND (COALESCE(filtros->>'situacao', 'todos') = 'todos'
         OR c.status = filtros->>'situacao')
    AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'
         OR (filtros->>'atendimento' = 'Mesa' AND c.mesa_id IS NOT NULL)
         OR (filtros->>'atendimento' = 'Balcão' AND c.mesa_id IS NULL))
  ORDER BY c.criado_em DESC, c.id DESC;
$$;`);

  await knex.raw(`CREATE FUNCTION fn_rel_recebimentos_forma_pagamento(filtros json)
RETURNS TABLE (
  origem text, atendimento text, forma_pagamento text,
  situacao_recebimento text, quantidade_operacoes bigint,
  valor_operacoes numeric, valor_recebido numeric
)
LANGUAGE sql STABLE AS $$
  SELECT
    v.origem::text,
    v.atendimento::text,
    v.metodo_pagamento::text AS forma_pagamento,
    v.situacao_recebimento::text,
    COUNT(*)::bigint,
    COALESCE(SUM(v.valor_operacao), 0)::numeric,
    COALESCE(SUM(v.valor_recebido), 0)::numeric
  FROM vw_benedito_movimentacao_vendas v
  WHERE
    v.data_referencia BETWEEN (filtros->>'data_inicio')::date
                          AND (filtros->>'data_fim')::date
    AND (COALESCE(filtros->>'origem', 'todos') = 'todos'
         OR v.origem = filtros->>'origem')
    AND (COALESCE(filtros->>'situacao', 'todos') = 'todos'
         OR v.situacao_recebimento = filtros->>'situacao')
  GROUP BY v.origem, v.atendimento, v.metodo_pagamento, v.situacao_recebimento
  ORDER BY v.origem ASC, SUM(v.valor_recebido) DESC, SUM(v.valor_operacao) DESC,
           v.metodo_pagamento, v.atendimento;
$$;`);

  const relatorios = [
  {
    "nome": "Vendas Consolidadas",
    "descricao": "Vendas registradas da marmitaria e comandas fechadas, por origem e atendimento. Os pedidos não comprovam pagamento; os recebimentos confirmados são apenas os das comandas.",
    "funcao_db": "fn_rel_vendas_consolidadas",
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
      },
      {
        "nome": "origem",
        "tipo": "select",
        "label": "Origem",
        "opcoes": [
          "todos",
          "Marmitaria",
          "Comandas"
        ]
      },
      {
        "nome": "atendimento",
        "tipo": "select",
        "label": "Atendimento",
        "opcoes": [
          "todos",
          "Delivery",
          "Retirada",
          "Presencial",
          "Mesa",
          "Balcão"
        ]
      }
    ],
    "colunas_config": [
      {
        "chave": "data_referencia",
        "label": "Data"
      },
      {
        "chave": "origem",
        "label": "Origem"
      },
      {
        "chave": "atendimento",
        "label": "Atendimento"
      },
      {
        "chave": "quantidade_vendas",
        "label": "Vendas",
        "totalizar": true
      },
      {
        "chave": "valor_vendas",
        "label": "Vendas registradas (R$)",
        "totalizar": true
      },
      {
        "chave": "valor_recebido",
        "label": "Recebido confirmado (R$)",
        "totalizar": true
      },
      {
        "chave": "valor_sem_confirmacao",
        "label": "Sem comprovação no sistema (R$)",
        "totalizar": true
      }
    ]
  },
  {
    "nome": "Histórico de Comandas",
    "descricao": "Comandas abertas e fechadas; período filtrado pela data de abertura. Exibe o total dos itens não estornados e o pagamento registrado quando houver.",
    "funcao_db": "fn_rel_historico_comandas",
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
      },
      {
        "nome": "situacao",
        "tipo": "select",
        "label": "Situação",
        "opcoes": [
          "todos",
          "aberta",
          "fechada"
        ]
      },
      {
        "nome": "atendimento",
        "tipo": "select",
        "label": "Atendimento",
        "opcoes": [
          "todos",
          "Mesa",
          "Balcão"
        ]
      }
    ],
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
        "chave": "atendimento",
        "label": "Atendimento"
      },
      {
        "chave": "referencia",
        "label": "Referência"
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
        "chave": "valor_comanda",
        "label": "Valor dos itens (R$)",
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
    "nome": "Recebimentos por Forma de Pagamento",
    "descricao": "Valores confirmados nas comandas e métodos selecionados nos pedidos da marmitaria, separados como SEM COMPROVAÇÃO. Período: data do pedido ou data do pagamento da comanda.",
    "funcao_db": "fn_rel_recebimentos_forma_pagamento",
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
      },
      {
        "nome": "origem",
        "tipo": "select",
        "label": "Origem",
        "opcoes": [
          "todos",
          "Marmitaria",
          "Comandas"
        ]
      },
      {
        "nome": "situacao",
        "tipo": "select",
        "label": "Comprovação",
        "opcoes": [
          "todos",
          "Confirmado",
          "Sem comprovação"
        ]
      }
    ],
    "colunas_config": [
      {
        "chave": "origem",
        "label": "Origem"
      },
      {
        "chave": "atendimento",
        "label": "Atendimento"
      },
      {
        "chave": "forma_pagamento",
        "label": "Forma de pagamento"
      },
      {
        "chave": "situacao_recebimento",
        "label": "Comprovação"
      },
      {
        "chave": "quantidade_operacoes",
        "label": "Operações",
        "totalizar": true
      },
      {
        "chave": "valor_operacoes",
        "label": "Valor registrado (R$)",
        "totalizar": true
      },
      {
        "chave": "valor_recebido",
        "label": "Recebido confirmado (R$)",
        "totalizar": true
      }
    ]
  }
];
  for (const relatorio of relatorios) {
    const dados = {
      nome: relatorio.nome,
      descricao: relatorio.descricao,
      filtros_config: JSON.stringify(relatorio.filtros_config),
      colunas_config: JSON.stringify(relatorio.colunas_config),
      ativo: true
    };
    const existente = await knex('catalogo_relatorios')
      .where({ funcao_db: relatorio.funcao_db })
      .first('id');
    if (existente) {
      await knex('catalogo_relatorios').where({ id: existente.id })
        .update({ ...dados, atualizado_em: knex.fn.now() });
    } else {
      await knex('catalogo_relatorios')
        .insert({ funcao_db: relatorio.funcao_db, ...dados });
    }
  }
}

export async function down(knex) {
  const nomes = [
    'fn_rel_vendas_consolidadas',
    'fn_rel_historico_comandas',
    'fn_rel_recebimentos_forma_pagamento'
  ];
  await knex('catalogo_relatorios').whereIn('funcao_db', nomes).del();
  for (const nome of nomes) {
    await knex.raw('DROP FUNCTION IF EXISTS ' + nome + '(json)');
  }
  await knex.raw('DROP VIEW IF EXISTS vw_benedito_movimentacao_vendas');
}
