// Protege os seeds legados que só podem rodar durante o bootstrap.
const initialTransactions = new WeakSet();

export function authorizeInitialSeeds(trx) {
  initialTransactions.add(trx);
}

export function assertInitialSeedExecution(trx) {
  if (!initialTransactions.has(trx)) {
    throw new Error('Seed legado protegido. Use npm run setup:local em um banco Benedito novo.');
  }
}
