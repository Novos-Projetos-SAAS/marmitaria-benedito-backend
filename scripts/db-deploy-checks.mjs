import { validateAdmin } from './setup-local-checks.mjs';

export function validateProduction(env) {
  if (env.NODE_ENV !== 'production' || !env.DATABASE_URL) {
    throw new Error('Defina NODE_ENV=production e DATABASE_URL do banco exclusivo da Marmitaria Benedito.');
  }
  let url;
  try { url = new URL(env.DATABASE_URL); }
  catch { throw new Error('DATABASE_URL inválida.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname || !url.username || !url.pathname || url.pathname === '/') {
    throw new Error('DATABASE_URL deve identificar um banco PostgreSQL.');
  }
  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET, 'utf8') < 32) {
    throw new Error('Defina JWT_SECRET com pelo menos 32 bytes aleatórios.');
  }
  let name;
  try { name = decodeURIComponent(url.pathname.slice(1)); }
  catch { throw new Error('Nome do banco inválido na DATABASE_URL.'); }
  if (!name || name.includes('/')) throw new Error('Nome do banco inválido na DATABASE_URL.');
  return name;
}

export function deployMode(env) {
  const mode = env.DB_DEPLOY_MODE || 'full';
  if (!['full', 'migrations-only'].includes(mode)) {
    throw new Error('DB_DEPLOY_MODE deve ser full ou migrations-only.');
  }
  return mode;
}

export function validateBootstrap(env, existingTable) {
  if (existingTable) {
    throw new Error('Banco sem histórico de seeds contém dados em ' + existingTable +
      '. Bootstrap bloqueado para preservar dados. Para banco legado já provisionado, revise e use DB_DEPLOY_MODE=migrations-only.');
  }
  validateAdmin(env);
}
