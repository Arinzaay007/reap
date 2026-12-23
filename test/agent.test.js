import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgent } from '../src/agent.js';
import { DEFAULT_POLICY } from '../src/policy.js';
import { createSimulatedFeed } from '../src/prices.js';
import { createProofLog, verifyProofLog } from '../src/proof.js';
import { createSimulatedExecutor, getStellarConfig, assertTestnetOnly, publicKeyFromSecret } from '../src/stellar.js';

function harness(overrides = {}) {
  return {
    policy: { ...DEFAULT_POLICY, thresholdPct: 10, maxUnitsPerRun: 10, maxProceedsXlm: 500 },
    feed: createSimulatedFeed({ seed: 42, startPrice: 10 }),
    executor: createSimulatedExecutor(),
    proofLog: createProofLog(),
    position: { units: 25, costBasisPerUnit: 12 },
    lastRunAt: null,
    now: Date.parse('2026-12-23T12:00:00Z'),
    ...overrides,
  };
}

test('below threshold logs a no-trigger evaluation, position unchanged', async () => {
  const h = harness({ feed: createSimulatedFeed({ seed: 1, startPrice: 11.5 }) });
  const { run, position } = await runAgent(h);
  assert.equal(run.type, 'evaluation');
  assert.equal(run.status, 'no-trigger');
  assert.equal(position.costBasisPerUnit, 12);
  assert.equal(verifyProofLog(h.proofLog.entries()).ok, true);
});

test('past threshold: simulated sell + buy-back books loss, keeps units, resets basis', async () => {
  const h = harness();
  const { run, position } = await runAgent(h);
  assert.equal(run.type, 'harvest');
  assert.equal(run.status, 'simulated');
  assert.equal(run.simulated, true);
  assert.equal(run.sell.units, 10); // maxUnitsPerRun
  assert.equal(run.sell.hash, null);
  assert.equal(run.stellarSellHash, null);
  assert.equal(run.bookedLossXlm, 20); // 10 * (12 - 10)
  assert.equal(run.buyBack.units, 10);
  assert.equal(position.units, 25);
  assert.equal(position.costBasisPerUnit, 10);
});

test('executed runs record real hashes, simulated runs never invent one', async () => {
  const executor = {
    kind: 'testnet',
    async sell() { return { simulated: false, hash: 'SELLHASH123' }; },
    async buyBack() { return { simulated: false, hash: 'BUYHASH456' }; },
  };
  const { run } = await runAgent(harness({ executor }));
  assert.equal(run.status, 'executed');
  assert.equal(run.stellarSellHash, 'SELLHASH123');
  assert.equal(run.stellarBuyBackHash, 'BUYHASH456');
});

test('offer executor proceeds override feed-based proceeds for the buy-back', async () => {
  const seen = {};
  const executor = {
    kind: 'testnet-offer',
    async sell() { return { simulated: false, hash: 'SELL', proceedsXlm: 9 }; },
    async buyBack(args) { seen.buyBack = args; return { simulated: false, hash: 'BUY' }; },
  };
  const { run } = await runAgent(harness({ executor }));
  assert.equal(seen.buyBack.proceedsXlm, 9); // offer fill, not feed price * units
  assert.equal(run.sell.proceedsXlm, 100); // plan proceeds still recorded for the loss calc
  assert.equal(run.bookedLossXlm, 20);
});

test('a failing sell is logged blocked and books no loss', async () => {
  const executor = {
    kind: 'testnet',
    async sell() { throw new Error('insufficient balance'); },
    async buyBack() { throw new Error('must not be called'); },
  };
  const h = harness({ executor });
  const { run, position } = await runAgent(h);
  assert.equal(run.status, 'blocked');
  assert.equal(run.bookedLossXlm, null);
  assert.equal(position.costBasisPerUnit, 12);
});

test('cooldown from a previous harvest blocks a second run', async () => {
  const h = harness();
  await runAgent(h);
  const second = await runAgent({ ...h, lastRunAt: new Date(h.now).toISOString(), now: h.now + 5 * 60_000 });
  assert.equal(second.run.status, 'blocked');
  assert.match(second.run.reason, /Cooldown/);
});

test('caps respected end-to-end: maxProceeds trims the harvest', async () => {
  const h = harness({ policy: { ...DEFAULT_POLICY, maxProceedsXlm: 50 } });
  const { run } = await runAgent(h);
  assert.equal(run.sell.units, 5);
  assert.equal(run.bookedLossXlm, 10);
});

test('stellar config defaults to simulated and testnet only', () => {
  assert.deepEqual(getStellarConfig({}).mode, 'simulated');
  assert.equal(getStellarConfig({ REAP_EXECUTION_MODE: 'testnet', STELLAR_SECRET_KEY: 'S', ASSET_CODE: 'A', ASSET_ISSUER: 'G' }).configured, true);
  assert.throws(() => assertTestnetOnly({ horizonUrl: 'https://horizon.stellar.org' }), /non-testnet/);
  assert.throws(() => getStellarConfig({ REAP_EXECUTION_MODE: 'testnet', HORIZON_URL: 'https://horizon.stellar.org' }), /non-testnet/);
});

test('publicKeyFromSecret derives without needing a network, rejects junk', async () => {
  const { Keypair } = await import('@stellar/stellar-sdk');
  const kp = Keypair.random();
  assert.equal(await publicKeyFromSecret(kp.secret()), kp.publicKey());
  await assert.rejects(() => publicKeyFromSecret('not-a-key'));
});
