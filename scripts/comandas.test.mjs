import test from 'node:test';
import assert from 'node:assert/strict';
import {
  idPositivo, quantidadeValida, textoCurto, dinheiroEmCentavos,
  centavosParaDecimal, chaveRequisicao, assinaturaRequisicao,
  pesoEmGramas, totalPesoCentavos
} from '../src/utils/comandasUtils.js';

test('IDs e quantidades não aceitam valores fracionários/negativos', () => {
  assert.equal(idPositivo('12'), 12);
  for (const value of [0, -1, 2.3, '1a', '01', null]) {
    assert.throws(() => idPositivo(value));
  }
  assert.equal(quantidadeValida(1000), 1000);
  assert.throws(() => quantidadeValida(1001));
});
test('valores são convertidos para centavos sem arredondamento implícito', () => {
  assert.equal(dinheiroEmCentavos('10,05'), 1005);
  assert.equal(dinheiroEmCentavos('0.50'), 50);
  assert.equal(centavosParaDecimal(1005), '10.05');
  for (const value of [-1, '1.999', 'abc', '', null]) {
    assert.throws(() => dinheiroEmCentavos(value));
  }
});
test('textos e chaves de idempotência são validados', () => {
  assert.equal(textoCurto('  Mesa  1 ', 'Referência', 80), 'Mesa 1');
  assert.throws(() => textoCurto('a'.repeat(81), 'Referência', 80));
  assert.equal(chaveRequisicao('a'.repeat(16)), 'a'.repeat(16));
  assert.throws(() => chaveRequisicao('curta'));
  assert.notEqual(
    assinaturaRequisicao('POST', '/comandas', {}, 1),
    assinaturaRequisicao('POST', '/comandas', {}, 2)
  );
});

test('peso em kg preserva três decimais e valor arredondado em centavos', () => {
  assert.equal(pesoEmGramas('1,589'), 1589);
  assert.equal(pesoEmGramas('0.001'), 1);
  assert.equal(totalPesoCentavos(1589, 7990), 12696); // 1,589 × R$79,90
  assert.equal(totalPesoCentavos(1, 500), 1); // R$0,005 → R$0,01
  for (const peso of ['0', '-1', '1.1234', '101', 'abc', '', null]) {
    assert.throws(() => pesoEmGramas(peso));
  }
});
