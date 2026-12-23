import test from 'node:test';
import assert from 'node:assert/strict';
import { createProofLog, verifyProofLog, stellarExpertTxUrl } from '../src/proof.js';

test('proof log chains entries from GENESIS and verifies', () => {
  const log = createProofLog();
  const e1 = log.append({ type: 'evaluation', status: 'no-trigger', reason: 'below threshold' });
  const e2 = log.append({ type: 'harvest', status: 'simulated', bookedLossXlm: 20, stellarSellHash: null, stellarBuyBackHash: null, simulated: true });
  assert.equal(e1.prevHash, 'GENESIS');
  assert.equal(e2.prevHash, e1.logHash);
  assert.equal(e2.id, 'run-002');
  assert.deepEqual(verifyProofLog(log.entries()), { ok: true });
  assert.equal(log.count(), 2);
});

test('tampering with an entry breaks verification', () => {
  const log = createProofLog();
  log.append({ type: 'harvest', status: 'simulated', bookedLossXlm: 20 });
  const entries = log.entries();
  entries[0].bookedLossXlm = 999;
  assert.equal(verifyProofLog(entries).ok, false);
});

test('empty log verifies', () => {
  assert.deepEqual(verifyProofLog([]), { ok: true });
});

test('stellarExpert link only for real hashes, always testnet', () => {
  assert.equal(stellarExpertTxUrl(null), null);
  assert.equal(
    stellarExpertTxUrl('abc123'),
    'https://stellar.expert/explorer/testnet/tx/abc123',
  );
});
