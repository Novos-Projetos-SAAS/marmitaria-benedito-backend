import { createHash } from 'node:crypto';

export class ErroComanda extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ErroComanda';
    this.statusCode = statusCode;
  }
}

export function idPositivo(value, campo = 'ID') {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
    throw new ErroComanda(campo + ' inválido.');
  }
  return Number(value);
}

export function quantidadeValida(value) {
  const quantidade = idPositivo(value, 'Quantidade');
  if (quantidade > 1000) throw new ErroComanda('Quantidade máxima por lançamento: 1000.');
  return quantidade;
}

export function textoCurto(value, campo, max = 100) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new ErroComanda(campo + ' inválido.');
  const texto = value.trim().replace(/\s+/g, ' ');
  if (!texto || texto.length > max) throw new ErroComanda(campo + ' inválido.');
  return texto;
}

// Nunca faz contas financeiras com ponto flutuante.
export function dinheiroEmCentavos(value) {
  const str = String(value ?? '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(str)) {
    throw new ErroComanda('Valor monetário inválido.');
  }
  const [inteiro, centavos = ''] = str.split('.');
  const cents = Number(inteiro) * 100 + Number(centavos.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new ErroComanda('Valor monetário inválido.');
  return cents;
}

export function centavosParaDecimal(centavos) {
  return (centavos / 100).toFixed(2);
}

export function chaveRequisicao(header) {
  if (typeof header !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(header)) {
    throw new ErroComanda('Envie Idempotency-Key único (16 a 128 caracteres).');
  }
  return header;
}

export function assinaturaRequisicao(method, path, body, usuarioId) {
  return createHash('sha256')
    .update(JSON.stringify([method, path, body, usuarioId]))
    .digest('hex');
}

/** Peso em kg com até três casas decimais, sem aritmética monetária em floats. */
export function pesoEmGramas(valor) {
  const texto = String(valor ?? '').replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(texto)) throw new ErroComanda('Peso inválido. Informe até três casas decimais.');
  const [inteiro, fracao = ''] = texto.split('.');
  const gramas = Number(inteiro) * 1000 + Number(fracao.padEnd(3, '0'));
  if (gramas <= 0 || gramas > 100000) throw new ErroComanda('Peso deve ser maior que zero e até 100 kg.');
  return gramas;
}

export function totalPesoCentavos(gramas, centavosKg) {
  if (!Number.isSafeInteger(gramas) || !Number.isSafeInteger(centavosKg) ||
      gramas <= 0 || centavosKg <= 0) throw new ErroComanda('Peso ou preço inválido.');
  // Meio centavo é arredondado para cima, conforme preço exposto ao cliente.
  const total = Math.round(gramas * centavosKg / 1000);
  if (!Number.isSafeInteger(total) || total <= 0 || total > 999999999) {
    throw new ErroComanda('Total do peso fora do limite permitido.');
  }
  return total;
}
