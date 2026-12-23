// One REAL harvest run on Stellar TESTNET (offer-based, as in the recorded
// run on main, verified on Stellar Expert 2026-12-23).
//   Sell:    manageSellOffer at REAP_SELL_PRICE_XLM (default 0.09)
//   Buy-back: pathPaymentStrictReceive, at most REAP_BUY_MAX_PRICE_XLM (0.11)
// The decision uses the simulated price feed, labelled as such — only the
// chain transactions are real. Requires `npm run testnet:setup` first.
// Never mainnet. Secrets come only from .env (git-ignored).
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { loadEnv, requireEnv } from '../src/env.js';
import { evaluateTrigger, planHarvest } from '../src/policy.js';
import { createTestnetOfferExecutor, balances } from '../src/stellar.js';

// Demo position from the recorded run: 1,000 REAP, cost 0.20, current 0.12.
const POSITION = { units: 1000, costBasisPerUnit: 0.2 };
const CURRENT_PRICE = 0.12;
const POLICY = {
  enabled: true, thresholdPct: 15, maxUnitsPerRun: 100, maxProceedsXlm: 50, cooldownMinutes: 1,
};

const env = loadEnv();
requireEnv(env, ['REAP_AGENT_SECRET', 'REAP_ASSET_CODE', 'REAP_ISSUER_ACCOUNT']);
const decision = evaluateTrigger({ policy: POLICY, costBasisPerUnit: POSITION.costBasisPerUnit, currentPrice: CURRENT_PRICE });
console.log('SIMULATED price feed:', { ...POSITION, currentPrice: CURRENT_PRICE });
console.log('evaluation:', decision);
if (!decision.trigger) { console.log('Below threshold — no harvest.'); process.exit(0); }
const plan = planHarvest({ policy: POLICY, unitsHeld: POSITION.units, costBasisPerUnit: POSITION.costBasisPerUnit, currentPrice: CURRENT_PRICE });
if (plan.blocked) { console.error('Blocked by owner caps:', plan.reason); process.exit(1); }
console.log('plan:', plan);

const executor = createTestnetOfferExecutor({
  secretKey: env.REAP_AGENT_SECRET,
  assetCode: env.REAP_ASSET_CODE,
  assetIssuer: env.REAP_ISSUER_ACCOUNT,
  sellPriceXlm: env.REAP_SELL_PRICE_XLM || '0.09',
  buyMaxPriceXlm: env.REAP_BUY_MAX_PRICE_XLM || '0.11',
});
const agent = Keypair.fromSecret(env.REAP_AGENT_SECRET);
const before = await balances(agent.publicKey());
const sell = await executor.sell({ units: plan.sellUnits });
const buyBack = await executor.buyBack({ units: plan.sellUnits });
const after = await balances(agent.publicKey());

const run = {
  at: new Date().toISOString(),
  network: 'Stellar testnet',
  priceFeed: 'simulated',
  simulated: false,
  position: POSITION,
  currentPrice: CURRENT_PRICE,
  policy: POLICY,
  drawdownPct: decision.drawdownPct,
  sell: { units: plan.sellUnits, proceedsXlm: sell.proceedsXlm, hash: sell.hash },
  buyBack: { units: plan.sellUnits, hash: buyBack.hash },
  bookedLossXlm: plan.bookedLossXlm,
  stellarSellHash: sell.hash,
  stellarBuyBackHash: buyBack.hash,
  sellUrl: `https://stellar.expert/explorer/testnet/tx/${sell.hash}`,
  buyUrl: `https://stellar.expert/explorer/testnet/tx/${buyBack.hash}`,
  agent: agent.publicKey(),
  balancesBefore: before.map((b) => `${b.asset_code || 'XLM'}=${b.balance}`),
  balancesAfter: after.map((b) => `${b.asset_code || 'XLM'}=${b.balance}`),
};
mkdirSync('data', { recursive: true });
const runs = existsSync('data/runs.json') ? JSON.parse(readFileSync('data/runs.json', 'utf8')) : [];
runs.push(run);
writeFileSync('data/runs.json', JSON.stringify(runs, null, 2));
console.log('SELL tx', sell.hash);
console.log('BUY-BACK tx', buyBack.hash);
console.log('balances before:', run.balancesBefore.join(' '));
console.log('balances after:', run.balancesAfter.join(' '));
console.log(JSON.stringify(run, null, 2));
