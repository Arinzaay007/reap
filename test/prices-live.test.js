import test from 'node:test';
import assert from 'node:assert/strict';
import { createPriceFeed } from '../src/prices.js';

const okFetch = (price = 0.1234) => async (url, opts) => {
  assert.match(url, /api\.coingecko\.com\/api\/v3\/simple\/price\?ids=stellar&vs_currencies=usd/);
  assert.equal(opts.headers['x-cg-demo-api-key'], 'test-key');
  return { ok: true, status: 200, json: async () => ({ stellar: { usd: price, last_updated_at: 1766500000 } }) };
};

test('live feed: CoinGecko price, LIVE label, timestamp, cache', async () => {
  let calls = 0;
  const feed = createPriceFeed({
    env: { COINGECKO_API_KEY: 'test-key' },
    fetchImpl: async (...a) => { calls += 1; return okFetch()(...a); },
  });
  const snap = await feed.refresh();
  assert.equal(snap.simulated, false);
  assert.equal(snap.source, 'coingecko');
  assert.match(snap.label, /LIVE/);
  assert.equal(snap.currentPrice, 0.1234);
  assert.ok(snap.updatedAt);
  assert.equal(feed.simulated, false);
  await feed.refresh(); // cached
  assert.equal(calls, 1);
});

test('no key: labelled simulated fallback, no fetch', async () => {
  const feed = createPriceFeed({
    env: {},
    fetchImpl: async () => { throw new Error('must not fetch'); },
  });
  const snap = await feed.refresh();
  assert.equal(snap.simulated, true);
  assert.equal(snap.fallbackReason, 'no-api-key');
  assert.match(snap.label, /SIMULATED/);
});

test('rate limit and errors fall back to simulated, honestly', async () => {
  for (const [fetchImpl, reason] of [
    [async () => ({ ok: false, status: 429, json: async () => ({}) }), 'rate-limited'],
    [async () => ({ ok: false, status: 500, json: async () => ({}) }), 'http-500'],
    [async () => { throw new Error('boom'); }, 'network-or-timeout'],
    [async () => ({ ok: true, status: 200, json: async () => ({}) }), 'bad-response'],
  ]) {
    const feed = createPriceFeed({ env: { COINGECKO_API_KEY: 'test-key' }, fetchImpl });
    const snap = await feed.refresh();
    assert.equal(snap.simulated, true);
    assert.equal(snap.fallbackReason, reason);
  }
});

test('configurable asset id', async () => {
  const feed = createPriceFeed({
    env: { COINGECKO_API_KEY: 'test-key', COINGECKO_ASSET_ID: 'bitcoin' },
    fetchImpl: async (url) => {
      assert.match(url, /ids=bitcoin/);
      return { ok: true, status: 200, json: async () => ({ bitcoin: { usd: 90000 } }) };
    },
  });
  assert.equal((await feed.refresh()).currentPrice, 90000);
});
