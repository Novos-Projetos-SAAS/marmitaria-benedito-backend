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

export async function localizarComanda(db, id, bloquear = false) {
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

export async function executarComIdempotencia(req, res, next, executar, sucesso = 200) {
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
    if (error.code === '23505' && error.constraint === 'comandas_mesa_aberta_unica') {
      return next(new ErroComanda('Esta mesa já possui uma comanda aberta.', 409));
    }
    if (error.code === '23505' && error.constraint === 'comandas_numero_papel_aberta_unico') {
      return next(new ErroComanda('Esta numeração já está em uso em outra comanda aberta.', 409));
    }
    if (error.code === '23505' && error.constraint === 'mesas_nome_unico') {
      return next(new ErroComanda('Já existe uma mesa com esta identificação.', 409));
    }
    return next(error);
  }
}

export async function listarComandas(req, res, next) {
  try {
    const status = req.query.status;
    if (status && !['aberta', 'fechada', 'cancelada'].includes(status)) {
      throw new ErroComanda('Status inválido.');
    }

    const numeroPagina = req.query.page ?? '1';
    const tamanhoPagina = req.query.per_page ?? '20';
    const paginaSolicitada = String(numeroPagina);
    const itensSolicitados = String(tamanhoPagina);
    if (!/^[1-9]\d*$/.test(paginaSolicitada) ||
        !Number.isSafeInteger(Number(paginaSolicitada))) {
      throw new ErroComanda('Página inválida.');
    }
    if (!['20', '50', '100'].includes(itensSolicitados)) {
      throw new ErroComanda('Quantidade por página inválida. Use 20, 50 ou 100.');
    }

    const porPagina = Number(itensSolicitados);
    const totalConsulta = connection('comandas as c');
    if (status) totalConsulta.where('c.status', status);
    const { total: contagem } = await totalConsulta.count('c.id as total').first();
    const total = Number(contagem);
    const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
    // Se a última comanda da página foi fechada/cancelada, voltar à última
    // página ainda disponível sem deixar a tela permanentemente vazia.
    const pagina = Math.min(Number(paginaSolicitada), totalPaginas);

    const consulta = connection('comandas as c')
      .leftJoin('mesas as m', 'm.id', 'c.mesa_id')
      .leftJoin('comanda_pagamentos as pg', 'pg.comanda_id', 'c.id')
      .select(
        'c.id', 'c.nome_cliente', 'c.referencia', 'c.numero_papel', 'c.status',
        'c.mesa_id', 'm.nome as mesa_nome',
        'c.criado_em', 'c.fechado_em', 'pg.valor as valor_pago'
      )
      .select(totalSQL)
      .orderBy('c.id', 'desc')
      .limit(porPagina)
      .offset((pagina - 1) * porPagina);

    if (status) consulta.where('c.status', status);

    const comandas = await consulta;
    return res.json({
      status: 'success',
      data: comandas,
      pagination: {
        page: pagina,
        per_page: porPagina,
        total,
        total_pages: totalPaginas
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function detalharComanda(req, res, next) {
  try {
    const id = idPositivo(req.params.id);
    const comanda = await localizarComanda(connection, id);
    const [itens, pagamento, total, mesa, estorno] = await Promise.all([
      connection('comanda_itens')
        .where({ comanda_id: id })
        .whereNull('removido_em')
        .orderBy('id', 'asc'),
      connection('comanda_pagamentos as pg')
        .leftJoin('metodos_pagamento as mp', 'mp.id', 'pg.metodo_pagamento_id')
        .where('pg.comanda_id', id)
        .select('pg.valor', 'pg.metodo_pagamento_id', 'mp.nome as metodo_nome', 'pg.pago_em')
        .first(),
      totalAtivo(connection, id),
      comanda.mesa_id
        ? connection('mesas').where('id', comanda.mesa_id).first('nome')
        : Promise.resolve(null),
      connection('comanda_estornos')
        .where({ comanda_id: id }).first('valor', 'registrado_em')
    ]);

    const formas = pagamento
      ? await connection('comanda_pagamento_formas as f')
        .join('comanda_pagamentos as pg', 'pg.id', 'f.pagamento_id')
        .leftJoin('metodos_pagamento as mp', 'mp.id', 'f.metodo_pagamento_id')
        .where('pg.comanda_id', id)
        .orderBy('f.id')
        .select('f.metodo_pagamento_id', 'mp.nome as metodo_nome', 'f.valor')
      : [];

    return res.json({
      status: 'success',
      data: {
        ...comanda, mesa_nome: mesa?.nome || null, total: total.total,
        itens, pagamento: pagamento ? { ...pagamento, formas } : null,
        estorno: estorno || null
      }
    });
  } catch (error) {
    return next(error);
  }
}

export function abrirComanda(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const nome_cliente = textoCurto(req.body?.nome_cliente, 'Nome do cliente', 100);
    const numero_papel = textoCurto(req.body?.numero_papel, 'Número da comanda de papel', 30);
    const referenciaInformada = textoCurto(req.body?.referencia, 'Referência', 80);
    const mesaIdBruto = req.body?.mesa_id;
    const mesa_id = mesaIdBruto === undefined || mesaIdBruto === null || mesaIdBruto === ''
      ? null
      : idPositivo(mesaIdBruto, 'Mesa');

    let referencia = referenciaInformada || 'Balcão';
    if (mesa_id !== null) {
      const mesa = await trx('mesas')
        .where({ id: mesa_id, ativa: true })
        .forUpdate()
        .first('id', 'nome');
      if (!mesa) throw new ErroComanda('Mesa não encontrada ou inativa.', 404);

      const ocupada = await trx('comandas')
        .where({ mesa_id, status: 'aberta' })
        .first('id');
      if (ocupada) throw new ErroComanda('Esta mesa já possui uma comanda aberta.', 409);
      referencia = referenciaInformada || mesa.nome;
    }

    const [comanda] = await trx('comandas')
      .insert({ nome_cliente, referencia, numero_papel, mesa_id, aberta_por: req.usuario.id })
      .returning(['id', 'nome_cliente', 'referencia', 'numero_papel', 'mesa_id', 'status', 'criado_em']);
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
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda já fechada.', 409);

    // Mantém o formato legado, usado por clientes que só recebem em uma forma.
    // O novo contrato permite de 1 a 10 formas, sem métodos repetidos.
    const misturado = req.body?.pagamentos !== undefined &&
      req.body?.metodo_pagamento_id !== undefined;
    if (misturado) throw new ErroComanda('Informe apenas um formato de pagamento.');

    const total = await totalAtivo(trx, id);
    if (!total.itens || total.centavos <= 0) {
      throw new ErroComanda('Inclua itens com valor positivo antes de fechar.');
    }

    const bruto = req.body?.pagamentos === undefined
      ? [{ metodo_pagamento_id: req.body?.metodo_pagamento_id, valor: total.total }]
      : req.body.pagamentos;
    if (!Array.isArray(bruto) || bruto.length < 1 || bruto.length > 10) {
      throw new ErroComanda('Informe entre 1 e 10 formas de pagamento.');
    }

    const parcelas = bruto.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ErroComanda('Parcela de pagamento inválida.');
      }
      const metodo_pagamento_id = idPositivo(item.metodo_pagamento_id, 'Forma de pagamento');
      const centavos = dinheiroEmCentavos(item.valor);
      if (centavos <= 0) throw new ErroComanda('Cada parcela deve ter valor positivo.');
      return { metodo_pagamento_id, centavos };
    });
    const ids = parcelas.map(p => p.metodo_pagamento_id);
    if (new Set(ids).size !== ids.length) {
      throw new ErroComanda('Não repita a mesma forma de pagamento. Some os valores em uma parcela.');
    }
    const idsAtivos = await trx('metodos_pagamento')
      .whereIn('id', ids).where({ ativo: true }).whereNull('deletado_em').select('id');
    if (idsAtivos.length !== ids.length) throw new ErroComanda('Forma de pagamento indisponível.', 409);

    const somaCentavos = parcelas.reduce((soma, item) => soma + item.centavos, 0);
    if (somaCentavos !== total.centavos) {
      throw new ErroComanda('A soma das formas de pagamento deve ser igual a ' +
        centavosParaDecimal(total.centavos) + '.');
    }

    // Um pagamento por comanda preserva os relatórios de faturamento legados.
    // As formas individuais ficam na tabela filha, dentro da mesma transação.
    const [pagamento] = await trx('comanda_pagamentos')
      .insert({
        comanda_id: id,
        metodo_pagamento_id: parcelas[0].metodo_pagamento_id,
        valor: total.total,
        recebido_por: req.usuario.id
      })
      .returning(['id', 'valor', 'pago_em', 'metodo_pagamento_id']);

    const formas = await trx('comanda_pagamento_formas').insert(
      parcelas.map(p => ({
        pagamento_id: pagamento.id,
        metodo_pagamento_id: p.metodo_pagamento_id,
        valor: centavosParaDecimal(p.centavos)
      }))
    ).returning(['metodo_pagamento_id', 'valor']);

    await trx('comandas')
      .where({ id })
      .update({
        status: 'fechada',
        fechada_por: req.usuario.id,
        fechado_em: trx.fn.now()
      });

    return { id, status: 'fechada', total: total.total,
      pagamento: { ...pagamento, formas } };
  });
}

