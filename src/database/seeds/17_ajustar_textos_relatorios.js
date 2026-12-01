/**
 * Aplicado após o seed 16 durante bootstrap de banco novo.
 * O banco existente é atualizado diretamente pela migration correspondente.
 * Não modifica seeds versionados já executados.
 */
export async function seed(knex) {
  const ajustes = [
  {
    "funcao_db": "fn_rel_vendas_consolidadas",
    "nome": "Histórico de vendas geral",
    "descricao": "Histórico geral das vendas por período, origem e atendimento. Inclui pedidos de marmitas e produtos e comandas fechadas, sem somar os mesmos itens duas vezes."
  },
  {
    "funcao_db": "fn_rel_faturamento_periodo",
    "descricao": "Faturamento diário total: marmitas, marmitas especiais e produtos dos pedidos, mais comandas fechadas de mesas e balcão. Exclui pedidos cancelados e comandas abertas, sem dupla contagem."
  }
];
  for (const { funcao_db, ...campos } of ajustes) {
    const atualizados = await knex('catalogo_relatorios')
      .where({ funcao_db })
      .update({ ...campos, atualizado_em: knex.fn.now() });
    if (atualizados !== 1) {
      throw new Error('Relatório obrigatório ausente no catálogo: ' + funcao_db);
    }
  }
}
