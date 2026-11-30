/**
 * Seed aditivo: não remove usuários, registros ou permissões existentes.
 */
export async function seed(knex) {
  const permissoes = [
    { nome: 'comandas.listar', descricao: 'Consultar comandas e itens' },
    { nome: 'comandas.criar', descricao: 'Abrir uma comanda' },
    { nome: 'comandas.lancar', descricao: 'Lançar produtos do catálogo na comanda' },
    { nome: 'comandas.lancar_manual', descricao: 'Lançar valor avulso definido pelo operador' },
    { nome: 'comandas.remover_item', descricao: 'Estornar item de comanda aberta' },
    { nome: 'comandas.fechar', descricao: 'Registrar pagamento e fechar comanda' }
  ];

  await knex.transaction(async (trx) => {
    await trx('permissoes').insert(permissoes).onConflict('nome').merge(['descricao']);

    const ids = await trx('permissoes')
      .whereIn('nome', permissoes.map((p) => p.nome))
      .select('id');

    const admins = await trx('usuarios')
      .where({ nivel_acesso_id: 1, ativo: true })
      .whereNull('deletado_em')
      .select('id');

    const vinculos = admins.flatMap((a) => ids.map((p) => ({
      usuario_id: a.id,
      permissao_id: p.id
    })));

    if (vinculos.length) {
      await trx('permissoes_usuarios')
        .insert(vinculos)
        .onConflict(['usuario_id', 'permissao_id'])
        .ignore();
    }
  });
}
