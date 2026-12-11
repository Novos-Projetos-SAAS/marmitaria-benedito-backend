import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProduction, deployMode, validateBootstrap } from './db-deploy-checks.mjs';

const env = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:password@example.invalid/marmitaria_castro_pires?sslmode=require',
  JWT_SECRET: 'x'.repeat(48),
  SEED_ADMIN_EMAIL: 'admin@example.invalid',
  SEED_ADMIN_PASSWORD: 'test-only-password'
};

test('produção exige URL PostgreSQL e JWT forte', () => {
  assert.equal(validateProduction(env), 'marmitaria_castro_pires');
  for (const invalid of [
    { NODE_ENV: 'development' }, { DATABASE_URL: '' },
    { DATABASE_URL: 'https://example.invalid/db' },
    { DATABASE_URL: 'postgresql://user@example.invalid/' },
    { JWT_SECRET: 'short' }
  ]) assert.throws(() => validateProduction({ ...env, ...invalid }));
});

test('modo completo é padrão; somente migrations exige opção explícita', () => {
  assert.equal(deployMode({}), 'full');
  assert.equal(deployMode({ DB_DEPLOY_MODE: 'migrations-only' }), 'migrations-only');
  assert.throws(() => deployMode({ DB_DEPLOY_MODE: 'typo' }));
});

test('bootstrap bloqueia dados legados e credenciais ausentes', () => {
  assert.doesNotThrow(() => validateBootstrap(env, null));
  assert.throws(() => validateBootstrap(env, 'usuarios'), /preservar dados/);
  assert.throws(() => validateBootstrap(env, 'comandas'), /preservar dados/);
  assert.throws(() => validateBootstrap({}, null), /SEED_ADMIN_EMAIL/);
});
