export async function up(knex) {
  await knex.schema.createTable('seeds_executadas', (table) => {
    table.string('nome', 255).primary();
    table.string('checksum', 64).notNullable();
    table.timestamp('executado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex) {
  await knex.schema.dropTable('seeds_executadas');
}
