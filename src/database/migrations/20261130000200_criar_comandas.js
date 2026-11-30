/**
 * Comandas são independentes de pedidos: uma venda só entra no caixa de comandas
 * quando há pagamento registrado. Não altera tabelas ou relatórios legados.
 */
export async function up(knex) {
  await knex.schema.createTable('comandas', (table) => {
    table.increments('id').primary();
    table.string('nome_cliente', 100).nullable();
    table.string('referencia', 80).nullable();
    table.string('status', 12).notNullable().defaultTo('aberta');
    table.integer('aberta_por').references('id').inTable('usuarios').onDelete('RESTRICT').notNullable();
    table.integer('fechada_por').references('id').inTable('usuarios').onDelete('RESTRICT').nullable();
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('fechado_em', { useTz: true }).nullable();
    table.index(['status', 'criado_em']);
  });

  await knex.schema.createTable('comanda_itens', (table) => {
    table.increments('id').primary();
    table.integer('comanda_id').notNullable().references('id').inTable('comandas').onDelete('RESTRICT');
    table.integer('produto_id').nullable().references('id').inTable('produtos').onDelete('RESTRICT');
    table.string('descricao', 120).notNullable();
    table.integer('quantidade').notNullable();
    table.decimal('preco_unitario', 10, 2).notNullable();
    table.decimal('subtotal', 10, 2).notNullable();
    table.integer('criado_por').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.integer('removido_por').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('removido_em', { useTz: true }).nullable();
    table.index(['comanda_id', 'removido_em']);
  });

  await knex.schema.createTable('comanda_pagamentos', (table) => {
    table.increments('id').primary();
    table.integer('comanda_id').notNullable().unique().references('id').inTable('comandas').onDelete('RESTRICT');
    table.integer('metodo_pagamento_id').notNullable().references('id').inTable('metodos_pagamento').onDelete('RESTRICT');
    table.decimal('valor', 10, 2).notNullable();
    table.integer('recebido_por').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('pago_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  // Uma transação inteira, inclusive o resultado, é gravada ou revertida.
  // A chave identifica uma única tentativa do operador.
  await knex.schema.createTable('comanda_operacoes', (table) => {
    table.increments('id').primary();
    table.string('chave', 128).notNullable().unique();
    table.string('assinatura', 64).notNullable();
    table.integer('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.jsonb('resposta').nullable();
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.raw("ALTER TABLE comandas ADD CONSTRAINT chk_comandas_status CHECK (status IN ('aberta', 'fechada'))");
  await knex.raw("ALTER TABLE comanda_itens ADD CONSTRAINT chk_comanda_itens_valores CHECK (quantidade > 0 AND preco_unitario >= 0 AND subtotal >= 0)");
  await knex.raw("ALTER TABLE comanda_pagamentos ADD CONSTRAINT chk_comanda_pagamentos_valor CHECK (valor > 0)");
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('comanda_operacoes');
  await knex.schema.dropTableIfExists('comanda_pagamentos');
  await knex.schema.dropTableIfExists('comanda_itens');
  await knex.schema.dropTableIfExists('comandas');
}
