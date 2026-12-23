// Stellar integration — TESTNET ONLY.
//
// Safety rules enforced in code, not just convention:
//  - The only accepted network passphrase / Horizon host is testnet.
//  - A secret key is only ever read from the environment, never logged.
//  - The default executor is simulated: it submits nothing and returns
//    `hash: null`. Real hashes appear only after a live testnet submit.

import { Keypair, Horizon, Networks, Operation, Asset, TransactionBuilder } from '@stellar/stellar-sdk';

export const TESTNET_HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';

export function assertTestnetOnly({ horizonUrl = TESTNET_HORIZON_URL, networkPassphrase = TESTNET_PASSPHRASE } = {}) {
  if (networkPassphrase !== Networks.TESTNET) {
    throw new Error('Refusing non-testnet network passphrase.');
  }
  let host;
  try { host = new URL(horizonUrl).hostname; } catch { throw new Error('Invalid Horizon URL.'); }
  if (host !== 'horizon-testnet.stellar.org') {
    throw new Error(`Refusing non-testnet Horizon host: ${host}`);
  }
  return true;
}

/** Derive a public key from a secret without ever logging the secret. */
export function publicKeyFromSecret(secretKey) {
  if (!secretKey || typeof secretKey !== 'string') throw new Error('Missing STELLAR_SECRET_KEY.');
  return Keypair.fromSecret(secretKey).publicKey();
}

export function getStellarConfig(env = process.env) {
  const mode = env.REAP_EXECUTION_MODE === 'testnet' ? 'testnet' : 'simulated';
  const horizonUrl = env.HORIZON_URL || TESTNET_HORIZON_URL;
  if (mode === 'testnet') assertTestnetOnly({ horizonUrl });
  return {
    mode,
    horizonUrl,
    configured: Boolean(env.STELLAR_SECRET_KEY && env.ASSET_CODE && env.ASSET_ISSUER),
    hasSecret: Boolean(env.STELLAR_SECRET_KEY),
    hasAsset: Boolean(env.ASSET_CODE && env.ASSET_ISSUER),
    assetCode: env.ASSET_CODE || null,
    assetIssuer: env.ASSET_ISSUER || null,
    testnetOnly: true,
  };
}

function xlm(amount) { return new Asset('XLM', ''); }
function asset(code, issuer) { return new Asset(code, issuer); }

/**
 * Simulated executor: submits nothing, returns no hash.
 * Used by default so the demo runs safely with no keys and no network.
 */
export function createSimulatedExecutor() {
  return {
    kind: 'simulated',
    async sell({ units }) {
      return { simulated: true, hash: null, units, proceedsXlm: null };
    },
    async buyBack({ units }) {
      return { simulated: true, hash: null, units };
    },
  };
}

/**
 * Real testnet executor using PathPaymentStrictSend:
 *   sell:    send `units` of the configured asset, receive at least `minProceedsXlm` XLM
 *   buyBack: send `proceedsXlm` XLM, receive exactly `units` of the asset
 * Requires a funded testnet account and a configured asset. Anything
 * missing or non-testnet throws — the agent logs that as blocked, never
 * silently substitutes a simulation.
 */
export function createTestnetExecutor({ secretKey, horizonUrl = TESTNET_HORIZON_URL, assetCode, assetIssuer, fetchImpl = fetch }) {
  assertTestnetOnly({ horizonUrl });
  if (!secretKey) throw new Error('STELLAR_SECRET_KEY is required for testnet execution.');
  if (!assetCode || !assetIssuer) throw new Error('ASSET_CODE and ASSET_ISSUER are required for testnet execution.');
  const keypair = Keypair.fromSecret(secretKey);
  const server = new Horizon.Server(horizonUrl);

  async function submit(operation) {
    const account = await server.loadAccount(keypair.publicKey());
    const tx = new TransactionBuilder(account, { networkPassphrase: Networks.TESTNET, fee: '100' })
      .addOperation(operation)
      .build();
    tx.sign(keypair);
    const result = await server.submitTransaction(tx);
    return { simulated: false, hash: result.hash };
  }

  return {
    kind: 'testnet',
    async sell({ units, minProceedsXlm }) {
      return submit(Operation.pathPaymentStrictSend({
        destination: keypair.publicKey(),
        sendAsset: asset(assetCode, assetIssuer),
        sendAmount: String(units),
        destinationAsset: xlm(),
        destinationAmount: String(minProceedsXlm),
      }));
    },
    async buyBack({ units, proceedsXlm }) {
      return submit(Operation.pathPaymentStrictSend({
        destination: keypair.publicKey(),
        sendAsset: xlm(),
        sendAmount: String(proceedsXlm),
        destinationAsset: asset(assetCode, assetIssuer),
        destinationAmount: String(units),
      }));
    },
  };
}

/** Fund a testnet account via Friendbot (testnet only by design). */
export async function fundTestnetAccount(publicKey, fetchImpl = fetch) {
  if (!/^G[A-Z2-7]{55}$/.test(publicKey)) throw new Error('Invalid Stellar public key.');
  const res = await fetchImpl(`${FRIENDBOT_URL}/?account=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot funding failed with HTTP ${res.status}.`);
  return { funded: true, publicKey };
}
