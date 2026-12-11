/**
 * Smoke test destrutivo EXCLUSIVAMENTE em PostgreSQL efêmero do CI.
 * Não execute no banco de desenvolvimento com dados.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';

if (
  process.env.CI_DB_TEST !== 'true' ||
  process.env.NODE_ENV !== 'development' ||
  process.env.DB_NAME !== 'marmitaria_castro_pires_dev' ||
  process.env.DB_HOST !== '127.0.0.1' ||
  process.env.DATABASE_URL
) {
  throw new Error('Teste integrado autorizado somente no PostgreSQL descartável do CI.');
}

const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/database/connection.js');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
let cookie = '';

async function chamada(metodo, rota, body, chave = '') {
  const response = await fetch(base + rota, {
    method: metodo,
    headers: {
      Origin: 'http://localhost:3000',
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(chave ? { 'Idempotency-Key': chave } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.get('set-cookie')
  };
}

try {
  assert.equal((await chamada('GET', '/comandas')).status, 401);

  const preflight = await fetch(base + '/comandas', {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:3000',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,idempotency-key'
    }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /idempotency-key/i);


  const login = await chamada('POST', '/auth/login', {
    email: process.env.SEED_ADMIN_EMAIL,
    senha: process.env.SEED_ADMIN_PASSWORD
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.ok(login.cookie?.startsWith('token='));
  cookie = login.cookie.split(';')[0];

  assert.equal((await chamada('GET', '/comandas/mesas')).status, 200);
  const chaveMesa = randomUUID();
  const mesaCriada = await chamada('POST', '/comandas/mesas', {
    nome: 'Mesa CI', capacidade: 4, descricao: 'Mesa para teste'
  }, chaveMesa);
  assert.equal(mesaCriada.status, 201, JSON.stringify(mesaCriada.body));
  const mesaId = mesaCriada.body.data.id;
  const editar = await chamada('PUT', '/comandas/mesas/' + mesaId, {
    nome: 'Mesa CI', descricao: 'Mesa editada', capacidade: 5
  }, randomUUID());
  assert.equal(editar.status, 200, JSON.stringify(editar.body));
  assert.equal(editar.body.data.capacidade, 5);
  const mesaParaDesativar = await chamada('POST', '/comandas/mesas', {
    nome: 'Mesa para desativação'
  }, randomUUID());
  const idDesativar = mesaParaDesativar.body.data.id;
  const desativar = await chamada('POST', '/comandas/mesas/' + idDesativar + '/desativar', {}, randomUUID());
  assert.equal(desativar.status, 200);
  assert.equal((await chamada('GET', '/comandas/mesas')).body.data.some(m => m.id === idDesativar), false);
  const configInicial = await chamada('GET', '/comandas/configuracoes/preco-kg');
  assert.equal(configInicial.status, 200);
  assert.equal(configInicial.body.data.preco_kg, null);
  const semPreco = await chamada('PUT', '/comandas/configuracoes/preco-kg', { preco_kg: '0' }, randomUUID());
  assert.equal(semPreco.status, 400);
  const preco = await chamada('PUT', '/comandas/configuracoes/preco-kg', { preco_kg: '79.90' }, randomUUID());
  assert.equal(preco.status, 200);
  assert.equal(Number(preco.body.data.preco_kg), 79.9);

  const mesaRepetida = await chamada('POST', '/comandas/mesas', {
    nome: 'Mesa CI', capacidade: 4, descricao: 'Mesa para teste'
  }, chaveMesa);
  assert.equal(mesaRepetida.status, 201);
  assert.equal(mesaRepetida.body.data.id, mesaId);

  const mesaDuplicada = await chamada('POST', '/comandas/mesas', { nome: 'mesa ci' }, randomUUID());
  assert.equal(mesaDuplicada.status, 409);
  const mesaInvalida = await chamada('POST', '/comandas/mesas', {
    nome: 'Mesa Inválida', capacidade: 101
  }, randomUUID());
  assert.equal(mesaInvalida.status, 400);

  const mesaConcorrente = await chamada('POST', '/comandas/mesas', {
    nome: 'Mesa Concorrente'
  }, randomUUID());
  assert.equal(mesaConcorrente.status, 201);
  const [abertura1, abertura2] = await Promise.all([
    chamada('POST', '/comandas', { mesa_id: mesaConcorrente.body.data.id }, randomUUID()),
    chamada('POST', '/comandas', { mesa_id: mesaConcorrente.body.data.id }, randomUUID())
  ]);
  assert.deepEqual([abertura1.status, abertura2.status].sort(), [201, 409]);
  const ocupacoes = await db('comandas')
    .where({ mesa_id: mesaConcorrente.body.data.id, status: 'aberta' })
    .count('* as total')
    .first();
  assert.equal(Number(ocupacoes.total), 1);

  const semChave = await chamada('POST', '/comandas', { mesa_id: mesaId });
  assert.equal(semChave.status, 400);

  const chaveAbertura = randomUUID();
  const aberturaBody = { mesa_id: mesaId, nome_cliente: 'Cliente CI', numero_papel: 'P-101' };
  const abertura = await chamada('POST', '/comandas', aberturaBody, chaveAbertura);
  assert.equal(abertura.status, 201, JSON.stringify(abertura.body));
  assert.equal(abertura.body.data.referencia, 'Mesa CI');
  assert.equal(abertura.body.data.mesa_id, mesaId);
  assert.equal(abertura.body.data.numero_papel, 'P-101');
  const numeroDuplicado = await chamada('POST', '/comandas', {
    numero_papel: 'p-101'
  }, randomUUID());
  assert.equal(numeroDuplicado.status, 409);
  const desativarOcupada = await chamada('POST', '/comandas/mesas/' + mesaId + '/desativar', {}, randomUUID());
  assert.equal(desativarOcupada.status, 409);
  const id = abertura.body.data.id;

  const repetida = await chamada('POST', '/comandas', aberturaBody, chaveAbertura);
  assert.equal(repetida.status, 201);
  assert.equal(repetida.body.data.id, id);

  const conflito = await chamada('POST', '/comandas', { mesa_id: mesaId, nome_cliente: 'Outro' }, chaveAbertura);
  assert.equal(conflito.status, 409);

  const mesaOcupada = await chamada('POST', '/comandas', { mesa_id: mesaId }, randomUUID());
  assert.equal(mesaOcupada.status, 409);
  const mesasEmUso = await chamada('GET', '/comandas/mesas');
  const ocupacao = mesasEmUso.body.data.find((m) => m.id === mesaId);
  assert.equal(ocupacao.comanda_aberta_id, id);
  assert.equal(Number(ocupacao.total), 0);

  const balcao1 = await chamada('POST', '/comandas', { nome_cliente: 'Balcão 1' }, randomUUID());
  const balcao2 = await chamada('POST', '/comandas', { nome_cliente: 'Balcão 2' }, randomUUID());
  assert.equal(balcao1.status, 201);
  assert.equal(balcao2.status, 201);
  assert.equal(balcao1.body.data.mesa_id, null);
  assert.equal(balcao1.body.data.referencia, 'Balcão');
  assert.notEqual(balcao1.body.data.id, balcao2.body.data.id);
  const peso = await chamada('POST', '/comandas/' + balcao2.body.data.id + '/itens/peso', {
    descricao: 'Buffet', peso_kg: '1,589', preco_kg: '0.01'
  }, randomUUID());
  assert.equal(peso.status, 201, JSON.stringify(peso.body));
  assert.equal(Number(peso.body.data.subtotal), 126.96);
  assert.equal(Number(peso.body.data.peso_kg), 1.589);
  assert.equal(Number(peso.body.data.preco_kg), 79.9);
  const pesoErrado = await chamada('POST', '/comandas/' + balcao2.body.data.id + '/itens/peso', {
    peso_kg: '1.5899'
  }, randomUUID());
  assert.equal(pesoErrado.status, 400);
  const cancelarAberta = await chamada('POST', '/comandas/' + balcao2.body.data.id + '/cancelar', {
    motivo: 'Pedido do cliente cancelado'
  }, randomUUID());
  assert.equal(cancelarAberta.status, 200);
  assert.equal(cancelarAberta.body.data.estorno, null);
  const pesoDepoisCancelar = await chamada('POST', '/comandas/' + balcao2.body.data.id + '/itens/peso', {
    peso_kg: '0.200'
  }, randomUUID());
  assert.equal(pesoDepoisCancelar.status, 409);

  const categoria = await db('categorias_produtos').where('nome', 'Bebidas').first('id');
  assert.ok(categoria?.id);
  const [produto] = await db('produtos').insert({
    categoria_produto_id: categoria.id, nome: 'Bebida CI', preco: '12.50',
    ativo: true, disponivel_hoje: true
  }).returning(['id']);

  const chaveProduto = randomUUID();
  const item = await chamada('POST', '/comandas/' + id + '/itens/produto', {
    produto_id: produto.id, quantidade: 2,
    preco_unitario: '0.01' // valor enviado pelo cliente deve ser ignorado
  }, chaveProduto);
  assert.equal(item.status, 201, JSON.stringify(item.body));
  assert.equal(Number(item.body.data.subtotal), 25);
  const replayProduto = await chamada('POST', '/comandas/' + id + '/itens/produto', {
    produto_id: produto.id, quantidade: 2, preco_unitario: '0.01'
  }, chaveProduto);
  assert.equal(replayProduto.body.data.id, item.body.data.id);

  const avulso = await chamada('POST', '/comandas/' + id + '/itens/avulso', {
    descricao: 'Buffet CI', quantidade: 1, preco_unitario: '10.01'
  }, randomUUID());
  assert.equal(avulso.status, 201, JSON.stringify(avulso.body));

  let detalhe = await chamada('GET', '/comandas/' + id);
  assert.equal(detalhe.status, 200);
  assert.equal(Number(detalhe.body.data.total), 35.01);
  const mesasComConsumo = await chamada('GET', '/comandas/mesas');
  assert.equal(mesasComConsumo.status, 200);
  assert.equal(Number(mesasComConsumo.body.data.find((m) => m.id === mesaId).total), 35.01);

  const remove = await chamada('DELETE', '/comandas/' + id + '/itens/' + avulso.body.data.id, undefined, randomUUID());
  assert.equal(remove.status, 200);
  const removido = await db('comanda_itens').where({ id: avulso.body.data.id }).first('removido_em');
  assert.ok(removido.removido_em);

  detalhe = await chamada('GET', '/comandas/' + id);
  assert.equal(Number(detalhe.body.data.total), 25);
  assert.equal(detalhe.body.data.itens.length, 1);
  const mesasComEstorno = await chamada('GET', '/comandas/mesas');
  assert.equal(Number(mesasComEstorno.body.data.find((m) => m.id === mesaId).total), 25);

  const metodos = await db('metodos_pagamento').where({ ativo: true }).orderBy('id').limit(2);
  assert.equal(metodos.length, 2);
  const metodo = metodos[0];
  const segundoMetodo = metodos[1];
  const pagamentosDivididos = [
    { metodo_pagamento_id: metodo.id, valor: '10.00' },
    { metodo_pagamento_id: segundoMetodo.id, valor: '15.00' }
  ];

  const somaIncorreta = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: [{ metodo_pagamento_id: metodo.id, valor: '24.99' }]
  }, randomUUID());
  assert.equal(somaIncorreta.status, 400);
  const metodosDuplicados = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: [
      { metodo_pagamento_id: metodo.id, valor: '10.00' },
      { metodo_pagamento_id: metodo.id, valor: '15.00' }
    ]
  }, randomUUID());
  assert.equal(metodosDuplicados.status, 400);
  const valorZero = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: [{ metodo_pagamento_id: metodo.id, valor: '0' }]
  }, randomUUID());
  assert.equal(valorZero.status, 400);
  const semMetodo = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: [{ metodo_pagamento_id: 999999, valor: '25.00' }]
  }, randomUUID());
  assert.equal(semMetodo.status, 409);
  const aindaAberta = await chamada('GET', '/comandas/' + id);
  assert.equal(aindaAberta.body.data.status, 'aberta');
  const chaveFechamento = randomUUID();
  const baixa = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: pagamentosDivididos
  }, chaveFechamento);
  assert.equal(baixa.status, 200, JSON.stringify(baixa.body));
  assert.equal(Number(baixa.body.data.total), 25);
  assert.equal(baixa.body.data.pagamento.formas.length, 2);
  assert.equal(baixa.body.data.pagamento.formas.reduce((sum, p) => sum + Number(p.valor), 0), 25);
  const detalheParcelado = await chamada('GET', '/comandas/' + id);
  assert.equal(detalheParcelado.body.data.pagamento.formas.length, 2);
  const lancamentos = await db('comanda_pagamento_formas as f')
    .join('comanda_pagamentos as pg', 'pg.id', 'f.pagamento_id')
    .where('pg.comanda_id', id)
    .orderBy('f.id')
    .select('f.valor', 'f.metodo_pagamento_id');
  assert.deepEqual(lancamentos.map(x => Number(x.valor)), [10, 15]);
  const financeiro = await db('vw_benedito_movimentacao_vendas')
    .where({ origem: 'Comandas', operacao_id: id })
    .select('valor_operacao');
  assert.equal(financeiro.length, 1);
  assert.equal(Number(financeiro[0].valor_operacao), 25);

  const replayBaixa = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: pagamentosDivididos
  }, chaveFechamento);
  assert.equal(replayBaixa.status, 200);
  assert.equal(replayBaixa.body.data.pagamento.id, baixa.body.data.pagamento.id);
  const countFormas = await db('comanda_pagamento_formas as f')
    .join('comanda_pagamentos as pg', 'pg.id', 'f.pagamento_id')
    .where('pg.comanda_id', id).count('* as total').first();
  assert.equal(Number(countFormas.total), 2);
  const relatoriosCatalogo = await chamada('GET', '/relatorios');
  assert.equal(relatoriosCatalogo.status, 200);
  const relPag = relatoriosCatalogo.body.data.find(x =>
    x.funcao_db === 'fn_rel_recebimentos_forma_pagamento');
  assert.ok(relPag);
  const dia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const reportSplit = await chamada('POST', '/relatorios/' + relPag.id + '/gerar', {
    data_inicio: dia, data_fim: dia, origem: 'Comandas'
  });
  assert.equal(reportSplit.status, 200, JSON.stringify(reportSplit.body));
  const valoresPorMetodo = reportSplit.body.data.dados.filter(x => x.atendimento === 'Mesa');
  assert.equal(valoresPorMetodo.length, 2);
  assert.deepEqual(valoresPorMetodo.map(x => Number(x.valor_operacoes)).sort((a,b) => a-b), [10, 15]);

  const fecharDeNovo = await chamada('POST', '/comandas/' + id + '/fechar', {
    pagamentos: pagamentosDivididos
  }, randomUUID());
  assert.equal(fecharDeNovo.status, 409);

  const lancarDepois = await chamada('POST', '/comandas/' + id + '/itens/produto', {
    produto_id: produto.id, quantidade: 1
  }, randomUUID());
  assert.equal(lancarDepois.status, 409);

  const [contagem] = await db('comanda_pagamentos').where({ comanda_id: id }).count('* as total');
  assert.equal(Number(contagem.total), 1);

  const mesasLivres = await chamada('GET', '/comandas/mesas');
  assert.equal(mesasLivres.status, 200);
  const mesaLivre = mesasLivres.body.data.find((m) => m.id === mesaId);
  assert.equal(mesaLivre.comanda_aberta_id, null);
  assert.equal(Number(mesaLivre.total), 0);
  const novaOcupacao = await chamada('POST', '/comandas', { mesa_id: mesaId }, randomUUID());
  assert.equal(novaOcupacao.status, 201, JSON.stringify(novaOcupacao.body));
  assert.notEqual(novaOcupacao.body.data.id, id);
  const cancelarSemDevolver = await chamada('POST', '/comandas/' + id + '/cancelar', {
    motivo: 'Devolução de teste'
  }, randomUUID());
  assert.equal(cancelarSemDevolver.status, 409);
  const chaveCancelar = randomUUID();
  const cancelamento = await chamada('POST', '/comandas/' + id + '/cancelar', {
    motivo: 'Devolução de teste', devolucao_realizada: true
  }, chaveCancelar);
  assert.equal(cancelamento.status, 200, JSON.stringify(cancelamento.body));
  assert.equal(Number(cancelamento.body.data.estorno.valor), 25);
  const repetido = await chamada('POST', '/comandas/' + id + '/cancelar', {
    motivo: 'Devolução de teste', devolucao_realizada: true
  }, chaveCancelar);
  assert.equal(repetido.status, 200);
  const estornos = await db('comanda_estornos').where({ comanda_id: id }).count('* as total').first();
  assert.equal(Number(estornos.total), 1);
  const foraDoFaturamento = await db('vw_benedito_movimentacao_vendas')
    .where({ origem: 'Comandas', operacao_id: id }).count('* as total').first();
  assert.equal(Number(foraDoFaturamento.total), 0);
  const detalheCancelada = await chamada('GET', '/comandas/' + id);
  assert.equal(detalheCancelada.body.data.status, 'cancelada');
  assert.equal(Number(detalheCancelada.body.data.pagamento.valor), 25);
  assert.equal(Number(detalheCancelada.body.data.estorno.valor), 25);
  assert.equal(detalheCancelada.body.data.pagamento.formas.length, 2);
  const depoisCancelamento = await chamada('POST', '/relatorios/' + relPag.id + '/gerar', {
    data_inicio: dia, data_fim: dia, origem: 'Comandas'
  });
  assert.equal(depoisCancelamento.status, 200);
  assert.equal(depoisCancelamento.body.data.dados.filter(x => x.atendimento === 'Mesa').length, 0);

  // O formato antigo permanece aceito para comanda paga em uma forma.
  const simples = await chamada('POST', '/comandas/' + balcao1.body.data.id + '/itens/produto', {
    produto_id: produto.id, quantidade: 1
  }, randomUUID());
  assert.equal(simples.status, 201);
  const fechamentoLegado = await chamada('POST', '/comandas/' + balcao1.body.data.id + '/fechar', {
    metodo_pagamento_id: metodo.id
  }, randomUUID());
  assert.equal(fechamentoLegado.status, 200);
  assert.equal(fechamentoLegado.body.data.pagamento.formas.length, 1);
  assert.equal((await chamada('GET', '/comandas?status=cancelada')).body.data.some(c => c.id === id), true);

  const catalogo = await chamada('GET', '/relatorios');
  const canceladas = catalogo.body.data.find(r => r.funcao_db === 'fn_rel_comandas_canceladas');
  assert.ok(canceladas);
  const dataLocal = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const relatorioCanceladas = await chamada('POST', '/relatorios/' + canceladas.id + '/gerar', {
    data_inicio: dataLocal, data_fim: dataLocal
  });
  assert.equal(relatorioCanceladas.status, 200, JSON.stringify(relatorioCanceladas.body));
  assert.equal(relatorioCanceladas.body.data.dados.some(c =>
    c.comanda === id && Number(c.valor_estornado) === 25), true);

  // Testes negativos: token assinado de perfil não admin e sem privilégios.
  const cookieAdmin = cookie;
  cookie = 'token=' + jwt.sign({
    id: 987654321, nome: 'Sem privilégios CI', cargo: 'atendente'
  }, process.env.JWT_SECRET, { expiresIn: '5m' });
  assert.equal((await chamada('PUT', '/comandas/configuracoes/preco-kg',
    { preco_kg: '99.99' }, randomUUID())).status, 403);
  assert.equal((await chamada('PUT', '/comandas/mesas/' + mesaId,
    { nome: 'Tentativa' }, randomUUID())).status, 403);
  assert.equal((await chamada('POST', '/comandas/mesas/' + mesaId + '/desativar',
    {}, randomUUID())).status, 403);
  assert.equal((await chamada('POST', '/comandas/' + id + '/cancelar',
    { motivo: 'Tentativa sem permissão' }, randomUUID())).status, 403);
  cookie = cookieAdmin;

  // Paginação real: 125 novas comandas + as já abertas no fluxo.
  // Garante que itens acima da antiga barreira de 100 são acessíveis.
  const autor = await db('comandas')
    .where({ id: novaOcupacao.body.data.id }).first('aberta_por');
  await db('comandas').insert(
    Array.from({ length: 125 }, (_, indice) => ({
      aberta_por: autor.aberta_por,
      nome_cliente: 'Paginação CI ' + indice,
      referencia: 'Balcão',
      status: 'aberta'
    }))
  );

  const contarAbertas = await db('comandas').where({ status: 'aberta' })
    .count('* as total').first();
  const totalAbertas = Number(contarAbertas.total);
  assert.ok(totalAbertas > 100);
  const paginaInicial = await chamada('GET', '/comandas?status=aberta&page=1&per_page=20');
  assert.equal(paginaInicial.status, 200);
  assert.equal(paginaInicial.body.data.length, 20);
  assert.equal(paginaInicial.body.pagination.total, totalAbertas);
  assert.equal(paginaInicial.body.pagination.per_page, 20);
  assert.equal(paginaInicial.body.pagination.total_pages, Math.ceil(totalAbertas / 20));
  assert.ok(paginaInicial.body.data.every(x => x.status === 'aberta'));

  const idsVisitados = new Set();
  for (let pagina = 1; pagina <= paginaInicial.body.pagination.total_pages; pagina += 1) {
    const resultado = await chamada('GET', '/comandas?status=aberta&page=' + pagina + '&per_page=20');
    assert.equal(resultado.status, 200);
    assert.equal(resultado.body.pagination.page, pagina);
    for (const comanda of resultado.body.data) {
      assert.ok(!idsVisitados.has(comanda.id), 'Comanda duplicada entre páginas');
      idsVisitados.add(comanda.id);
    }
  }
  assert.equal(idsVisitados.size, totalAbertas);

  const cemPorPagina = await chamada('GET', '/comandas?status=aberta&page=2&per_page=100');
  assert.equal(cemPorPagina.status, 200);
  assert.equal(cemPorPagina.body.data.length, totalAbertas - 100);

  const paginaExcedida = await chamada('GET', '/comandas?status=aberta&page=99999&per_page=20');
  assert.equal(paginaExcedida.status, 200);
  assert.equal(paginaExcedida.body.pagination.page,
    paginaInicial.body.pagination.total_pages);
  assert.ok(paginaExcedida.body.data.length > 0);

  const todas = await chamada('GET', '/comandas?page=1&per_page=50');
  assert.equal(todas.status, 200);
  const contagemTotal = await db('comandas').count('* as total').first();
  assert.equal(todas.body.pagination.total, Number(contagemTotal.total));
  const canceladasPagina = await chamada('GET', '/comandas?status=cancelada&page=1&per_page=20');
  assert.equal(canceladasPagina.status, 200);
  assert.ok(canceladasPagina.body.data.every(x => x.status === 'cancelada'));

  for (const query of [
    'page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=99999999999999999999',
    'per_page=0', 'per_page=101', 'per_page=abc', 'status=invalida'
  ]) {
    const resposta = await chamada('GET', '/comandas?' + query);
    assert.equal(resposta.status, 400, 'Filtro inválido não foi rejeitado: ' + query);
  }

  console.log('Comandas e mesas: API integrada OK (incluindo paginação sem limite histórico).');
} finally {
  server.close();
  await db.destroy();
}
