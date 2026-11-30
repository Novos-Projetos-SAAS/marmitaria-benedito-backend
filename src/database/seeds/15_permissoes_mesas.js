/** Seed aditivo, sem exclusões de dados. */
export async function seed(knex) {
  await knex('permissoes')
    .insert({ nome: 'mesas.criar', descricao: 'Cadastrar mesas do salão' })
    .onConflict('nome').merge(['descricao']);

  const permissao = await knex('permissoes').where('nome', 'mesas.criar').first('id');
  const admins = await knex('usuarios as u')
    .join('niveis_acesso as n', 'n.id', 'u.nivel_acesso_id')
    .where('n.nome', 'admin')
    .where('u.ativo', true)
    .whereNull('u.deletado_em')
    .select('u.id');

  if (admins.length) {
    await knex('permissoes_usuarios')
      .insert(admins.map(({ id }) => ({ usuario_id: id, permissao_id: permissao.id })))
      .onConflict(['usuario_id', 'permissao_id'])
      .ignore();
  }
}