/**
 * Listagem para a metade "Mesas" do painel. A ocupação é derivada
 * das comandas abertas (não persista estado duplicado em mesas).
 */
export async function listarMesas(req, res, next) {
  try {
    const mesas = await connection('mesas as m')
      .leftJoin('comandas as c', function () {
        this.on('c.mesa_id', '=', 'm.id')
          .andOn('c.status', '=', connection.raw('?', ['aberta']));
      })
      .where('m.ativa', true)
      .select(
        'm.id', 'm.nome', 'm.descricao', 'm.capacidade',
        'c.id as comanda_aberta_id'
      )
      // Reutiliza o mesmo cálculo da listagem de comandas:
      // inclui apenas itens ativos, sem chamada adicional por mesa.
      .select(totalSQL)
      .orderByRaw("LOWER(m.nome) ASC")
      .orderBy('m.id', 'asc');

    return res.status(200).json({ status: 'success', data: mesas });
  } catch (error) {
    return next(error);
  }
}

/** Cadastro restrito e idempotente, reaproveitando o fluxo transacional. */
export function criarMesa(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const nome = textoCurto(req.body?.nome, 'Identificação da mesa', 60);
    if (!nome) throw new ErroComanda('A identificação da mesa é obrigatória.');
    const descricao = textoCurto(req.body?.descricao, 'Descrição', 160);
    const capacidadeBruta = req.body?.capacidade;
    const capacidade = capacidadeBruta === undefined || capacidadeBruta === null || capacidadeBruta === ''
      ? null
      : idPositivo(capacidadeBruta, 'Capacidade');
    if (capacidade !== null && capacidade > 100) {
      throw new ErroComanda('A capacidade deve ser entre 1 e 100 pessoas.');
    }

    const [mesa] = await trx('mesas')
      .insert({ nome, descricao, capacidade, criada_por: req.usuario.id })
      .returning(['id', 'nome', 'descricao', 'capacidade', 'ativa']);
    return mesa;
  }, 201);
}
