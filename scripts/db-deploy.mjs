import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import knex from 'knex';
import configuration from '../knexfile.js';
import { authorizeInitialSeeds, finishInitialSeeds } from '../src/database/seedGuard.js';
import { nomeAdministrador } from '../src/config/marca.js';
import { checksum, pendingSeeds } from './setup-local-checks.mjs';
import { validateProduction, deployMode, validateBootstrap } from './db-deploy-checks.mjs';

const seedDir = fileURLToPath(new URL('../src/database/seeds/', import.meta.url));
const ledger = 'seeds_executadas';
const protectedTables = [
  'usuarios', 'pedidos', 'alimentos', 'produtos', 'categorias_alimentos',
  'metodos_pagamento', 'tamanhos_marmitas', 'permissoes', 'permissoes_usuarios',
  'status_loja', 'niveis_acesso', 'itens_pedido', 'composicao_item_pedido',
  'categorias_produtos', 'marmitas_especiais', 'dados_empresa', 'logs',
  'mesas', 'comandas', 'comanda_itens', 'comanda_pagamentos',
  'comanda_operacoes', 'comanda_estornos', 'comanda_pagamento_formas'
];

async function loadSeeds() {
  const names = (await readdir(seedDir)).filter(name => /^\d+_.+\.js$/.test(name));
  if (!names.length) throw new Error('Nenhum seed encontrado.');
  return Promise.all(names.map(async name => {
    const path = join(seedDir, name);
    return { name, path, version: Number(name.split('_')[0]),
      checksum: checksum(await readFile(path, 'utf8')) };
  }));
}

async function firstPopulatedTable(db) {
  for (const table of protectedTables) {
    if (await db.schema.hasTable(table) && await db(table).select(db.raw('1')).first()) return table;
  }
  return null;
}

async function history(db) {
  return await db.schema.hasTable(ledger) ? db(ledger).select('nome', 'checksum') : [];
}

async function applySeeds(db, seeds) {
  await db.transaction(async trx => {
    await trx.raw('SELECT pg_advisory_xact_lock(170663310, 1)');
    if (!(await trx.schema.hasTable(ledger))) {
      throw new Error('Controle de seeds ausente. Execute db:migrate antes de db:seed.');
    }
    const applied = await history(trx);
    const pending = pendingSeeds(seeds, applied);
    if (!applied.length) {
      validateBootstrap(process.env, await firstPopulatedTable(trx));
      process.env.SEED_ADMIN_NAME = nomeAdministrador(process.env.SEED_ADMIN_NAME);
      authorizeInitialSeeds(trx);
    }
    for (const item of pending) {
      const module = await import(pathToFileURL(item.path).href);
      if (typeof module.seed !== 'function') throw new Error('Seed inválido: ' + item.name);
      await module.seed(trx);
      await trx(ledger).insert({ nome: item.name, checksum: item.checksum });
    }
    if (!applied.length) await finishInitialSeeds(trx);
    console.log('Seeds pendentes aplicadas: ' + pending.length + '.');
  });
}

async function run() {
  const action = process.argv[2] || 'deploy';
  if (!['deploy', 'migrate', 'migrate-status', 'seed', 'seed-status'].includes(action)) {
    throw new Error('Comando de banco inválido.');
  }
  const expectedName = validateProduction(process.env);
  const mode = deployMode(process.env);
  const db = knex(configuration.production);
  try {
    const result = await db.raw('SELECT current_database() AS name');
    if (result.rows[0]?.name !== expectedName) throw new Error('Banco conectado não corresponde à DATABASE_URL.');

    if (action === 'migrate-status') {
      const [applied, pending] = await db.migrate.list();
      console.log('Migrations aplicadas:', applied.map(x => x.name || x));
      console.log('Migrations pendentes:', pending.map(x => x.file || x.name || x));
      return;
    }
    if (action === 'migrate' || (action === 'deploy' && mode === 'migrations-only')) {
      await db.migrate.latest();
      console.log('Migrations aplicadas. Seeds não executadas neste modo.');
      return;
    }
    const seeds = await loadSeeds();
    if (action === 'seed-status') {
      const applied = await history(db);
      const pending = pendingSeeds(seeds, applied);
      console.log('Seeds aplicadas:', applied.map(x => x.nome));
      console.log('Seeds pendentes:', pending.map(x => x.name));
      return;
    }
    if (action === 'deploy') {
      const applied = await history(db);
      pendingSeeds(seeds, applied);
      if (!applied.length) validateBootstrap(process.env, await firstPopulatedTable(db));
      await db.migrate.latest();
      console.log('Migrations aplicadas.');
    }
    await applySeeds(db, seeds);
  } finally {
    await db.destroy();
  }
}

run().catch(error => {
  console.error('Operação de banco interrompida:', error.code || 'ERRO',
    error.code ? 'Consulte o banco e as configurações de conexão.' : error.message);
  process.exitCode = 1;
});
