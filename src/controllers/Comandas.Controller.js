import connection from '../database/connection.js';
import {
  ErroComanda, idPositivo, quantidadeValida, textoCurto,
  dinheiroEmCentavos, centavosParaDecimal,
  chaveRequisicao, assinaturaRequisicao
} from '../utils/comandasUtils.js';

const totalSQL = connection.raw(
  'COALESCE((SELECT SUM(ci.subtotal) FROM comanda_itens ci ' +
  'WHERE ci.comanda_id = c.id AND ci.removido_em IS NULL), 0) AS total'
);

async function localizarComanda(db, id, bloquear = false) {
  const consulta = db('comandas').where({ id });
  if (bloquear) consulta.forUpdate();
  const comanda = await consulta.first();
  if (!comanda) throw new ErroComanda('Comanda não encontrada.', 404);
  return comanda;
}

async function totalAtivo(db, comandaId) {
  const resultado = await db('comanda_itens')
    .where({ comanda_id: comandaId })
    .whereNull('removido_em')
    .sum({ total: 'subtotal' })
    .count({ itens: 'id' })
    .first();

  const centavos = dinheiroEmCentavos(resultado?.total || '0');
  return {
    centavos,
    total: centavosParaDecimal(centavos),
    itens: Number(resultado?.itens || 0)
  };
}

async function executarComIdempotencia(req, res, next, executar, sucesso = 200) {
  try {
    const chave = chaveRequisicao(req.get('Idempotency-Key'));
    const assinatura = assinaturaRequisicao(
      req.method, req.originalUrl, req.body ?? null, req.usuario.id
    );

    const resultado = await connection.transaction(async (trx) => {
      // UNIQUE(chave) serializa requisições concorrentes com a mesma chave.
      const inseridos = await trx('comanda_operacoes')
        .insert({ chave, assinatura, usuario_id: req.usuario.id })
        .onConflict('chave')
        .ignore()
        .returning('id');

      if (!inseridos.length) {
        const anterior = await trx('comanda_operacoes').where({ chave }).first();
        if (anterior?.assinatura !== assinatura || anterior?.usuario_id !== req.usuario.id) {
          throw new ErroComanda('Chave de idempotência reutilizada em outra operação.', 409);
        }
        if (!anterior.resposta) throw new ErroComanda('Operação ainda em processamento.', 409);
        return anterior.resposta;
      }

      const data = await executar(trx);
      const resposta = { status: 'success', data };
      await trx('comanda_operacoes')
        .where({ id: inseridos[0].id })
        .update({ resposta: JSON.stringify(resposta) });
      return resposta;
    });

    return res.status(sucesso).json(resultado);
  } catch (error) {
    return next(error);
  }
}

export async function listarComandas(req, res, next) {
  try {
    const status = req.query.status;
    if (status && !['aberta', 'fechada'].includes(status)) {
      throw new ErroComanda('Status inválido.');
    }

    const consulta = connection('comandas as c')
      .leftJoin('comanda_pagamentos as pg', 'pg.comanda_id', 'c.id')
      .select(
        'c.id', 'c.nome_cliente', 'c.referencia', 'c.status',
        'c.criado_em', 'c.fechado_em', 'pg.valor as valor_pago'
      )
      .select(totalSQL)
      .orderBy('c.id', 'desc')
      .limit(100);

    if (status) consulta.where('c.status', status);

    const comandas = await consulta;
    return res.json({ status: 'success', data: comandas });
  } catch (error) {
    return next(error);
  }
}

export async function detalharComanda(req, res, next) {
  try {
    const id = idPositivo(req.params.id);
    const comanda = await localizarComanda(connection, id);
    const [itens, pagamento, total] = await Promise.all([
      connection('comanda_itens')
        .where({ comanda_id: id })
        .whereNull('removido_em')
        .orderBy('id', 'asc'),
      connection('comanda_pagamentos as pg')
        .leftJoin('metodos_pagamento as mp', 'mp.id', 'pg.metodo_pagamento_id')
        .where('pg.comanda_id', id)
        .select('pg.valor', 'pg.metodo_pagamento_id', 'mp.nome as metodo_nome', 'pg.pago_em')
        .first(),
      totalAtivo(connection, id)
    ]);

    return res.json({
      status: 'success',
      data: { ...comanda, total: total.total, itens, pagamento: pagamento || null }
    });
  } catch (error) {
    return next(error);
  }
}

