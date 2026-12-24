import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { RECORDED_RUNS } from '../src/evidence.js';

test('recorded evidence hashes are well-formed testnet links with ledger numbers', () => {
  assert.equal(RECORDED_RUNS.length, 2);
  for (const r of RECORDED_RUNS) {
    assert.equal(r.simulated, false);
    assert.equal(r.recorded, true);
    assert.match(r.sellTx, /^[0-9a-f]{64}$/);
    assert.match(r.buyTx, /^[0-9a-f]{64}$/);
    assert.equal(r.sellUrl, `https://stellar.expert/explorer/testnet/tx/${r.sellTx}`);
    assert.equal(r.buyUrl, `https://stellar.expert/explorer/testnet/tx/${r.buyTx}`);
    assert.ok(Number.isInteger(r.sellLedger) && r.sellLedger > 0);
    assert.ok(Number.isInteger(r.buyLedger) && r.buyLedger > 0);
    assert.match(r.verifiedOnStellarExpert, /^2026-12-2[34]$/);
  }
});

test('/api/evidence serves the recorded run, separate from the live proof log', async () => {
  const server = createApp({});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const body = await (await fetch(`${base}/api/evidence`)).json();
    assert.equal(body.network, 'testnet');
    assert.equal(body.runs.length, 2);
    assert.equal(body.runs[0].sellTx, RECORDED_RUNS[0].sellTx);
    // The page renders an evidence section fed from this endpoint.
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /id="evidenceList"/);
  } finally {
    server.close();
  }
});
