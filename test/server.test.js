import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, createState, stateView } from '../src/server.js';
import { DEFAULT_POLICY } from '../src/policy.js';
import { createSimulatedFeed } from '../src/prices.js';
import { createProofLog } from '../src/proof.js';
import { createSimulatedExecutor } from '../src/stellar.js';

function freshState() {
  return {
    policy: { ...DEFAULT_POLICY, thresholdPct: 10, maxUnitsPerRun: 10, maxProceedsXlm: 500 },
    feed: createSimulatedFeed({ seed: 3, startPrice: 10 }),
    executor: createSimulatedExecutor(),
    stellarConfig: { mode: 'simulated', configured: false, assetCode: null, assetIssuer: null, hasAsset: false, testnetOnly: true },
    proofLog: createProofLog(),
    position: { units: 25, costBasisPerUnit: 12 },
    lastRunAt: null,
    persist() {},
  };
}

async function withServer(t, fn) {
  const server = createApp(freshState());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  return fn(`http://127.0.0.1:${server.address().port}`);
}

test('health reports testnet + simulated mode', async (t) => {
  await withServer(t, async (base) => {
    const res = await fetch(`${base}/api/health`);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.network, 'testnet');
    assert.equal(body.mode, 'simulated');
  });
});

test('state view is labelled simulated, with honest proof counts', async (t) => {
  await withServer(t, async (base) => {
    const body = await (await fetch(`${base}/api/state`)).json();
    assert.equal(body.feed.simulated, true);
    assert.match(body.feed.label, /SIMULATED/);
    assert.equal(body.proof.count, 0);
    assert.equal(body.proof.lastRun, null);
    assert.equal(body.position.units, 25);
  });
});

test('policy update validates and rejects bad caps', async (t) => {
  await withServer(t, async (base) => {
    const ok = await fetch(`${base}/api/policy`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ thresholdPct: 8 }),
    });
    assert.equal((await ok.json()).policy.thresholdPct, 8);
    const bad = await fetch(`${base}/api/policy`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ thresholdPct: 99 }),
    });
    assert.equal(bad.status, 400);
  });
});

test('run at drawdown logs a simulated harvest with no invented hash', async (t) => {
  await withServer(t, async (base) => {
    const res = await fetch(`${base}/api/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const body = await res.json();
    assert.equal(body.run.type, 'harvest');
    assert.equal(body.run.status, 'simulated');
    assert.equal(body.run.stellarSellHash, null);
    assert.equal(body.run.sellExpertUrl, null);
    assert.equal(body.run.bookedLossXlm, 20); // 10 units * (12 - 10)
    const proof = await (await fetch(`${base}/api/proof`)).json();
    assert.equal(proof.count, 1);
    assert.equal(proof.verified, true);
  });
});

test('index page serves and unknown API routes 404', async (t) => {
  await withServer(t, async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /Book the loss\. Keep the asset\./);
    assert.match(html, /testnet/i);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
  });
});

test('stateView reflects an empty proof log honestly', () => {
  const view = stateView(freshState());
  assert.equal(view.proof.count, 0);
  assert.equal(view.execution.testnetOnly, true);
});
