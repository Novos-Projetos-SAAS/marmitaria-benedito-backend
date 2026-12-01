import test from 'node:test';
import assert from 'node:assert/strict';
import { validarFiltrosRelatorios } from '../src/utils/validarFiltrosRelatorios.js';

const funcao = 'fn_rel_vendas_consolidadas';
const dados = { data_inicio: '2026-11-01', data_fim: '2026-11-30' };

test('período válido e filtros opcionais normalizados', () => {
  assert.deepEqual(validarFiltrosRelatorios(funcao, dados), {
    ...dados, origem: 'todos', atendimento: 'todos'
  });
  assert.equal(
    validarFiltrosRelatorios(funcao, { ...dados, origem: 'Comandas' }).origem,
    'Comandas'
  );
});
test('validação rejeita períodos inválidos', () => {
  for (const filtros of [
    {}, null, [], { ...dados, data_inicio: '2026-02-30' },
    { ...dados, data_inicio: '2026-12-01' },
    { data_inicio: '2025-01-01', data_fim: '2026-11-30' },
    { ...dados, data_inicio: '2026-1-1' }
  ]) {
    assert.throws(() => validarFiltrosRelatorios(funcao, filtros),
      (e) => e.statusCode === 400);
  }
});
test('filtros só aceitam valores do catálogo', () => {
  assert.throws(() => validarFiltrosRelatorios(funcao, {
    ...dados, origem: 'QUALQUER'
  }), (e) => e.statusCode === 400);
  const historico = validarFiltrosRelatorios('fn_rel_historico_comandas', {
    ...dados, situacao: 'aberta', atendimento: 'Mesa'
  });
  assert.equal(historico.situacao, 'aberta');
  assert.equal(historico.atendimento, 'Mesa');
  const recebimentos = validarFiltrosRelatorios('fn_rel_recebimentos_forma_pagamento', {
    ...dados, origem: 'Marmitaria'
  });
  assert.equal(recebimentos.origem, 'Marmitaria');
  assert.equal(Object.hasOwn(recebimentos, 'situacao'), false);
});
test('validação não altera o contrato de relatórios antigos', () => {
  assert.deepEqual(validarFiltrosRelatorios('fn_rel_vendas_tamanho', {
    data_inicio: ''
  }), { data_inicio: '' });
});
