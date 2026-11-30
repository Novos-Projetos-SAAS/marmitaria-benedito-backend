import test from 'node:test';
import assert from 'node:assert/strict';
import {
  idPositivo, quantidadeValida, textoCurto, dinheiroEmCentavos,
  centavosParaDecimal, chaveRequisicao, assinaturaRequisicao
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
