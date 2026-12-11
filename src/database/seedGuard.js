// Protege os seeds legados que só podem rodar durante o bootstrap.
const initialTransactions = new WeakSet();

export function authorizeInitialSeeds(trx) {
  initialTransactions.add(trx);
}

export function assertInitialSeedExecution(trx) {
  if (!initialTransactions.has(trx)) {
    throw new Error('Seed legado protegido. Use npm run setup:local em um banco novo da Castro Pires.');
  }
}

// Os seeds históricos abrem a loja e ativam preços de exemplo. Só o primeiro
// provisionamento pode alterar esses padrões, dentro da mesma transação.
export async function finishInitialSeeds(trx) {
  assertInitialSeedExecution(trx);
  await trx('status_loja').update({ esta_aberta: false });
  await trx('tamanhos_marmitas').update({ ativo: false });
  initialTransactions.delete(trx);
}
