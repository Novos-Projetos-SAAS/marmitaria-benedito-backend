/**
 * Evolução aditiva: preserva comandas existentes sem mesa (balcão).
 * Uma mesa física só pode ter uma comanda aberta por vez.
 */
export async function up(knex) {
  await knex.schema.createTable('mesas', (table) => {
    table.increments('id').primary();
    table.string('nome', 60).notNullable();
    table.string('descricao', 160).nullable();
    table.integer('capacidade').nullable();
    table.boolean('ativa').notNullable().defaultTo(true);
    table.integer('criada_por').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.raw('CREATE UNIQUE INDEX mesas_nome_unico ON mesas (LOWER(TRIM(nome)))');
  await knex.raw('ALTER TABLE mesas ADD CONSTRAINT chk_mesas_capacidade CHECK (capacidade IS NULL OR (capacidade BETWEEN 1 AND 100))');

  await knex.schema.alterTable('comandas', (table) => {
    table.integer('mesa_id').nullable()
      .references('id').inTable('mesas').onDelete('RESTRICT');
  });

  await knex.raw(
    "CREATE UNIQUE INDEX comandas_mesa_aberta_unica ON comandas (mesa_id) " +
    "WHERE mesa_id IS NOT NULL AND status = 'aberta'"
  );

  // Para bancos já inicializados, habilita o cadastro imediatamente.
  // Em bancos novos o seed 15 aplica a permissão depois da criação do admin.
  const existeUsuario = await knex('usuarios').first('id');
  if (existeUsuario) {
    await knex('permissoes').insert({
      nome: 'mesas.criar',
      descricao: 'Cadastrar mesas do salão'
    }).onConflict('nome').merge(['descricao']);

    const permissao = await knex('permissoes').where('nome', 'mesas.criar').first('id');
    const admins = await knex('usuarios as u')
      .join('niveis_acesso as n', 'n.id', 'u.nivel_acesso_id')
      .where('n.nome', 'admin')
      .where('u.ativo', true)
      .whereNull('u.deletado_em')
      .select('u.id');
    if (admins.length) {
      await knex('permissoes_usuarios')
        .insert(admins.map((admin) => ({
          usuario_id: admin.id,
          permissao_id: permissao.id
        })))
        .onConflict(['usuario_id', 'permissao_id'])
        .ignore();
    }
  }
}

export async function down(knex) {
  await knex('permissoes_usuarios')
    .whereIn('permissao_id', knex('permissoes').where('nome', 'mesas.criar').select('id'))
    .del();
  await knex('permissoes').where('nome', 'mesas.criar').del();
  await knex.raw('DROP INDEX IF EXISTS comandas_mesa_aberta_unica');
  await knex.schema.alterTable('comandas', (table) => table.dropColumn('mesa_id'));
  await knex.schema.dropTableIfExists('mesas');
}
