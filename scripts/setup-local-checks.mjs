import { createHash } from 'node:crypto';

export const databaseName = 'marmitaria_castro_pires_dev';

export function validateEnvironment(env) {
  if (
    env.NODE_ENV !== 'development' ||
    env.DATABASE_URL ||
    !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST) ||
    env.DB_PORT !== '5432' ||
    env.DB_NAME !== databaseName ||
    !env.DB_USER ||
    !env.DB_PASSWORD
  ) {
    throw new Error('Setup permitido apenas no banco local marmitaria_castro_pires_dev (porta 5432), com NODE_ENV=development, DB_USER/DB_PASSWORD e sem DATABASE_URL.');
  }
  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET, 'utf8') < 32) {
    throw new Error('Defina JWT_SECRET com pelo menos 32 bytes aleatórios.');
  }
}

export function validateAdmin(env) {
  const email = env.SEED_ADMIN_EMAIL?.trim();
  const password = env.SEED_ADMIN_PASSWORD;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Defina SEED_ADMIN_EMAIL com um e-mail válido.');
  }
  if (!password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Defina SEED_ADMIN_PASSWORD com pelo menos 12 caracteres e no máximo 72 bytes.');
  }
}

export function checksum(content) {
  return createHash('sha256').update(content.replace(/\r\n/g, '\n')).digest('hex');
}

export function pendingSeeds(seeds, applied) {
  const ordered = [...seeds].sort((a, b) => a.version - b.version);
  const versions = ordered.map((item) => item.version);
  if (new Set(versions).size !== versions.length) {
    throw new Error('Versões duplicadas de seed.');
  }
  const history = new Map(applied.map((item) => [item.nome, item.checksum]));
  if (history.size !== applied.length || history.size > ordered.length) {
    throw new Error('Histórico de seeds inconsistente.');
  }
  for (let i = 0; i < history.size; i++) {
    const item = ordered[i];
    if (history.get(item.name) !== item.checksum) {
      throw new Error('Histórico alterado ou incompleto na seed: ' + item.name);
    }
  }
  return ordered.slice(history.size);
}
