// Stellar integration — TESTNET ONLY.
//
// Safety rules enforced in code, not just convention:
//  - The only accepted network passphrase / Horizon host is testnet.
//  - A secret key is only ever read from the environment, never logged.
//  - The default executor is simulated: it submits nothing and returns
//    `hash: null`. Real hashes appear only after a live testnet submit.
//
// Testnet execution is offer-based, matching the recorded run on main
// (verified on Stellar Expert, 22 Dec 2026):
//   sell:    manageSellOffer  — place a sell offer for the asset in XLM
//   buyBack: pathPaymentStrictReceive — pay XLM (capped) for exactly `units`
// Offers are only useful against real DEX depth; `npm run testnet:setup`
// seeds a demo asset plus market-maker offers on testnet for local runs.

// SDK is loaded lazily: the simulated public deployment never pays for it.
let sdkPromise = null;
function loadSdk() {
  sdkPromise ??= import('@stellar/stellar-sdk');
  return sdkPromise;
}
const TESTNET_PASSPHRASE_VALUE = 'Test SDF Network ; September 2015';

export const TESTNET_HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const TESTNET_PASSPHRASE = TESTNET_PASSPHRASE_VALUE;
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';
export const DEFAULT_SELL_PRICE_XLM = '0.09';
export const DEFAULT_BUY_MAX_PRICE_XLM = '0.11';

