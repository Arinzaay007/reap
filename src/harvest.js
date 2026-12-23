// One harvest run. Two modes:
// - testnet: REAL Stellar testnet DEX sell + buy-back (needs .env keys
//   from npm run testnet:setup, and explicit opt-in). Testnet only —
//   the Horizon endpoint and passphrase in stellar.js are testnet.
// - simulated: decision + caps only, no chain, no fake hashes. This is
//   what the public deployment runs.
import { Keypair, Asset, Operation } from "@stellar/stellar-sdk";
import { loadEnv, requireEnv } from "./env.js";
import { assetFromEnv, balances, submit } from "./stellar.js";
import { DEFAULT_POLICY, checkCaps, evaluatePosition } from "./policy.js";

export const DEMO_POSITION = { quantity: 1000, costBasisUsd: 0.2, currentPriceUsd: 0.12 };

export function planHarvest({ position = DEMO_POSITION, policy = DEFAULT_POLICY, lastRunAt = null, now = Date.now() } = {}) {
  const evaluation = evaluatePosition({ ...position, policy });
  const caps = checkCaps({
    harvestQuantity: evaluation.harvestQuantity,
    estimatedProceedsXlm: evaluation.harvestQuantity * 0.101,
    policy, lastRunAt, now,
  });
  return { position, policy, evaluation, caps };
}

export function simulatedRun(plan) {
  return {
    at: new Date().toISOString(),
    network: "simulated — no chain transaction",
    priceFeed: "simulated",
    simulated: true,
    ...plan.position,
    policy: plan.policy,
    drawdownPct: plan.evaluation.drawdownPct,
    harvestQuantity: plan.evaluation.harvestQuantity,
    bookedLossUsd: plan.evaluation.bookedLossUsd,
    sellTx: null, buyTx: null, sellUrl: null, buyUrl: null,
    note: "Simulated demo run. Real testnet proof is in the recorded run above; run npm run harvest locally for a live testnet run.",
  };
}

export async function testnetHarvest(plan) {
  const env = loadEnv();
  requireEnv(env, ["REAP_ISSUER_ACCOUNT", "REAP_AGENT_ACCOUNT", "REAP_AGENT_SECRET"]);
  const agent = Keypair.fromSecret(env.REAP_AGENT_SECRET);
  const asset = assetFromEnv(env);
  const qty = plan.evaluation.harvestQuantity;
  const before = await balances(agent.publicKey());
  const sellTx = await submit(agent, [
    Operation.manageSellOffer({ selling: asset, buying: Asset.native(), amount: String(qty), price: "0.09" }),
  ]);
  const buyTx = await submit(agent, [
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(), sendMax: String((qty * 0.11).toFixed(7)),
      destination: agent.publicKey(), destAsset: asset, destAmount: String(qty), path: [],
    }),
  ]);
  const after = await balances(agent.publicKey());
  return {
    at: new Date().toISOString(),
    network: "Stellar testnet",
    priceFeed: "simulated",
    simulated: false,
    ...plan.position,
    policy: plan.policy,
    drawdownPct: plan.evaluation.drawdownPct,
    harvestQuantity: qty,
    bookedLossUsd: plan.evaluation.bookedLossUsd,
    sellTx, buyTx,
    sellUrl: `https://stellar.expert/explorer/testnet/tx/${sellTx}`,
    buyUrl: `https://stellar.expert/explorer/testnet/tx/${buyTx}`,
    agent: agent.publicKey(),
    balancesBefore: before.map(b => `${b.asset_code || "XLM"}=${b.balance}`),
    balancesAfter: after.map(b => `${b.asset_code || "XLM"}=${b.balance}`),
  };
}
