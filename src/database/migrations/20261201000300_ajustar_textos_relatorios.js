/**
 * Ajuste não destrutivo dos textos do catálogo de relatórios.
 * Não edita migrations ou seeds anteriores, que já podem ter sido aplicados.
 */
export async function up(knex) {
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
    await knex('catalogo_relatorios')
      .where({ funcao_db })
      .update({ ...campos, atualizado_em: knex.fn.now() });
  }
}

export async function down() {
  throw new Error('Reversão dos textos requer migration corretiva revisada.');
}
