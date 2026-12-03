export async function up(knex) {
  await knex.schema.alterTable('comandas', (table) => {
    table.string('numero_papel', 30).nullable();
    table.timestamp('cancelada_em', { useTz: true }).nullable();
    table.integer('cancelada_por').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.string('motivo_cancelamento', 240).nullable();
  });
  await knex.raw("ALTER TABLE comandas DROP CONSTRAINT chk_comandas_status");
  await knex.raw("ALTER TABLE comandas ADD CONSTRAINT chk_comandas_status CHECK (status IN ('aberta', 'fechada', 'cancelada'))");
  await knex.raw("CREATE UNIQUE INDEX comandas_numero_papel_aberta_unico ON comandas (LOWER(TRIM(numero_papel))) WHERE numero_papel IS NOT NULL AND status = 'aberta'");

  await knex.schema.alterTable('comanda_itens', (table) => {
    table.decimal('peso_kg', 8, 3).nullable();
    table.decimal('preco_kg', 10, 2).nullable();
  });
  await knex.raw("ALTER TABLE comanda_itens ADD CONSTRAINT chk_comanda_itens_peso CHECK ((peso_kg IS NULL AND preco_kg IS NULL) OR (peso_kg > 0 AND peso_kg <= 100 AND preco_kg > 0 AND quantidade = 1))");

  await knex.schema.createTable('configuracoes_comandas', (table) => {
    table.integer('id').primary();
    table.decimal('preco_kg', 10, 2).nullable();
    table.integer('atualizada_por').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('atualizada_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw('ALTER TABLE configuracoes_comandas ADD CONSTRAINT chk_configuracoes_comandas_id CHECK (id = 1)');
  await knex.raw('ALTER TABLE configuracoes_comandas ADD CONSTRAINT chk_configuracoes_comandas_preco CHECK (preco_kg IS NULL OR (preco_kg > 0 AND preco_kg <= 99999.99))');
  await knex('configuracoes_comandas').insert({ id: 1 });

  await knex.schema.createTable('comanda_estornos', (table) => {
    table.increments('id').primary();
    table.integer('comanda_id').notNullable().unique().references('id').inTable('comandas').onDelete('RESTRICT');
    table.decimal('valor', 10, 2).notNullable();
    table.integer('registrado_por').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('registrado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw('ALTER TABLE comanda_estornos ADD CONSTRAINT chk_comanda_estornos_valor CHECK (valor > 0)');

  // Para bases já populadas, concede somente ao papel admin.
  const usuario = await knex('usuarios').first('id');
  if (usuario) {
    const permissoes = [
      { nome: 'mesas.editar', descricao: 'Editar identificação e capacidade de mesas' },
      { nome: 'mesas.desativar', descricao: 'Desativar mesa sem comanda aberta' },
      { nome: 'comandas.configurar_preco_kg', descricao: 'Configurar preço por quilo' },
      { nome: 'comandas.cancelar', descricao: 'Cancelar comanda e registrar devolução já realizada' }
    ];
    await knex('permissoes').insert(permissoes).onConflict('nome').merge(['descricao']);
    const ids = await knex('permissoes').whereIn('nome', permissoes.map(p => p.nome)).select('id');
    const admins = await knex('usuarios as u').join('niveis_acesso as n', 'n.id', 'u.nivel_acesso_id')
      .where('n.nome', 'admin').where('u.ativo', true).whereNull('u.deletado_em').select('u.id');
    const vinculos = admins.flatMap(a => ids.map(p => ({ usuario_id: a.id, permissao_id: p.id })));
    if (vinculos.length) await knex('permissoes_usuarios').insert(vinculos).onConflict(['usuario_id', 'permissao_id']).ignore();
  }

  // A função do histórico preserva o contrato e exibe somente valores líquidos.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION fn_rel_historico_comandas(filtros json)
    RETURNS TABLE (numero integer, data_abertura text, data_fechamento text,
      cliente text, situacao text, itens_ativos bigint, itens_estornados bigint,
      valor_recebido numeric, forma_pagamento text)
    LANGUAGE sql STABLE AS $$
      SELECT c.id::integer,
        TO_CHAR(c.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
        (CASE WHEN c.fechado_em IS NULL THEN NULL ELSE TO_CHAR(c.fechado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') END)::text,
        COALESCE(c.nome_cliente, 'Não informado')::text, c.status::text,
        COALESCE(ci.ativos, 0)::bigint, COALESCE(ci.estornados, 0)::bigint,
        (CASE WHEN c.status = 'cancelada' THEN 0 ELSE COALESCE(pg.valor, 0) END)::numeric,
        (CASE WHEN pg.id IS NULL THEN 'Não recebido' ELSE COALESCE(mp.nome, 'Não informado') END)::text
      FROM comandas c
      LEFT JOIN (SELECT comanda_id,
        COUNT(*) FILTER (WHERE removido_em IS NULL)::bigint AS ativos,
        COUNT(*) FILTER (WHERE removido_em IS NOT NULL)::bigint AS estornados
        FROM comanda_itens GROUP BY comanda_id) ci ON ci.comanda_id = c.id
      LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id
      LEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id
      WHERE (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date
        BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date
        AND (COALESCE(filtros->>'situacao', 'todos') = 'todos' OR c.status = filtros->>'situacao')
        AND (COALESCE(filtros->>'atendimento', 'todos') = 'todos'
          OR (filtros->>'atendimento' = 'Mesa' AND c.mesa_id IS NOT NULL)
          OR (filtros->>'atendimento' = 'Balcão' AND c.mesa_id IS NULL))
      ORDER BY c.criado_em DESC, c.id DESC;
    $$
  `);
  await knex.raw(`
    CREATE FUNCTION fn_rel_comandas_canceladas(filtros json)
    RETURNS TABLE (comanda integer, cancelada_em text, cliente text,
      numero_papel text, valor_original numeric, valor_estornado numeric,
      forma_pagamento text, motivo text, cancelada_por text)
    LANGUAGE sql STABLE AS $$
      SELECT c.id::integer,
        TO_CHAR(c.cancelada_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
        COALESCE(c.nome_cliente, 'Não informado')::text, COALESCE(c.numero_papel, '')::text,
        COALESCE(pg.valor, 0)::numeric, COALESCE(e.valor, 0)::numeric,
        COALESCE(mp.nome, '—')::text, COALESCE(c.motivo_cancelamento, '')::text,
        COALESCE(u.nome, '')::text
      FROM comandas c
      LEFT JOIN comanda_pagamentos pg ON pg.comanda_id = c.id
      LEFT JOIN comanda_estornos e ON e.comanda_id = c.id
      LEFT JOIN metodos_pagamento mp ON mp.id = pg.metodo_pagamento_id
      LEFT JOIN usuarios u ON u.id = c.cancelada_por
      WHERE c.status = 'cancelada'
        AND (c.cancelada_em AT TIME ZONE 'America/Sao_Paulo')::date
          BETWEEN (filtros->>'data_inicio')::date AND (filtros->>'data_fim')::date
      ORDER BY c.cancelada_em DESC, c.id DESC;
    $$
  `);
  // Histórico existente também passa a admitir o novo status.
  await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_historico_comandas' })
    .update({
      descricao: 'Histórico de comandas abertas, fechadas e canceladas, com itens e pagamentos líquidos.',
      filtros_config: JSON.stringify([
        { nome: 'data_inicio', tipo: 'date', label: 'Data inicial', obrigatorio: true },
        { nome: 'data_fim', tipo: 'date', label: 'Data final', obrigatorio: true },
        { nome: 'situacao', tipo: 'select', label: 'Situação',
          opcoes: ['todos', 'aberta', 'fechada', 'cancelada'] },
        { nome: 'atendimento', tipo: 'select', label: 'Atendimento',
          opcoes: ['todos', 'Mesa', 'Balcão'] }
      ]),
      atualizado_em: knex.fn.now()
    });

  const existente = await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_comandas_canceladas' }).first('id');
  if (!existente) await knex('catalogo_relatorios').insert({
    nome: 'Comandas Canceladas',
    descricao: 'Comandas canceladas, motivos, pagamentos originais e valores devolvidos registrados. Não integra o faturamento de vendas.',
    funcao_db: 'fn_rel_comandas_canceladas',
    ativo: true,
    filtros_config: JSON.stringify([
      { nome: 'data_inicio', tipo: 'date', label: 'Data inicial', obrigatorio: true },
      { nome: 'data_fim', tipo: 'date', label: 'Data final', obrigatorio: true }
    ]),
    colunas_config: JSON.stringify([
      { chave: 'comanda', label: 'Comanda' },
      { chave: 'cancelada_em', label: 'Cancelada em' },
      { chave: 'cliente', label: 'Cliente' },
      { chave: 'numero_papel', label: 'Nº no papel' },
      { chave: 'valor_original', label: 'Pagamento original (R$)', totalizar: true },
      { chave: 'valor_estornado', label: 'Devolução registrada (R$)', totalizar: true },
      { chave: 'forma_pagamento', label: 'Forma de pagamento' },
      { chave: 'motivo', label: 'Motivo' },
      { chave: 'cancelada_por', label: 'Cancelada por' }
    ])
  });
}

export async function down() {
  throw new Error('Reversão bloqueada: migração financeira exige revisão específica.');
}
