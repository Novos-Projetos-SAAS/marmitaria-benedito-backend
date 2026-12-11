import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import knex from 'knex';
import configuration from '../knexfile.js';
import { authorizeInitialSeeds, finishInitialSeeds } from '../src/database/seedGuard.js';
import { nomeAdministrador } from '../src/config/marca.js';
import { databaseName, validateEnvironment, validateAdmin, checksum, pendingSeeds } from './setup-local-checks.mjs';

const seedDir = fileURLToPath(new URL('../src/database/seeds/', import.meta.url));
const ledger = 'seeds_executadas';

async function loadSeeds() {
  const names = (await readdir(seedDir)).filter((name) => /^\d+_.+\.js$/.test(name));
  if (!names.length) throw new Error('Nenhum seed encontrado.');
  return Promise.all(names.map(async (name) => {
    const path = join(seedDir, name);
    return { name, path, version: Number(name.split('_')[0]), checksum: checksum(await readFile(path, 'utf8')) };
  }));
}

async function assertEmptyLegacyTables(trx) {
  const tables = ['usuarios', 'pedidos', 'alimentos', 'produtos', 'categorias_alimentos',
    'metodos_pagamento', 'tamanhos_marmitas', 'permissoes', 'permissoes_usuarios',
    'status_loja', 'niveis_acesso', 'itens_pedido', 'composicao_item_pedido',
    'categorias_produtos', 'marmitas_especiais', 'dados_empresa', 'logs'];
  for (const table of tables) {
    if (await trx.schema.hasTable(table) && await trx(table).select(trx.raw('1')).first()) {
      throw new Error('Banco sem histórico de seeds contém dados em ' + table + '. Use banco novo; não será feita inicialização destrutiva.');
    }
  }
}

async function run() {
  validateEnvironment(process.env);
  const seeds = await loadSeeds();
  const db = knex(configuration.development);
  try {
    const result = await db.raw('SELECT current_database() AS name');
    if (result.rows[0]?.name !== databaseName) throw new Error('Banco conectado não corresponde à Castro Pires.');
    if (!(await db.schema.hasTable(ledger))) {
      validateAdmin(process.env);
      await db.transaction(assertEmptyLegacyTables);
    }
    await db.migrate.latest();
    console.log('Migrations aplicadas.');
    await db.transaction(async (trx) => {
      await trx.raw('SELECT pg_advisory_xact_lock(170663310, 1)');
      const applied = await trx(ledger).select('nome', 'checksum');
      const pending = pendingSeeds(seeds, applied);
      if (!applied.length) {
        validateAdmin(process.env);
        await assertEmptyLegacyTables(trx);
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
  } finally {
    await db.destroy();
  }
}

run().catch((error) => {
  console.error('Setup local interrompido:', error.code || 'ERRO', error.code ? 'Consulte o banco e as configurações locais.' : error.message);
  process.exitCode = 1;
});
