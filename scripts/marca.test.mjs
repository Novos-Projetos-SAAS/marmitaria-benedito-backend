import assert from 'node:assert/strict';
import test from 'node:test';
import { empresaPublica, nomeAdministrador } from '../src/config/marca.js';
import { authorizeInitialSeeds, finishInitialSeeds } from '../src/database/seedGuard.js';

test('a configuração pública omite dados de outro estabelecimento', () => {
  const loja = { nome_fantasia: 'Marmitaria e Lanchonete CASTRO PIRES' };
  assert.equal(empresaPublica(loja), loja);
  assert.equal(empresaPublica(null), null);
  assert.equal(empresaPublica({ nome_fantasia: 'Outra empresa' }), null);
  assert.equal(empresaPublica({ nome_fantasia: 'Castro Piresco' }), null);
});

test('o administrador inicial usa a marca quando o nome não está configurado', () => {
  assert.equal(nomeAdministrador(), 'Administrador Castro Pires');
  assert.equal(nomeAdministrador('   '), 'Administrador Castro Pires');
  assert.equal(nomeAdministrador(' Gerente '), 'Gerente');
});

test('somente o bootstrap autorizado fecha a loja e desativa preços de exemplo', async () => {
  const updates = [];
  const trx = (table) => ({ update: async (data) => updates.push([table, data]) });
  await assert.rejects(finishInitialSeeds(trx), /protegido/);
  assert.deepEqual(updates, []);
  authorizeInitialSeeds(trx);
  await finishInitialSeeds(trx);
  assert.deepEqual(updates, [
    ['status_loja', { esta_aberta: false }],
    ['tamanhos_marmitas', { ativo: false }]
  ]);
  await assert.rejects(finishInitialSeeds(trx), /protegido/);
});
