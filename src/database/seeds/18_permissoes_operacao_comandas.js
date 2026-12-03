/** Bootstrapping aditivo dos novos privilégios, sem limpar dados existentes. */
export async function seed(knex) {
  const permissoes = [
    { nome: 'mesas.editar', descricao: 'Editar identificação e capacidade de mesas' },
    { nome: 'mesas.desativar', descricao: 'Desativar mesa sem comanda aberta' },
    { nome: 'comandas.configurar_preco_kg', descricao: 'Configurar preço por quilo' },
    { nome: 'comandas.cancelar', descricao: 'Cancelar comanda e registrar devolução já realizada' }
  ];
  await knex('permissoes').insert(permissoes).onConflict('nome').merge(['descricao']);
  const ids = await knex('permissoes').whereIn('nome', permissoes.map(p => p.nome)).select('id');
  const admins = await knex('usuarios as u').join('niveis_acesso as n', 'u.nivel_acesso_id', 'n.id')
    .where('n.nome', 'admin').where('u.ativo', true).whereNull('u.deletado_em').select('u.id');
  const vinculos = admins.flatMap(a => ids.map(p => ({ usuario_id: a.id, permissao_id: p.id })));
  if (vinculos.length) {
    await knex('permissoes_usuarios').insert(vinculos)
      .onConflict(['usuario_id', 'permissao_id']).ignore();
  }
}
