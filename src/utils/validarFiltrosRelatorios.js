const OPCOES = {
  fn_rel_vendas_consolidadas: {
    origem: ['todos', 'Marmitaria', 'Comandas'],
    atendimento: ['todos', 'Delivery', 'Retirada', 'Presencial', 'Mesa', 'Balcão']
  },
  fn_rel_historico_comandas: {
    situacao: ['todos', 'aberta', 'fechada'],
    atendimento: ['todos', 'Mesa', 'Balcão']
  },
  fn_rel_recebimentos_forma_pagamento: {
    origem: ['todos', 'Marmitaria', 'Comandas'],
    situacao: ['todos', 'Confirmado', 'Sem comprovação']
  }
};

function erroFiltro(mensagem) {
  const erro = new Error(mensagem);
  erro.statusCode = 400;
  return erro;
}

function validarData(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    throw erroFiltro('Informe datas válidas no formato AAAA-MM-DD.');
  }
  const [ano, mes, dia] = data.split('-').map(Number);
  const dataUtc = new Date(Date.UTC(ano, mes - 1, dia));
  if (dataUtc.getUTCFullYear() !== ano ||
      dataUtc.getUTCMonth() + 1 !== mes ||
      dataUtc.getUTCDate() !== dia) {
    throw erroFiltro('Data inexistente no período informado.');
  }
  return dataUtc.getTime();
}

/**
 * Aplica somente aos novos relatórios. Os relatórios legados
 * preservam seus próprios filtros e contratos.
 */
export function validarFiltrosRelatorios(funcao, filtros) {
  if (!Object.hasOwn(OPCOES, funcao)) return filtros || {};
  if (!filtros || typeof filtros !== 'object' || Array.isArray(filtros)) {
    throw erroFiltro('Os filtros devem ser enviados em um objeto JSON.');
  }
  const inicio = validarData(filtros.data_inicio);
  const fim = validarData(filtros.data_fim);
  if (inicio > fim) throw erroFiltro('A data inicial não pode ser posterior à final.');
  if ((fim - inicio) / 86400000 > 366) {
    throw erroFiltro('O período máximo por consulta é de 366 dias.');
  }

  const normalizados = {
    data_inicio: filtros.data_inicio,
    data_fim: filtros.data_fim
  };
  for (const [nome, permitidos] of Object.entries(OPCOES[funcao])) {
    const valor = filtros[nome] || 'todos';
    if (!permitidos.includes(valor)) {
      throw erroFiltro('Filtro inválido: ' + nome);
    }
    normalizados[nome] = valor;
  }
  return normalizados;
}
