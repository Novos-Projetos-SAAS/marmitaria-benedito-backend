/**
 * Integração HTTP + PostgreSQL. INSERE DADOS SOMENTE no DB descartável do CI.
 * Não executar em ambiente local/produção ou com DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';

if (
  process.env.CI_DB_TEST !== 'true' ||
  process.env.NODE_ENV !== 'development' ||
  process.env.DB_HOST !== '127.0.0.1' ||
  process.env.DB_NAME !== 'marmitaria_castro_pires_dev' ||
  process.env.DATABASE_URL
) {
  throw new Error('Teste de relatórios exige o PostgreSQL descartável do CI.');
}

const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/database/connection.js');

const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
let cookie = '';

async function requisitar(metodo, rota, corpo) {
  const response = await fetch(base + rota, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
      ...(cookie ? { Cookie: cookie } : {})
    },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) })
  });
  return { status: response.status, json: await response.json(),
    cookie: response.headers.get('set-cookie') };
}

const intervalo = { data_inicio: '2020-11-15', data_fim: '2020-11-15' };
const soma = (linhas, campo) =>
  linhas.reduce((total, linha) => total + Math.round(Number(linha[campo]) * 100), 0) / 100;
const quantidade = (linhas, campo) =>
  linhas.reduce((total, linha) => total + Number(linha[campo]), 0);

try {
  assert.equal((await requisitar('GET', '/relatorios')).status, 401);

  const login = await requisitar('POST', '/auth/login', {
    email: process.env.SEED_ADMIN_EMAIL,
    senha: process.env.SEED_ADMIN_PASSWORD
  });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  cookie = login.cookie?.split(';')[0];
  assert.ok(cookie?.startsWith('token='));

  const metodo = await db('metodos_pagamento').where('ativo', true).first('id');
  const admin = await db('usuarios').where('email', process.env.SEED_ADMIN_EMAIL).first('id');
  assert.ok(metodo?.id && admin?.id);

  const dataPedido = '2020-11-15 11:00:00';
  const pedidoBase = {
    nome_cliente: 'Teste relatórios', telefone_cliente: '00000000000',
    endereco_cliente: 'Endereço fictício CI', tipo_pedido: 'Remoto',
    metodo_entrega: 'Entrega', metodo_pagamento_id: metodo.id,
    status: 'Entregue', criado_em: dataPedido
  };
  const pedidos = await db('pedidos').insert([
    { ...pedidoBase, valor_total: '100.00' },
    { ...pedidoBase, valor_total: '25.00', metodo_entrega: 'Retirada' },
    { ...pedidoBase, valor_total: '70.00', status: 'Cancelado' }
  ]).returning('id');
  assert.equal(pedidos.length, 3);

  // O valor_total do pedido já contém o preço do produto; o faturamento
  // não pode somar a linha de itens_pedido outra vez.
  const categoriaProduto = await db('categorias_produtos')
    .where('nome', 'Bebidas').first('id');
  assert.ok(categoriaProduto?.id);
  const [produto] = await db('produtos').insert({
    categoria_produto_id: categoriaProduto.id,
    nome: 'Produto CI Relatórios', preco: '20.00',
    ativo: true, disponivel_hoje: true
  }).returning('id');
  await db('itens_pedido').insert({
    pedido_id: pedidos[0].id,
    produto_id: produto.id,
    quantidade: 1,
    preco_unitario: '20.00',
    subtotal: '20.00'
  });

  const [mesa] = await db('mesas').insert({
    nome: 'Mesa Relatórios CI', criada_por: admin.id
  }).returning('id');

  const abertura = '2020-11-15T13:00:00-03:00';
  const fechamento = '2020-11-15T14:00:00-03:00';
  const [comandaMesa, comandaBalcao, comandaAberta] =
    await db('comandas').insert([
      {
        nome_cliente: 'Cliente Mesa', referencia: 'Mesa CI', mesa_id: mesa.id,
        aberta_por: admin.id, fechada_por: admin.id, status: 'fechada',
        criado_em: abertura, fechado_em: fechamento
      },
      {
        nome_cliente: 'Cliente Balcão', referencia: 'Balcão',
        aberta_por: admin.id, fechada_por: admin.id, status: 'fechada',
        criado_em: abertura, fechado_em: fechamento
      },
      {
        nome_cliente: 'Cliente Aberto', referencia: 'Balcão',
        aberta_por: admin.id, status: 'aberta', criado_em: abertura
      }
    ]).returning('id');

  await db('comanda_itens').insert([
    {
      comanda_id: comandaMesa.id, descricao: 'Buffet', quantidade: 1,
      preco_unitario: '40.00', subtotal: '40.00', criado_por: admin.id
    },
    {
      comanda_id: comandaMesa.id, descricao: 'Item estornado', quantidade: 1,
      preco_unitario: '7.00', subtotal: '7.00', criado_por: admin.id,
      removido_por: admin.id, removido_em: fechamento
    },
    {
      comanda_id: comandaBalcao.id, descricao: 'Bebida', quantidade: 2,
      preco_unitario: '15.00', subtotal: '30.00', criado_por: admin.id
    },
    {
      comanda_id: comandaAberta.id, descricao: 'Em aberto', quantidade: 1,
      preco_unitario: '15.00', subtotal: '15.00', criado_por: admin.id
    }
  ]);

  const pagamentosFixtures = await db('comanda_pagamentos').insert([
    { comanda_id: comandaMesa.id, metodo_pagamento_id: metodo.id,
      valor: '40.00', recebido_por: admin.id, pago_em: fechamento },
    { comanda_id: comandaBalcao.id, metodo_pagamento_id: metodo.id,
      valor: '30.00', recebido_por: admin.id, pago_em: fechamento }
  ]).returning(['id', 'valor']);

  // Fixtures geradas após as migrations também precisam da discriminação
  // dos métodos, tal como o endpoint de fechamento faz em produção.
  await db('comanda_pagamento_formas').insert(pagamentosFixtures.map(pg => ({
    pagamento_id: pg.id, metodo_pagamento_id: metodo.id, valor: pg.valor
  })));

  const catalogo = await requisitar('GET', '/relatorios');
  assert.equal(catalogo.status, 200, JSON.stringify(catalogo.json));
  const itens = catalogo.json.data;
  const buscar = (funcao) => {
    const relatorio = itens.find((item) => item.funcao_db === funcao);
    assert.ok(relatorio, 'Relatório ausente: ' + funcao);
    return relatorio;
  };
  const vendas = buscar('fn_rel_vendas_consolidadas');
  const historico = buscar('fn_rel_historico_comandas');
  const recebimentos = buscar('fn_rel_recebimentos_forma_pagamento');
  const faturamento = buscar('fn_rel_faturamento_periodo');
  const marmitas = buscar('fn_rel_historico_vendas');

  assert.equal(vendas.nome, 'Histórico de vendas geral');
  assert.equal(vendas.descricao, 'Histórico geral das vendas por período, origem e atendimento. Inclui pedidos de marmitas e produtos e comandas fechadas, sem somar os mesmos itens duas vezes.');
  assert.equal(faturamento.descricao, 'Faturamento diário total: marmitas, marmitas especiais e produtos dos pedidos, mais comandas fechadas de mesas e balcão. Exclui pedidos cancelados e comandas abertas, sem dupla contagem.');
  assert.ok(![vendas.descricao, faturamento.descricao].some((descricao) => /Benedito/i.test(descricao)));
  assert.equal(marmitas.nome, 'Histórico de Marmitas');
  assert.match(faturamento.descricao, /marmitas.*produtos.*comandas/i);
  const chavesHistorico = historico.colunas_config.map((coluna) => coluna.chave);
  assert.deepEqual(chavesHistorico, [
    'numero', 'data_abertura', 'data_fechamento',
    'cliente', 'situacao', 'itens_ativos', 'itens_estornados',
    'valor_recebido', 'forma_pagamento'
  ]);

  const gerar = (id, filtros) =>
    requisitar('POST', '/relatorios/' + id + '/gerar', filtros);

  const v = await gerar(vendas.id, intervalo);
  assert.equal(v.status, 200, JSON.stringify(v.json));
  assert.equal(quantidade(v.json.data.dados, 'quantidade_vendas'), 4);
  assert.equal(soma(v.json.data.dados, 'valor_vendas'), 195);
  assert.equal(v.json.data.dados.every((item) =>
    Object.keys(item).sort().join(',') ===
    ['atendimento', 'data_referencia', 'origem', 'quantidade_vendas', 'valor_vendas'].sort().join(',')
  ), true);
  assert.equal(v.json.data.dados.filter((x) => x.origem === 'Marmitaria').length, 2);
  assert.equal(v.json.data.dados.filter((x) => x.origem === 'Comandas').length, 2);

  const somenteMesas = await gerar(vendas.id, {
    ...intervalo, origem: 'Comandas', atendimento: 'Mesa'
  });
  assert.equal(somenteMesas.status, 200);
  assert.equal(soma(somenteMesas.json.data.dados, 'valor_vendas'), 40);

  const h = await gerar(historico.id, intervalo);
  assert.equal(h.status, 200, JSON.stringify(h.json));
  assert.equal(h.json.data.dados.length, 3);
  const mesaRelatorio = h.json.data.dados.find((x) => x.numero === comandaMesa.id);
  assert.equal(Number(mesaRelatorio.valor_recebido), 40);
  assert.deepEqual(Object.keys(mesaRelatorio).sort(), [
    'numero', 'data_abertura', 'data_fechamento',
    'cliente', 'situacao', 'itens_ativos', 'itens_estornados',
    'valor_recebido', 'forma_pagamento'
  ].sort());
  assert.equal(Number(mesaRelatorio.itens_estornados), 1);
  const aberta = h.json.data.dados.find((x) => x.numero === comandaAberta.id);
  assert.equal(aberta.situacao, 'aberta');
  assert.equal(Number(aberta.valor_recebido), 0);
  const abertas = await gerar(historico.id, { ...intervalo, situacao: 'aberta' });
  assert.equal(abertas.status, 200);
  assert.equal(abertas.json.data.dados.length, 1);

  const faturamentoGeral = await gerar(faturamento.id, intervalo);
  assert.equal(faturamentoGeral.status, 200, JSON.stringify(faturamentoGeral.json));
  assert.equal(faturamentoGeral.json.data.dados.length, 1);
  assert.equal(soma(faturamentoGeral.json.data.dados, 'total_faturado'), 195);
  assert.equal(quantidade(faturamentoGeral.json.data.dados, 'qtd_pedidos'), 4);
  assert.equal(Number(faturamentoGeral.json.data.dados[0].ticket_medio), 48.75);
  assert.equal(faturamento.colunas_config.find((coluna) => coluna.chave === 'qtd_pedidos')?.label, 'Vendas');
  assert.ok(!faturamento.filtros_config.some((filtro) => filtro.nome === 'status'));

  // Relatório de marmitas continua independente do histórico de comandas.
  const historicoMarmitas = await gerar(marmitas.id, intervalo);
  assert.equal(historicoMarmitas.status, 200);
  assert.equal(historicoMarmitas.json.data.dados.length, 2);

  const p = await gerar(recebimentos.id, intervalo);
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.equal(soma(p.json.data.dados, 'valor_operacoes'), 195);
  assert.equal(quantidade(p.json.data.dados, 'quantidade_operacoes'), 4);
  assert.equal(p.json.data.dados.every((item) =>
    Object.keys(item).sort().join(',') ===
    ['atendimento', 'forma_pagamento', 'origem', 'quantidade_operacoes', 'valor_operacoes'].sort().join(',')
  ), true);
  const somenteMarmitaria = await gerar(recebimentos.id, {
    ...intervalo, origem: 'Marmitaria'
  });
  assert.equal(somenteMarmitaria.status, 200);
  assert.equal(soma(somenteMarmitaria.json.data.dados, 'valor_operacoes'), 125);
  const somenteComandas = await gerar(recebimentos.id, {
    ...intervalo, origem: 'Comandas'
  });
  assert.equal(somenteComandas.status, 200);
  assert.equal(soma(somenteComandas.json.data.dados, 'valor_operacoes'), 70);
  // O catálogo e as respostas finais não devem incluir a classificação removida.
  for (const relatorio of [vendas, recebimentos]) {
    assert.ok(!JSON.stringify(relatorio).toLowerCase().includes('comprova'));
  }

  const dataInvalida = await gerar(vendas.id, {
    data_inicio: '2020-11-18', data_fim: '2020-11-15'
  });
  assert.equal(dataInvalida.status, 400);
  const opcaoInvalida = await gerar(vendas.id, {
    ...intervalo, origem: 'Outro'
  });
  assert.equal(opcaoInvalida.status, 400);

  const novamente = await gerar(vendas.id, intervalo);
  assert.equal(novamente.status, 200);
  assert.deepEqual(novamente.json.data.dados, v.json.data.dados);
  const pagamentos = await db('comanda_pagamentos')
    .whereIn('comanda_id', [comandaMesa.id, comandaBalcao.id])
    .count('* as quantidade').first();
  assert.equal(Number(pagamentos.quantidade), 2);
  console.log('Relatórios: CI OK (vendas, histórico, formas de pagamento, filtros e não duplicação).');
} finally {
  server.close();
  await db.destroy();
}
