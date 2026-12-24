import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidStellarAddress, simulateTryAccount, fetchAccountBalances, SAMPLE_ACCOUNT } from '../src/try-account.js';
import { DEFAULT_POLICY } from '../src/policy.js';
import { createApp } from '../src/server.js';
import { createSimulatedFeed } from '../src/prices.js';
import { createProofLog } from '../src/proof.js';
import { createSimulatedExecutor } from '../src/stellar.js';

const balances = [
  { assetType: 'native', assetCode: 'XLM', assetIssuer: null, balance: 5000 },
  { assetType: 'credit_alphanum4', assetCode: 'REAP', assetIssuer: 'GISSUER', balance: 1000 },
];

test('address validation accepts the sample account and rejects junk/checksum errors', () => {
  assert.equal(isValidStellarAddress(SAMPLE_ACCOUNT), true);
  assert.equal(isValidStellarAddress('not-an-address'), false);
  assert.equal(isValidStellarAddress(SAMPLE_ACCOUNT.slice(0, 55) + 'A'), false);
  assert.equal(isValidStellarAddress(''), false);
});

test('simulation books a capped loss and keeps the asset, labelled simulated', () => {
  const r = simulateTryAccount({
    address: SAMPLE_ACCOUNT, balances, policy: { ...DEFAULT_POLICY },
    costBasisPerUnit: 0.2, currentPrice: 0.12,
  });
  assert.equal(r.simulated, true);
  assert.equal(r.nothingSent, true);
  assert.equal(r.wouldHarvest, true);
  assert.equal(r.asset.code, 'REAP'); // largest non-native preferred
  assert.equal(r.harvest.sellUnits, 100); // cap, not whole balance
  assert.ok(Math.abs(r.harvest.bookedLoss - 8) < 1e-9);
  assert.equal(r.harvest.unitsKeptAfterBuyBack, 1000);
  assert.match(r.costBasisNote, /not stored on-chain/);
});

test('simulation refuses below threshold and honours asset choice', () => {
  const r = simulateTryAccount({
    address: SAMPLE_ACCOUNT, balances, policy: { ...DEFAULT_POLICY },
    costBasisPerUnit: 0.2, currentPrice: 0.19, assetCode: 'XLM',
  });
  assert.equal(r.wouldHarvest, false);
  assert.equal(r.asset.code, 'XLM');
  assert.match(r.reason, /below the 15% threshold/);
});

test('fetchAccountBalances reads Horizon testnet shape and maps 404 honestly', async () => {
  const okFetch = async (url) => {
    assert.match(url, /horizon-testnet\.stellar\.org\/accounts\//);
    return { ok: true, status: 200, json: async () => ({ balances: [{ asset_type: 'native', balance: '42.5' }] }) };
  };
  const got = await fetchAccountBalances(SAMPLE_ACCOUNT, { fetchImpl: okFetch });
  assert.deepEqual(got, [{ assetType: 'native', assetCode: 'XLM', assetIssuer: null, balance: 42.5 }]);
  await assert.rejects(
    fetchAccountBalances(SAMPLE_ACCOUNT, { fetchImpl: async () => ({ ok: false, status: 404 }) }),
    /not found on Stellar testnet/,
  );
  await assert.rejects(fetchAccountBalances('junk', { fetchImpl: okFetch }), /not a valid Stellar/);
});

test('page routes serve the app and try-account endpoint simulates read-only', async (t) => {
  const state = {
    policy: { ...DEFAULT_POLICY },
    feed: createSimulatedFeed({ seed: 3, startPrice: 0.12 }),
    executor: createSimulatedExecutor(),
    stellarConfig: { mode: 'simulated', configured: false, assetCode: null, assetIssuer: null, hasAsset: false, testnetOnly: true, horizonUrl: 'https://horizon-testnet.stellar.org' },
    proofLog: createProofLog(),
    position: { units: 1000, costBasisPerUnit: 0.2 },
    lastRunAt: null,
    persist() {},
    tryAccountFetch: async () => ({
      ok: true, status: 200,
      json: async () => ({ balances: [{ asset_type: 'credit_alphanum4', asset_code: 'REAP', asset_issuer: 'GISSUER', balance: '1000' }] }),
    }),
  };
  const server = createApp(state);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/position', '/runs', '/try', '/verify', '/setup']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /data-page=/);
  }
  const res = await fetch(`${base}/api/try-account`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: SAMPLE_ACCOUNT, costBasisPerUnit: 0.2 }),
  });
  const body = await res.json();
  assert.equal(body.wouldHarvest, true);
  assert.equal(body.nothingSent, true);
  assert.ok(Math.abs(body.harvest.bookedLoss - 8) < 1e-9);
  const bad = await fetch(`${base}/api/try-account`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: 'junk' }),
  });
  assert.equal(bad.status, 400);
});
