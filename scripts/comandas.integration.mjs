/**
 * Smoke test destrutivo EXCLUSIVAMENTE em PostgreSQL efêmero do CI.
 * Não execute no banco de desenvolvimento com dados.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

if (
  process.env.CI_DB_TEST !== 'true' ||
  process.env.NODE_ENV !== 'development' ||
  process.env.DB_NAME !== 'marmitaria_benedito_dev' ||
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

  const semChave = await chamada('POST', '/comandas', { referencia: 'Mesa CI' });
  assert.equal(semChave.status, 400);

  const chaveAbertura = randomUUID();
  const abertura = await chamada('POST', '/comandas', { referencia: 'Mesa CI' }, chaveAbertura);
  assert.equal(abertura.status, 201, JSON.stringify(abertura.body));
  const id = abertura.body.data.id;

  const repetida = await chamada('POST', '/comandas', { referencia: 'Mesa CI' }, chaveAbertura);
  assert.equal(repetida.status, 201);
  assert.equal(repetida.body.data.id, id);

  const conflito = await chamada('POST', '/comandas', { referencia: 'Outra Mesa' }, chaveAbertura);
  assert.equal(conflito.status, 409);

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

  const remove = await chamada('DELETE', '/comandas/' + id + '/itens/' + avulso.body.data.id, undefined, randomUUID());
  assert.equal(remove.status, 200);
  const removido = await db('comanda_itens').where({ id: avulso.body.data.id }).first('removido_em');
  assert.ok(removido.removido_em);

  detalhe = await chamada('GET', '/comandas/' + id);
  assert.equal(Number(detalhe.body.data.total), 25);
  assert.equal(detalhe.body.data.itens.length, 1);

  const metodo = await db('metodos_pagamento').where({ ativo: true }).first('id');
  const chaveFechamento = randomUUID();
  const baixa = await chamada('POST', '/comandas/' + id + '/fechar', {
    metodo_pagamento_id: metodo.id
  }, chaveFechamento);
  assert.equal(baixa.status, 200, JSON.stringify(baixa.body));
  assert.equal(Number(baixa.body.data.total), 25);

  const replayBaixa = await chamada('POST', '/comandas/' + id + '/fechar', {
    metodo_pagamento_id: metodo.id
  }, chaveFechamento);
  assert.equal(replayBaixa.status, 200);
  assert.equal(replayBaixa.body.data.pagamento.id, baixa.body.data.pagamento.id);

  const fecharDeNovo = await chamada('POST', '/comandas/' + id + '/fechar', {
    metodo_pagamento_id: metodo.id
  }, randomUUID());
  assert.equal(fecharDeNovo.status, 409);

  const lancarDepois = await chamada('POST', '/comandas/' + id + '/itens/produto', {
    produto_id: produto.id, quantidade: 1
  }, randomUUID());
  assert.equal(lancarDepois.status, 409);

  const [contagem] = await db('comanda_pagamentos').where({ comanda_id: id }).count('* as total');
  assert.equal(Number(contagem.total), 1);
  console.log('Comandas: teste integrado OK (autenticação, lançamentos, estorno, fechamento e idempotência).');
} finally {
  server.close();
  await db.destroy();
}
