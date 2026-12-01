/**
 * Seed aditivo para bancos NOVOS.
 * Os seeds legados cadastram os relatórios após as migrations; este seed
 * aplica os nomes e filtros definitivos sem apagar nenhum registro.
 * Em bancos existentes a migration 20261201000200 já faz os ajustes.
 */
export async function seed(knex) {
  const faturamento = await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_faturamento_periodo' })
    .update({
      descricao: 'Faturamento diário total do Benedito: marmitas, marmitas especiais e produtos dos pedidos, mais comandas fechadas de mesas e balcão. Exclui pedidos cancelados e comandas abertas, sem dupla contagem.',
      filtros_config: JSON.stringify([
        { nome: 'data_inicio', tipo: 'date', label: 'Data inicial', obrigatorio: true },
        { nome: 'data_fim', tipo: 'date', label: 'Data final', obrigatorio: true }
      ]),
      colunas_config: JSON.stringify([
        { chave: 'data_faturamento', label: 'Data' },
        { chave: 'qtd_pedidos', label: 'Vendas', totalizar: true },
        { chave: 'ticket_medio', label: 'Ticket médio (R$)' },
        { chave: 'total_faturado', label: 'Faturamento total (R$)', totalizar: true }
      ]),
      atualizado_em: knex.fn.now()
    });

  const historico = await knex('catalogo_relatorios')
    .where({ funcao_db: 'fn_rel_historico_vendas' })
    .update({
      nome: 'Histórico de Marmitas',
      descricao: 'Histórico dos pedidos da marmitaria, incluindo marmitas e produtos adicionados aos pedidos. Não inclui comandas.',
      atualizado_em: knex.fn.now()
    });

  if (faturamento !== 1 || historico !== 1) {
    throw new Error('Catálogo de relatórios legados incompleto no bootstrap do Benedito.');
  }
}
