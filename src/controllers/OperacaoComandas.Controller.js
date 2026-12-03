import connection from '../database/connection.js';
import { ErroComanda, idPositivo, textoCurto, dinheiroEmCentavos,
  centavosParaDecimal, pesoEmGramas, totalPesoCentavos } from '../utils/comandasUtils.js';
import { executarComIdempotencia, localizarComanda } from './Comandas.Controller.js';

export async function consultarPrecoKg(req, res, next) {
  try {
    const config = await connection('configuracoes_comandas').where({ id: 1 }).first('preco_kg');
    return res.json({ status: 'success', data: { preco_kg: config?.preco_kg ?? null } });
  } catch (error) { return next(error); }
}

export function configurarPrecoKg(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const cents = dinheiroEmCentavos(req.body?.preco_kg);
    if (!cents || cents > 9999999) throw new ErroComanda('Preço por kg deve estar entre R$ 0,01 e R$ 99.999,99.');
    const preco_kg = centavosParaDecimal(cents);
    await trx('configuracoes_comandas').where({ id: 1 }).update({
      preco_kg, atualizada_por: req.usuario.id, atualizada_em: trx.fn.now()
    });
    return { preco_kg };
  });
}

export function lancarPeso(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const gramas = pesoEmGramas(req.body?.peso_kg);
    const descricao = textoCurto(req.body?.descricao, 'Descrição', 120) || 'Buffet por peso';
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status !== 'aberta') throw new ErroComanda('Comanda não está aberta.', 409);
    const config = await trx('configuracoes_comandas').where({ id: 1 }).first('preco_kg');
    if (config?.preco_kg == null) throw new ErroComanda('Configure o preço por kg antes de lançar consumo.', 409);
    const centavosKg = dinheiroEmCentavos(config.preco_kg);
    const subtotal = centavosParaDecimal(totalPesoCentavos(gramas, centavosKg));
    const [item] = await trx('comanda_itens').insert({
      comanda_id: id, descricao,
      quantidade: 1,
      peso_kg: (gramas / 1000).toFixed(3),
      preco_kg: centavosParaDecimal(centavosKg),
      preco_unitario: subtotal,
      subtotal,
      criado_por: req.usuario.id
    }).returning('*');
    return item;
  }, 201);
}

export function editarMesa(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const nome = textoCurto(req.body?.nome, 'Nome da mesa', 60);
    if (!nome) throw new ErroComanda('Nome da mesa obrigatório.');
    const descricao = textoCurto(req.body?.descricao, 'Descrição', 160);
    const valor = req.body?.capacidade;
    const capacidade = valor == null || valor === '' ? null : idPositivo(valor, 'Capacidade');
    if (capacidade != null && capacidade > 100) throw new ErroComanda('Máximo de 100 lugares.');
    const mesa = await trx('mesas').where({ id, ativa: true }).forUpdate().first('id');
    if (!mesa) throw new ErroComanda('Mesa inexistente ou desativada.', 404);
    const [atualizada] = await trx('mesas').where({ id })
      .update({ nome, descricao, capacidade })
      .returning(['id', 'nome', 'descricao', 'capacidade', 'ativa']);
    return atualizada;
  });
}

export function desativarMesa(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const mesa = await trx('mesas').where({ id, ativa: true }).forUpdate().first();
    if (!mesa) throw new ErroComanda('Mesa inexistente ou desativada.', 404);
    const comanda = await trx('comandas').where({ mesa_id: id, status: 'aberta' }).first('id');
    if (comanda) throw new ErroComanda('Feche ou cancele a comanda antes de desativar a mesa.', 409);
    await trx('mesas').where({ id }).update({ ativa: false });
    return { id, ativa: false };
  });
}

export function cancelarComanda(req, res, next) {
  return executarComIdempotencia(req, res, next, async (trx) => {
    const id = idPositivo(req.params.id);
    const motivo = textoCurto(req.body?.motivo, 'Motivo do cancelamento', 240);
    if (!motivo || motivo.length < 5) throw new ErroComanda('Informe o motivo do cancelamento (mínimo 5 caracteres).');
    const comanda = await localizarComanda(trx, id, true);
    if (comanda.status === 'cancelada') throw new ErroComanda('Comanda já cancelada.', 409);
    if (!['aberta', 'fechada'].includes(comanda.status)) throw new ErroComanda('Situação inválida.', 409);

    let estorno = null;
    if (comanda.status === 'fechada') {
      // Não integra Pix ou cartão: o operador confirma um reembolso REAL
      // executado por outro meio, não uma promessa de estorno automático.
      if (req.body?.devolucao_realizada !== true) {
        throw new ErroComanda('Confirme que a devolução integral foi realizada antes de cancelar.', 409);
      }
      const pagamento = await trx('comanda_pagamentos').where({ comanda_id: id }).first('valor');
      if (!pagamento) throw new ErroComanda('Pagamento da comanda não localizado.', 409);
      const [registrado] = await trx('comanda_estornos').insert({
        comanda_id: id, valor: pagamento.valor, registrado_por: req.usuario.id
      }).returning(['valor', 'registrado_em']);
      estorno = registrado;
    } else if (req.body?.devolucao_realizada === true) {
      throw new ErroComanda('Comanda sem pagamento não necessita registrar devolução.', 400);
    }
    await trx('comandas').where({ id }).update({
      status: 'cancelada', motivo_cancelamento: motivo,
      cancelada_em: trx.fn.now(), cancelada_por: req.usuario.id
    });
    return { id, status: 'cancelada', estorno, motivo_cancelamento: motivo };
  });
}
