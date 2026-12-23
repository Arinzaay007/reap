import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import {
  createTestnetOfferExecutor,
  getStellarConfig,
  fund,
} from '../src/stellar.js';

const keypair = Keypair.random();
const issuer = Keypair.random().publicKey();

function captureSubmit() {
  const calls = [];
  return {
    calls,
    submitImpl: async (operations) => {
      calls.push(operations);
      return '0'.repeat(64);
    },
  };
}

test('offer executor sells via manageSellOffer and buys back via pathPaymentStrictReceive', async () => {
  const { calls, submitImpl } = captureSubmit();
  const executor = createTestnetOfferExecutor({
    secretKey: keypair.secret(),
    assetCode: 'REAP',
    assetIssuer: issuer,
    submitImpl,
  });
  assert.equal(executor.kind, 'testnet-offer');

  const sell = await executor.sell({ units: 100 });
  assert.equal(sell.simulated, false);
  assert.equal(sell.proceedsXlm, 9); // 100 * 0.09 default sell price
  const sellBody = JSON.parse(JSON.stringify(calls[0][0].body)).manage_sell_offer;
  assert.equal(sellBody.amount, '1000000000'); // 100 units in stroops
  assert.deepEqual(sellBody.price, { n: 9, d: 100 }); // 0.09 XLM per unit
  assert.equal(sellBody.buying, 'native');

  const buyBack = await executor.buyBack({ units: 100, proceedsXlm: 999 });
  assert.equal(buyBack.simulated, false);
  const buyBody = JSON.parse(JSON.stringify(calls[1][0].body)).path_payment_strict_receive;
  assert.equal(buyBody.dest_amount, '1000000000');
  // Capped by buyMaxPricePerUnit (0.11), not by the feed-based proceeds passed in.
  assert.equal(buyBody.send_max, '110000000'); // 11 XLM in stroops
});

test('offer executor honours custom offer prices and refuses bad config', async () => {
  const { submitImpl } = captureSubmit();
  const executor = createTestnetOfferExecutor({
    secretKey: keypair.secret(), assetCode: 'REAP', assetIssuer: issuer,
    sellPriceXlm: '0.08', buyMaxPriceXlm: '0.12', submitImpl,
  });
  assert.equal((await executor.sell({ units: 10 })).proceedsXlm, 0.8);
  assert.throws(() => createTestnetOfferExecutor({ assetCode: 'REAP', assetIssuer: issuer }), /required/);
  assert.throws(() => createTestnetOfferExecutor({
    secretKey: keypair.secret(), assetCode: 'REAP', assetIssuer: issuer, sellPriceXlm: '-1',
  }), /positive/);
  assert.throws(() => createTestnetOfferExecutor({
    secretKey: keypair.secret(), assetCode: 'REAP', assetIssuer: issuer,
    horizonUrl: 'https://horizon.stellar.org',
  }), /non-testnet/);
});

test('getStellarConfig accepts REAP_* fallback names from testnet:setup', () => {
  const cfg = getStellarConfig({
    REAP_EXECUTION_MODE: 'testnet',
    REAP_AGENT_SECRET: keypair.secret(),
    REAP_ASSET_CODE: 'REAP',
    REAP_ISSUER_ACCOUNT: 'GISSUER',
  });
  assert.equal(cfg.mode, 'testnet');
  assert.equal(cfg.configured, true);
  assert.equal(cfg.assetCode, 'REAP');
  assert.equal(cfg.sellPriceXlm, '0.09');
  assert.equal(cfg.buyMaxPriceXlm, '0.11');
});

test('fund returns alreadyExists for a known account and funds via Friendbot otherwise', async () => {
  const pub = keypair.publicKey();
  const existing = await fund(pub, async (url) => ({ ok: true, url }));
  assert.equal(existing.alreadyExists, true);
  const seen = [];
  const funded = await fund(pub, async (url) => {
    seen.push(url);
    return { ok: url.includes('friendbot') };
  });
  assert.equal(funded.funded, true);
  assert.ok(seen[1].includes('friendbot.stellar.org'));
  await assert.rejects(() => fund('not-a-key', async () => ({ ok: true })), /Invalid Stellar public key/);
});