export function assertTestnetOnly({ horizonUrl = TESTNET_HORIZON_URL, networkPassphrase = TESTNET_PASSPHRASE } = {}) {
  if (networkPassphrase !== TESTNET_PASSPHRASE_VALUE) {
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
export async function publicKeyFromSecret(secretKey) {
  if (!secretKey || typeof secretKey !== 'string') throw new Error('Missing STELLAR_SECRET_KEY.');
  const { Keypair } = await loadSdk();
  return Keypair.fromSecret(secretKey).publicKey();
}

export function getStellarConfig(env = process.env) {
  const mode = env.REAP_EXECUTION_MODE === 'testnet' ? 'testnet' : 'simulated';
  const horizonUrl = env.HORIZON_URL || TESTNET_HORIZON_URL;
  if (mode === 'testnet') assertTestnetOnly({ horizonUrl });
  // STELLAR_*/ASSET_* (server) and REAP_* (testnet:setup output) are both
  // accepted, so one .env serves the server and the harvest CLI.
  const secretKey = env.STELLAR_SECRET_KEY || env.REAP_AGENT_SECRET || null;
  const assetCode = env.ASSET_CODE || env.REAP_ASSET_CODE || null;
  const assetIssuer = env.ASSET_ISSUER || env.REAP_ISSUER_ACCOUNT || null;
  return {
    mode,
    horizonUrl,
    secretKey,
    configured: Boolean(secretKey && assetCode && assetIssuer),
    hasSecret: Boolean(secretKey),
    hasAsset: Boolean(assetCode && assetIssuer),
    assetCode,
    assetIssuer,
    sellPriceXlm: env.REAP_SELL_PRICE_XLM || DEFAULT_SELL_PRICE_XLM,
    buyMaxPriceXlm: env.REAP_BUY_MAX_PRICE_XLM || DEFAULT_BUY_MAX_PRICE_XLM,
    testnetOnly: true,
  };
}

let horizonServer = null;
export async function getHorizonServer(horizonUrl = TESTNET_HORIZON_URL) {
  assertTestnetOnly({ horizonUrl });
  if (!horizonServer || horizonServer._reapUrl !== horizonUrl) {
    const { Horizon } = await loadSdk();
    horizonServer = new Horizon.Server(horizonUrl);
    horizonServer._reapUrl = horizonUrl;
  }
  return horizonServer;
}

/** Fund a testnet account via Friendbot (testnet only by design). */
export async function fund(publicKey, fetchImpl = fetch) {
  if (!/^G[A-Z2-7]{55}$/.test(publicKey)) throw new Error('Invalid Stellar public key.');
  const existing = await fetchImpl(`${TESTNET_HORIZON_URL}/accounts/${encodeURIComponent(publicKey)}`);
  if (existing.ok) return { funded: false, alreadyExists: true, publicKey };
  const res = await fetchImpl(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot funding failed with HTTP ${res.status}.`);
  return { funded: true, publicKey };
}

/** Submit operations as one signed testnet transaction; returns the hash. */
export async function submit(keypair, operations, { horizonUrl = TESTNET_HORIZON_URL, fee = '10000', timeout = 120 } = {}) {
  const server = await getHorizonServer(horizonUrl);
  const { TransactionBuilder } = await loadSdk();
  const account = await server.loadAccount(keypair.publicKey());
  let builder = new TransactionBuilder(account, { fee: String(fee), networkPassphrase: TESTNET_PASSPHRASE_VALUE });
  for (const operation of operations) builder = builder.addOperation(operation);
  const tx = builder.setTimeout(timeout).build();
  tx.sign(keypair);
  const result = await server.submitTransaction(tx);
  return result.hash;
}

export async function balances(publicKey, horizonUrl = TESTNET_HORIZON_URL) {
  const account = await (await getHorizonServer(horizonUrl)).loadAccount(publicKey);
  return account.balances;
}

export async function assetFromEnv(env) {
  const code = env.REAP_ASSET_CODE || env.ASSET_CODE || 'REAP';
  const issuer = env.REAP_ISSUER_ACCOUNT || env.ASSET_ISSUER;
  if (!issuer) throw new Error('Missing asset issuer (REAP_ISSUER_ACCOUNT / ASSET_ISSUER).');
  const { Asset } = await loadSdk();
  return new Asset(code, issuer);
}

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
 * Real testnet executor, offer-based (see header). Sell places a sell offer
 * at `sellPriceXlm`; buy-back pays at most `units × buyMaxPriceXlm` XLM for
 * exactly `units` of the asset. `submitImpl` is injectable for tests.
 * Anything missing or non-testnet throws — the agent logs that as blocked,
 * never silently substitutes a simulation.
 */
export function createTestnetOfferExecutor({
  secretKey,
  horizonUrl = TESTNET_HORIZON_URL,
  assetCode,
  assetIssuer,
  sellPriceXlm = DEFAULT_SELL_PRICE_XLM,
  buyMaxPriceXlm = DEFAULT_BUY_MAX_PRICE_XLM,
  submitImpl,
} = {}) {
  assertTestnetOnly({ horizonUrl });
  if (!secretKey) throw new Error('STELLAR_SECRET_KEY (or REAP_AGENT_SECRET) is required for testnet execution.');
  if (!assetCode || !assetIssuer) throw new Error('ASSET_CODE and ASSET_ISSUER (or REAP_ASSET_CODE / REAP_ISSUER_ACCOUNT) are required for testnet execution.');
  if (!Number.isFinite(Number(sellPriceXlm)) || Number(sellPriceXlm) <= 0) throw new Error('Sell price must be a positive number.');
  if (!Number.isFinite(Number(buyMaxPriceXlm)) || Number(buyMaxPriceXlm) <= 0) throw new Error('Buy max price must be a positive number.');
  if (!/^S[A-Z2-7]{55}$/.test(secretKey)) throw new Error('Invalid STELLAR_SECRET_KEY.');
  let keypair = null;
  async function ops() {
    const { Keypair, Operation, Asset } = await loadSdk();
    keypair ??= Keypair.fromSecret(secretKey);
    return { Operation, Asset, keypair };
  }
  const doSubmit = submitImpl || (async (operations) => { const { keypair: kp } = await ops(); return submit(kp, operations, { horizonUrl }); });

  return {
    kind: 'testnet-offer',
    async sell({ units }) {
      const { Operation, Asset } = await ops();
      const hash = await doSubmit([Operation.manageSellOffer({
        selling: new Asset(assetCode, assetIssuer),
        buying: Asset.native(),
        amount: String(units),
        price: String(sellPriceXlm),
      })]);
      return { simulated: false, hash, units, proceedsXlm: units * Number(sellPriceXlm) };
    },
    async buyBack({ units }) {
      const { Operation, Asset, keypair: kp } = await ops();
      const hash = await doSubmit([Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: (units * Number(buyMaxPriceXlm)).toFixed(7),
        destination: kp.publicKey(),
        destAsset: new Asset(assetCode, assetIssuer),
        destAmount: String(units),
        path: [],
      })]);
      return { simulated: false, hash, units };
    },
  };
}