export function abrirComanda(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const nome_cliente = textoCurto(req.body?.nome_cliente, 'Nome do cliente', 100);
    const referencia = textoCurto(req.body?.referencia, 'Referência', 80);
    const [comanda] = await trx('comandas')
      .insert({ nome_cliente, referencia, aberta_por: req.usuario.id })
      .returning(['id', 'nome_cliente', 'referencia', 'status', 'criado_em']);
    return comanda;
  }, 201);
}

export function lancarProduto(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const produtoId = idPositivo(req.body?.produto_id, 'Produto');
    const quantidade = quantidadeValida(req.body?.quantidade);
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda já fechada.', 409);

    const produto = await trx('produtos')
      .where({ id: produtoId, ativo: true, disponivel_hoje: true })
      .whereNull('deletado_em')
      .first('id', 'nome', 'preco');

    if (!produto) throw new ErroComanda('Produto indisponível.', 409);
    const preco = dinheiroEmCentavos(produto.preco);
    const subtotal = preco * quantidade;
    if (subtotal > 9999999999) throw new ErroComanda('Subtotal acima do permitido.');

    const [item] = await trx('comanda_itens')
      .insert({
        comanda_id: id,
        produto_id: produto.id,
        descricao: produto.nome,
        quantidade,
        preco_unitario: centavosParaDecimal(preco),
        subtotal: centavosParaDecimal(subtotal),
        criado_por: req.usuario.id
      })
      .returning('*');
    return item;
  }, 201);
}

export function lancarAvulso(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const descricao = textoCurto(req.body?.descricao, 'Descrição', 120);
    if (!descricao) throw new ErroComanda('Descrição obrigatória.');
    const quantidade = quantidadeValida(req.body?.quantidade);
    const preco = dinheiroEmCentavos(req.body?.preco_unitario);
    if (preco <= 0) throw new ErroComanda('O preço avulso deve ser maior que zero.');

    const subtotal = preco * quantidade;
    if (subtotal > 9999999999) throw new ErroComanda('Subtotal acima do permitido.');

    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda já fechada.', 409);

    const [item] = await trx('comanda_itens')
      .insert({
        comanda_id: id, descricao, quantidade,
        preco_unitario: centavosParaDecimal(preco),
        subtotal: centavosParaDecimal(subtotal),
        criado_por: req.usuario.id
      })
      .returning('*');
    return item;
  }, 201);
}

export function removerItem(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const itemId = idPositivo(req.params.itemId, 'Item');
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda já fechada.', 409);

    const [item] = await trx('comanda_itens')
      .where({ id: itemId, comanda_id: id })
      .whereNull('removido_em')
      .update({ removido_em: trx.fn.now(), removido_por: req.usuario.id })
      .returning('id');
    if (!item) throw new ErroComanda('Item não encontrado ou já removido.', 404);
    return { id: itemId, removido: true };
  });
}

export function fecharComanda(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const metodoId = idPositivo(req.body?.metodo_pagamento_id, 'Forma de pagamento');
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda já fechada.', 409);

    const metodo = await trx('metodos_pagamento')
      .where({ id: metodoId, ativo: true })
      .whereNull('deletado_em')
      .first('id');
    if (!metodo) throw new ErroComanda('Forma de pagamento indisponível.', 409);

    const total = await totalAtivo(trx, id);
    if (!total.itens || total.centavos <= 0) {
      throw new ErroComanda('Inclua itens com valor positivo antes de fechar.');
    }

    const [pagamento] = await trx('comanda_pagamentos')
      .insert({
        comanda_id: id,
        metodo_pagamento_id: metodoId,
        valor: total.total,
        recebido_por: req.usuario.id
      })
      .returning(['id', 'valor', 'pago_em', 'metodo_pagamento_id']);

    await trx('comandas')
      .where({ id })
      .update({
        status: 'fechada',
        fechada_por: req.usuario.id,
        fechado_em: trx.fn.now()
      });

    return { id, status: 'fechada', total: total.total, pagamento };
  });
}
