export const nomeLoja = 'Castro Pires';

export function nomeAdministrador(nome) {
  return nome?.trim() || 'Administrador ' + nomeLoja;
}

export function empresaPublica(empresa) {
  return /\bcastro\s+pires\b/i.test(empresa?.nome_fantasia || '') ? empresa : null;
}
