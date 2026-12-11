import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEnvironment, validateAdmin, checksum, pendingSeeds } from './setup-local-checks.mjs';
import { authorizeInitialSeeds, assertInitialSeedExecution } from '../src/database/seedGuard.js';

const env = {
  NODE_ENV: 'development',
  DB_HOST: '127.0.0.1',
  DB_PORT: '5432',
  DB_NAME: 'marmitaria_castro_pires_dev',
  DB_USER: 'local_test',
  DB_PASSWORD: 'test-only',
  JWT_SECRET: 'x'.repeat(48),
};

test('permite apenas ambiente local isolado', () => {
  assert.doesNotThrow(() => validateEnvironment(env));
  for (const invalid of [
    { DATABASE_URL: 'postgresql://example.invalid/test' },
    { DB_HOST: 'example.invalid' },
    { DB_NAME: 'marmitaria_original' },
    { NODE_ENV: 'production' },
    { DB_PASSWORD: '' },
    { JWT_SECRET: 'short' },
  ]) {
    assert.throws(() => validateEnvironment({ ...env, ...invalid }));
  }
});

test('administrador exige credenciais explícitas e senha válida para bcrypt', () => {
  assert.doesNotThrow(() => validateAdmin({ SEED_ADMIN_EMAIL: 'test@example.invalid', SEED_ADMIN_PASSWORD: 'x'.repeat(12) }));
  assert.throws(() => validateAdmin({}));
  assert.throws(() => validateAdmin({ SEED_ADMIN_EMAIL: 'test@example.invalid', SEED_ADMIN_PASSWORD: 'x'.repeat(73) }));
});

test('checksum é estável entre LF e CRLF', () => {
  assert.equal(checksum('a\nb\n'), checksum('a\r\nb\r\n'));
  assert.notEqual(checksum('a'), checksum('b'));
});

const seeds = [{ version: 1, name: '01_a.js', checksum: 'a' }, { version: 2, name: '02_b.js', checksum: 'b' }];
test('executa somente versões pendentes e rejeita alterações históricas', () => {
  assert.deepEqual(pendingSeeds(seeds, []), seeds);
  assert.deepEqual(pendingSeeds(seeds, [{ nome: '01_a.js', checksum: 'a' }]), [seeds[1]]);
  assert.deepEqual(pendingSeeds(seeds, [{ nome: '02_b.js', checksum: 'b' }, { nome: '01_a.js', checksum: 'a' }]), []);
  assert.throws(() => pendingSeeds(seeds, [{ nome: '01_a.js', checksum: 'changed' }]));
  assert.throws(() => pendingSeeds(seeds, [{ nome: '02_b.js', checksum: 'b' }]));
  assert.throws(() => pendingSeeds([...seeds, { version: 2, name: '02_c.js', checksum: 'c' }], []));
});

test('seeds legados exigem contexto de bootstrap', () => {
  const trx = {};
  assert.throws(() => assertInitialSeedExecution(trx));
  authorizeInitialSeeds(trx);
  assert.doesNotThrow(() => assertInitialSeedExecution(trx));
  assert.throws(() => assertInitialSeedExecution({}));
});
